import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { isAllowedAdminEmail, isDeveloperAdmin } from '../../lib/authorization.js';
import { getCanonicalBookingStatus } from '../../utils/bookingLifecycle.js';
import {
  fetchActiveRescheduleBookingIds,
  syncEligibleCompletedBookings,
} from '../bookingCompletion.js';
import { normalizeTimeSlot } from '../../utils/timeSlots.js';
import { sendEmail, getSmtpConfig } from '../mailer.js';
import {
  approveBookingWorkflow,
  rejectBookingWorkflow,
  scheduleBookingWorkflow,
  resendScheduleEmailWorkflow,
  type BookingWorkflowDeps,
} from '../bookingWorkflow.js';

dotenv.config();

export interface AdminRequestLike {
  method?: string;
  url?: string;
  originalUrl?: string;
  query?: Record<string, string | string[] | undefined>;
  params?: Record<string, string | undefined>;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
}

export interface AdminResponseLike {
  status: (code: number) => AdminResponseLike;
  json: (data: unknown) => AdminResponseLike;
  end: () => void;
  setHeader: (name: string, value: string) => void;
}

export type AdminBookingAction =
  | 'list'
  | 'approve'
  | 'reject'
  | 'schedule'
  | 'resend-schedule-email';

export interface AdminBookingsHandlerDeps {
  getServiceClient: () => any | null;
  authenticateAdmin: (
    req: AdminRequestLike,
    client: any
  ) => Promise<
    | { ok: true; user: { id: string; email?: string | null }; profile: any }
    | { ok: false; status: number; error: string; code: string }
  >;
  buildWorkflowDeps: (req: AdminRequestLike, client: any) => BookingWorkflowDeps;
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

function getQueryParam(
  query: Record<string, string | string[] | undefined> | undefined,
  key: string
): string | undefined {
  if (!query) return undefined;
  const val = query[key];
  if (Array.isArray(val)) return val[0];
  return typeof val === 'string' ? val : undefined;
}

/**
 * Resolves the admin booking action & booking ID across:
 * 1) Express params + path
 * 2) Vercel rewrite query parameters (?id=...&action=...)
 * 3) Raw URL path (/api/admin/bookings or /api/admin/bookings/:id/:action)
 */
export function resolveAdminBookingRoute(req: AdminRequestLike): {
  action: AdminBookingAction | 'unknown';
  bookingId?: string;
} {
  const queryAction = getQueryParam(req.query, 'action')?.trim().toLowerCase();
  const queryId = getQueryParam(req.query, 'id')?.trim();
  const paramId = req.params?.id?.trim();

  const rawUrl = (req.originalUrl || req.url || '').split('?')[0].replace(/\/+$/, '');
  const pathMatch = rawUrl.match(/\/api\/admin\/bookings(?:\/([^/]+)(?:\/([^/]+))?)?$/i);
  const pathSegment1 = pathMatch?.[1] ? decodeURIComponent(pathMatch[1]) : undefined;
  const pathSegment2 = pathMatch?.[2] ? decodeURIComponent(pathMatch[2]).toLowerCase() : undefined;

  const actionCandidate = queryAction || pathSegment2 || (!queryId && !paramId && !pathSegment1 ? 'list' : undefined);
  const bookingId = paramId || queryId || pathSegment1;

  if (!actionCandidate || actionCandidate === 'list') {
    if (pathSegment1 && !pathSegment2 && !queryAction) {
      return { action: 'unknown', bookingId };
    }
    return { action: 'list' };
  }

  if (
    actionCandidate === 'approve' ||
    actionCandidate === 'reject' ||
    actionCandidate === 'schedule' ||
    actionCandidate === 'resend-schedule-email'
  ) {
    return { action: actionCandidate, bookingId };
  }

  return { action: 'unknown', bookingId };
}

export function getStrictServiceRoleClient(): any | null {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY;

  if (
    !supabaseUrl ||
    !serviceRoleKey ||
    serviceRoleKey.trim().length < 20 ||
    serviceRoleKey.includes('publishable')
  ) {
    return null;
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function defaultAuthenticateAdmin(
  req: AdminRequestLike,
  supabaseAdminClient: any
): Promise<
  | { ok: true; user: { id: string; email?: string | null }; profile: any }
  | { ok: false; status: number; error: string; code: string }
> {
  const authHeader = getHeader(req.headers, 'authorization') || getHeader(req.headers, 'Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized: Missing or invalid Authorization header.',
      code: 'UNAUTHENTICATED',
    };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized: Authentication token is missing.',
      code: 'UNAUTHENTICATED',
    };
  }

  const { data: userResult, error: userError } = await supabaseAdminClient.auth.getUser(token);
  const user = userResult?.user;
  if (userError || !user) {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized: Invalid or expired authentication session.',
      code: 'INVALID_TOKEN',
    };
  }

