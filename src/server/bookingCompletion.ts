import {
  evaluateBookingAutoCompletion,
  type BookingAutoCompletionEvaluation,
  type BookingLifecycleEvalOptions,
} from '../utils/bookingLifecycle.js';

export interface BookingCompletionAuditRow {
  id: string;
  currentStatus: string;
  paymentStatus: string;
  scheduledDate: string | null;
  scheduledTime: string | null;
  eligible: boolean;
  reason: string;
}

export interface BookingCompletionSyncResult<T extends Record<string, any>> {
  bookings: T[];
  eligibleIds: string[];
  updatedIds: string[];
  skippedIds: string[];
}

export interface ScheduledCompletionCronResult {
  success: boolean;
  inspectedCount: number;
  eligibleCount: number;
  completedCount: number;
  completedIds: string[];
  skippedActiveRescheduleCount: number;
  timestamp: string;
}

/**
 * Fetches booking IDs that currently have an active reschedule request
 * (`pending_review` or `awaiting_consultant_confirmation`).
 * Gracefully returns an empty set if the `reschedule_requests` migration has not yet run.
 */
export async function fetchActiveRescheduleBookingIds(supabaseClient: any): Promise<Set<string>> {
  const activeIds = new Set<string>();
  if (!supabaseClient || typeof supabaseClient.from !== 'function') {
    return activeIds;
  }

  try {
    const query = supabaseClient
      .from('reschedule_requests')
      .select('booking_id, status')
      .in('status', ['pending_review', 'awaiting_consultant_confirmation']);

    const { data, error } = await Promise.resolve(query);
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        if (row?.booking_id) {
          activeIds.add(String(row.booking_id));
        }
      }
    }
  } catch {
    // Non-fatal: table may not exist in older schemas
  }

  return activeIds;
}

export function buildBookingCompletionAuditReport(
  bookings: Array<Record<string, any>>,
  referenceNow: Date = new Date(),
  options?: BookingLifecycleEvalOptions
): {
  totalInspected: number;
  eligibleCount: number;
  ineligibleCount: number;
  rows: BookingCompletionAuditRow[];
} {
  const rows: BookingCompletionAuditRow[] = (bookings || []).map((b) => {
    const evalRes: BookingAutoCompletionEvaluation = evaluateBookingAutoCompletion(b, referenceNow, options);
    return {
      id: String(b?.id || ''),
      currentStatus: String(b?.status || ''),
      paymentStatus: String(b?.payment_status || b?.upi_payment?.status || ''),
      scheduledDate: b?.date ?? null,
      scheduledTime: b?.time ?? null,
      eligible: evalRes.eligible,
      reason: evalRes.reason,
    };
  });

  const eligibleCount = rows.filter((r) => r.eligible).length;
  return {
    totalInspected: rows.length,
    eligibleCount,
    ineligibleCount: rows.length - eligibleCount,
    rows,
  };
}

/**
 * Idempotently transitions eligible bookings to `status: 'completed'` once both:
 * 1. The scheduled session end time has elapsed, AND
 * 2. The full 7-day post-session window has elapsed,
 * AND no active pending reschedule request exists.
 *
 * Updates ONLY `status` (plus `updated_at` if present), guarded with `.in('status', ['scheduled', 'confirmed'])`
 * so repeated invocations never mutate unrelated columns, delete rows, or re-trigger notifications.
 */
