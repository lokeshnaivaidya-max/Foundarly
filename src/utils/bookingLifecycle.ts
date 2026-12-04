/**
 * Booking Lifecycle Definition, Mutually Exclusive State Guards & Auto-Completion Rules
 *
 * Canonical 6-State Workflow:
 * 1. 'pending_approval'           -> Pending Admin Approval (DB: 'pending' | 'pending_approval')
 * 2. 'approved_awaiting_schedule' -> Approved – Awaiting Schedule (DB: 'approved_awaiting_schedule', or paid booking without date/time)
 * 3. 'meeting_scheduled'          -> Meeting Scheduled (DB: 'scheduled', or legacy 'confirmed' with valid date/time)
 * 4. 'completed'                  -> Completed (DB: 'completed', or verified scheduled booking after session + 7-day window elapses)
 * 5. 'rejected'                   -> Rejected (DB: 'rejected', or payment_status/upi_payment.status === 'rejected')
 * 6. 'cancelled'                  -> Cancelled (DB: 'cancelled')
 */

import { parseBookingDateTime, parseTimeString } from './timeSlots.js';

export type BookingLifecycleState = 'pending' | 'confirmed' | 'rejected';

export type CanonicalBookingStatus =
  | 'pending_approval'
  | 'approved_awaiting_schedule'
  | 'meeting_scheduled'
  | 'completed'
  | 'rejected'
  | 'cancelled';

export const POST_SESSION_COMPLETION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export const CANONICAL_STATUS_LABELS: Record<CanonicalBookingStatus, string> = {
  pending_approval: 'Pending Admin Approval',
  approved_awaiting_schedule: 'Approved – Awaiting Schedule',
  meeting_scheduled: 'Meeting Scheduled',
  completed: 'Completed',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export interface BookingAutoCompletionEvaluation {
  eligible: boolean;
  reason: string;
  scheduledStart: Date | null;
  sessionEnd: Date | null;
  postSessionWindowEnd: Date | null;
}

export interface BookingLifecycleEvalOptions {
  activeRescheduleBookingIds?: ReadonlySet<string> | null;
}

export function isActiveRescheduleStatus(status?: string | null): boolean {
  const normalized = (status || '').toLowerCase().trim();
  return (
    normalized === 'requested' ||
    normalized === 'pending' ||
    normalized === 'pending_review' ||
    normalized === 'awaiting_consultant_confirmation'
  );
}

export function bookingHasActiveReschedule(
  b: any,
  options?: BookingLifecycleEvalOptions
): boolean {
  if (!b) return false;
  if (b.has_active_reschedule === true) return true;
  if (isActiveRescheduleStatus(b.reschedule_status)) return true;
  if (b.active_reschedule_request && isActiveRescheduleStatus(b.active_reschedule_request.status)) {
    return true;
  }
  const id = b.id ? String(b.id) : '';
  if (id && options?.activeRescheduleBookingIds?.has(id)) return true;
  return false;
}

export function hasConfirmedSchedule(b: any): boolean {
  if (!b) return false;
  const dateStr = typeof b.date === 'string' ? b.date.trim() : '';
  const timeStr = typeof b.time === 'string' ? b.time.trim() : '';
  if (!dateStr || !timeStr) return false;
  const lowerTime = timeStr.toLowerCase();
  if (lowerTime === 'flexible' || lowerTime === 'tbd' || lowerTime === 'not scheduled') {
    return false;
  }
  return true;
}

export function isBookingPaymentVerified(b: any): boolean {
  if (!b) return false;
  const paymentStatus = (b.payment_status || '').toLowerCase().trim();
  const upiStatus = (b.upi_payment?.status || '').toLowerCase().trim();

  if (
    paymentStatus === 'rejected' ||
    paymentStatus === 'failed' ||
    paymentStatus === 'refunded' ||
    upiStatus === 'rejected' ||
    upiStatus === 'failed'
  ) {
    return false;
  }

  return paymentStatus === 'paid' || upiStatus === 'verified';
}

function parseStrictCalendarAndTime(dateStr?: string | null, timeStr?: string | null): Date | null {
  if (!dateStr || typeof dateStr !== 'string' || !timeStr || typeof timeStr !== 'string') {
    return null;
  }

  const cleanDate = dateStr.trim();
  const cleanTime = timeStr.trim();
  const lowerTime = cleanTime.toLowerCase();
  if (!cleanDate || !cleanTime || lowerTime === 'flexible' || lowerTime === 'tbd' || lowerTime === 'not scheduled') {
    return null;
  }

  const parsedTime = parseTimeString(cleanTime);
  if (!parsedTime) return null;

  if (!cleanDate.includes('T')) {
    const match = cleanDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10);
    const day = parseInt(match[3], 10);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;

    const utcCheck = new Date(Date.UTC(year, month - 1, day));
    if (
      utcCheck.getUTCFullYear() !== year ||
      utcCheck.getUTCMonth() !== month - 1 ||
      utcCheck.getUTCDate() !== day
    ) {
      return null;
    }
  } else {
    const isoDate = new Date(cleanDate);
    if (isNaN(isoDate.getTime())) return null;
  }

  return parseBookingDateTime(cleanDate, cleanTime);
}

