import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { isAllowedAdminEmail, isDeveloperAdmin } from '../../lib/authorization.js';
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

function getStrictServiceRoleClient(): any | null {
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

async function defaultAuthenticateAdmin(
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

  if (!profile && isAllowlisted) {
    const autoProfile = {
      id: user.id,
      role: 'super_admin',
      full_name: user.user_metadata?.full_name || 'Super Admin',
    };
    supabaseAdminClient.from('profiles').upsert(autoProfile).then();
    return { ok: true, user, profile: autoProfile };
  }

  return { ok: true, user, profile: profile || { role: isDevAdmin ? 'developer_admin' : 'super_admin' } };
}

function resolveSiteUrl(req: AdminRequestLike): string {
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

function defaultBuildWorkflowDeps(req: AdminRequestLike, supabaseAdminClient: any): BookingWorkflowDeps {
  const smtpConfig = getSmtpConfig();
  const siteUrl = resolveSiteUrl(req);

  return {
    siteUrl,
    isEmailConfigured: () => Boolean(smtpConfig.pass),
    getBookingById: async (id: string) => {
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
        return flat || null;
      }
      return data || null;
    },
    updateBooking: async (id: string, fields: Record<string, any>) => {
      const { data, error } = await supabaseAdminClient
        .from('bookings')
        .update(fields)
        .eq('id', id)
        .select('*, consultants(id, name, title, email, user_id)')
        .maybeSingle();

      if (error) {
        const msg = (error.message || '').toLowerCase();
        const code = (error as any).code || '';
        if (code === 'PGRST204' || code === '42703' || msg.includes('column') || msg.includes('schema cache')) {
          const coreAllowedKeys = [
            'status',
            'payment_status',
            'date',
            'time',
            'meeting_room_id',
            'updated_at',
            'rejection_reason',
          ];
          const coreFields: Record<string, any> = {};
          for (const k of coreAllowedKeys) {
            if (k in fields) coreFields[k] = fields[k];
          }
          const fallbackRes = await supabaseAdminClient
            .from('bookings')
            .update(coreFields)
            .eq('id', id)
            .select('*, consultants(id, name, title, email, user_id)')
            .maybeSingle();

          if (fallbackRes.error && (fallbackRes.error.message || '').toLowerCase().includes('bookings_status_check')) {
            if (coreFields.status === 'scheduled') {
              coreFields.status = 'confirmed';
            } else if (coreFields.status === 'approved_awaiting_schedule') {
              coreFields.status = 'pending';
            }
            const compatRes = await supabaseAdminClient
              .from('bookings')
              .update(coreFields)
              .eq('id', id)
              .select('*, consultants(id, name, title, email, user_id)')
              .maybeSingle();
            if (compatRes.error) throw compatRes.error;
            return compatRes.data;
          }
          if (fallbackRes.error) throw fallbackRes.error;
          return fallbackRes.data;
        }
        throw error;
      }
      return data;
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
        let query = supabaseAdminClient
          .from('bookings')
          .select('*, consultants(name, title, email)')
          .order('created_at', { ascending: false });

        if (statusFilter === 'pending' || statusFilter === 'pending_approval') {
          query = query
            .in('status', ['pending', 'pending_approval'])
            .neq('payment_status', 'rejected')
            .neq('payment_status', 'paid');
        } else if (statusFilter === 'approved_awaiting_schedule') {
          query = query.eq('status', 'approved_awaiting_schedule').neq('payment_status', 'rejected');
        } else if (statusFilter === 'scheduled' || statusFilter === 'meeting_scheduled') {
          query = query.in('status', ['scheduled', 'confirmed']).neq('payment_status', 'rejected');
        } else if (statusFilter === 'confirmed') {
          query = query
            .in('status', ['approved_awaiting_schedule', 'scheduled', 'confirmed', 'completed'])
            .neq('payment_status', 'rejected');
        } else if (statusFilter === 'completed') {
          query = query.eq('status', 'completed');
        } else if (statusFilter === 'rejected') {
          query = query.or('status.eq.rejected,payment_status.eq.rejected');
        } else if (statusFilter === 'cancelled') {
          query = query.eq('status', 'cancelled');
        }

        const { data: bookings, error: bErr } = await query;
        if (bErr) {
          console.warn('[Admin API] Joined bookings query error, trying flat select:', bErr.message);
          let flatQuery = supabaseAdminClient
            .from('bookings')
            .select('*')
            .order('created_at', { ascending: false });
          if (statusFilter === 'pending' || statusFilter === 'pending_approval') {
            flatQuery = flatQuery
              .in('status', ['pending', 'pending_approval'])
              .neq('payment_status', 'rejected')
              .neq('payment_status', 'paid');
          } else if (statusFilter === 'approved_awaiting_schedule') {
            flatQuery = flatQuery.eq('status', 'approved_awaiting_schedule').neq('payment_status', 'rejected');
          } else if (statusFilter === 'scheduled' || statusFilter === 'meeting_scheduled') {
            flatQuery = flatQuery.in('status', ['scheduled', 'confirmed']).neq('payment_status', 'rejected');
          } else if (statusFilter === 'completed') {
            flatQuery = flatQuery.eq('status', 'completed');
          } else if (statusFilter === 'rejected') {
            flatQuery = flatQuery.or('status.eq.rejected,payment_status.eq.rejected');
          } else if (statusFilter === 'cancelled') {
            flatQuery = flatQuery.eq('status', 'cancelled');
          }
          const { data: flatBookings, error: flatErr } = await flatQuery;
          if (flatErr) {
            return res.status(500).json({ success: false, error: flatErr.message, bookings: [] });
          }
          return res.status(200).json({ success: true, bookings: flatBookings || [] });
        }

        const formatted = (bookings || []).map((b: any) => ({
          ...b,
          status: (b.status || 'pending').toLowerCase().trim(),
          payment_status: (b.payment_status || 'pending').toLowerCase().trim(),
          consultants: Array.isArray(b.consultants) ? b.consultants[0] : b.consultants,
        }));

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
        const includeClient =
          typeof body.includeClient === 'boolean'
            ? body.includeClient
            : typeof body.consultantOnly === 'boolean'
              ? !body.consultantOnly
              : false;

        const result = await resendScheduleEmailWorkflow(workflowDeps, {
          bookingId: resolvedBookingId,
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