export async function syncEligibleCompletedBookings<T extends Record<string, any>>(
  supabaseClient: any,
  bookings: T[],
  referenceNow: Date = new Date(),
  options?: BookingLifecycleEvalOptions
): Promise<BookingCompletionSyncResult<T>> {
  if (!Array.isArray(bookings) || bookings.length === 0) {
    return { bookings: [], eligibleIds: [], updatedIds: [], skippedIds: [] };
  }

  const eligibleSet = new Set<string>();
  const eligibleIds: string[] = [];
  const skippedIds: string[] = [];

  for (const booking of bookings) {
    const id = booking?.id ? String(booking.id) : '';
    const evaluation = evaluateBookingAutoCompletion(booking, referenceNow, options);
    if (id && evaluation.eligible) {
      eligibleSet.add(id);
      eligibleIds.push(id);
    } else if (id) {
      skippedIds.push(id);
    }
  }

  if (eligibleIds.length === 0) {
    return { bookings, eligibleIds: [], updatedIds: [], skippedIds };
  }

  const updatedSet = new Set<string>();
  const nowIso = referenceNow.toISOString();

  if (supabaseClient && typeof supabaseClient.from === 'function') {
    for (const id of eligibleIds) {
      try {
        let query = supabaseClient
          .from('bookings')
          .update({ status: 'completed', updated_at: nowIso })
          .eq('id', id);

        if (typeof query?.in === 'function') {
          query = query.in('status', ['scheduled', 'confirmed']);
        }

        const res = await Promise.race([
          Promise.resolve(query),
          new Promise<{ error: Error }>((resolve) =>
            setTimeout(() => resolve({ error: new Error('Booking completion update timed out') }), 2500)
          ),
        ]).catch((err: any) => ({ error: err }));

        if (!res?.error) {
          updatedSet.add(id);
          continue;
        }

        const msg = String(res.error?.message || '').toLowerCase();
        if (msg.includes('updated_at')) {
          let fallbackQuery = supabaseClient
            .from('bookings')
            .update({ status: 'completed' })
            .eq('id', id);
          if (typeof fallbackQuery?.in === 'function') {
            fallbackQuery = fallbackQuery.in('status', ['scheduled', 'confirmed']);
          }
          const fallbackRes = await Promise.resolve(fallbackQuery).catch(() => null);
          if (!fallbackRes?.error) {
            updatedSet.add(id);
          }
        }
      } catch {
        // Non-fatal: canonical evaluation still returns accurate status without failing reads
      }
    }
  }

  const updatedBookings = bookings.map((b) => {
    const id = b?.id ? String(b.id) : '';
    if (id && (updatedSet.has(id) || eligibleSet.has(id))) {
      return {
        ...b,
        status: 'completed',
      };
    }
    return b;
  });

  return {
    bookings: updatedBookings,
    eligibleIds,
    updatedIds: Array.from(updatedSet),
    skippedIds,
  };
}

/**
 * Automated server-side cron job runner that inspects ONLY `scheduled` / `confirmed` bookings,
 * enriches verified UPI payment records & active reschedule exclusions, and transitions expired
 * 7-day post-session bookings to `completed` without requiring anyone to visit the website.
 */
export async function runScheduledBookingCompletionCron(
  supabaseClient: any,
  referenceNow: Date = new Date()
): Promise<ScheduledCompletionCronResult> {
  if (!supabaseClient || typeof supabaseClient.from !== 'function') {
    throw new Error('Supabase service client is required to run booking completion cron.');
  }

  const { data: candidates, error } = await supabaseClient
    .from('bookings')
    .select('*')
    .in('status', ['scheduled', 'confirmed']);

  if (error) {
    throw new Error(error.message || 'Failed to query candidate scheduled bookings.');
  }

  const rows = Array.isArray(candidates) ? candidates : [];
  const candidateIds = rows.map((r: any) => r?.id).filter(Boolean);

  const upiMap = new Map<string, any>();
  if (candidateIds.length > 0) {
    try {
      let upiQuery = supabaseClient
        .from('upi_payments')
        .select('booking_id, status, verified_at, created_at')
        .in('booking_id', candidateIds);
      if (typeof upiQuery?.order === 'function') {
        upiQuery = upiQuery.order('created_at', { ascending: false });
      }
      const { data: upiRows, error: upiErr } = await Promise.resolve(upiQuery);
      if (!upiErr && Array.isArray(upiRows)) {
        for (const p of upiRows) {
          if (p?.booking_id && !upiMap.has(String(p.booking_id))) {
            upiMap.set(String(p.booking_id), p);
          }
        }
      }
    } catch {
      // Non-fatal
    }
  }

  const activeRescheduleBookingIds = await fetchActiveRescheduleBookingIds(supabaseClient);

  const enriched = rows.map((row: any) => ({
    ...row,
    upi_payment: row.upi_payment ?? upiMap.get(String(row.id)) ?? null,
    has_active_reschedule: activeRescheduleBookingIds.has(String(row.id)),
  }));

  const skippedActiveRescheduleCount = enriched.filter((b: any) => {
    const withoutFlag = evaluateBookingAutoCompletion({ ...b, has_active_reschedule: false, reschedule_status: null }, referenceNow);
    return withoutFlag.eligible && (activeRescheduleBookingIds.has(String(b.id)) || Boolean(b.has_active_reschedule));
  }).length;

  const syncRes = await syncEligibleCompletedBookings(supabaseClient, enriched, referenceNow, {
    activeRescheduleBookingIds,
  });

  return {
    success: true,
    inspectedCount: enriched.length,
    eligibleCount: syncRes.eligibleIds.length,
    completedCount: syncRes.updatedIds.length,
    completedIds: syncRes.updatedIds,
    skippedActiveRescheduleCount,
    timestamp: referenceNow.toISOString(),
  };
}

