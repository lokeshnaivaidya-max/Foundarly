/**
 * 7-Day Meeting Rejoin & Session Lifecycle Utilities
 *
 * Rules:
 * - Within 7 days after the scheduled consultation has taken place,
 *   authorized participants (client and assigned consultant) can rejoin
 *   the original meeting room for follow-up clarifications.
 * - Eligibility is strictly calculated from server-side reference timestamps.
 * - Cancelled or rejected bookings are never eligible for rejoin.
 */

import { parseBookingDateTime } from './timeSlots.js';

export const REJOIN_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 days in milliseconds (604,800,000 ms)
export const EARLY_JOIN_WINDOW_MS = 5 * 60 * 1000; // 5 minutes before scheduled start

export interface SessionTiming {
  scheduledStart: Date;
  scheduledEnd: Date;
  sessionReferenceEnd: Date;
  rejoinDeadline: Date;
  joinWindowStart: Date;
}

export type MeetingSessionStatus = 'upcoming' | 'live' | 'rejoin_eligible' | 'expired';

export interface RejoinEligibilityResult {
  sessionStatus: MeetingSessionStatus;
  canJoin: boolean;
  isRejoin: boolean;
  rejoinDeadline: Date;
  rejoinDaysRemaining: number;
  rejoinTimeRemainingMs: number;
  timeUntilStartMs: number;
}

export interface ParticipantAuthResult {
  authorized: boolean;
  role: 'client' | 'consultant' | 'admin' | null;
  reason?: string;
  code?: string;
}

/**
 * Parses time string like "14:30", "2:30 PM", "10:00 AM", or "Flexible"
 * and returns { hours, minutes }. Defaults to 10:00 if invalid or flexible.
 */
export function parseTimeString(timeStr?: string | null): { hours: number; minutes: number } {
  if (!timeStr || typeof timeStr !== 'string' || timeStr.trim().toLowerCase() === 'flexible') {
    return { hours: 10, minutes: 0 };
  }

  const clean = timeStr.trim();

  // Match 12-hour AM/PM format (e.g., "10:30 AM", "02:15 PM")
  const ampmMatch = clean.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (ampmMatch) {
    let hours = parseInt(ampmMatch[1], 10);
    const minutes = parseInt(ampmMatch[2], 10);
    const meridiem = ampmMatch[3].toUpperCase();

    if (meridiem === 'PM' && hours < 12) hours += 12;
    if (meridiem === 'AM' && hours === 12) hours = 0;
    return { hours, minutes };
  }

  // Match 24-hour format (e.g., "14:30", "09:00", "14:30:00")
  const militaryMatch = clean.match(/^(\d{1,2}):(\d{2})/);
  if (militaryMatch) {
    return {
      hours: parseInt(militaryMatch[1], 10),
      minutes: parseInt(militaryMatch[2], 10),
    };
  }

  return { hours: 10, minutes: 0 };
}

export const APP_TIMEZONE_OFFSET_MS = 330 * 60 * 1000; // 5 hours 30 mins (Asia/Kolkata, UTC+05:30)

export function hasValidBookingSchedule(booking?: {
  date?: string | null;
  time?: string | null;
} | null): boolean {
  if (!booking) return false;
  const dateStr = typeof booking.date === 'string' ? booking.date.trim() : '';
  const timeStr = typeof booking.time === 'string' ? booking.time.trim() : '';
  if (!dateStr || !timeStr) return false;
  const lowerTime = timeStr.toLowerCase();
  if (lowerTime === 'flexible' || lowerTime === 'tbd' || lowerTime === 'not scheduled') {
    return false;
  }
  return true;
}

/**
 * Robustly parses a booking record into its session timing coordinates.
 */
