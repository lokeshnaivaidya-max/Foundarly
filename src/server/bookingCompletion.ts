import { evaluateBookingAutoCompletion, type BookingAutoCompletionEvaluation } from '../utils/bookingLifecycle.js';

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

export function buildBookingCompletionAuditReport(
  bookings: Array<Record<string, any>>,
  referenceNow: Date = new Date()
): {
  totalInspected: number;
  eligibleCount: number;
  ineligibleCount: number;
  rows: BookingCompletionAuditRow[];
} {
  const rows: BookingCompletionAuditRow[] = (bookings || []).map((b) => {
    const evalRes: BookingAutoCompletionEvaluation = evaluateBookingAutoCompletion(b, referenceNow);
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
 * 2. The full 7-day post-session window has elapsed.
 *
 * Updates ONLY `status` (plus `updated_at` if present), guarded with `.in('status', ['scheduled', 'confirmed'])`
 * so repeated invocations never mutate unrelated columns, delete rows, or re-trigger notifications.
 */
export async function syncEligibleCompletedBookings<T extends Record<string, any>>(
  supabaseClient: any,
  bookings: T[],
  referenceNow: Date = new Date()
): Promise<BookingCompletionSyncResult<T>> {
  if (!Array.isArray(bookings) || bookings.length === 0) {
    return { bookings: [], eligibleIds: [], updatedIds: [], skippedIds: [] };
  }

  const eligibleSet = new Set<string>();
  const eligibleIds: string[] = [];
  const skippedIds: string[] = [];

  for (const booking of bookings) {
    const id = booking?.id ? String(booking.id) : '';
    const evaluation = evaluateBookingAutoCompletion(booking, referenceNow);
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
