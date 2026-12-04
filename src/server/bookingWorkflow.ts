import {
  validateUUID,
  validateDate,
  validateTime,
  sanitizeString,
} from '../utils/security.js';
import {
  isSlotInPast,
  normalizeTimeSlot,
} from '../utils/timeSlots.js';
import {
  getCanonicalBookingStatus,
  hasConfirmedSchedule,
} from '../utils/bookingLifecycle.js';
import {
  EmailBookingData,
  EmailBookingRejectedData,
  generateUserEmailHTML,
  generateUserEmailText,
  generateConsultantEmailHTML,
  generateConsultantEmailText,
  generateBookingRejectedEmailHTML,
  generateBookingRejectedEmailText,
} from '../utils/emailTemplates.js';

export interface WorkflowEmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}

export interface WorkflowSendEmailResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

export interface BookingWorkflowDeps {
  getBookingById: (id: string) => Promise<any | null>;
  updateBooking: (id: string, fields: Record<string, any>) => Promise<any>;
  markUpiPaymentsStatus: (
    bookingId: string,
    status: 'verified' | 'rejected',
    adminId: string | null,
    notes: string
  ) => Promise<void>;
  getLatestUpiPaymentPhone: (bookingId: string) => Promise<string | null>;
  findConflictingBooking: (
    consultantId: string,
    date: string,
    normalizedTime: string,
    excludeBookingId: string
  ) => Promise<any | null>;
  sendEmail: (msg: WorkflowEmailMessage) => Promise<WorkflowSendEmailResult>;
  isEmailConfigured: () => boolean;
  siteUrl: string;
  now?: () => Date;
}

export interface WorkflowActionResponse<T = any> {
  statusCode: number;
  body: {
    success: boolean;
    message?: string;
    error?: string;
    code?: string;
    idempotent?: boolean;
    isReschedule?: boolean;
    booking?: T;
    emailDelivery?: {
      configured: boolean;
      consultantSent: boolean;
      consultantStatus?: 'sent' | 'failed' | 'pending' | 'skipped';
      consultantSkipped?: boolean;
      consultantMessageId?: string | null;
      consultantError?: string;
      clientSent: boolean;
      clientStatus?: 'sent' | 'failed' | 'pending' | 'skipped';
      clientSkipped?: boolean;
      clientMessageId?: string | null;
      clientError?: string;
    };
  };
}

function buildMeetingUrl(siteUrl: string, roomId: string): string {
  const cleanSite = (siteUrl || 'https://www.foundarlybusinessworld.in').replace(/\/+$/, '');
  return `${cleanSite}/meeting/${roomId}`;
}

function getConsultantInfo(booking: any): {
  name: string;
  email: string | null;
} {
  const c = Array.isArray(booking?.consultants) ? booking.consultants[0] : booking?.consultants;
  return {
    name: c?.name || booking?.consultant_name || 'Consultant',
    email: c?.email ? String(c.email).trim().toLowerCase() : null,
  };
}

/**
 * Step 1 of Admin Workflow:
 * Approves a pending booking (after reviewing payment) and transitions it to:
 *   Approved – Awaiting Schedule (`approved_awaiting_schedule`).
 *
 * Strictly guarantees:
 * - Meeting room is NOT activated yet (`meeting_room_id` stays null unless already scheduled).
 * - Scheduled confirmation emails are NOT dispatched until admin enters and saves a date & time.
 */