export function parseSessionTimes(booking: {
  date?: string | null;
  time?: string | null;
  session_duration?: number | null;
  meeting_started_at?: string | null;
  meeting_ended_at?: string | null;
  timezone?: string | null;
}): SessionTiming {
  const durationMinutes = booking.session_duration && booking.session_duration > 0
    ? booking.session_duration
    : 60;
  const durationMs = durationMinutes * 60 * 1000;

  const isISTSlot = Boolean(
    booking.time && (/AM|PM/i.test(booking.time) || /IST/i.test(booking.time) || booking.timezone === 'Asia/Kolkata')
  );

  // Canonical IST parsing parity with parseBookingDateTime for all app booking slots
  let scheduledStart: Date | null = null;
  if (isISTSlot && booking.date) {
    scheduledStart = parseBookingDateTime(booking.date, booking.time);
  }

  if (!scheduledStart || isNaN(scheduledStart.getTime())) {
    const { hours, minutes } = parseTimeString(booking.time);
    if (booking.date && booking.date.includes('T')) {
      scheduledStart = new Date(booking.date);
    } else if (booking.date) {
      const parts = booking.date.split('-');
      if (parts.length === 3) {
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        const offsetMs = isISTSlot ? APP_TIMEZONE_OFFSET_MS : 0;
        scheduledStart = new Date(Date.UTC(year, month, day, hours, minutes, 0) - offsetMs);
      } else {
        scheduledStart = new Date(`${booking.date}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00Z`);
      }
    } else {
      // Unscheduled bookings default far in the future so they never accidentally appear live
      scheduledStart = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    }
  }

  if (!scheduledStart || isNaN(scheduledStart.getTime())) {
    scheduledStart = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  }

  const scheduledEnd = new Date(scheduledStart.getTime() + durationMs);
  const joinWindowStart = new Date(scheduledStart.getTime() - EARLY_JOIN_WINDOW_MS);

  // Session reference end: either the actual ended timestamp, or max(started + duration, scheduledEnd)
  let sessionReferenceEnd = scheduledEnd;

  if (booking.meeting_ended_at) {
    const endedAt = new Date(booking.meeting_ended_at);
    if (!isNaN(endedAt.getTime()) && endedAt.getTime() > scheduledStart.getTime()) {
      sessionReferenceEnd = endedAt;
    }
  } else if (booking.meeting_started_at) {
    const startedAt = new Date(booking.meeting_started_at);
    if (!isNaN(startedAt.getTime())) {
      const actualCalculatedEnd = new Date(startedAt.getTime() + durationMs);
      if (actualCalculatedEnd.getTime() > sessionReferenceEnd.getTime()) {
        sessionReferenceEnd = actualCalculatedEnd;
      }
    }
  }

  const rejoinDeadline = new Date(sessionReferenceEnd.getTime() + REJOIN_WINDOW_MS);

  return {
    scheduledStart,
    scheduledEnd,
    sessionReferenceEnd,
    rejoinDeadline,
    joinWindowStart,
  };
}

/**
 * Calculates meeting status and 7-day rejoin eligibility based on a reference timestamp.
 * Server MUST pass its own authoritative Date to prevent client-side clock tampering.
 */
