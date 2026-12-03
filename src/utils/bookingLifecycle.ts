/**
 * Booking Lifecycle Definition & Mutually Exclusive State Guards
 *
 * Canonical 6-State Workflow:
 * 1. 'pending_approval'           -> Pending Admin Approval (DB: 'pending' | 'pending_approval')
 * 2. 'approved_awaiting_schedule' -> Approved – Awaiting Schedule (DB: 'approved_awaiting_schedule', or paid booking without date/time)
 * 3. 'meeting_scheduled'          -> Meeting Scheduled (DB: 'scheduled', or legacy 'confirmed' with valid date/time)
 * 4. 'completed'                  -> Completed (DB: 'completed')
 * 5. 'rejected'                   -> Rejected (DB: 'rejected', or payment_status/upi_payment.status === 'rejected')
 * 6. 'cancelled'                  -> Cancelled (DB: 'cancelled')
 */

export type BookingLifecycleState = 'pending' | 'confirmed' | 'rejected';

export type CanonicalBookingStatus =
  | 'pending_approval'
  | 'approved_awaiting_schedule'
  | 'meeting_scheduled'
  | 'completed'
  | 'rejected'
  | 'cancelled';

export const CANONICAL_STATUS_LABELS: Record<CanonicalBookingStatus, string> = {
  pending_approval: 'Pending Admin Approval',
  approved_awaiting_schedule: 'Approved – Awaiting Schedule',
  meeting_scheduled: 'Meeting Scheduled',
  completed: 'Completed',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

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

export const getCanonicalBookingStatus = (b: any): CanonicalBookingStatus => {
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
    return hasConfirmedSchedule(b) ? 'meeting_scheduled' : 'approved_awaiting_schedule';
  }
  if (paymentStatus === 'paid' || upiStatus === 'verified') {
    return hasConfirmedSchedule(b) ? 'meeting_scheduled' : 'approved_awaiting_schedule';
  }

  return 'pending_approval';
};

export const getBookingStatusLabel = (b: any): string => {
  return CANONICAL_STATUS_LABELS[getCanonicalBookingStatus(b)];
};

export const isBookingAwaitingSchedule = (b: any): boolean => {
  return getCanonicalBookingStatus(b) === 'approved_awaiting_schedule';
};

export const isBookingScheduled = (b: any): boolean => {
  return getCanonicalBookingStatus(b) === 'meeting_scheduled';
};

export const isBookingMeetingAccessible = (b: any): boolean => {
  const canonical = getCanonicalBookingStatus(b);
  return (canonical === 'meeting_scheduled' || canonical === 'completed') && hasConfirmedSchedule(b);
};

export const canAdminApproveBooking = (b: any): boolean => {
  return getCanonicalBookingStatus(b) === 'pending_approval';
};

export const canAdminScheduleBooking = (b: any): boolean => {
  const canonical = getCanonicalBookingStatus(b);
  return canonical === 'approved_awaiting_schedule' || canonical === 'meeting_scheduled';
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