export async function approveBookingWorkflow(
  deps: BookingWorkflowDeps,
  params: {
    bookingId: string;
    adminUserId: string | null;
    adminNotes?: string;
  }
): Promise<WorkflowActionResponse> {
  const { bookingId, adminUserId, adminNotes } = params;

  if (!validateUUID(bookingId)) {
    return {
      statusCode: 400,
      body: { success: false, error: 'Invalid booking ID', code: 'INVALID_BOOKING_ID' },
    };
  }

  const booking = await deps.getBookingById(bookingId);
  if (!booking) {
    return {
      statusCode: 404,
      body: { success: false, error: 'Booking not found', code: 'BOOKING_NOT_FOUND' },
    };
  }

  const canonical = getCanonicalBookingStatus(booking);

  if (canonical === 'rejected' || canonical === 'cancelled') {
    return {
      statusCode: 409,
      body: {
        success: false,
        error: 'Cannot approve a rejected or cancelled booking.',
        code: 'INVALID_STATUS_TRANSITION',
      },
    };
  }

  if (canonical === 'completed') {
    return {
      statusCode: 409,
      body: {
        success: false,
        error: 'This booking has already been completed.',
        code: 'ALREADY_COMPLETED',
      },
    };
  }

  if (canonical === 'meeting_scheduled') {
    return {
      statusCode: 200,
      body: {
        success: true,
        idempotent: true,
        message: 'Booking is already approved and scheduled.',
        booking,
      },
    };
  }

  const rawStatus = (booking.status || '').toLowerCase().trim();
  const paymentStatus = (booking.payment_status || '').toLowerCase().trim();
  const upiStatus = (booking.upi_payment?.status || '').toLowerCase().trim();
  const hasPersistedApproval =
    rawStatus === 'approved_awaiting_schedule' &&
    paymentStatus === 'paid' &&
    Boolean(booking.approved_at) &&
    (!booking.upi_payment || upiStatus === 'verified');

  if (canonical === 'approved_awaiting_schedule' && hasPersistedApproval) {
    return {
      statusCode: 200,
      body: {
        success: true,
        idempotent: true,
        message: 'Booking is already approved and awaiting meeting scheduling.',
        booking,
      },
    };
  }

  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();
  const cleanNotes = adminNotes ? sanitizeString(adminNotes) : 'Payment verified & booking approved — awaiting manual schedule';
  const validAdminUuid = adminUserId && validateUUID(adminUserId) ? adminUserId : null;

  const updated = await deps.updateBooking(bookingId, {
    status: 'approved_awaiting_schedule',
    payment_status: 'paid',
    meeting_room_id: null,
    approved_at: booking.approved_at || booking.upi_payment?.verified_at || nowIso,
    approved_by: booking.approved_by || booking.upi_payment?.verified_by || validAdminUuid,
    updated_at: nowIso,
  });

  if (!updated) {
    return {
      statusCode: 500,
      body: {
        success: false,
        error: 'Failed to persist booking approval state.',
        code: 'APPROVAL_PERSISTENCE_FAILED',
      },
    };
  }

  await deps.markUpiPaymentsStatus(bookingId, 'verified', adminUserId, cleanNotes);

  return {
    statusCode: 200,
    body: {
      success: true,
      message: 'Booking approved and moved to Approved – Awaiting Schedule. Contact the consultant and client to confirm date & time.',
      booking: updated,
    },
  };
}

/**
 * Rejects a booking (payment invalid or booking declined), keeping payment_status and upi_payments consistent.
 * Safely sends client rejection notification without rolling back rejection if SMTP fails.
 */
export async function rejectBookingWorkflow(
  deps: BookingWorkflowDeps,
  params: {
    bookingId: string;
    adminUserId: string | null;
    reason?: string;
    notifyClient?: boolean;
  }
): Promise<WorkflowActionResponse> {
  const { bookingId, adminUserId, reason, notifyClient = true } = params;

  if (!validateUUID(bookingId)) {
    return {
      statusCode: 400,
      body: { success: false, error: 'Invalid booking ID', code: 'INVALID_BOOKING_ID' },
    };
  }

  const booking = await deps.getBookingById(bookingId);
  if (!booking) {
    return {
      statusCode: 404,
      body: { success: false, error: 'Booking not found', code: 'BOOKING_NOT_FOUND' },
    };
  }

  const canonical = getCanonicalBookingStatus(booking);
  if (canonical === 'completed') {
    return {
      statusCode: 409,
      body: {
        success: false,
        error: 'Completed consultations cannot be rejected.',
        code: 'INVALID_STATUS_TRANSITION',
      },
    };
  }

  const cleanReason = reason ? sanitizeString(reason) : 'Payment verification failed or booking declined by administrator.';
  if (canonical === 'rejected') {
    return {
      statusCode: 200,
      body: {
        success: true,
        idempotent: true,
        message: 'Booking is already rejected.',
        booking,
      },
    };
  }

  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();
  const updated = await deps.updateBooking(bookingId, {
    status: 'rejected',
    payment_status: 'rejected',
    rejection_reason: cleanReason,
    updated_at: nowIso,
  });

  await deps.markUpiPaymentsStatus(bookingId, 'rejected', adminUserId, cleanReason);

  let clientSent = false;
  let clientError: string | undefined;
  let clientMessageId: string | null = null;
  const emailConfigured = deps.isEmailConfigured();

  if (notifyClient && emailConfigured && booking.email) {
    try {
      const consultant = getConsultantInfo(booking);
      const rejectPayload: EmailBookingRejectedData = {
        bookingId: booking.id,
        userName: booking.name || 'Client',
        userEmail: booking.email,
        consultantName: consultant.name,
        date: booking.date || null,
        time: booking.time || null,
        reason: cleanReason,
        supportUrl: deps.siteUrl,
      };
      const mailRes = await deps.sendEmail({
        to: booking.email,
        subject: `Consultation Booking Update: ${consultant.name} | Foundarly`,
        html: generateBookingRejectedEmailHTML(rejectPayload),
        text: generateBookingRejectedEmailText(rejectPayload),
      });
      clientSent = mailRes.success;
      clientMessageId = mailRes.messageId || null;
      if (!mailRes.success) {
        clientError = mailRes.error || 'Failed to send rejection email';
      }
    } catch (err: any) {
      clientError = err?.message || 'Unexpected error dispatching rejection email';
    }
  }

  return {
    statusCode: 200,
    body: {
      success: true,
      message: 'Booking rejected and payment marked invalid.',
      booking: updated,
      emailDelivery: {
        configured: emailConfigured,
        consultantSent: false,
        consultantSkipped: true,
        clientSent,
        clientMessageId,
        clientError,
      },
    },
  };
}