export function calculateRejoinEligibility(
  booking: {
    date?: string | null;
    time?: string | null;
    session_duration?: number | null;
    status?: string | null;
    payment_status?: string | null;
    meeting_started_at?: string | null;
    meeting_ended_at?: string | null;
  },
  referenceNow: Date = new Date()
): RejoinEligibilityResult {
  const { scheduledEnd, joinWindowStart, rejoinDeadline } = parseSessionTimes(booking);
  const nowMs = referenceNow.getTime();
  const scheduledEndMs = scheduledEnd.getTime();
  const joinWindowStartMs = joinWindowStart.getTime();
  const rejoinDeadlineMs = rejoinDeadline.getTime();
  const normalizedStatus = (booking.status || '').toLowerCase().trim();
  const normalizedPaymentStatus = (booking.payment_status || '').toLowerCase().trim();

  const isRejectedOrCancelled = (
    normalizedStatus === 'cancelled' ||
    normalizedStatus === 'rejected' ||
    normalizedPaymentStatus === 'rejected' ||
    normalizedPaymentStatus === 'failed'
  );

  // Cancelled/rejected bookings are never joinable
  if (isRejectedOrCancelled) {
    return {
      sessionStatus: 'expired',
      canJoin: false,
      isRejoin: false,
      rejoinDeadline,
      rejoinDaysRemaining: 0,
      rejoinTimeRemainingMs: 0,
      timeUntilStartMs: Math.max(0, joinWindowStartMs - nowMs),
    };
  }

  // Pending approval, awaiting schedule, or bookings without a confirmed date/time are never joinable
  const isPendingOrAwaitingSchedule = (
    normalizedStatus === 'pending' ||
    normalizedStatus === 'pending_approval' ||
    normalizedStatus === 'approved_awaiting_schedule' ||
    !hasValidBookingSchedule(booking)
  );

  if (isPendingOrAwaitingSchedule) {
    return {
      sessionStatus: 'upcoming',
      canJoin: false,
      isRejoin: false,
      rejoinDeadline,
      rejoinDaysRemaining: 7,
      rejoinTimeRemainingMs: REJOIN_WINDOW_MS,
      timeUntilStartMs: Math.max(0, joinWindowStartMs - nowMs),
    };
  }

  // If the booking is already marked completed or has an explicit meeting ended timestamp,
  // it has completed its live consultation and enters the 7-day post-meeting rejoin window.
  if ((normalizedStatus === 'completed' || Boolean(booking.meeting_ended_at)) && nowMs <= rejoinDeadlineMs) {
    const remainingMs = Math.max(0, rejoinDeadlineMs - nowMs);
    const daysRemaining = Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));

    return {
      sessionStatus: 'rejoin_eligible',
      canJoin: true,
      isRejoin: true,
      rejoinDeadline,
      rejoinDaysRemaining: daysRemaining,
      rejoinTimeRemainingMs: remainingMs,
      timeUntilStartMs: 0,
    };
  }

  // 1. Upcoming: Before the 5-minute pre-call join window
  if (nowMs < joinWindowStartMs) {
    return {
      sessionStatus: 'upcoming',
      canJoin: false,
      isRejoin: false,
      rejoinDeadline,
      rejoinDaysRemaining: 7,
      rejoinTimeRemainingMs: REJOIN_WINDOW_MS,
      timeUntilStartMs: joinWindowStartMs - nowMs,
    };
  }

  // 2. Live: Inside the original session window (5 minutes before to scheduled end)
  if (nowMs >= joinWindowStartMs && nowMs <= scheduledEndMs) {
    return {
      sessionStatus: 'live',
      canJoin: true,
      isRejoin: false,
      rejoinDeadline,
      rejoinDaysRemaining: 7,
      rejoinTimeRemainingMs: Math.max(0, rejoinDeadlineMs - nowMs),
      timeUntilStartMs: 0,
    };
  }

  // 3. Rejoin Eligible: Within the 7 days after the original session has taken place
  if (nowMs > scheduledEndMs && nowMs <= rejoinDeadlineMs) {
    const remainingMs = Math.max(0, rejoinDeadlineMs - nowMs);
    const daysRemaining = Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));

    return {
      sessionStatus: 'rejoin_eligible',
      canJoin: true,
      isRejoin: true,
      rejoinDeadline,
      rejoinDaysRemaining: daysRemaining,
      rejoinTimeRemainingMs: remainingMs,
      timeUntilStartMs: 0,
    };
  }

  // 4. Expired: 7-day follow-up period has elapsed
  return {
    sessionStatus: 'expired',
    canJoin: false,
    isRejoin: false,
    rejoinDeadline,
    rejoinDaysRemaining: 0,
    rejoinTimeRemainingMs: 0,
    timeUntilStartMs: 0,
  };
}

/**
 * Validates whether an authenticated user is authorized to join the session.
 * Authorized participants:
 * - Client (user_id matches booking.user_id, or email matches booking.email)
 * - Assigned Consultant (consultant.user_id matches, or consultant.email matches)
 * - Platform Admin
 */