/**
 * Evaluates whether a booking should automatically transition from `scheduled`/`confirmed`
 * to `completed`.
 *
 * A booking is eligible ONLY when ALL conditions hold:
 * 1. Current DB status is `scheduled` or `confirmed` (never pending/awaiting/cancelled/rejected/completed).
 * 2. Payment is verified (`payment_status === 'paid'` or `upi_payment?.status === 'verified'`).
 * 3. Scheduled date and time are valid, non-empty, and non-placeholder.
 * 4. Scheduled consultation session end time has elapsed.
 * 5. Full 7-day post-session window has elapsed (`referenceNow > sessionEnd + 7 days`).
 */
export function evaluateBookingAutoCompletion(
  b: any,
  referenceNow: Date = new Date(),
  options?: BookingLifecycleEvalOptions
): BookingAutoCompletionEvaluation {
  if (!b) {
    return {
      eligible: false,
      reason: 'Missing booking record',
      scheduledStart: null,
      sessionEnd: null,
      postSessionWindowEnd: null,
    };
  }

  const status = (b.status || '').toLowerCase().trim();
  const paymentStatus = (b.payment_status || '').toLowerCase().trim();
  const upiStatus = (b.upi_payment?.status || '').toLowerCase().trim();

  if (status === 'completed') {
    return {
      eligible: false,
      reason: 'Already completed',
      scheduledStart: null,
      sessionEnd: null,
      postSessionWindowEnd: null,
    };
  }

  if (
    status === 'cancelled' ||
    status === 'rejected' ||
    paymentStatus === 'rejected' ||
    upiStatus === 'rejected'
  ) {
    return {
      eligible: false,
      reason: `Excluded status (${status || paymentStatus || upiStatus})`,
      scheduledStart: null,
      sessionEnd: null,
      postSessionWindowEnd: null,
    };
  }

  if (status === 'pending' || status === 'pending_approval' || status === 'approved_awaiting_schedule') {
    return {
      eligible: false,
      reason: `Booking is not scheduled (${status})`,
      scheduledStart: null,
      sessionEnd: null,
      postSessionWindowEnd: null,
    };
  }

  if (status !== 'scheduled' && status !== 'confirmed') {
    return {
      eligible: false,
      reason: `Unsupported status for auto-completion (${status || 'empty'})`,
      scheduledStart: null,
      sessionEnd: null,
      postSessionWindowEnd: null,
    };
  }

  if (!isBookingPaymentVerified(b)) {
    return {
      eligible: false,
      reason: `Payment is unverified (${b.payment_status || 'unknown'})`,
      scheduledStart: null,
      sessionEnd: null,
      postSessionWindowEnd: null,
    };
  }

  if (!hasConfirmedSchedule(b)) {
    return {
      eligible: false,
      reason: 'Scheduled date/time is missing or flexible/TBD',
      scheduledStart: null,
      sessionEnd: null,
      postSessionWindowEnd: null,
    };
  }

  if (bookingHasActiveReschedule(b, options)) {
    return {
      eligible: false,
      reason: 'Active reschedule request pending admin review',
      scheduledStart: null,
      sessionEnd: null,
      postSessionWindowEnd: null,
    };
  }

  const scheduledStart = parseStrictCalendarAndTime(b.date, b.time);
  if (!scheduledStart || isNaN(scheduledStart.getTime())) {
    return {
      eligible: false,
      reason: 'Invalid scheduled date/time format',
      scheduledStart: null,
      sessionEnd: null,
      postSessionWindowEnd: null,
    };
  }

  const durationMinutes =
    typeof b.session_duration === 'number' && b.session_duration > 0
      ? b.session_duration
      : 60;
  const durationMs = durationMinutes * 60 * 1000;
  const scheduledEnd = new Date(scheduledStart.getTime() + durationMs);

  let sessionEnd = scheduledEnd;
  if (b.meeting_ended_at) {
    const endedAt = new Date(b.meeting_ended_at);
    if (!isNaN(endedAt.getTime()) && endedAt.getTime() > scheduledStart.getTime()) {
      sessionEnd = endedAt;
    }
  } else if (b.meeting_started_at) {
    const startedAt = new Date(b.meeting_started_at);
    if (!isNaN(startedAt.getTime())) {
      const actualEnd = new Date(startedAt.getTime() + durationMs);
      if (actualEnd.getTime() > sessionEnd.getTime()) {
        sessionEnd = actualEnd;
      }
    }
  }

  const postSessionWindowEnd = new Date(sessionEnd.getTime() + POST_SESSION_COMPLETION_WINDOW_MS);
  const nowMs = referenceNow.getTime();

  if (nowMs <= sessionEnd.getTime()) {
    return {
      eligible: false,
      reason: 'Scheduled session has not elapsed yet',
      scheduledStart,
      sessionEnd,
      postSessionWindowEnd,
    };
  }

  if (nowMs <= postSessionWindowEnd.getTime()) {
    return {
      eligible: false,
      reason: 'Inside 7-day post-session window',
      scheduledStart,
      sessionEnd,
      postSessionWindowEnd,
    };
  }

  return {
    eligible: true,
    reason: 'Session time and 7-day post-session window have both elapsed',
    scheduledStart,
    sessionEnd,
    postSessionWindowEnd,
  };
}

