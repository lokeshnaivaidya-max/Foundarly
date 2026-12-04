import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import {
  fetchActiveRescheduleBookingIds,
  syncEligibleCompletedBookings,
} from './bookingCompletion.js';

dotenv.config();

export interface ClientRequestLike {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
}

export interface ClientResponseLike {
  status: (code: number) => ClientResponseLike;
  json: (data: unknown) => ClientResponseLike;
  end: () => void;
  setHeader: (name: string, value: string) => void;
}

export interface MyBookingsHandlerDeps {
  getServiceClient: () => any | null;
  authenticateUser: (
    req: ClientRequestLike,
    client: any
  ) => Promise<
    | { ok: true; user: { id: string; email?: string | null } }
    | { ok: false; status: number; error: string; code: string }
  >;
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

async function defaultAuthenticateUser(
  req: ClientRequestLike,
  supabaseAdminClient: any
): Promise<
  | { ok: true; user: { id: string; email?: string | null } }
  | { ok: false; status: number; error: string; code: string }
> {
  const authHeader = getHeader(req.headers, 'authorization') || getHeader(req.headers, 'Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      error: 'Authentication required.',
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

  const { data: userResult, error } = await supabaseAdminClient.auth.getUser(token);
  const user = userResult?.user;
  if (error || !user?.id) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid or expired authentication session.',
      code: 'INVALID_TOKEN',
    };
  }

  return { ok: true, user };
}

/**
 * Verifies strict booking ownership against the authenticated user's ID or email (case-insensitive).
 */
export function bookingBelongsToUser(
  booking: Record<string, any>,
  user: { id: string; email?: string | null }
): boolean {
  if (!booking || !user?.id) return false;
  if (booking.user_id && booking.user_id === user.id) {
    return true;
  }
  const userEmail = (user.email || '').trim().toLowerCase();
  const bookingEmail = (booking.email || '').trim().toLowerCase();
  if (userEmail && bookingEmail && userEmail === bookingEmail) {
    return true;
  }
  return false;
}

async function attachConsultantsFallback(
  supabaseAdminClient: any,
  bookings: any[]
): Promise<any[]> {
  const missingConsultantIds = Array.from(
    new Set(
      bookings
        .filter((b) => b?.consultant_id && !b?.consultants)
        .map((b) => String(b.consultant_id))
    )
  );
  if (missingConsultantIds.length === 0) return bookings;

  try {
    const { data: consultants } = await supabaseAdminClient
      .from('consultants')
      .select('id, name, title, image_url, gender')
      .in('id', missingConsultantIds);

    if (!Array.isArray(consultants)) return bookings;
    const consultantMap = new Map<string, any>();
    for (const c of consultants) {
      if (c?.id) consultantMap.set(String(c.id), c);
    }

    return bookings.map((b) => ({
      ...b,
      consultants: b.consultants || consultantMap.get(String(b.consultant_id)) || null,
    }));
  } catch {
    return bookings;
  }
}

async function attachLatestUpiPayments(
  supabaseAdminClient: any,
  bookings: any[]
): Promise<any[]> {
  const bookingIds = bookings.map((b) => b?.id).filter(Boolean);
  if (bookingIds.length === 0) return bookings;

  try {
    let q = supabaseAdminClient
      .from('upi_payments')
      .select('id, booking_id, status, transaction_id, payment_amount, payment_method, verified_at, created_at')
      .in('booking_id', bookingIds);

    if (typeof q?.order === 'function') {
      q = q.order('created_at', { ascending: false });
    }

    const { data, error } = await q;
    if (error || !Array.isArray(data)) return bookings;

    const latestByBookingId = new Map<string, any>();
    for (const p of data) {
      if (p?.booking_id && !latestByBookingId.has(p.booking_id)) {
        latestByBookingId.set(p.booking_id, p);
      }
    }

    return bookings.map((b) => ({
      ...b,
      upi_payment: b.upi_payment ?? latestByBookingId.get(b.id) ?? null,
    }));
  } catch {
    return bookings;
  }
}

export function createMyBookingsHandler(customDeps?: Partial<MyBookingsHandlerDeps>) {
  const getServiceClient = customDeps?.getServiceClient || getStrictServiceRoleClient;
  const authenticateUser = customDeps?.authenticateUser || defaultAuthenticateUser;

  return async function myBookingsHandler(req: ClientRequestLike, res: ClientResponseLike) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      return res.status(200).end();
    }

    if (req.method !== 'GET') {
      return res.status(405).json({ success: false, error: 'Method not allowed. Use GET.', bookings: [] });
    }

    const supabaseAdminClient = getServiceClient();
    if (!supabaseAdminClient) {
      return res.status(503).json({
        success: false,
        error: 'Bookings service is unavailable: SUPABASE_SERVICE_ROLE_KEY is missing on the server.',
        code: 'MISSING_SERVER_CREDENTIALS',
        bookings: [],
      });
    }

    const auth = await authenticateUser(req, supabaseAdminClient);
    if (auth.ok === false) {
      return res.status(auth.status).json({
        success: false,
        error: auth.error,
        code: auth.code,
        bookings: [],
      });
    }

    const user = auth.user;
    const userEmail = (user.email || '').trim().toLowerCase();

    try {
      const filterExpr = userEmail ? `user_id.eq.${user.id},email.ilike.${userEmail}` : null;

      let query = supabaseAdminClient
        .from('bookings')
        .select('*, consultants(id, name, title, image_url, gender)');

      query = filterExpr ? query.or(filterExpr) : query.eq('user_id', user.id);

      const { data: joinedBookings, error: bErr } = await query.order('created_at', { ascending: false });

      let rawBookings: any[] | null = null;
      if (bErr) {
        let flatQuery = supabaseAdminClient.from('bookings').select('*');
        flatQuery = filterExpr ? flatQuery.or(filterExpr) : flatQuery.eq('user_id', user.id);
        const { data: flatBookings, error: flatErr } = await flatQuery.order('created_at', { ascending: false });

        if (flatErr) {
          return res.status(500).json({
            success: false,
            error: flatErr.message || 'Failed to load bookings.',
            code: 'DATABASE_ERROR',
            bookings: [],
          });
        }
        rawBookings = flatBookings || [];
      } else {
        rawBookings = joinedBookings || [];
      }

      // Defensive ownership enforcement in memory as well
      const ownedBookings = rawBookings
        .filter((b) => bookingBelongsToUser(b, user))
        .map((b) => ({
          ...b,
          consultants: Array.isArray(b.consultants) ? (b.consultants[0] || null) : (b.consultants || null),
        }));

      const withConsultants = await attachConsultantsFallback(supabaseAdminClient, ownedBookings);
      const withPayments = await attachLatestUpiPayments(supabaseAdminClient, withConsultants);
      const activeRescheduleBookingIds = await fetchActiveRescheduleBookingIds(supabaseAdminClient);
      const withRescheduleFlag = withPayments.map((b: any) => ({
        ...b,
        has_active_reschedule: activeRescheduleBookingIds.has(String(b.id)),
      }));
      const { bookings: syncedBookings } = await syncEligibleCompletedBookings(
        supabaseAdminClient,
        withRescheduleFlag,
        new Date(),
        { activeRescheduleBookingIds }
      );

      return res.status(200).json({
        success: true,
        bookings: syncedBookings,
      });
    } catch (err: any) {
      console.error('[My Bookings API] Unexpected error:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to fetch bookings.',
        code: 'INTERNAL_ERROR',
        bookings: [],
      });
    }
  };
}

export default createMyBookingsHandler();
