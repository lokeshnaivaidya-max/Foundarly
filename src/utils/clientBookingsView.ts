import { getCanonicalBookingStatus, type CanonicalBookingStatus } from './bookingLifecycle.js';

export interface CategorizedClientBookings<T = any> {
  active: T[];
  past: T[];
  history: T[];
}

function getCreatedAtMs(booking: any): number {
  const raw = booking?.created_at || booking?.scheduled_at || booking?.date || 0;
  const ts = new Date(raw).getTime();
  return Number.isFinite(ts) ? ts : 0;
}

/**
 * Categorizes an authenticated client's bookings into clear, non-hidden sections:
 * - active:  pending_approval, approved_awaiting_schedule, meeting_scheduled
 * - past:    completed (always preserved regardless of how old the meeting date is)
 * - history: rejected, cancelled
 */
export function categorizeClientBookings<T extends Record<string, any>>(
  bookings: T[]
): CategorizedClientBookings<T> {
  const active: T[] = [];
  const past: T[] = [];
  const history: T[] = [];

  for (const booking of bookings || []) {
    if (!booking) continue;
    const canonical: CanonicalBookingStatus = getCanonicalBookingStatus(booking);
    if (
      canonical === 'pending_approval' ||
      canonical === 'approved_awaiting_schedule' ||
      canonical === 'meeting_scheduled'
    ) {
      active.push(booking);
    } else if (canonical === 'completed') {
      past.push(booking);
    } else {
      history.push(booking);
    }
  }

  const byNewest = (a: T, b: T) => getCreatedAtMs(b) - getCreatedAtMs(a);
  active.sort(byNewest);
  past.sort(byNewest);
  history.sort(byNewest);

  return { active, past, history };
}
