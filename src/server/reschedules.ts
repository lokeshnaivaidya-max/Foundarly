import dotenv from 'dotenv';
import {
  canParticipantRequestReschedule,
  isActiveRescheduleStatus,
} from '../utils/bookingLifecycle.js';
import {
  isSlotInPast,
  normalizeTimeSlot,
  parseTimeString,
} from '../utils/timeSlots.js';
import {
  getSmtpConfig,
  sendEmail,
} from './mailer.js';
import {
  generateRescheduleSubmittedEmailHTML,
  generateRescheduleSubmittedEmailText,
  generateRescheduleRejectedEmailHTML,
  generateRescheduleRejectedEmailText,
  type EmailAdminRescheduleNotificationData,
} from '../utils/emailTemplates.js';
import {
  scheduleBookingWorkflow,
  type BookingWorkflowDeps,
} from './bookingWorkflow.js';
import {
  getStrictServiceRoleClient,
  defaultAuthenticateAdmin,
  resolveSiteUrl,
  getLatestUpiPayment,
  resolveConsultantForBooking,
  defaultBuildWorkflowDeps,
  type AdminRequestLike,
  type AdminResponseLike,
} from './admin/bookings.js';
import { getAdminAllowlist, isAllowedAdminEmail, isDeveloperAdmin } from '../lib/authorization.js';

dotenv.config();

export type RescheduleRouteTarget =
  | { scope: 'participant'; action: 'list' | 'create' }
  | { scope: 'admin'; action: 'list' }
  | { scope: 'admin'; action: 'await-consultant' | 'approve' | 'reject'; requestId?: string }
  | { scope: 'unknown'; action: 'unknown'; requestId?: string };

export interface ReschedulesHandlerDeps {
  getServiceClient: () => any | null;
  authenticateUser: (
    req: AdminRequestLike,
    client: any
  ) => Promise<
    | { ok: true; user: { id: string; email?: string | null; user_metadata?: any }; profile: any }
    | { ok: false; status: number; error: string; code: string }
  >;
  authenticateAdmin: (
    req: AdminRequestLike,
    client: any
  ) => Promise<
    | { ok: true; user: { id: string; email?: string | null }; profile: any }
    | { ok: false; status: number; error: string; code: string }
  >;
  buildWorkflowDeps: (req: AdminRequestLike, client: any) => BookingWorkflowDeps;
  sendNotificationEmail: (opts: {
    to: string;
    subject: string;
    html: string;
    text: string;
    replyTo?: string;
  }) => Promise<{ success: boolean; messageId?: string; error?: string }>;
  isEmailReady: () => boolean;
  now: () => Date;
}

function getHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string | undefined {
  if (!headers) return undefined;
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(direct)) return direct[0];
  return direct;
}

function getQueryParam(
  query: Record<string, string | string[] | undefined> | undefined,
  key: string
): string | undefined {
  if (!query) return undefined;
  const val = query[key];
  if (Array.isArray(val)) return val[0];
  return typeof val === 'string' ? val : undefined;
}