export function validateParticipantAccess(
  user: { id: string; email?: string | null },
  booking: {
    id: string;
    user_id?: string | null;
    email?: string | null;
    consultant_id?: string | null;
    status?: string | null;
    payment_status?: string | null;
    date?: string | null;
    time?: string | null;
  },
  consultant?: {
    id?: string | null;
    user_id?: string | null;
    email?: string | null;
  } | null,
  isAdmin: boolean = false
): ParticipantAuthResult {
  if (!user || !user.id) {
    return {
      authorized: false,
      role: null,
      reason: 'Authentication required. Please sign in to access the meeting room.',
      code: 'UNAUTHENTICATED',
    };
  }

  const userEmail = (user.email || '').trim().toLowerCase();
  const bookingEmail = (booking.email || '').trim().toLowerCase();
  const consultantEmail = (consultant?.email || '').trim().toLowerCase();
  const status = (booking.status || '').toLowerCase().trim();
  const paymentStatus = (booking.payment_status || '').toLowerCase().trim();

  // Booking lifecycle checks
  if (status === 'cancelled' || status === 'rejected' || paymentStatus === 'rejected') {
    return {
      authorized: false,
      role: null,
      reason: 'This consultation has been cancelled or rejected and cannot be accessed.',
      code: 'BOOKING_CANCELLED',
    };
  }

  if (status === 'pending' || status === 'pending_approval') {
    return {
      authorized: false,
      role: null,
      reason: 'This consultation is pending admin approval and has not been scheduled yet.',
      code: 'BOOKING_PENDING',
    };
  }

  if (status === 'approved_awaiting_schedule') {
    return {
      authorized: false,
      role: null,
      reason: 'Your booking is approved and awaiting manual meeting date and time scheduling by an administrator. The meeting room will become accessible around your confirmed schedule.',
      code: 'AWAITING_SCHEDULE',
    };
  }

  const hasExplicitScheduleProps = ('date' in booking) || ('time' in booking);
  if (hasExplicitScheduleProps && !hasValidBookingSchedule(booking) && status !== 'completed') {
    return {
      authorized: false,
      role: null,
      reason: 'A confirmed meeting date and time have not been assigned yet. The meeting room will open around your confirmed schedule.',
      code: 'AWAITING_SCHEDULE',
    };
  }

  // 1. Platform Admin check
  if (isAdmin) {
    return { authorized: true, role: 'admin' };
  }

  // Payment verification check: Only admin-confirmed paid bookings unlock meeting rooms
  if (paymentStatus !== 'paid') {
    return {
      authorized: false,
      role: null,
      reason: 'This consultation is awaiting administrator payment verification. Meeting access will unlock once payment is confirmed and scheduled.',
      code: 'PAYMENT_PENDING',
    };
  }

  // 2. Client verification
  const isClientById = Boolean(booking.user_id && booking.user_id === user.id);
  const isClientByEmail = Boolean(userEmail && bookingEmail && userEmail === bookingEmail);

  if (isClientById || isClientByEmail) {
    return { authorized: true, role: 'client' };
  }

  // 3. Consultant verification
  const isConsultantByDirectId = Boolean(booking.consultant_id && booking.consultant_id === user.id);
  const isConsultantById = Boolean(consultant?.user_id && consultant.user_id === user.id);
  const isConsultantByEmail = Boolean(userEmail && consultantEmail && userEmail === consultantEmail);

  if (isConsultantByDirectId || isConsultantById || isConsultantByEmail) {
    return { authorized: true, role: 'consultant' };
  }

  return {
    authorized: false,
    role: null,
    reason: 'Access denied: Only the scheduled client and assigned consultant are permitted to access this meeting.',
    code: 'UNAUTHORIZED_PARTICIPANT',
  };
}

/* ==========================================================================
   CONSULTANT-CONFIRMED FOLLOW-UP WORKFLOW UTILITIES
   ========================================================================== */

export type FollowUpStatus =
  | 'pending_consultant'
  | 'alternative_proposed'
  | 'confirmed'
  | 'declined'
  | 'completed'
  | 'expired';

export const FOLLOW_UP_STATUS_LABELS: Record<FollowUpStatus, string> = {
  pending_consultant: 'Pending Consultant Response',
  alternative_proposed: 'Alternative Time Proposed',
  confirmed: 'Confirmed',
  declined: 'Declined',
  completed: 'Completed',
  expired: 'Expired',
};