/**
 * Step 2 of Admin Workflow:
 * Saves confirmed meeting date & time (initial schedule OR admin reschedule) after manual
 * phone coordination with consultant & client.
 *
 * Guarantees:
 * - Booking must be approved/paid (`approved_awaiting_schedule`, `scheduled`, or legacy `confirmed`).
 * - Prevents double-booking the consultant at the same date & normalized time.
 * - Prevents duplicate email/scheduling when exact same date & time are submitted twice.
 * - Saves schedule cleanly even if SMTP email fails (never loses booking or schedule!).
 */
export async function scheduleBookingWorkflow(
  deps: BookingWorkflowDeps,
  params: {
    bookingId: string;
    adminUserId: string | null;
    date: string;
    time: string;
    adminNotes?: string;
    notes?: string;
    expectedScheduleVersion?: number;
    sendClientEmail?: boolean;
    sendEmails?: boolean;
  }
): Promise<WorkflowActionResponse> {
  const {
    bookingId,
    adminUserId,
    date,
    time,
    adminNotes,
    notes,
    expectedScheduleVersion,
    sendClientEmail,
    sendEmails,
  } = params;
  const effectiveAdminNotes = adminNotes ?? notes;
  const shouldSendClientEmail = sendClientEmail !== undefined ? sendClientEmail : (sendEmails ?? true);

  if (!validateUUID(bookingId)) {
    return {
      statusCode: 400,
      body: { success: false, error: 'Invalid booking ID', code: 'INVALID_BOOKING_ID' },
    };
  }

  const cleanDate = typeof date === 'string' ? date.trim() : '';
  const rawTime = typeof time === 'string' ? time.trim() : '';

  if (!validateDate(cleanDate)) {
    return {
      statusCode: 400,
      body: { success: false, error: 'Valid meeting date (YYYY-MM-DD) is required.', code: 'INVALID_DATE' },
    };
  }

  if (!rawTime || rawTime.toLowerCase() === 'flexible' || !validateTime(rawTime)) {
    return {
      statusCode: 400,
      body: { success: false, error: 'Valid confirmed meeting time is required (e.g. 10:30 AM or 14:30).', code: 'INVALID_TIME' },
    };
  }

  const normalizedTime = normalizeTimeSlot(rawTime);
  const now = deps.now ? deps.now() : new Date();

  // Admin manual coordination has a 0-minute booking lead buffer (any strict future IST instant is valid)
  if (isSlotInPast(cleanDate, normalizedTime, now, 0)) {
    return {
      statusCode: 400,
      body: {
        success: false,
        error: 'Confirmed meeting date and time must be in the future (IST).',
        code: 'PAST_SCHEDULE',
      },
    };
  }

  const booking = await deps.getBookingById(bookingId);
  if (!booking) {
    return {
      statusCode: 404,
      body: { success: false, error: 'Booking not found', code: 'BOOKING_NOT_FOUND' },
    };
  }

  const canonical = getCanonicalBookingStatus(booking, now);
  if (canonical === 'pending_approval') {
    return {
      statusCode: 409,
      body: {
        success: false,
        error: 'Booking must be approved by an admin before scheduling a meeting date and time.',
        code: 'APPROVAL_REQUIRED',
      },
    };
  }

  if (canonical === 'rejected' || canonical === 'cancelled' || canonical === 'completed') {
    return {
      statusCode: 409,
      body: {
        success: false,
        error: `Cannot schedule or reschedule a ${canonical} booking.`,
        code: 'INVALID_STATUS_TRANSITION',
      },
    };
  }

  const paymentStatus = (booking.payment_status || '').toLowerCase().trim();
  const upiStatus = (booking.upi_payment?.status || '').toLowerCase().trim();
  const isPaymentVerified = paymentStatus === 'paid' || upiStatus === 'verified';
  if (!isPaymentVerified) {
    return {
      statusCode: 409,
      body: {
        success: false,
        error: 'Payment must be verified before confirming a meeting schedule.',
        code: 'PAYMENT_NOT_VERIFIED',
      },
    };
  }

  const currentVersion = Number(booking.schedule_version || 0);
  if (
    typeof expectedScheduleVersion === 'number' &&
    Number.isFinite(expectedScheduleVersion) &&
    expectedScheduleVersion !== currentVersion
  ) {
    return {
      statusCode: 409,
      body: {
        success: false,
        error: 'This booking schedule was already updated by another session. Please refresh and try again.',
        code: 'STALE_SCHEDULE_VERSION',
      },
    };
  }

  const existingNormalizedTime = hasConfirmedSchedule(booking)
    ? normalizeTimeSlot(String(booking.time))
    : null;
  const isReschedule = canonical === 'meeting_scheduled' && hasConfirmedSchedule(booking);

  // Idempotent guard: exact same confirmed date & time already scheduled -> do not duplicate emails or versions
  if (
    isReschedule &&
    booking.date === cleanDate &&
    existingNormalizedTime === normalizedTime
  ) {
    return {
      statusCode: 200,
      body: {
        success: true,
        idempotent: true,
        isReschedule: false,
        message: 'Meeting schedule is already saved for this exact date and time.',
        booking,
        emailDelivery: {
          configured: deps.isEmailConfigured(),
          consultantSent: false,
          consultantSkipped: true,
          clientSent: false,
          clientSkipped: true,
        },
      },
    };
  }

  // Conflict check against consultant's other scheduled bookings
  const conflict = await deps.findConflictingBooking(
    booking.consultant_id,
    cleanDate,
    normalizedTime,
    bookingId
  );
  if (conflict) {
    return {
      statusCode: 409,
      body: {
        success: false,
        error: `Consultant already has a scheduled consultation on ${cleanDate} at ${normalizedTime}.`,
        code: 'CONSULTANT_SLOT_CONFLICT',
      },
    };
  }

  const nowIso = now.toISOString();
  const nextVersion = currentVersion + 1;
  const meetingRoomId = booking.meeting_room_id || `foundarly-${booking.id}`;
  const cleanNotes = effectiveAdminNotes
    ? sanitizeString(effectiveAdminNotes)
    : booking.admin_schedule_notes || null;
  const validAdminUuid = adminUserId && validateUUID(adminUserId) ? adminUserId : null;

  const scheduleUpdateFields: Record<string, any> = {
    status: 'scheduled',
    payment_status: 'paid',
    date: cleanDate,
    time: normalizedTime,
    meeting_room_id: meetingRoomId,
    approved_at: booking.approved_at || booking.upi_payment?.verified_at || nowIso,
    approved_by: booking.approved_by || booking.upi_payment?.verified_by || validAdminUuid,
    scheduled_at: nowIso,
    scheduled_by: validAdminUuid,
    schedule_version: nextVersion,
    admin_schedule_notes: cleanNotes,
    consultant_email_status: 'pending',
    consultant_email_message_id: null,
    consultant_email_error: null,
    client_email_status: shouldSendClientEmail ? 'pending' : 'skipped',
    client_email_message_id: null,
    client_email_error: null,
    updated_at: nowIso,
  };
  if (isReschedule) {
    scheduleUpdateFields.client_notified_at = null;
    scheduleUpdateFields.meeting_started_at = null;
    scheduleUpdateFields.meeting_ended_at = null;
    if (!booking.original_date && booking.date) {
      scheduleUpdateFields.original_date = booking.date;
    }
    if (!booking.original_time && booking.time) {
      scheduleUpdateFields.original_time = booking.time;
    }
  }

  let updatedBooking: any;
  try {
    updatedBooking = await deps.updateBooking(bookingId, scheduleUpdateFields);
  } catch (err: any) {
    const errMsg = (err?.message || '').toLowerCase();
    if (
      err?.code === 'CONSULTANT_SLOT_CONFLICT' ||
      err?.code === '23505' ||
      errMsg.includes('idx_bookings_no_double_booking')
    ) {
      return {
        statusCode: 409,
        body: {
          success: false,
          error: `Consultant already has a scheduled consultation on ${cleanDate} at ${normalizedTime}.`,
          code: 'CONSULTANT_SLOT_CONFLICT',
        },
      };
    }
    throw err;
  }

  if (booking.upi_payment && upiStatus !== 'verified') {
    await deps.markUpiPaymentsStatus(
      bookingId,
      'verified',
      adminUserId,
      cleanNotes || 'Payment verified & meeting scheduled by administrator'
    );
  }

  // Safe email dispatch (failures are captured cleanly without rolling back saved schedule)
  const consultant = getConsultantInfo(updatedBooking?.consultants ? updatedBooking : booking);
  const clientPhone = await deps.getLatestUpiPaymentPhone(bookingId);
  const meetingLink = buildMeetingUrl(deps.siteUrl, meetingRoomId);
  const emailConfigured = deps.isEmailConfigured();

  const emailPayload: EmailBookingData = {
    bookingId: booking.id,
    userName: booking.name || 'Client',
    userEmail: (booking.email || '').trim().toLowerCase(),
    clientPhone,
    consultantName: consultant.name,
    consultantEmail: consultant.email,
    date: cleanDate,
    time: normalizedTime,
    duration: Number(booking.session_duration) || 60,
    meetingLink,
    meetingRoomId,
    price: booking.session_price ?? undefined,
    message: booking.message ?? null,
    isReschedule,
    previousDate: isReschedule ? booking.date : null,
    previousTime: isReschedule ? booking.time : null,
  };

  let consultantSent = false;
  let consultantStatus: 'sent' | 'failed' | 'pending' | 'skipped' = 'pending';
  let consultantMessageId: string | null = null;
  let consultantError: string | undefined;

  let clientSent = false;
  let clientStatus: 'sent' | 'failed' | 'pending' | 'skipped' = shouldSendClientEmail ? 'pending' : 'skipped';
  let clientMessageId: string | null = null;
  let clientError: string | undefined;
  let clientSkipped = !shouldSendClientEmail;

  const trackingUpdates: Record<string, any> = {};

  const notifiedVersion = Number(booking.consultant_notified_version || 0);
  const shouldSendConsultant = Boolean(
    consultant.email &&
    consultant.email.includes('@') &&
    notifiedVersion < nextVersion
  );

  if (!emailConfigured) {
    consultantStatus = 'failed';
    consultantError = 'SMTP email service is not configured on the server; schedule was saved safely.';
    trackingUpdates.consultant_email_status = 'failed';
    trackingUpdates.consultant_email_error = consultantError;
    if (shouldSendClientEmail) {
      clientStatus = 'failed';
      clientError = consultantError;
      trackingUpdates.client_email_status = 'failed';
      trackingUpdates.client_email_error = clientError;
    }
  } else {
    if (shouldSendConsultant && consultant.email) {
      try {
        const consSubject = isReschedule
          ? `Consultation Rescheduled: ${emailPayload.userName} (${cleanDate} at ${normalizedTime}) | Foundarly`
          : `Confirmed Consultation Scheduled: ${emailPayload.userName} (${cleanDate} at ${normalizedTime}) | Foundarly`;
        const consRes = await deps.sendEmail({
          to: consultant.email,
          subject: consSubject,
          html: generateConsultantEmailHTML(emailPayload),
          text: generateConsultantEmailText(emailPayload),
        });
        if (consRes.success) {
          consultantSent = true;
          consultantStatus = 'sent';
          consultantMessageId = consRes.messageId || null;
          trackingUpdates.consultant_notified_at = nowIso;
          trackingUpdates.consultant_notified_version = nextVersion;
          trackingUpdates.consultant_email_status = 'sent';
          trackingUpdates.consultant_email_message_id = consultantMessageId;
          trackingUpdates.consultant_email_error = null;
        } else {
          consultantStatus = 'failed';
          consultantError = consRes.error || 'Failed to deliver email to consultant';
          trackingUpdates.consultant_email_status = 'failed';
          trackingUpdates.consultant_email_error = consultantError;
        }
      } catch (err: any) {
        consultantStatus = 'failed';
        consultantError = err?.message || 'Unexpected SMTP error sending consultant email';
        trackingUpdates.consultant_email_status = 'failed';
        trackingUpdates.consultant_email_error = consultantError;
      }
    } else if (!consultant.email || !consultant.email.includes('@')) {
      consultantStatus = 'failed';
      consultantError = 'Consultant email address is missing on consultant profile.';
      trackingUpdates.consultant_email_status = 'failed';
      trackingUpdates.consultant_email_error = consultantError;
    } else {
      consultantStatus = 'sent';
    }

    if (shouldSendClientEmail && emailPayload.userEmail && emailPayload.userEmail.includes('@')) {
      try {
        const clientSubject = isReschedule
          ? `Consultation Rescheduled: ${consultant.name} on ${cleanDate} at ${normalizedTime} | Foundarly`
          : `Booking Confirmation – Your Foundarly Consultation with ${consultant.name} Is Scheduled`;
        const clientRes = await deps.sendEmail({
          to: emailPayload.userEmail,
          subject: clientSubject,
          html: generateUserEmailHTML(emailPayload),
          text: generateUserEmailText(emailPayload),
        });
        if (clientRes.success) {
          clientSent = true;
          clientStatus = 'sent';
          clientMessageId = clientRes.messageId || null;
          trackingUpdates.client_notified_at = nowIso;
          trackingUpdates.client_notified_version = nextVersion;
          trackingUpdates.client_email_status = 'sent';
          trackingUpdates.client_email_message_id = clientMessageId;
          trackingUpdates.client_email_error = null;
        } else {
          clientStatus = 'failed';
          clientError = clientRes.error || 'Failed to deliver email to client';
          trackingUpdates.client_email_status = 'failed';
          trackingUpdates.client_email_error = clientError;
        }
      } catch (err: any) {
        clientStatus = 'failed';
        clientError = err?.message || 'Unexpected SMTP error sending client email';
        trackingUpdates.client_email_status = 'failed';
        trackingUpdates.client_email_error = clientError;
      }
    } else if (shouldSendClientEmail) {
      clientSkipped = true;
      clientStatus = 'failed';
      clientError = 'Client email address is missing or invalid.';
      trackingUpdates.client_email_status = 'failed';
      trackingUpdates.client_email_error = clientError;
    }
  }

  let finalBooking = updatedBooking || booking;
  if (Object.keys(trackingUpdates).length > 0) {
    try {
      const persisted = await deps.updateBooking(bookingId, trackingUpdates);
      if (persisted) {
        finalBooking = persisted;
      }
    } catch (trackErr) {
      console.warn('[Booking Workflow] Non-fatal warning saving email tracking metadata:', trackErr);
      finalBooking = { ...finalBooking, ...trackingUpdates };
    }
  }

  return {
    statusCode: 200,
    body: {
      success: true,
      isReschedule,
      message: isReschedule
        ? 'Meeting schedule updated successfully.'
        : 'Meeting schedule saved successfully.',
      booking: {
        ...finalBooking,
        status: 'scheduled',
        date: cleanDate,
        time: normalizedTime,
        meeting_room_id: meetingRoomId,
        schedule_version: nextVersion,
      },
      emailDelivery: {
        configured: emailConfigured,
        consultantSent,
        consultantStatus,
        consultantMessageId,
        consultantError,
        clientSent,
        clientStatus,
        clientSkipped,
        clientMessageId,
        clientError,
      },
    },
  };
}