export const isBookingRejected = (b: any): boolean => {
  if (!b) return false;
  const status = (b.status || '').toLowerCase().trim();
  const paymentStatus = (b.payment_status || '').toLowerCase().trim();
  const upiStatus = (b.upi_payment?.status || '').toLowerCase().trim();

  return (
    status === 'rejected' ||
    status === 'cancelled' ||
    paymentStatus === 'rejected' ||
    upiStatus === 'rejected'
  );
};

export const getCanonicalBookingStatus = (
  b: any,
  referenceNow: Date = new Date(),
  options?: BookingLifecycleEvalOptions
): CanonicalBookingStatus => {
  if (!b) return 'pending_approval';

  const status = (b.status || '').toLowerCase().trim();
  const paymentStatus = (b.payment_status || '').toLowerCase().trim();
  const upiStatus = (b.upi_payment?.status || '').toLowerCase().trim();

  if (status === 'cancelled') {
    return 'cancelled';
  }
  if (status === 'rejected' || paymentStatus === 'rejected' || upiStatus === 'rejected') {
    return 'rejected';
  }
  if (status === 'completed') {
    return 'completed';
  }
  if (status === 'approved_awaiting_schedule') {
    return 'approved_awaiting_schedule';
  }
  if (status === 'scheduled' || status === 'confirmed') {
    if (!hasConfirmedSchedule(b)) {
      return 'approved_awaiting_schedule';
    }
    if (evaluateBookingAutoCompletion(b, referenceNow, options).eligible) {
      return 'completed';
    }
    return 'meeting_scheduled';
  }
  if (paymentStatus === 'paid' || upiStatus === 'verified') {
    return hasConfirmedSchedule(b) ? 'meeting_scheduled' : 'approved_awaiting_schedule';
  }

  return 'pending_approval';
};