export interface FollowUpRequest {
  id: string;
  booking_id: string;
  client_id?: string | null;
  client_name?: string | null;
  client_email?: string | null;
  consultant_id: string;
  consultant_name?: string | null;
  consultant_email?: string | null;
  meeting_room_id: string;
  reason: string;
  preferred_date: string;
  preferred_time: string;
  alternative_date?: string | null;
  alternative_time?: string | null;
  consultant_note?: string | null;
  confirmed_date?: string | null;
  confirmed_time?: string | null;
  declined_reason?: string | null;
  status: FollowUpStatus;
  rejoin_deadline: string;
  client_notified_at?: string | null;
  consultant_notified_at?: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Robustly parses a date string and time string into a valid Date object.
 */
export function parseFollowUpDateTime(dateStr: string, timeStr?: string | null): Date {
  const canonical = parseBookingDateTime(dateStr, timeStr);
  if (canonical && !isNaN(canonical.getTime())) {
    return canonical;
  }

  const { hours, minutes } = parseTimeString(timeStr);
  if (!dateStr) return new Date();

  if (dateStr.includes('T')) {
    const d = new Date(dateStr);
    d.setHours(hours, minutes, 0, 0);
    return d;
  }

  const parts = dateStr.split('-');
  if (parts.length === 3) {
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    return new Date(Date.UTC(year, month, day, hours, minutes, 0) - APP_TIMEZONE_OFFSET_MS);
  }

  const fallback = new Date(`${dateStr}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00+05:30`);
  return isNaN(fallback.getTime()) ? new Date() : fallback;
}

export interface TimingValidationResult {
  valid: boolean;
  targetDateTime?: Date;
  error?: string;
  code?: 'PAST_TIME' | 'EXCEEDS_DEADLINE' | 'INVALID_DATE' | 'OK';
}

/**
 * Validates that a proposed follow-up date and time:
 * 1. Is valid and not in the past relative to referenceNow.
 * 2. Strictly falls within the authoritative 7-day rejoin eligibility window (target <= rejoinDeadline).
 * 3. Never extends or bypasses the deadline.
 */
export function validateFollowUpTiming(
  dateStr: string,
  timeStr: string,
  rejoinDeadline: Date,
  referenceNow: Date = new Date()
): TimingValidationResult {
  if (!dateStr || !dateStr.trim()) {
    return { valid: false, error: 'A valid follow-up date is required.', code: 'INVALID_DATE' };
  }

  const target = parseFollowUpDateTime(dateStr, timeStr);
  if (isNaN(target.getTime())) {
    return { valid: false, error: 'Invalid date or time format provided.', code: 'INVALID_DATE' };
  }

  const targetMs = target.getTime();
  const nowMs = referenceNow.getTime();
  const deadlineMs = rejoinDeadline.getTime();

  // Ensure scheduled follow-up is not in the past (allow a 5-minute buffer for form submission delay)
  if (targetMs < nowMs - 5 * 60 * 1000) {
    return {
      valid: false,
      targetDateTime: target,
      error: 'Proposed follow-up date and time cannot be in the past.',
      code: 'PAST_TIME',
    };
  }

  // Ensure target strictly falls within the 7-day window
  if (targetMs > deadlineMs) {
    const formattedDeadline = rejoinDeadline.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    return {
      valid: false,
      targetDateTime: target,
      error: `Proposed follow-up date and time must fall within the 7-day eligibility window expiring on ${formattedDeadline}.`,
      code: 'EXCEEDS_DEADLINE',
    };
  }

  return {
    valid: true,
    targetDateTime: target,
    code: 'OK',
  };
}

/**
 * Evaluates whether a booking is currently eligible for a follow-up request.
 */
export function checkBookingFollowUpEligibility(
  booking: {
    date: string;
    time?: string | null;
    session_duration?: number | null;
    status?: string | null;
    payment_status?: string | null;
    meeting_started_at?: string | null;
    meeting_ended_at?: string | null;
  },
  referenceNow: Date = new Date()
): {
  eligible: boolean;
  reason?: string;
  rejoinDeadline: Date;
  daysRemaining: number;
} {
  const eligibility = calculateRejoinEligibility(booking, referenceNow);

  if (booking.status === 'cancelled' || booking.status === 'rejected' || booking.payment_status === 'rejected') {
    return {
      eligible: false,
      reason: 'This consultation was cancelled or rejected and is ineligible for follow-up.',
      rejoinDeadline: eligibility.rejoinDeadline,
      daysRemaining: 0,
    };
  }

  if (eligibility.sessionStatus === 'upcoming' && booking.status !== 'completed' && !booking.meeting_ended_at) {
    return {
      eligible: false,
      reason: 'The original consultation session has not taken place yet.',
      rejoinDeadline: eligibility.rejoinDeadline,
      daysRemaining: eligibility.rejoinDaysRemaining,
    };
  }

  if (eligibility.sessionStatus === 'expired') {
    return {
      eligible: false,
      reason: 'The 7-day follow-up eligibility window for this consultation has expired.',
      rejoinDeadline: eligibility.rejoinDeadline,
      daysRemaining: 0,
    };
  }

  // Must be in rejoin_eligible status or completed
  return {
    eligible: eligibility.sessionStatus === 'rejoin_eligible' || eligibility.sessionStatus === 'live' || booking.status === 'completed',
    reason: undefined,
    rejoinDeadline: eligibility.rejoinDeadline,
    daysRemaining: eligibility.rejoinDaysRemaining,
  };
}

/* ==========================================================================
   PARTICIPANT JOIN HISTORY & ACTION LABEL DETERMINATION
   ========================================================================== */

export interface ParticipantJoinRecord {
  bookingId: string;
  participantId?: string | null;
  participantEmail?: string | null;
  role?: string | null;
  firstJoinedAt: string;
  lastJoinedAt: string;
  joinCount: number;
}

const LOCAL_JOIN_PREFIX = 'foundarly_meeting_joined_';

/**
 * Returns consistent storage key for participant join history
 */
export function getParticipantJoinStorageKey(
  bookingId: string,
  participantId?: string | null
): string {
  const cleanBooking = (bookingId || '').trim().replace(/^foundarly-/, '');
  const cleanParticipant = (participantId || 'unknown').trim().toLowerCase();
  return `${LOCAL_JOIN_PREFIX}${cleanBooking}_${cleanParticipant}`;
}

/**
 * Checks whether a specific participant has previously joined this meeting in local client history.
 * Isolates participants by ID, email, or role so a client join does not mark a consultant as joined.
 */
export function hasParticipantJoinedLocal(
  bookingId: string,
  participantId?: string | null,
  participantEmail?: string | null,
  role?: string | null
): boolean {
  if (typeof window === 'undefined' || !window.localStorage || !bookingId) {
    return false;
  }
  const cleanBooking = (bookingId || '').trim().replace(/^foundarly-/, '');
  if (!cleanBooking) return false;

  try {
    // 1. Check by participant ID (e.g. Supabase Auth UUID)
    if (participantId && participantId.trim()) {
      const keyId = `${LOCAL_JOIN_PREFIX}${cleanBooking}_${participantId.trim().toLowerCase()}`;
      if (window.localStorage.getItem(keyId)) return true;
    }

    // 2. Check by participant email
    if (participantEmail && participantEmail.trim()) {
      const keyEmail = `${LOCAL_JOIN_PREFIX}${cleanBooking}_${participantEmail.trim().toLowerCase()}`;
      if (window.localStorage.getItem(keyEmail)) return true;
    }

    // 3. Check by participant role for this specific booking (e.g. role_client vs role_consultant)
    if (role && (role === 'client' || role === 'consultant')) {
      const keyRole = `${LOCAL_JOIN_PREFIX}${cleanBooking}_role_${role.toLowerCase()}`;
      if (window.localStorage.getItem(keyRole)) return true;
    }

    return false;
  } catch {
    return false;
  }
}

/**
 * Records in local client history that a participant has joined the meeting.
 * Sets specific entries for ID, email, and role for reliable lookup across refreshes.
 */
export function recordParticipantJoinLocal(
  bookingId: string,
  participantId?: string | null,
  participantEmail?: string | null,
  role?: string | null
): void {
  if (typeof window === 'undefined' || !window.localStorage || !bookingId) {
    return;
  }
  const cleanBooking = (bookingId || '').trim().replace(/^foundarly-/, '');
  if (!cleanBooking) return;

  try {
    const nowIso = new Date().toISOString();
    const cleanId = participantId?.trim().toLowerCase() || null;
    const cleanEmail = participantEmail?.trim().toLowerCase() || null;
    const cleanRole = role?.trim().toLowerCase() || null;

    const baseKey = cleanId
      ? `${LOCAL_JOIN_PREFIX}${cleanBooking}_${cleanId}`
      : (cleanEmail ? `${LOCAL_JOIN_PREFIX}${cleanBooking}_${cleanEmail}` : null);

    let existingRecord: ParticipantJoinRecord | null = null;
    if (baseKey) {
      const raw = window.localStorage.getItem(baseKey);
      if (raw) {
        try { existingRecord = JSON.parse(raw); } catch { existingRecord = null; }
      }
    }

    const record: ParticipantJoinRecord = {
      bookingId: cleanBooking,
      participantId: cleanId || existingRecord?.participantId || null,
      participantEmail: cleanEmail || existingRecord?.participantEmail || null,
      role: cleanRole || existingRecord?.role || null,
      firstJoinedAt: existingRecord?.firstJoinedAt || nowIso,
      lastJoinedAt: nowIso,
      joinCount: (existingRecord?.joinCount || 0) + 1,
    };
    const recordStr = JSON.stringify(record);

    if (cleanId) {
      window.localStorage.setItem(`${LOCAL_JOIN_PREFIX}${cleanBooking}_${cleanId}`, recordStr);
    }
    if (cleanEmail) {
      window.localStorage.setItem(`${LOCAL_JOIN_PREFIX}${cleanBooking}_${cleanEmail}`, recordStr);
    }
    if (cleanRole && (cleanRole === 'client' || cleanRole === 'consultant')) {
      window.localStorage.setItem(`${LOCAL_JOIN_PREFIX}${cleanBooking}_role_${cleanRole}`, recordStr);
    }
  } catch (err) {
    console.warn('[MeetingRejoin] Failed to save participant join in localStorage:', err);
  }
}

/**
 * Formats a rejoin deadline into an authoritative, human-readable date & time
 * e.g., "October 28, 2026 at 3:30 PM UTC"
 */
export function formatRejoinExpiryDateTime(dateInput: Date | string): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (!d || isNaN(d.getTime())) return 'Within 7 days';