  const userEmail = (user.email || '').toLowerCase().trim();
  const { data: profile } = await supabaseAdminClient
    .from('profiles')
    .select('role, full_name')
    .eq('id', user.id)
    .maybeSingle();

  const isAllowlisted = isAllowedAdminEmail(userEmail);
  const isDevAdmin = isDeveloperAdmin(user as any, profile as any);
  const isProfileAdmin =
    profile?.role === 'super_admin' ||
    profile?.role === 'developer_admin' ||
    profile?.role === 'admin';

  if (!isAllowlisted && !isDevAdmin && !isProfileAdmin) {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: Administrator authorization is required.',
      code: 'FORBIDDEN',
    };
  }

  if (!profile && (isAllowlisted || isDevAdmin)) {
    const autoRole = isDevAdmin ? 'developer_admin' : 'super_admin';
    const autoProfile = {
      id: user.id,
      role: autoRole,
      full_name: user.user_metadata?.full_name || (isDevAdmin ? 'Developer Admin' : 'Super Admin'),
    };
    try {
      const upsertRes = supabaseAdminClient.from('profiles').upsert(autoProfile);
      if (upsertRes && typeof upsertRes.then === 'function') {
        upsertRes.then(undefined, () => null);
      }
    } catch {
      // Non-fatal profile sync
    }
    return { ok: true, user, profile: autoProfile };
  }

  return { ok: true, user, profile: profile || { role: isDevAdmin ? 'developer_admin' : 'super_admin' } };
}

export function resolveSiteUrl(req: AdminRequestLike): string {
  const configured = (process.env.APP_URL || process.env.SITE_URL || process.env.VITE_SITE_URL || '').trim();
  if (configured && configured.startsWith('http')) {
    return configured.replace(/\/+$/, '');
  }
  const host = getHeader(req.headers, 'x-forwarded-host') || getHeader(req.headers, 'host');
  const proto = getHeader(req.headers, 'x-forwarded-proto') || 'https';
  if (host) {
    return `${proto}://${host}`.replace(/\/+$/, '');
  }
  return 'https://www.foundarlybusinessworld.in';
}

const OPTIONAL_BOOKING_WORKFLOW_COLUMNS = new Set([
  'approved_at',
  'approved_by',
  'scheduled_at',
  'scheduled_by',
  'schedule_version',
  'consultant_notified_at',
  'consultant_notified_version',
  'consultant_email_status',
  'consultant_email_message_id',
  'consultant_email_error',
  'client_notified_at',
  'client_notified_version',
  'client_email_status',
  'client_email_message_id',
  'client_email_error',
  'admin_schedule_notes',
  'rejection_reason',
  'meeting_started_at',
  'meeting_ended_at',
  'original_date',
  'original_time',
  'reschedule_status',
  'reschedule_requested_by',
  'reschedule_reason',
  'reschedule_requested_at',
  'reschedule_count',
]);