export interface ParticipantRescheduleEligibility {
  eligible: boolean;
  reason?: string;
  windowEndsAt?: Date | null;
}

/**
 * Participants (client or assigned consultant) can request a reschedule ONLY while
 * the booking is in the active `meeting_scheduled` lifecycle (upcoming OR within
 * the full 7-day post-session IST window) and does NOT already have an active request.
 */
export function canParticipantRequestReschedule(
  b: any,
  referenceNow: Date = new Date(),
  hasActiveRequest: boolean = false
): ParticipantRescheduleEligibility {
  if (!b) {
    return { eligible: false, reason: 'Booking record not found.' };
  }
  if (hasActiveRequest || bookingHasActiveReschedule(b)) {
    return { eligible: false, reason: 'An active reschedule request is already pending admin review.' };
  }

  const canonical = getCanonicalBookingStatus(b, referenceNow);
  if (canonical !== 'meeting_scheduled') {
    if (canonical === 'completed') {
      return { eligible: false, reason: 'The 7-day post-session reschedule window has expired and this booking is completed.' };
    }
    if (canonical === 'approved_awaiting_schedule' || canonical === 'pending_approval') {
      return { eligible: false, reason: 'Reschedule requests are available once payment is verified and a session date/time is scheduled.' };
    }
    return { eligible: false, reason: `Bookings with status "${canonical}" cannot be rescheduled.` };
  }

  if (!hasConfirmedSchedule(b) || !isBookingPaymentVerified(b)) {
    return { eligible: false, reason: 'Verified payment and confirmed schedule are required before requesting a reschedule.' };
  }

  const evalRes = evaluateBookingAutoCompletion(b, referenceNow);
  return {
    eligible: true,
    windowEndsAt: evalRes.postSessionWindowEnd,
  };
}

export const getBookingStatusLabel = (b: any, referenceNow: Date = new Date()): string => {
  return CANONICAL_STATUS_LABELS[getCanonicalBookingStatus(b, referenceNow)];
};

export const isBookingAwaitingSchedule = (b: any): boolean => {
  return getCanonicalBookingStatus(b) === 'approved_awaiting_schedule';
};

export const isBookingScheduled = (b: any, referenceNow: Date = new Date()): boolean => {
  return getCanonicalBookingStatus(b, referenceNow) === 'meeting_scheduled';
};

export const isBookingMeetingAccessible = (b: any, referenceNow: Date = new Date()): boolean => {
  const canonical = getCanonicalBookingStatus(b, referenceNow);
  return (canonical === 'meeting_scheduled' || canonical === 'completed') && hasConfirmedSchedule(b);
};

export const canAdminApproveBooking = (b: any): boolean => {
  return getCanonicalBookingStatus(b) === 'pending_approval';
};

export const canAdminScheduleBooking = (b: any): boolean => {
  const canonical = getCanonicalBookingStatus(b) === 'approved_awaiting_schedule' || getCanonicalBookingStatus(b) === 'meeting_scheduled';
  return canonical;
};

/**
 * Legacy helper preserved for compatibility:
 * True once payment/admin approval has moved past pending (Approved, Scheduled, or Completed).
 */
export const isBookingConfirmed = (b: any): boolean => {
  if (!b) return false;
  if (isBookingRejected(b)) return false;

  const canonical = getCanonicalBookingStatus(b);
  return (
    canonical === 'approved_awaiting_schedule' ||
    canonical === 'meeting_scheduled' ||
    canonical === 'completed'
  );
};

export const isBookingPending = (b: any): boolean => {
  if (!b) return false;
  return getCanonicalBookingStatus(b) === 'pending_approval';
};

export const getBookingState = (b: any): BookingLifecycleState => {
  if (isBookingRejected(b)) return 'rejected';
  if (isBookingConfirmed(b)) return 'confirmed';
  return 'pending';
};