  return d.toLocaleString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

/**
 * Authoritatively determines whether the meeting action should display "Join Meeting" or "Rejoin Meeting".
 * 
 * Rules:
 * - If the participant has NEVER joined before: always "Join Meeting".
 * - If the participant has PREVIOUSLY joined and is returning: "Rejoin Meeting".
 */
export function getMeetingActionLabel(options: {
  hasJoined: boolean;
  isConnecting?: boolean;
  isFollowUp?: boolean;
  variant?: 'button' | 'lobby' | 'dashboard';
  daysRemaining?: number;
}): string {
  const { hasJoined, isConnecting, isFollowUp, variant, daysRemaining } = options;

  if (isConnecting) {
    return 'Connecting to Room...';
  }

  if (variant === 'dashboard') {
    const daysSuffix = typeof daysRemaining === 'number' && daysRemaining > 0 ? ` (${daysRemaining}d left)` : '';
    if (hasJoined) {
      return `Rejoin Meeting${daysSuffix}`;
    }
    return `Join Meeting${daysSuffix}`;
  }

  if (isFollowUp) {
    return hasJoined ? 'Rejoin Confirmed Follow-up' : 'Join Confirmed Follow-up Call';
  }

  return hasJoined ? 'Rejoin Meeting' : 'Join Meeting';
}