function extractMissingBookingColumn(error: any): string | null {
  const raw = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`;
  const patterns = [
    /could not find the ['"]([a-z0-9_]+)['"] column/i,
    /column ['"]([a-z0-9_]+)['"] of relation ['"]bookings['"] does not exist/i,
    /column bookings\.([a-z0-9_]+) does not exist/i,
    /column ['"]([a-z0-9_]+)['"] does not exist/i,
  ];
  for (const pat of patterns) {
    const m = raw.match(pat);
    if (m?.[1]) return m[1];
  }
  return null;
}

export async function getLatestUpiPayment(supabaseAdminClient: any, bookingId: string): Promise<any | null> {
  try {
    let q = supabaseAdminClient
      .from('upi_payments')
      .select(
        'id, booking_id, status, transaction_id, customer_name, customer_phone, customer_email, payment_amount, payment_method, verified_by, verified_at, admin_notes, created_at'
      )
      .eq('booking_id', bookingId);
    if (typeof q?.order === 'function') {
      q = q.order('created_at', { ascending: false });
    }
    if (typeof q?.limit === 'function') {
      q = q.limit(1);
    }
    const { data, error } = await q.maybeSingle();
    if (error) return null;
    return data || null;
  } catch {
    return null;
  }
}

async function getLatestUpiPaymentsMap(supabaseAdminClient: any): Promise<Map<string, any>> {
  const map = new Map<string, any>();
  try {
    let q = supabaseAdminClient.from('upi_payments').select('*');
    if (typeof q?.order !== 'function') {
      return map;
    }
    q = q.order('created_at', { ascending: false });
    const { data, error } = await q;
    if (!error && Array.isArray(data)) {
      for (const p of data) {
        if (p?.booking_id && !map.has(p.booking_id)) {
          map.set(p.booking_id, p);
        }
      }
    }
  } catch {
    // Non-fatal
  }
  return map;
}

export async function resolveConsultantForBooking(
  supabaseAdminClient: any,
  bookingRow: any
): Promise<any | null> {
  if (!bookingRow) return null;
  let consultant = Array.isArray(bookingRow.consultants)
    ? bookingRow.consultants[0]
    : bookingRow.consultants;

  if ((!consultant || !consultant.email) && bookingRow.consultant_id) {
    try {
      const { data: fetched } = await supabaseAdminClient
        .from('consultants')
        .select('id, name, title, email, user_id')
        .eq('id', bookingRow.consultant_id)
        .maybeSingle();
      if (fetched) {
        consultant = { ...(consultant || {}), ...fetched };
      }
    } catch {
      // Non-fatal fallback
    }
  }

  if (consultant && !consultant.email && consultant.user_id && supabaseAdminClient.auth?.admin?.getUserById) {
    try {
      const { data: authRes } = await supabaseAdminClient.auth.admin.getUserById(consultant.user_id);
      if (authRes?.user?.email) {
        consultant = { ...consultant, email: authRes.user.email };
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return consultant || null;
}

export function defaultBuildWorkflowDeps(req: AdminRequestLike, supabaseAdminClient: any): BookingWorkflowDeps {
  const smtpConfig = getSmtpConfig();
  const siteUrl = resolveSiteUrl(req);

  return {
    siteUrl,
    isEmailConfigured: () => Boolean(smtpConfig.pass),
    getBookingById: async (id: string) => {
      let bookingRow: any = null;
      const { data, error } = await supabaseAdminClient
        .from('bookings')
        .select('*, consultants(id, name, title, email, user_id)')
        .eq('id', id)
        .maybeSingle();

      if (error) {
        const { data: flat } = await supabaseAdminClient
          .from('bookings')
          .select('*')
          .eq('id', id)
          .maybeSingle();
        bookingRow = flat || null;
      } else {
        bookingRow = data || null;
      }

      if (!bookingRow) return null;
      const [upiPayment, resolvedConsultant] = await Promise.all([
        getLatestUpiPayment(supabaseAdminClient, id),
        resolveConsultantForBooking(supabaseAdminClient, bookingRow),
      ]);
      return {
        ...bookingRow,
        consultants: resolvedConsultant || bookingRow.consultants || null,
        upi_payment: upiPayment,
      };
    },
    updateBooking: async (id: string, fields: Record<string, any>) => {
      const payload: Record<string, any> = { ...fields };
      let selectExpr = '*, consultants(id, name, title, email, user_id)';
      const maxAttempts = Object.keys(fields).length + 6;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const { data, error } = await supabaseAdminClient
          .from('bookings')
          .update(payload)
          .eq('id', id)
          .select(selectExpr)
          .maybeSingle();

        if (!error) {
          if (!data) {
            throw new Error(`Booking update failed: booking ${id} was not found or no rows were modified.`);
          }
          const [upiPayment, resolvedConsultant] = await Promise.all([
            getLatestUpiPayment(supabaseAdminClient, id),
            resolveConsultantForBooking(supabaseAdminClient, data),
          ]);
          return {
            ...data,
            consultants: resolvedConsultant || data.consultants || null,
            upi_payment: upiPayment ?? data.upi_payment ?? null,
          };
        }

        const msg = (error.message || '').toLowerCase();
        const code = (error as any).code || '';

        if (selectExpr !== '*' && (msg.includes('relationship') || msg.includes('consultants'))) {
          selectExpr = '*';
          continue;
        }

        if (code === '23505' || msg.includes('idx_bookings_no_double_booking')) {
          const conflictErr: any = new Error(
            'Consultant already has another scheduled consultation at this date and time.'
          );
          conflictErr.code = 'CONSULTANT_SLOT_CONFLICT';
          throw conflictErr;
        }

        if (code === '23514' || msg.includes('bookings_status_check')) {
          if (payload.status === 'scheduled' || payload.status === 'approved_awaiting_schedule') {
            payload.status = 'confirmed';
            continue;
          }
        }

        if (code === 'PGRST204' || code === '42703' || msg.includes('column') || msg.includes('schema cache')) {
          const missingCol = extractMissingBookingColumn(error);
          if (missingCol && missingCol in payload && OPTIONAL_BOOKING_WORKFLOW_COLUMNS.has(missingCol)) {
            console.warn(`[Admin Workflow] Stripping missing optional bookings column "${missingCol}" during update.`);
            delete payload[missingCol];
            continue;
          }

          let strippedAny = false;
          for (const optCol of OPTIONAL_BOOKING_WORKFLOW_COLUMNS) {
            if (optCol in payload) {
              delete payload[optCol];
              strippedAny = true;
            }
          }
          if (strippedAny) {
            console.warn('[Admin Workflow] Stripped optional workflow columns missing from database schema.');
            continue;
          }
        }

        throw error;
      }

      throw new Error('Booking update exceeded retry budget without completing.');
    },
    markUpiPaymentsStatus: async (bookingId, status, adminId, notes) => {
      const nowIso = new Date().toISOString();
      const { error } = await supabaseAdminClient
        .from('upi_payments')
        .update({
          status,
          verified_by: adminId || null,
          verified_at: nowIso,
          admin_notes: notes,
          updated_at: nowIso,
        })
        .eq('booking_id', bookingId);
      if (error) {
        console.warn('[Admin Workflow] Non-fatal UPI sync warning:', error.message);
      }
    },
    getLatestUpiPaymentPhone: async (bookingId: string) => {
      try {
        const { data } = await supabaseAdminClient
          .from('upi_payments')
          .select('customer_phone')
          .eq('booking_id', bookingId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        return data?.customer_phone || null;
      } catch {
        return null;
      }
    },
    findConflictingBooking: async (consultantId, date, normalizedTime, excludeBookingId) => {
      const { data: sameDay } = await supabaseAdminClient
        .from('bookings')
        .select('id, time, status, payment_status')
        .eq('consultant_id', consultantId)
        .eq('date', date)
        .neq('id', excludeBookingId);

      return (
        (sameDay || []).find((b: any) => {
          const st = (b.status || '').toLowerCase().trim();
          const pst = (b.payment_status || '').toLowerCase().trim();
          if (st !== 'scheduled' && st !== 'confirmed' && st !== 'completed') return false;
          if (pst === 'rejected' || pst === 'failed' || pst === 'refunded') return false;
          const bTime = (b.time || '').trim();
          if (!bTime || bTime.toLowerCase() === 'flexible') return false;
          return normalizeTimeSlot(bTime) === normalizedTime;
        }) || null
      );
    },
    sendEmail: async (msg) => {
      const mailRes = await sendEmail({
        from: smtpConfig.defaultFrom,
        to: msg.to,
        replyTo: msg.replyTo || smtpConfig.replyTo,
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
      });
      return {
        success: mailRes.success,
        messageId: mailRes.messageId,
        error: mailRes.error,
      };
    },
  };
}

export function createAdminBookingsHandler(customDeps?: Partial<AdminBookingsHandlerDeps>) {
  const getServiceClient = customDeps?.getServiceClient || getStrictServiceRoleClient;
  const authenticateAdmin = customDeps?.authenticateAdmin || defaultAuthenticateAdmin;
  const buildWorkflowDeps = customDeps?.buildWorkflowDeps || defaultBuildWorkflowDeps;

  return async function adminBookingsHandler(req: AdminRequestLike, res: AdminResponseLike) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      return res.status(200).end();
    }

    const { action, bookingId } = resolveAdminBookingRoute(req);
    if (action === 'unknown') {
      return res.status(404).json({
        success: false,
        error: 'Unknown admin bookings endpoint action.',
        code: 'UNKNOWN_ADMIN_BOOKING_ACTION',
      });
    }

    if (action === 'list' && req.method !== 'GET') {
      return res.status(405).json({ success: false, error: 'Method not allowed. Use GET.' });
    }
    if (action !== 'list' && req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Method not allowed. Use POST.' });
    }

    const supabaseAdminClient = getServiceClient();
    if (!supabaseAdminClient) {
      return res.status(503).json({
        success: false,
        error: 'Admin booking service is not configured: SUPABASE_SERVICE_ROLE_KEY is missing on the server.',
        code: 'MISSING_SERVER_CREDENTIALS',
      });
    }

    const auth = await authenticateAdmin(req, supabaseAdminClient);
    if (auth.ok === false) {
      return res.status(auth.status).json({
        success: false,
        error: auth.error,
        code: auth.code,
      });
    }

    const adminUser = auth.user;

    try {
      if (action === 'list') {
        const statusFilter = (getQueryParam(req.query, 'status') || '').toLowerCase().trim();
        let bookingsList: any[] | null = null;

        const { data: joinedBookings, error: bErr } = await supabaseAdminClient
          .from('bookings')
          .select('*, consultants(name, title, email)')
          .order('created_at', { ascending: false });

        if (bErr) {
          console.warn('[Admin API] Joined bookings query error, trying flat select:', bErr.message);
          const { data: flatBookings, error: flatErr } = await supabaseAdminClient
            .from('bookings')
            .select('*')
            .order('created_at', { ascending: false });
          if (flatErr) {
            return res.status(500).json({ success: false, error: flatErr.message, bookings: [] });
          }
          bookingsList = flatBookings || [];
        } else {
          bookingsList = joinedBookings || [];
        }

        const upiPaymentsMap = await getLatestUpiPaymentsMap(supabaseAdminClient);

        const missingConsultantIds = Array.from(
          new Set(
            (bookingsList || [])
              .filter((b: any) => b?.consultant_id && !b?.consultants)
              .map((b: any) => String(b.consultant_id))
          )
        );
        const consultantsMap = new Map<string, any>();
        if (missingConsultantIds.length > 0) {
          try {
            const { data: cRows } = await supabaseAdminClient
              .from('consultants')
              .select('id, name, title, email, user_id')
              .in('id', missingConsultantIds);
            if (Array.isArray(cRows)) {
              for (const c of cRows) {
                if (c?.id) consultantsMap.set(String(c.id), c);
              }
            }
          } catch {
            // Non-fatal fallback
          }
        }

        const rawFormatted = (bookingsList || []).map((b: any) => ({
          ...b,
          status: (b.status || 'pending').toLowerCase().trim(),
          payment_status: (b.payment_status || 'pending').toLowerCase().trim(),
          consultants:
            (Array.isArray(b.consultants) ? b.consultants[0] : b.consultants) ||
            consultantsMap.get(String(b.consultant_id)) ||
            null,
          upi_payment: b.upi_payment ?? upiPaymentsMap.get(b.id) ?? null,
        }));

        const activeRescheduleBookingIds = await fetchActiveRescheduleBookingIds(supabaseAdminClient);
        const enrichedRaw = rawFormatted.map((b: any) => ({
          ...b,
          has_active_reschedule: activeRescheduleBookingIds.has(String(b.id)),
        }));
        const { bookings: syncedBookings } = await syncEligibleCompletedBookings(
          supabaseAdminClient,
          enrichedRaw,
          new Date(),
          { activeRescheduleBookingIds }
        );
        let formatted = syncedBookings;

        if (statusFilter && statusFilter !== 'all') {
          formatted = formatted.filter((b: any) => {
            const canonical = getCanonicalBookingStatus(b);
            if (statusFilter === 'pending' || statusFilter === 'pending_approval') {
              return canonical === 'pending_approval';
            }
            if (statusFilter === 'approved_awaiting_schedule') {
              return canonical === 'approved_awaiting_schedule';
            }
            if (statusFilter === 'scheduled' || statusFilter === 'meeting_scheduled') {
              return canonical === 'meeting_scheduled';
            }
            if (statusFilter === 'confirmed') {
              return (
                canonical === 'approved_awaiting_schedule' ||
                canonical === 'meeting_scheduled' ||
                canonical === 'completed'
              );
            }
            if (statusFilter === 'completed') {
              return canonical === 'completed';
            }
            if (statusFilter === 'rejected') {
              return canonical === 'rejected';
            }
            if (statusFilter === 'cancelled') {
              return canonical === 'cancelled';
            }
            return true;
          });
        }

        return res.status(200).json({ success: true, bookings: formatted });
      }

      const body = parseBody(req.body);
      const workflowDeps = buildWorkflowDeps(req, supabaseAdminClient);
      const resolvedBookingId = bookingId || (typeof body.bookingId === 'string' ? body.bookingId.trim() : '');

      if (action === 'approve') {
        const result = await approveBookingWorkflow(workflowDeps, {
          bookingId: resolvedBookingId,
          adminUserId: adminUser?.id || null,
          adminNotes: body.adminNotes ?? body.notes,
        });
        return res.status(result.statusCode).json(result.body);
      }

      if (action === 'reject') {
        const result = await rejectBookingWorkflow(workflowDeps, {
          bookingId: resolvedBookingId,
          adminUserId: adminUser?.id || null,
          reason: body.reason,
          notifyClient: body.notifyClient !== false,
        });
        return res.status(result.statusCode).json(result.body);
      }

      if (action === 'schedule') {
        const rawSendClient =
          typeof body.sendClientEmail === 'boolean'
            ? body.sendClientEmail
            : typeof body.sendEmails === 'boolean'
              ? body.sendEmails
              : true;

        const expectedVersion =
          typeof body.expectedScheduleVersion === 'number' && Number.isFinite(body.expectedScheduleVersion)
            ? body.expectedScheduleVersion
            : undefined;

        const result = await scheduleBookingWorkflow(workflowDeps, {
          bookingId: resolvedBookingId,
          adminUserId: adminUser?.id || null,
          date: body.date,
          time: body.time,
          adminNotes: body.adminNotes ?? body.notes,
          expectedScheduleVersion: expectedVersion,
          sendClientEmail: rawSendClient,
        });
        return res.status(result.statusCode).json(result.body);
      }

      if (action === 'resend-schedule-email') {
        const rawRecipient = typeof body.recipient === 'string' ? body.recipient.trim().toLowerCase() : undefined;
        const recipient =
          rawRecipient === 'consultant' || rawRecipient === 'client' || rawRecipient === 'all'
            ? rawRecipient
            : undefined;

        const includeClient =
          typeof body.includeClient === 'boolean'
            ? body.includeClient
            : typeof body.consultantOnly === 'boolean'
              ? !body.consultantOnly
              : false;

        const result = await resendScheduleEmailWorkflow(workflowDeps, {
          bookingId: resolvedBookingId,
          recipient,
          force: Boolean(body.force),
          includeClient,
          consultantOnly: typeof body.consultantOnly === 'boolean' ? body.consultantOnly : undefined,
        });
        return res.status(result.statusCode).json(result.body);
      }

      return res.status(404).json({
        success: false,
        error: 'Unknown admin bookings endpoint action.',
        code: 'UNKNOWN_ADMIN_BOOKING_ACTION',
      });
    } catch (err: any) {
      console.error('[Admin Bookings API] Unexpected error:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Internal server error processing admin booking operation.',
        code: 'INTERNAL_ERROR',
      });
    }
  };
}

export default createAdminBookingsHandler();