function parseBody(rawBody: unknown): Record<string, any> {
  if (!rawBody) return {};
  if (typeof rawBody === 'string') {
    try {
      const parsed = JSON.parse(rawBody);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof rawBody === 'object') {
    return rawBody as Record<string, any>;
  }
  return {};
}

function isUuid(value?: string | null): boolean {
  if (!value || typeof value !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}

function isYmdDate(value?: string | null): boolean {
  if (!value || typeof value !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return false;
  const [y, m, d] = value.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function sanitizeText(value: unknown, maxLen = 1000): string {
  if (typeof value !== 'string') return '';
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127)) {
      out += value[i];
    }
  }
  return out.trim().slice(0, maxLen);
}

function isMissingTableError(error: any): boolean {
  const msg = String(error?.message || error?.details || '').toLowerCase();
  return (
    error?.code === '42P01' ||
    error?.code === 'PGRST205' ||
    msg.includes('reschedule_requests') && (msg.includes('does not exist') || msg.includes('schema cache'))
  );
}

function extractMissingColumn(error: any): string | null {
  const raw = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`;
  const patterns = [
    /could not find the ['"]([a-z0-9_]+)['"] column/i,
    /column ['"]([a-z0-9_]+)['"] of relation ['"][a-z0-9_]+['"] does not exist/i,
    /column [a-z0-9_]+\.([a-z0-9_]+) does not exist/i,
    /column ['"]([a-z0-9_]+)['"] does not exist/i,
  ];
  for (const pat of patterns) {
    const m = raw.match(pat);
    if (m?.[1]) return m[1];
  }
  return null;
}

export function resolveRescheduleRoute(req: AdminRequestLike): RescheduleRouteTarget {
  const method = (req.method || 'GET').toUpperCase();
  const scopeParam = getQueryParam(req.query, 'scope')?.trim().toLowerCase();
  const actionParam = getQueryParam(req.query, 'action')?.trim().toLowerCase();
  const queryId = getQueryParam(req.query, 'id')?.trim();
  const paramId = req.params?.id?.trim();

  const rawUrl = (req.originalUrl || req.url || '').split('?')[0].replace(/\/+$/, '');
  const adminMatch = rawUrl.match(/\/api\/admin\/reschedules(?:\/([^/]+)(?:\/([^/]+))?)?$/i);
  const isAdminScope = scopeParam === 'admin' || Boolean(adminMatch);

  if (isAdminScope) {
    const pathId = adminMatch?.[1] ? decodeURIComponent(adminMatch[1]) : undefined;
    const pathAction = adminMatch?.[2] ? decodeURIComponent(adminMatch[2]).toLowerCase() : undefined;
    const requestId = paramId || queryId || pathId;
    const action = actionParam || pathAction;

    if (!action && !requestId && method === 'GET') {
      return { scope: 'admin', action: 'list' };
    }
    if (
      method === 'POST' &&
      (action === 'await-consultant' || action === 'approve' || action === 'reject')
    ) {
      return { scope: 'admin', action, requestId };
    }
    return { scope: 'unknown', action: 'unknown', requestId };
  }

  if (rawUrl.endsWith('/api/bookings/reschedule-request') || rawUrl.endsWith('/api/reschedules')) {
    if (method === 'GET') return { scope: 'participant', action: 'list' };
    if (method === 'POST') return { scope: 'participant', action: 'create' };
  }

  if (method === 'GET') return { scope: 'participant', action: 'list' };
  if (method === 'POST') return { scope: 'participant', action: 'create' };
  return { scope: 'unknown', action: 'unknown' };
}

async function defaultAuthenticateUser(
  req: AdminRequestLike,
  supabaseClient: any
): Promise<
  | { ok: true; user: { id: string; email?: string | null; user_metadata?: any }; profile: any }
  | { ok: false; status: number; error: string; code: string }
> {
  const authHeader = getHeader(req.headers, 'authorization') || getHeader(req.headers, 'Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      error: 'Authentication required. Please sign in and try again.',
      code: 'UNAUTHENTICATED',
    };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'Authentication token is missing.',
      code: 'UNAUTHENTICATED',
    };
  }

  const { data: userRes, error: userErr } = await supabaseClient.auth.getUser(token);
  const user = userRes?.user;
  if (userErr || !user) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid or expired authentication session.',
      code: 'INVALID_TOKEN',
    };
  }

  const { data: profile } = await supabaseClient
    .from('profiles')
    .select('id, role, full_name, phone')
    .eq('id', user.id)
    .maybeSingle();

  return {
    ok: true,
    user,
    profile: profile || null,
  };
}

async function updateBookingMetadataBestEffort(
  client: any,
  bookingId: string,
  fields: Record<string, any>
): Promise<void> {
  const payload = { ...fields };
  const maxAttempts = Object.keys(payload).length + 2;
  for (let i = 0; i < maxAttempts; i++) {
    if (Object.keys(payload).length === 0) return;
    const { error } = await client.from('bookings').update(payload).eq('id', bookingId);
    if (!error) return;
    const missing = extractMissingColumn(error);
    if (missing && missing in payload) {
      delete payload[missing];
      continue;
    }
    return;
  }
}

async function enrichRescheduleRow(client: any, row: any, bookingMap?: Map<string, any>) {
  let booking = bookingMap?.get(row.booking_id) || null;
  if (!booking && row.booking_id) {
    const { data } = await client
      .from('bookings')
      .select('*, consultants(id, name, title, email, user_id)')
      .eq('id', row.booking_id)
      .maybeSingle();
    booking = data || null;
  }

  const consultant = booking ? await resolveConsultantForBooking(client, booking) : null;
  const upiPayment = booking ? await getLatestUpiPayment(client, booking.id) : null;

  return {
    ...row,
    booking_status: booking?.status || null,
    booking_payment_status: booking?.payment_status || null,
    booking_session_duration: booking?.session_duration || 60,
    booking_meeting_room_id: booking?.meeting_room_id || (booking?.id ? `foundarly-${booking.id}` : null),
    booking_schedule_version: booking?.schedule_version ?? 0,
    current_date: booking?.date || row.original_date,
    current_time: booking?.time || row.original_time,
    client_name: row.client_name || booking?.name || 'Client',
    client_email: row.client_email || booking?.email || '',
    client_phone: row.client_phone || booking?.phone || upiPayment?.customer_phone || null,
    consultant_id: row.consultant_id || consultant?.id || booking?.consultant_id || null,
    consultant_name: row.consultant_name || consultant?.name || 'Consultant',
    consultant_email: row.consultant_email || consultant?.email || null,
  };
}

export function createReschedulesHandler(customDeps?: Partial<ReschedulesHandlerDeps>) {
  const deps: ReschedulesHandlerDeps = {
    getServiceClient: customDeps?.getServiceClient || getStrictServiceRoleClient,
    authenticateUser: customDeps?.authenticateUser || defaultAuthenticateUser,
    authenticateAdmin: customDeps?.authenticateAdmin || defaultAuthenticateAdmin,
    buildWorkflowDeps: customDeps?.buildWorkflowDeps || defaultBuildWorkflowDeps,
    sendNotificationEmail:
      customDeps?.sendNotificationEmail ||
      (async ({ to, subject, html, text, replyTo }) => {
        const smtpConfig = getSmtpConfig();
        return sendEmail({
          from: smtpConfig.defaultFrom,
          to,
          replyTo: replyTo || smtpConfig.replyTo,
          subject,
          html,
          text,
        });
      }),
    isEmailReady: customDeps?.isEmailReady || (() => Boolean(getSmtpConfig().pass)),
    now: customDeps?.now || (() => new Date()),
  };

  return async function reschedulesHandler(req: AdminRequestLike, res: AdminResponseLike) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      return res.status(200).end();
    }

    const serviceClient = deps.getServiceClient();
    if (!serviceClient) {
      return res.status(503).json({
        success: false,
        error: 'Server configuration incomplete: SUPABASE_SERVICE_ROLE_KEY is required.',
        code: 'MISSING_SERVER_CREDENTIALS',
      });
    }

    const route = resolveRescheduleRoute(req);
    const siteUrl = resolveSiteUrl(req);
    const now = deps.now();

    // =========================================================================
    // ADMIN ROUTES (/api/admin/reschedules...)
    // =========================================================================
    if (route.scope === 'admin') {
      const adminAuth = await deps.authenticateAdmin(req, serviceClient);
      if (!adminAuth.ok) {
        return res.status(adminAuth.status).json({
          success: false,
          error: adminAuth.error,
          code: adminAuth.code,
        });
      }

      if (route.action === 'list') {
        try {
          const { data: reqRows, error: reqErr } = await serviceClient
            .from('reschedule_requests')
            .select('*')
            .order('created_at', { ascending: false });

          if (reqErr) {
            if (isMissingTableError(reqErr)) {
              return res.status(200).json({
                success: true,
                migrationRequired: true,
                requests: [],
                counts: {
                  total: 0,
                  pendingReview: 0,
                  awaitingConsultant: 0,
                  approved: 0,
                  rejected: 0,
                  active: 0,
                },
              });
            }
            return res.status(500).json({
              success: false,
              error: reqErr.message || 'Failed to load reschedule requests.',
              code: 'FETCH_RESCHEDULES_FAILED',
            });
          }

          const rows = Array.isArray(reqRows) ? reqRows : [];
          const bookingIds = Array.from(new Set(rows.map((r: any) => r?.booking_id).filter(Boolean)));
          const bookingMap = new Map<string, any>();
          if (bookingIds.length > 0) {
            const { data: bookingRows } = await serviceClient
              .from('bookings')
              .select('*, consultants(id, name, title, email, user_id)')
              .in('id', bookingIds);
            for (const b of bookingRows || []) {
              if (b?.id) bookingMap.set(b.id, b);
            }
          }

          const enriched = await Promise.all(
            rows.map((r: any) => enrichRescheduleRow(serviceClient, r, bookingMap))
          );

          const statusFilter = (getQueryParam(req.query, 'status') || 'all').toLowerCase().trim();
          const searchFilter = (getQueryParam(req.query, 'search') || '').toLowerCase().trim();

          const counts = {
            total: enriched.length,
            pendingReview: enriched.filter((r) => r.status === 'pending_review').length,
            awaitingConsultant: enriched.filter((r) => r.status === 'awaiting_consultant_confirmation').length,
            approved: enriched.filter((r) => r.status === 'approved').length,
            rejected: enriched.filter((r) => r.status === 'rejected').length,
            active: enriched.filter((r) => isActiveRescheduleStatus(r.status)).length,
          };

          const filtered = enriched.filter((r) => {
            if (statusFilter === 'active') {
              if (!isActiveRescheduleStatus(r.status)) return false;
            } else if (statusFilter !== 'all' && r.status !== statusFilter) {
              return false;
            }
            if (!searchFilter) return true;
            return (
              String(r.booking_id || '').toLowerCase().includes(searchFilter) ||
              String(r.client_name || '').toLowerCase().includes(searchFilter) ||
              String(r.client_email || '').toLowerCase().includes(searchFilter) ||
              String(r.consultant_name || '').toLowerCase().includes(searchFilter) ||
              String(r.consultant_email || '').toLowerCase().includes(searchFilter) ||
              String(r.reason || '').toLowerCase().includes(searchFilter)
            );
          });

          return res.status(200).json({
            success: true,
            requests: filtered,
            counts,
          });
        } catch (err: any) {
          return res.status(500).json({
            success: false,
            error: err?.message || 'Unexpected error listing reschedule requests.',
            code: 'INTERNAL_ERROR',
          });
        }
      }

      if (!route.requestId || !isUuid(route.requestId)) {
        return res.status(400).json({
          success: false,
          error: 'Valid reschedule request ID is required.',
          code: 'INVALID_REQUEST_ID',
        });
      }

      const body = parseBody(req.body);
      const { data: requestRow, error: fetchErr } = await serviceClient
        .from('reschedule_requests')
        .select('*')
        .eq('id', route.requestId)
        .maybeSingle();

      if (fetchErr) {
        if (isMissingTableError(fetchErr)) {
          return res.status(503).json({
            success: false,
            error: 'Reschedule requests database migration has not been applied yet.',
            code: 'MIGRATION_REQUIRED',
          });
        }
        return res.status(500).json({
          success: false,
          error: fetchErr.message || 'Failed to inspect reschedule request.',
          code: 'FETCH_FAILED',
        });
      }

      if (!requestRow) {
        return res.status(404).json({
          success: false,
          error: 'Reschedule request not found.',
          code: 'RESCHEDULE_REQUEST_NOT_FOUND',
        });
      }

      // ── ADMIN: MARK AWAITING CONSULTANT CONFIRMATION ──────────────────────
      if (route.action === 'await-consultant') {
        if (!isActiveRescheduleStatus(requestRow.status)) {
          return res.status(409).json({
            success: false,
            error: `Cannot mark request as awaiting consultant confirmation because it is already "${requestRow.status}".`,
            code: 'INVALID_RESCHEDULE_STATE',
          });
        }

        const nowIso = now.toISOString();
        const consultantConfirmed = Boolean(body.consultantConfirmed);
        const adminNotes = sanitizeText(body.adminNotes, 1000) || requestRow.admin_notes || null;

        const { data: updatedReq, error: updErr } = await serviceClient
          .from('reschedule_requests')
          .update({
            status: 'awaiting_consultant_confirmation',
            consultant_confirmed: consultantConfirmed,
            admin_notes: adminNotes,
            reviewed_by_user_id: adminAuth.user.id,
            reviewed_by_email: adminAuth.user.email || null,
            updated_at: nowIso,
          })
          .eq('id', requestRow.id)
          .select('*')
          .single();

        if (updErr) {
          return res.status(500).json({
            success: false,
            error: updErr.message || 'Failed to update reschedule status.',
            code: 'UPDATE_FAILED',
          });
        }

        await updateBookingMetadataBestEffort(serviceClient, requestRow.booking_id, {
          reschedule_status: 'awaiting_consultant_confirmation',
          updated_at: nowIso,
        });

        return res.status(200).json({
          success: true,
          message: 'Request marked as awaiting consultant confirmation.',
          request: await enrichRescheduleRow(serviceClient, updatedReq),
        });
      }

      // ── ADMIN: APPROVE & SET FINAL CONFIRMED DATE/TIME ───────────────────
      if (route.action === 'approve') {
        if (requestRow.status === 'approved') {
          return res.status(409).json({
            success: false,
            error: 'This reschedule request has already been approved.',
            code: 'ALREADY_APPROVED',
          });
        }
        if (requestRow.status === 'rejected') {
          return res.status(409).json({
            success: false,
            error: 'This reschedule request was already rejected and cannot be approved.',
            code: 'ALREADY_REJECTED',
          });
        }

        const cleanFinalDate = sanitizeText(body.finalDate || body.date || requestRow.proposed_date, 20);
        const rawFinalTime = sanitizeText(body.finalTime || body.time || requestRow.proposed_time, 40);
        const adminNotes = sanitizeText(body.adminNotes, 1000);
        const consultantConfirmed = body.consultantConfirmed !== false;

        if (!isYmdDate(cleanFinalDate)) {
          return res.status(400).json({
            success: false,
            error: 'Valid confirmed date (YYYY-MM-DD) is required.',
            code: 'INVALID_DATE',
          });
        }
        const parsedTime = parseTimeString(rawFinalTime);
        if (!parsedTime) {
          return res.status(400).json({
            success: false,
            error: 'Valid confirmed time (e.g. 10:00 AM or 14:30) is required.',
            code: 'INVALID_TIME',
          });
        }
        const normalizedFinalTime = normalizeTimeSlot(rawFinalTime);

        if (isSlotInPast(cleanFinalDate, normalizedFinalTime, now, 0)) {
          return res.status(400).json({
            success: false,
            error: 'Final confirmed reschedule date and time cannot be in the past (IST).',
            code: 'PAST_SCHEDULE_REJECTED',
          });
        }

        const wfDeps = deps.buildWorkflowDeps(req, serviceClient);
        const wfResult = await scheduleBookingWorkflow(wfDeps, {
          bookingId: requestRow.booking_id,
          adminUserId: adminAuth.user.id,
          date: cleanFinalDate,
          time: normalizedFinalTime,
          adminNotes: adminNotes || `Reschedule request approved by admin (${requestRow.requested_by_role})`,
        });

        if (wfResult.statusCode >= 400 || !wfResult.body?.success) {
          return res.status(wfResult.statusCode).json(wfResult.body);
        }

        const nowIso = now.toISOString();
        const currentCount = Number(wfResult.body?.booking?.reschedule_count || 0);

        const { data: approvedReq, error: reqUpdErr } = await serviceClient
          .from('reschedule_requests')
          .update({
            status: 'approved',
            final_date: cleanFinalDate,
            final_time: normalizedFinalTime,
            consultant_confirmed: consultantConfirmed,
            admin_notes: adminNotes || requestRow.admin_notes || null,
            reviewed_by_user_id: adminAuth.user.id,
            reviewed_by_email: adminAuth.user.email || null,
            resolved_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', requestRow.id)
          .select('*')
          .single();

        if (reqUpdErr) {
          return res.status(500).json({
            success: false,
            error: reqUpdErr.message || 'Booking schedule was updated, but failed to update reschedule request state.',
            code: 'RESCHEDULE_STATUS_SYNC_FAILED',
          });
        }

        await updateBookingMetadataBestEffort(serviceClient, requestRow.booking_id, {
          reschedule_status: 'approved',
          reschedule_count: currentCount + 1,
          meeting_started_at: null,
          meeting_ended_at: null,
          updated_at: nowIso,
        });

        return res.status(200).json({
          success: true,
          message: 'Reschedule request approved, confirmed schedule updated, and 7-day session lifecycle reset.',
          request: await enrichRescheduleRow(serviceClient, approvedReq),
          booking: wfResult.body.booking,
          emailDelivery: wfResult.body.emailDelivery,
        });
      }

      // ── ADMIN: REJECT RESCHEDULE REQUEST ─────────────────────────────────
      if (route.action === 'reject') {
        if (requestRow.status === 'approved') {
          return res.status(409).json({
            success: false,
            error: 'Cannot reject a reschedule request that has already been approved.',
            code: 'ALREADY_APPROVED',
          });
        }
        if (requestRow.status === 'rejected') {
          return res.status(409).json({
            success: false,
            error: 'This reschedule request has already been rejected.',
            code: 'ALREADY_REJECTED',
          });
        }

        const rejectionReason = sanitizeText(body.rejectionReason || body.reason, 1000);
        if (!rejectionReason) {
          return res.status(400).json({
            success: false,
            error: 'Please provide a rejection reason for audit and requester notification.',
            code: 'MISSING_REJECTION_REASON',
          });
        }

        const adminNotes = sanitizeText(body.adminNotes, 1000) || requestRow.admin_notes || null;
        const nowIso = now.toISOString();

        const { data: rejectedReq, error: rejErr } = await serviceClient
          .from('reschedule_requests')
          .update({
            status: 'rejected',
            rejection_reason: rejectionReason,
            admin_notes: adminNotes,
            reviewed_by_user_id: adminAuth.user.id,
            reviewed_by_email: adminAuth.user.email || null,
            resolved_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', requestRow.id)
          .select('*')
          .single();

        if (rejErr) {
          return res.status(500).json({
            success: false,
            error: rejErr.message || 'Failed to reject reschedule request.',
            code: 'REJECT_FAILED',
          });
        }

        await updateBookingMetadataBestEffort(serviceClient, requestRow.booking_id, {
          reschedule_status: 'rejected',
          updated_at: nowIso,
        });

        const enrichedReq = await enrichRescheduleRow(serviceClient, rejectedReq);
        let emailSent = false;
        let emailError: string | undefined;

        const targetEmail =
          requestRow.requested_by_email ||
          (requestRow.requested_by_role === 'consultant' ? enrichedReq.consultant_email : enrichedReq.client_email);

        if (deps.isEmailReady() && targetEmail && String(targetEmail).includes('@')) {
          try {
            const payload: EmailAdminRescheduleNotificationData = {
              rescheduleRequestId: requestRow.id,
              bookingId: requestRow.booking_id,
              recipientName:
                requestRow.requested_by_name ||
                (requestRow.requested_by_role === 'consultant' ? enrichedReq.consultant_name : enrichedReq.client_name),
              recipientEmail: targetEmail,
              recipientRole: requestRow.requested_by_role === 'consultant' ? 'consultant' : 'client',
              requestedByRole: requestRow.requested_by_role === 'consultant' ? 'consultant' : 'client',
              requestedByName: requestRow.requested_by_name || 'Participant',
              clientName: enrichedReq.client_name,
              clientEmail: enrichedReq.client_email,
              consultantName: enrichedReq.consultant_name,
              consultantEmail: enrichedReq.consultant_email,
              originalDate: enrichedReq.current_date || requestRow.original_date,
              originalTime: enrichedReq.current_time || requestRow.original_time,
              proposedDate: requestRow.proposed_date,
              proposedTime: requestRow.proposed_time,
              reason: requestRow.reason,
              rejectionReason,
              adminNotes,
              dashboardUrl:
                requestRow.requested_by_role === 'consultant'
                  ? `${siteUrl}/consultant/dashboard`
                  : `${siteUrl}/my-bookings`,
            };

            const mailRes = await deps.sendNotificationEmail({
              to: targetEmail,
              subject: `Reschedule Request Update – Consultation #${String(requestRow.booking_id).slice(0, 8)} | Foundarly`,
              html: generateRescheduleRejectedEmailHTML(payload),
              text: generateRescheduleRejectedEmailText(payload),
            });
            emailSent = Boolean(mailRes.success);
            if (!mailRes.success) emailError = mailRes.error;
          } catch (e: any) {
            emailError = e?.message;
          }
        }

        return res.status(200).json({
          success: true,
          message: 'Reschedule request rejected. Original confirmed schedule remains unchanged.',
          request: enrichedReq,
          emailDelivery: { sent: emailSent, error: emailError },
        });
      }

      return res.status(404).json({
        success: false,
        error: 'Unknown admin reschedule action.',
        code: 'UNKNOWN_ROUTE',
      });
    }

    // =========================================================================
    // PARTICIPANT ROUTES (/api/reschedules)
    // =========================================================================
    if (route.scope === 'participant') {
      const auth = await deps.authenticateUser(req, serviceClient);
      if (!auth.ok) {
        return res.status(auth.status).json({
          success: false,
          error: auth.error,
          code: auth.code,
        });
      }

      const user = auth.user;
      const userEmail = (user.email || '').toLowerCase().trim();

      // Identify consultant record if caller is a consultant
      let callerConsultant: any = null;
      try {
        let cq = serviceClient.from('consultants').select('id, name, email, user_id').eq('is_active', true);
        if (userEmail) {
          cq = cq.or(`user_id.eq.${user.id},email.ilike.${userEmail}`);
        } else {
          cq = cq.eq('user_id', user.id);
        }
        const { data: consultants } = await cq.limit(1);
        callerConsultant = consultants?.[0] || null;
      } catch {
        callerConsultant = null;
      }

      // ── LIST PARTICIPANT RESCHEDULE REQUESTS ──────────────────────────────
      if (route.action === 'list') {
        try {
          // Find caller's bookings (either as client or as assigned consultant)
          const ownedBookingIds = new Set<string>();

          const clientFilter = userEmail
            ? `user_id.eq.${user.id},email.ilike.${userEmail}`
            : `user_id.eq.${user.id}`;
          const { data: clientBookings } = await serviceClient
            .from('bookings')
            .select('id')
            .or(clientFilter);
          for (const b of clientBookings || []) {
            if (b?.id) ownedBookingIds.add(b.id);
          }

          if (callerConsultant?.id) {
            const { data: consBookings } = await serviceClient
              .from('bookings')
              .select('id')
              .eq('consultant_id', callerConsultant.id);
            for (const b of consBookings || []) {
              if (b?.id) ownedBookingIds.add(b.id);
            }
          }

          const { data: allRows, error: reqErr } = await serviceClient
            .from('reschedule_requests')
            .select('*')
            .order('created_at', { ascending: false });

          if (reqErr) {
            if (isMissingTableError(reqErr)) {
              return res.status(200).json({
                success: true,
                migrationRequired: true,
                requests: [],
              });
            }
            return res.status(500).json({
              success: false,
              error: reqErr.message || 'Failed to fetch reschedule requests.',
              code: 'FETCH_FAILED',
            });
          }

          const matching = (allRows || []).filter(
            (r: any) =>
              r?.requested_by_user_id === user.id ||
              (r?.booking_id && ownedBookingIds.has(r.booking_id))
          );

          return res.status(200).json({
            success: true,
            requests: matching,
          });
        } catch (err: any) {
          return res.status(500).json({
            success: false,
            error: err?.message || 'Unexpected error fetching reschedule requests.',
            code: 'INTERNAL_ERROR',
          });
        }
      }

      // ── SUBMIT PARTICIPANT RESCHEDULE REQUEST ─────────────────────────────
      if (route.action === 'create') {
        const body = parseBody(req.body);
        const bookingId = sanitizeText(body.bookingId, 80);
        const rawDate = sanitizeText(body.proposedDate || body.newDate, 20);
        const rawTime = sanitizeText(body.proposedTime || body.newTime, 40);
        const reason = sanitizeText(body.reason, 1000);

        if (!isUuid(bookingId)) {
          return res.status(400).json({
            success: false,
            error: 'A valid booking ID is required.',
            code: 'INVALID_BOOKING_ID',
          });
        }
        if (!isYmdDate(rawDate)) {
          return res.status(400).json({
            success: false,
            error: 'Please select a valid preferred date (YYYY-MM-DD).',
            code: 'INVALID_DATE',
          });
        }
        const parsedTime = parseTimeString(rawTime);
        if (!parsedTime) {
          return res.status(400).json({
            success: false,
            error: 'Please select a valid preferred time slot.',
            code: 'INVALID_TIME',
          });
        }
        const normalizedProposedTime = normalizeTimeSlot(rawTime);

        if (!reason || reason.length < 3) {
          return res.status(400).json({
            success: false,
            error: 'Please provide a brief reason for your reschedule request.',
            code: 'MISSING_REASON',
          });
        }

        if (isSlotInPast(rawDate, normalizedProposedTime, now, 0)) {
          return res.status(400).json({
            success: false,
            error: 'Proposed reschedule date and time must be in the future (IST).',
            code: 'PAST_DATE',
          });
        }

        // Load booking + consultant + payment status
        const { data: bookingRow, error: bErr } = await serviceClient
          .from('bookings')
          .select('*, consultants(id, name, title, email, user_id)')
          .eq('id', bookingId)
          .maybeSingle();

        if (bErr || !bookingRow) {
          return res.status(404).json({
            success: false,
            error: 'Booking record not found.',
            code: 'BOOKING_NOT_FOUND',
          });
        }

        const [upiPayment, consultant] = await Promise.all([
          getLatestUpiPayment(serviceClient, bookingId),
          resolveConsultantForBooking(serviceClient, bookingRow),
        ]);

        const enrichedBooking = {
          ...bookingRow,
          consultants: consultant || bookingRow.consultants || null,
          upi_payment: upiPayment,
        };

        const bookingClientEmail = (bookingRow.email || '').toLowerCase().trim();
        const isClientOwner = Boolean(
          (bookingRow.user_id && bookingRow.user_id === user.id) ||
          (bookingClientEmail && userEmail && bookingClientEmail === userEmail)
        );
        const consultantEmail = (consultant?.email || '').toLowerCase().trim();
        const isAssignedConsultant = Boolean(
          (callerConsultant?.id && callerConsultant.id === bookingRow.consultant_id) ||
          (consultant?.user_id && consultant.user_id === user.id) ||
          (consultantEmail && userEmail && consultantEmail === userEmail)
        );
        const isCallerAdmin =
          isAllowedAdminEmail(userEmail) ||
          isDeveloperAdmin(user as any, auth.profile) ||
          auth.profile?.role === 'admin' ||
          auth.profile?.role === 'super_admin' ||
          auth.profile?.role === 'developer_admin';

        if (!isClientOwner && !isAssignedConsultant && !isCallerAdmin) {
          return res.status(403).json({
            success: false,
            error: 'You are not authorized to request a reschedule for this booking.',
            code: 'UNAUTHORIZED_PARTICIPANT',
          });
        }

        // Check duplicate active request in reschedule_requests first
        const { data: existingActive, error: activeCheckErr } = await serviceClient
          .from('reschedule_requests')
          .select('id, status')
          .eq('booking_id', bookingId)
          .in('status', ['pending_review', 'awaiting_consultant_confirmation'])
          .limit(1);

        if (activeCheckErr) {
          if (isMissingTableError(activeCheckErr)) {
            return res.status(503).json({
              success: false,
              error: 'Reschedule requests database migration has not been applied yet.',
              code: 'MIGRATION_REQUIRED',
            });
          }
          return res.status(500).json({
            success: false,
            error: activeCheckErr.message || 'Failed to check existing reschedule requests.',
            code: 'CHECK_FAILED',
          });
        }

        const hasActiveReq = Array.isArray(existingActive) && existingActive.length > 0;
        if (hasActiveReq) {
          return res.status(409).json({
            success: false,
            error: 'A reschedule request for this booking is already pending admin review.',
            code: 'DUPLICATE_RESCHEDULE_REQUEST',
          });
        }

        const eligibility = canParticipantRequestReschedule(enrichedBooking, now, false);
        if (!eligibility.eligible) {
          return res.status(409).json({
            success: false,
            error: eligibility.reason || 'This booking is not eligible for a reschedule request.',
            code: 'RESCHEDULE_NOT_ELIGIBLE',
          });
        }

        const requestedByRole: 'client' | 'consultant' =
          isAssignedConsultant && !isClientOwner ? 'consultant' : 'client';
        const requestedByName =
          auth.profile?.full_name ||
          user.user_metadata?.full_name ||
          (requestedByRole === 'consultant' ? consultant?.name : bookingRow.name) ||
          userEmail ||
          'Participant';
        const clientPhone = bookingRow.phone || upiPayment?.customer_phone || auth.profile?.phone || null;

        const insertPayload = {
          booking_id: bookingId,
          requested_by_user_id: user.id,
          requested_by_role: requestedByRole,
          requested_by_name: requestedByName,
          requested_by_email: userEmail || (requestedByRole === 'consultant' ? consultant?.email : bookingRow.email) || '',
          client_name: bookingRow.name || 'Client',
          client_email: bookingRow.email || '',
          client_phone: clientPhone,
          consultant_id: bookingRow.consultant_id || consultant?.id || null,
          consultant_name: consultant?.name || 'Consultant',
          consultant_email: consultant?.email || null,
          original_date: bookingRow.date,
          original_time: bookingRow.time,
          proposed_date: rawDate,
          proposed_time: normalizedProposedTime,
          reason,
          status: 'pending_review',
        };

        const { data: createdReq, error: insertErr } = await serviceClient
          .from('reschedule_requests')
          .insert(insertPayload)
          .select('*')
          .single();

        if (insertErr) {
          if (insertErr.code === '23505') {
            return res.status(409).json({
              success: false,
              error: 'A reschedule request for this booking is already pending admin review.',
              code: 'DUPLICATE_RESCHEDULE_REQUEST',
            });
          }
          return res.status(500).json({
            success: false,
            error: insertErr.message || 'Failed to submit reschedule request.',
            code: 'INSERT_FAILED',
          });
        }

        const nowIso = now.toISOString();
        // Sync display metadata on bookings WITHOUT touching bookings.date, bookings.time, or bookings.status
        await updateBookingMetadataBestEffort(serviceClient, bookingId, {
          reschedule_status: 'requested',
          reschedule_requested_by: user.id,
          reschedule_requested_at: nowIso,
          reschedule_reason: reason,
          original_date: bookingRow.original_date || bookingRow.date,
          original_time: bookingRow.original_time || bookingRow.time,
          updated_at: nowIso,
        });

        // Best-effort email notification to requester & admins (never exposes meeting URLs)
        if (deps.isEmailReady()) {
          const baseNotify: Omit<EmailAdminRescheduleNotificationData, 'recipientName' | 'recipientEmail' | 'recipientRole'> = {
            rescheduleRequestId: createdReq.id,
            bookingId,
            requestedByRole,
            requestedByName,
            clientName: bookingRow.name || 'Client',
            clientEmail: bookingRow.email || '',
            consultantName: consultant?.name || 'Consultant',
            consultantEmail: consultant?.email || null,
            originalDate: bookingRow.date,
            originalTime: bookingRow.time,
            proposedDate: rawDate,
            proposedTime: normalizedProposedTime,
            reason,
          };

          const emailTasks: Promise<any>[] = [];
          const requesterEmail = insertPayload.requested_by_email;
          if (requesterEmail && requesterEmail.includes('@')) {
            const requesterPayload: EmailAdminRescheduleNotificationData = {
              ...baseNotify,
              recipientName: requestedByName,
              recipientEmail: requesterEmail,
              recipientRole: requestedByRole,
              dashboardUrl:
                requestedByRole === 'consultant'
                  ? `${siteUrl}/consultant/dashboard`
                  : `${siteUrl}/my-bookings`,
            };
            emailTasks.push(
              deps.sendNotificationEmail({
                to: requesterEmail,
                subject: `Reschedule Request Received (Pending Admin Review) – #${bookingId.slice(0, 8)} | Foundarly`,
                html: generateRescheduleSubmittedEmailHTML(requesterPayload),
                text: generateRescheduleSubmittedEmailText(requesterPayload),
              }).catch(() => null)
            );
          }

          const adminRecipients = getAdminAllowlist().slice(0, 3);
          for (const adminEmail of adminRecipients) {
            if (!adminEmail || !adminEmail.includes('@')) continue;
            const adminPayload: EmailAdminRescheduleNotificationData = {
              ...baseNotify,
              recipientName: 'Foundarly Admin',
              recipientEmail: adminEmail,
              recipientRole: 'admin',
              dashboardUrl: `${siteUrl}/admin/reschedules`,
            };
            emailTasks.push(
              deps.sendNotificationEmail({
                to: adminEmail,
                subject: `Action Needed: Reschedule Request (${requestedByRole}) #${bookingId.slice(0, 8)} | Foundarly`,
                html: generateRescheduleSubmittedEmailHTML(adminPayload),
                text: generateRescheduleSubmittedEmailText(adminPayload),
              }).catch(() => null)
            );
          }

          await Promise.race([
            Promise.allSettled(emailTasks),
            new Promise((resolve) => setTimeout(resolve, 4000)),
          ]);
        }

        return res.status(201).json({
          success: true,
          message:
            'Reschedule request submitted for admin review. Your existing schedule remains confirmed until an administrator coordinates and approves the new time.',
          request: await enrichRescheduleRow(serviceClient, createdReq),
        });
      }
    }

    return res.status(404).json({
      success: false,
      error: `Reschedule endpoint '${req.method || 'GET'} ${req.originalUrl || req.url || ''}' not found.`,
      code: 'ENDPOINT_NOT_FOUND',
    });
  };
}

export const reschedulesHandler = createReschedulesHandler();
export default reschedulesHandler;