/**
 * Retries or resends the confirmed schedule email to the consultant, client, or both
 * strictly for already-scheduled bookings, preventing duplicate sends unless forced or retrying a failed/pending send.
 */
export async function resendScheduleEmailWorkflow(
  deps: BookingWorkflowDeps,
  params: {
    bookingId: string;
    recipient?: 'consultant' | 'client' | 'all';
    force?: boolean;
    includeClient?: boolean;
    consultantOnly?: boolean;
  }
): Promise<WorkflowActionResponse> {
  const { bookingId, recipient, force = false, includeClient, consultantOnly } = params;
  const targetMode: 'consultant' | 'client' | 'all' =
    recipient === 'consultant' || recipient === 'client' || recipient === 'all'
      ? recipient
      : consultantOnly
        ? 'consultant'
        : includeClient
          ? 'all'
          : 'consultant';

  const targetConsultant = targetMode === 'consultant' || targetMode === 'all';
  const targetClient = targetMode === 'client' || targetMode === 'all';

  if (!validateUUID(bookingId)) {
    return {
      statusCode: 400,
      body: { success: false, error: 'Invalid booking ID', code: 'INVALID_BOOKING_ID' },
    };
  }

  const booking = await deps.getBookingById(bookingId);
  if (!booking) {
    return {
      statusCode: 404,
      body: { success: false, error: 'Booking not found', code: 'BOOKING_NOT_FOUND' },
    };
  }

  const canonical = getCanonicalBookingStatus(booking);
  if (canonical !== 'meeting_scheduled' || !hasConfirmedSchedule(booking)) {
    return {
      statusCode: 409,
      body: {
        success: false,
        error: 'Schedule notifications can only be sent after a meeting date and time have been saved.',
        code: 'SCHEDULE_REQUIRED',
      },
    };
  }

  const currentVersion = Number(booking.schedule_version || 1);
  const notifiedVersion = Number(booking.consultant_notified_version || 0);
  const consultantExplicitlyFailed = (booking.consultant_email_status || '').toLowerCase().trim() === 'failed';
  const consultantAlreadyNotified =
    notifiedVersion >= currentVersion && currentVersion > 0 && !consultantExplicitlyFailed;

  const clientNotifiedVersion = Number(booking.client_notified_version || 0);
  const clientNotifiedMs = booking.client_notified_at ? new Date(booking.client_notified_at).getTime() : 0;
  const scheduledMs = booking.scheduled_at ? new Date(booking.scheduled_at).getTime() : 0;
  const clientLegacyNotified = Boolean(
    booking.client_notified_at &&
    Number.isFinite(clientNotifiedMs) &&
    clientNotifiedMs > 0 &&
    (!scheduledMs || !Number.isFinite(scheduledMs) || clientNotifiedMs >= scheduledMs)
  );
  const clientExplicitlyFailed = (booking.client_email_status || '').toLowerCase().trim() === 'failed';
  const clientAlreadyNotified =
    ((clientNotifiedVersion >= currentVersion && currentVersion > 0) || clientLegacyNotified) &&
    !clientExplicitlyFailed;

  const shouldSendConsultant = Boolean(targetConsultant && (force || !consultantAlreadyNotified));
  const clientEmailClean = (booking.email || '').trim().toLowerCase();
  const hasValidClientEmail = Boolean(clientEmailClean && clientEmailClean.includes('@'));
  const shouldSendClient = Boolean(targetClient && hasValidClientEmail && (force || !clientAlreadyNotified));

  if (!shouldSendConsultant && !shouldSendClient) {
    const idempotentMessage =
      targetMode === 'client' && !hasValidClientEmail
        ? 'Client email address is missing or invalid.'
        : targetMode === 'client'
          ? 'Client schedule email was already delivered for the current schedule.'
          : targetMode === 'all'
            ? 'Schedule notifications were already delivered for the current schedule.'
            : 'Consultant schedule email was already delivered for the current schedule.';

    return {
      statusCode: 200,
      body: {
        success: true,
        idempotent: true,
        message: idempotentMessage,
        booking,
        emailDelivery: {
          configured: deps.isEmailConfigured(),
          consultantSent: false,
          consultantStatus: consultantAlreadyNotified ? 'sent' : (consultantExplicitlyFailed ? 'failed' : 'pending'),
          consultantSkipped: true,
          consultantMessageId: booking.consultant_email_message_id ?? null,
          clientSent: false,
          clientStatus: clientAlreadyNotified ? 'sent' : (clientExplicitlyFailed ? 'failed' : 'pending'),
          clientSkipped: true,
          clientMessageId: booking.client_email_message_id ?? null,
        },
      },
    };
  }

  if (!deps.isEmailConfigured()) {
    return {
      statusCode: 503,
      body: {
        success: false,
        error: 'SMTP email service is not configured on the server.',
        code: 'EMAIL_NOT_CONFIGURED',
      },
    };
  }

  const consultant = getConsultantInfo(booking);
  if (shouldSendConsultant && (!consultant.email || !consultant.email.includes('@')) && !shouldSendClient) {
    return {
      statusCode: 400,
      body: {
        success: false,
        error: 'Consultant email address is missing on consultant profile.',
        code: 'MISSING_CONSULTANT_EMAIL',
      },
    };
  }

  const meetingRoomId = booking.meeting_room_id || `foundarly-${booking.id}`;
  const meetingLink = buildMeetingUrl(deps.siteUrl, meetingRoomId);
  const clientPhone = await deps.getLatestUpiPaymentPhone(bookingId);
  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  const emailPayload: EmailBookingData = {
    bookingId: booking.id,
    userName: booking.name || 'Client',
    userEmail: clientEmailClean,
    clientPhone,
    consultantName: consultant.name,
    consultantEmail: consultant.email,
    date: booking.date,
    time: booking.time,
    duration: Number(booking.session_duration) || 60,
    meetingLink,
    meetingRoomId,
    price: booking.session_price ?? undefined,
    message: booking.message ?? null,
    isReschedule: currentVersion > 1,
  };

  let consultantSent = false;
  let consultantStatus: 'sent' | 'failed' | 'pending' | 'skipped' = consultantAlreadyNotified
    ? 'sent'
    : (consultantExplicitlyFailed ? 'failed' : 'skipped');
  const consultantSkipped = !shouldSendConsultant;
  let consultantError: string | undefined;
  let consultantMessageId: string | null = booking.consultant_email_message_id ?? null;

  const trackingUpdates: Record<string, any> = {};

  if (shouldSendConsultant) {
    if (!consultant.email || !consultant.email.includes('@')) {
      consultantStatus = 'failed';
      consultantError = 'Consultant email address is missing on consultant profile.';
      trackingUpdates.consultant_email_status = 'failed';
      trackingUpdates.consultant_email_error = consultantError;
    } else {
      try {
        const consRes = await deps.sendEmail({
          to: consultant.email,
          subject: `${currentVersion > 1 ? 'Consultation Rescheduled' : 'Confirmed Consultation Scheduled'}: ${emailPayload.userName} (${booking.date} at ${booking.time}) | Foundarly`,
          html: generateConsultantEmailHTML(emailPayload),
          text: generateConsultantEmailText(emailPayload),
        });
        if (consRes.success) {
          consultantSent = true;
          consultantStatus = 'sent';
          consultantMessageId = consRes.messageId || null;
          trackingUpdates.consultant_notified_at = nowIso;
          trackingUpdates.consultant_notified_version = currentVersion;
          trackingUpdates.consultant_email_status = 'sent';
          trackingUpdates.consultant_email_message_id = consultantMessageId;
          trackingUpdates.consultant_email_error = null;
        } else {
          consultantStatus = 'failed';
          consultantError = consRes.error || 'Failed to send consultant email';
          trackingUpdates.consultant_email_status = 'failed';
          trackingUpdates.consultant_email_error = consultantError;
        }
      } catch (err: any) {
        consultantStatus = 'failed';
        consultantError = err?.message || 'Unexpected SMTP error sending consultant email';
        trackingUpdates.consultant_email_status = 'failed';
        trackingUpdates.consultant_email_error = consultantError;
      }
    }
  }

  let clientSent = false;
  let clientStatus: 'sent' | 'failed' | 'pending' | 'skipped' = clientAlreadyNotified
    ? 'sent'
    : (clientExplicitlyFailed ? 'failed' : 'skipped');
  const clientSkipped = !shouldSendClient;
  let clientError: string | undefined;
  let clientMessageId: string | null = booking.client_email_message_id ?? null;

  if (shouldSendClient) {
    try {
      const clientRes = await deps.sendEmail({
        to: clientEmailClean,
        subject: `${currentVersion > 1 ? 'Consultation Rescheduled' : 'Booking Confirmation – Your Foundarly Consultation'} with ${consultant.name}${currentVersion > 1 ? ` on ${booking.date} at ${booking.time}` : ' Is Scheduled'}`,
        html: generateUserEmailHTML(emailPayload),
        text: generateUserEmailText(emailPayload),
      });
      if (clientRes.success) {
        clientSent = true;
        clientStatus = 'sent';
        clientMessageId = clientRes.messageId || null;
        trackingUpdates.client_notified_at = nowIso;
        trackingUpdates.client_notified_version = currentVersion;
        trackingUpdates.client_email_status = 'sent';
        trackingUpdates.client_email_message_id = clientMessageId;
        trackingUpdates.client_email_error = null;
      } else {
        clientStatus = 'failed';
        clientError = clientRes.error || 'Failed to send client email';
        trackingUpdates.client_email_status = 'failed';
        trackingUpdates.client_email_error = clientError;
      }
    } catch (err: any) {
      clientStatus = 'failed';
      clientError = err?.message || 'Unexpected SMTP error sending client email';
      trackingUpdates.client_email_status = 'failed';
      trackingUpdates.client_email_error = clientError;
    }
  }

  let refreshedBooking: any = booking;
  if (Object.keys(trackingUpdates).length > 0) {
    try {
      const updatedRow = await deps.updateBooking(bookingId, trackingUpdates);
      if (updatedRow) {
        refreshedBooking = updatedRow;
      }
    } catch (trackErr) {
      console.warn('[Booking Workflow] Non-fatal warning saving resend email tracking metadata:', trackErr);
      refreshedBooking = { ...booking, ...trackingUpdates };
    }
  } else {
    refreshedBooking = (await deps.getBookingById(bookingId)) || booking;
  }

  const anySent = consultantSent || clientSent;
  const combinedErrors = [
    consultantError ? `Consultant: ${consultantError}` : null,
    clientError ? `Client: ${clientError}` : null,
  ].filter(Boolean);

  let message = 'Schedule notification emails dispatched successfully.';
  if (consultantSent && clientSent) {
    message = 'Schedule emails sent to both consultant and client.';
  } else if (consultantSent && !shouldSendClient) {
    message = clientError
      ? `Consultant email sent; client email failed: ${clientError}`
      : 'Consultant schedule email dispatched successfully.';
  } else if (clientSent && !shouldSendConsultant) {
    message = consultantError
      ? `Client email sent; consultant email failed: ${consultantError}`
      : 'Client schedule email dispatched successfully.';
  } else if (consultantSent && clientError) {
    message = `Consultant email sent, but client email failed: ${clientError}`;
  } else if (clientSent && consultantError) {
    message = `Client email sent, but consultant email failed: ${consultantError}`;
  } else if (combinedErrors.length > 0) {
    message = combinedErrors.join(' | ');
  }

  return {
    statusCode: anySent ? 200 : 502,
    body: {
      success: anySent,
      message,
      error: anySent ? undefined : (combinedErrors.join(' | ') || 'Failed to send schedule email.'),
      booking: refreshedBooking || booking,
      emailDelivery: {
        configured: true,
        consultantSent,
        consultantStatus,
        consultantSkipped,
        consultantMessageId,
        consultantError,
        clientSent,
        clientStatus,
        clientSkipped,
        clientMessageId,
        clientError,
      },
    },
  };
}
