import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  approveBookingWorkflow,
  rejectBookingWorkflow,
  scheduleBookingWorkflow,
  resendScheduleEmailWorkflow,
  type BookingWorkflowDeps,
  type WorkflowEmailMessage,
} from '../src/server/bookingWorkflow.js';
import {
  getCanonicalBookingStatus,
  getBookingStatusLabel,
  hasConfirmedSchedule,
  isBookingMeetingAccessible,
  canAdminApproveBooking,
  canAdminScheduleBooking,
  CANONICAL_STATUS_LABELS,
} from '../src/utils/bookingLifecycle.js';
import {
  calculateRejoinEligibility,
  validateParticipantAccess,
  hasValidBookingSchedule,
} from '../src/utils/meetingRejoin.js';
import {
  validateBookingStatus,
  validateDate,
  validateTime,
} from '../src/utils/security.js';
import {
  formatDateInIST,
  isSlotInPast,
  normalizeTimeSlot,
} from '../src/utils/timeSlots.js';
import {
  generateConsultantEmailHTML,
  generateConsultantEmailText,
  generateUserEmailHTML,
  generateBookingRejectedEmailHTML,
} from '../src/utils/emailTemplates.js';

const BOOKING_ID = '11111111-1111-4111-8111-111111111111';
const CONSULTANT_ID = '22222222-2222-4222-8222-222222222222';
const CLIENT_USER_ID = '33333333-3333-4333-8333-333333333333';
const ADMIN_USER_ID = '44444444-4444-4444-8444-444444444444';

function createInMemoryWorkflowHarness(options?: {
  initialBooking?: Record<string, any>;
  conflictingBooking?: Record<string, any> | null;
  emailConfigured?: boolean;
  failEmailForRecipient?: string | null;
  clientPhone?: string | null;
}) {
  let booking: Record<string, any> = {
    id: BOOKING_ID,
    user_id: CLIENT_USER_ID,
    consultant_id: CONSULTANT_ID,
    name: 'Aarav Mehta',
    email: 'aarav@example.com',
    date: null,
    time: null,
    session_duration: 60,
    session_price: 2999,
    status: 'pending',
    payment_status: 'pending',
    meeting_room_id: null,
    schedule_version: 0,
    consultant_notified_version: 0,
    message: 'Need fundraising & GTM roadmap review',
    consultants: {
      id: CONSULTANT_ID,
      user_id: '55555555-5555-4555-8555-555555555555',
      name: 'Dr. Kavita Rao',
      email: 'kavita.rao@foundarly.test',
    },
    ...(options?.initialBooking || {}),
  };

  const sentEmails: WorkflowEmailMessage[] = [];
  const upiTransitions: Array<{ status: string; adminId: string | null; notes: string }> = [];

  const deps: BookingWorkflowDeps = {
    getBookingById: async (id: string) => (id === booking.id ? { ...booking } : null),
    updateBooking: async (id: string, fields: Record<string, any>) => {
      assert.equal(id, booking.id);
      booking = { ...booking, ...fields };
      return { ...booking };
    },
    markUpiPaymentsStatus: async (_bookingId, status, adminId, notes) => {
      upiTransitions.push({ status, adminId, notes });
    },
    getLatestUpiPaymentPhone: async () => options?.clientPhone ?? '+91 9876543210',
    findConflictingBooking: async () => options?.conflictingBooking ?? null,
    sendEmail: async (msg: WorkflowEmailMessage) => {
      if (options?.failEmailForRecipient && msg.to === options.failEmailForRecipient) {
        return { success: false, error: 'Simulated SMTP timeout' };
      }
      sentEmails.push(msg);
      return { success: true, messageId: `<msg-${sentEmails.length}@foundarly.test>` };
    },
    isEmailConfigured: () => options?.emailConfigured ?? true,
    siteUrl: 'https://www.foundarlybusinessworld.in',
    now: () => new Date('2026-12-03T10:00:00Z'),
  };

  return {
    deps,
    getBooking: () => ({ ...booking }),
    getSentEmails: () => [...sentEmails],
    getUpiTransitions: () => [...upiTransitions],
  };
}

describe('Manual Consultation Booking & Admin Scheduling Workflow', () => {
  it('1. Client booking flow contains NO date/time slot picker and starts in Pending Admin Approval', () => {
    const bookingPageSource = fs.readFileSync(path.resolve('src/pages/Booking.tsx'), 'utf8');
    const upiPageSource = fs.readFileSync(path.resolve('src/pages/UPIPayment.tsx'), 'utf8');

    // Booking page must NOT render date/time slot selection
    assert.ok(!bookingPageSource.includes('generateAvailableSlots'), 'Booking.tsx must not use slot generator');
    assert.ok(!bookingPageSource.includes('Select Date & Time'), 'Booking.tsx must not ask client to pick date & time');
    assert.ok(bookingPageSource.includes('date: null'), 'Booking.tsx must persist null date during booking');
    assert.ok(bookingPageSource.includes('time: null'), 'Booking.tsx must persist null time during booking');
    assert.ok(upiPageSource.includes('To be finalized after approval'), 'UPIPayment.tsx must explain schedule is finalized after approval');

    const pendingBooking = {
      id: BOOKING_ID,
      status: 'pending',
      payment_status: 'pending',
      date: null,
      time: null,
    };

    assert.equal(getCanonicalBookingStatus(pendingBooking), 'pending_approval');
    assert.equal(getBookingStatusLabel(pendingBooking), 'Pending Admin Approval');
    assert.equal(hasConfirmedSchedule(pendingBooking), false);
    assert.equal(canAdminApproveBooking(pendingBooking), true);
    assert.equal(canAdminScheduleBooking(pendingBooking), false);
    assert.equal(isBookingMeetingAccessible(pendingBooking), false);
  });

  it('2. Admin approval transitions booking to Approved – Awaiting Schedule without unlocking meeting room or sending schedule emails', async () => {
    const harness = createInMemoryWorkflowHarness();

    const approveRes = await approveBookingWorkflow(harness.deps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      adminNotes: 'UTR verified by finance admin',
    });

    assert.equal(approveRes.statusCode, 200);
    assert.equal(approveRes.body.success, true);

    const updated = harness.getBooking();
    assert.equal(updated.status, 'approved_awaiting_schedule');
    assert.equal(updated.payment_status, 'paid');
    assert.equal(updated.meeting_room_id, null, 'Meeting room must NOT be provisioned on approval');
    assert.equal(getCanonicalBookingStatus(updated), 'approved_awaiting_schedule');
    assert.equal(getBookingStatusLabel(updated), 'Approved – Awaiting Schedule');
    assert.equal(harness.getUpiTransitions().length, 1);
    assert.equal(harness.getUpiTransitions()[0].status, 'verified');
    assert.equal(harness.getSentEmails().length, 0, 'No schedule email may be sent before date/time is entered');

    // Duplicate approve is idempotent
    const secondApprove = await approveBookingWorkflow(harness.deps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
    });
    assert.equal(secondApprove.statusCode, 200);
    assert.equal(secondApprove.body.idempotent, true);
  });

  it('3. Admin payment/booking rejection sets rejected status consistently and safely dispatches nullable-date rejection email', async () => {
    const harness = createInMemoryWorkflowHarness();

    const rejectRes = await rejectBookingWorkflow(harness.deps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      reason: 'Invalid UTR reference number',
    });

    assert.equal(rejectRes.statusCode, 200);
    assert.equal(rejectRes.body.success, true);

    const updated = harness.getBooking();
    assert.equal(updated.status, 'rejected');
    assert.equal(updated.payment_status, 'rejected');
    assert.equal(getCanonicalBookingStatus(updated), 'rejected');
    assert.equal(getBookingStatusLabel(updated), 'Rejected');
    assert.equal(harness.getUpiTransitions()[0].status, 'rejected');
    assert.equal(harness.getSentEmails().length, 1);
    assert.equal(harness.getSentEmails()[0].to, 'aarav@example.com');

    // Rejecting -> cannot approve later
    const approveAfterReject = await approveBookingWorkflow(harness.deps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
    });
    assert.equal(approveAfterReject.statusCode, 409);
    assert.equal(approveAfterReject.body.code, 'INVALID_STATUS_TRANSITION');

    // Template renders gracefully when date/time are null
    const rejectHtml = generateBookingRejectedEmailHTML({
      bookingId: BOOKING_ID,
      userName: 'Aarav Mehta',
      userEmail: 'aarav@example.com',
      consultantName: 'Dr. Kavita Rao',
      date: null,
      time: null,
      reason: 'Invalid UTR reference number',
    });
    assert.ok(rejectHtml.includes('Not scheduled yet'));
  });

  it('4. Cannot schedule an unapproved booking or double-book a consultant slot', async () => {
    // Unapproved booking cannot be scheduled directly
    const pendingHarness = createInMemoryWorkflowHarness();
    const unapprovedAttempt = await scheduleBookingWorkflow(pendingHarness.deps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      date: '2099-06-15',
      time: '03:00 PM',
    });
    assert.equal(unapprovedAttempt.statusCode, 409);
    assert.equal(unapprovedAttempt.body.code, 'APPROVAL_REQUIRED');

    // Conflicting slot prevents double booking
    const conflictHarness = createInMemoryWorkflowHarness({
      initialBooking: {
        status: 'approved_awaiting_schedule',
        payment_status: 'paid',
      },
      conflictingBooking: {
        id: '99999999-9999-4999-8999-999999999999',
        date: '2099-06-15',
        time: '03:00 PM',
        status: 'scheduled',
      },
    });

    const conflictAttempt = await scheduleBookingWorkflow(conflictHarness.deps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      date: '2099-06-15',
      time: '15:00',
    });
    assert.equal(conflictAttempt.statusCode, 409);
    assert.equal(conflictAttempt.body.code, 'CONSULTANT_SLOT_CONFLICT');
    assert.equal(conflictHarness.getSentEmails().length, 0);
  });

  it('5. Admin schedule confirmation saves date/time, generates room ID, sends consultant & client emails, and prevents duplicate sends', async () => {
    const harness = createInMemoryWorkflowHarness({
      initialBooking: {
        status: 'approved_awaiting_schedule',
        payment_status: 'paid',
      },
    });

    const scheduleRes = await scheduleBookingWorkflow(harness.deps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      date: '2099-06-15',
      time: '15:30',
      adminNotes: 'Confirmed on call with both parties',
      expectedScheduleVersion: 0,
    });

    assert.equal(scheduleRes.statusCode, 200);
    assert.equal(scheduleRes.body.success, true);
    assert.equal(scheduleRes.body.isReschedule, false);

    const updated = harness.getBooking();
    assert.equal(updated.status, 'scheduled');
    assert.equal(updated.date, '2099-06-15');
    assert.equal(updated.time, '03:30 PM');
    assert.equal(updated.meeting_room_id, `foundarly-${BOOKING_ID}`);
    assert.equal(updated.schedule_version, 1);
    assert.equal(updated.consultant_notified_version, 1);
    assert.equal(getCanonicalBookingStatus(updated), 'meeting_scheduled');
    assert.equal(getBookingStatusLabel(updated), 'Meeting Scheduled');

    // Emails sent to both consultant and client (ISSUE 3: no raw advance /meeting/ URLs)
    const emails = harness.getSentEmails();
    assert.equal(emails.length, 2);
    assert.equal(emails[0].to, 'kavita.rao@foundarly.test');
    assert.ok(emails[0].html.includes('June 15, 2099'));
    assert.ok(emails[0].html.includes('03:30 PM (IST)'));
    assert.ok(emails[0].html.includes(`foundarly-${BOOKING_ID}`));
    assert.ok(emails[0].html.includes('https://www.foundarlybusinessworld.in/consultant/dashboard'));
    assert.ok(!emails[0].html.includes('/meeting/'), 'Consultant advance schedule email must not expose raw /meeting/ link');
    assert.ok(emails[0].text.includes('Aarav Mehta'));
    assert.ok(emails[0].text.includes('+91 9876543210'));

    assert.equal(emails[1].to, 'aarav@example.com');
    assert.ok(emails[1].html.includes('03:30 PM (IST)'));
    assert.ok(emails[1].html.includes('https://www.foundarlybusinessworld.in/my-bookings'));
    assert.ok(!emails[1].html.includes('/meeting/'), 'Client advance schedule email must not expose raw /meeting/ link');

    // Resubmitting identical date & time is idempotent and sends ZERO duplicate emails
    const duplicateSubmit = await scheduleBookingWorkflow(harness.deps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      date: '2099-06-15',
      time: '03:30 PM',
      expectedScheduleVersion: 1,
    });
    assert.equal(duplicateSubmit.statusCode, 200);
    assert.equal(duplicateSubmit.body.idempotent, true);
    assert.equal(harness.getSentEmails().length, 2, 'Duplicate schedule submit must not re-send emails');

    // Non-forced resend is also blocked when current version was already delivered
    const redundantResend = await resendScheduleEmailWorkflow(harness.deps, {
      bookingId: BOOKING_ID,
    });
    assert.equal(redundantResend.statusCode, 200);
    assert.equal(redundantResend.body.idempotent, true);
    assert.equal(harness.getSentEmails().length, 2);

    // Stale optimistic concurrency version is rejected
    const staleAttempt = await scheduleBookingWorkflow(harness.deps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      date: '2099-06-16',
      time: '11:00 AM',
      expectedScheduleVersion: 0,
    });
    assert.equal(staleAttempt.statusCode, 409);
    assert.equal(staleAttempt.body.code, 'STALE_SCHEDULE_VERSION');

    // Admin reschedule updates date/time, increments version, and dispatches updated reschedule emails
    const rescheduleRes = await scheduleBookingWorkflow(harness.deps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      date: '2099-06-16',
      time: '11:00 AM',
      expectedScheduleVersion: 1,
    });
    assert.equal(rescheduleRes.statusCode, 200);
    assert.equal(rescheduleRes.body.isReschedule, true);
    assert.equal(harness.getBooking().date, '2099-06-16');
    assert.equal(harness.getBooking().time, '11:00 AM');
    assert.equal(harness.getBooking().schedule_version, 2);
    assert.equal(harness.getSentEmails().length, 4);
    assert.ok(harness.getSentEmails()[2].subject.includes('Rescheduled'));
    assert.ok(harness.getSentEmails()[2].html.includes('June 15, 2099'));
  });

  it('6. SMTP email failure NEVER rolls back or loses confirmed booking schedule and allows safe retry', async () => {
    const harness = createInMemoryWorkflowHarness({
      initialBooking: {
        status: 'approved_awaiting_schedule',
        payment_status: 'paid',
      },
      failEmailForRecipient: 'kavita.rao@foundarly.test',
    });

    const res = await scheduleBookingWorkflow(harness.deps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      date: '2099-07-01',
      time: '10:00 AM',
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.emailDelivery?.consultantSent, false);
    assert.equal(res.body.emailDelivery?.consultantError, 'Simulated SMTP timeout');
    assert.equal(res.body.emailDelivery?.clientSent, true);

    const saved = harness.getBooking();
    assert.equal(saved.status, 'scheduled');
    assert.equal(saved.date, '2099-07-01');
    assert.equal(saved.time, '10:00 AM');
    assert.equal(saved.schedule_version, 1);
    assert.equal(saved.consultant_notified_version, 0, 'Notified version remains 0 so admin can safely retry consultant email');
  });

  it('7. Canonical 6 statuses map cleanly and security validators accept new workflow statuses & nullable dates', () => {
    assert.deepEqual(Object.values(CANONICAL_STATUS_LABELS), [
      'Pending Admin Approval',
      'Approved – Awaiting Schedule',
      'Meeting Scheduled',
      'Completed',
      'Rejected',
      'Cancelled',
    ]);

    assert.equal(getCanonicalBookingStatus({ status: 'pending', payment_status: 'pending' }), 'pending_approval');
    assert.equal(getCanonicalBookingStatus({ status: 'approved_awaiting_schedule', payment_status: 'paid' }), 'approved_awaiting_schedule');
    assert.equal(getCanonicalBookingStatus({ status: 'scheduled', payment_status: 'paid', date: '2099-06-15', time: '03:30 PM' }), 'meeting_scheduled');
    assert.equal(getCanonicalBookingStatus({ status: 'confirmed', payment_status: 'paid', date: '2099-06-15', time: '03:30 PM' }), 'meeting_scheduled');
    assert.equal(getCanonicalBookingStatus({ status: 'confirmed', payment_status: 'paid', date: null, time: null }), 'approved_awaiting_schedule');
    assert.equal(getCanonicalBookingStatus({ status: 'completed', payment_status: 'paid', date: '2099-06-15', time: '03:30 PM' }), 'completed');
    assert.equal(getCanonicalBookingStatus({ status: 'rejected', payment_status: 'rejected' }), 'rejected');
    assert.equal(getCanonicalBookingStatus({ status: 'cancelled' }), 'cancelled');

    assert.equal(validateBookingStatus('approved_awaiting_schedule'), true);
    assert.equal(validateBookingStatus('scheduled'), true);
    assert.equal(validateBookingStatus('pending_approval'), true);
    assert.equal(validateDate('2099-06-15'), true);
    assert.equal(validateDate('invalid'), false);
  });

  it('8. Meeting room access is blocked before scheduling, blocked >5 mins before scheduled time (even for consultant), unlocked during window, and enforces strict auth', () => {
    const clientUser = { id: CLIENT_USER_ID, email: 'aarav@example.com' };
    const consultantUser = { id: '55555555-5555-4555-8555-555555555555', email: 'kavita.rao@foundarly.test' };
    const strangerUser = { id: '66666666-6666-4666-8666-666666666666', email: 'stranger@example.com' };
    const consultantRecord = {
      id: CONSULTANT_ID,
      user_id: consultantUser.id,
      email: consultantUser.email,
    };

    // Pending booking -> blocked
    const pendingBooking = {
      id: BOOKING_ID,
      user_id: CLIENT_USER_ID,
      email: clientUser.email,
      consultant_id: CONSULTANT_ID,
      status: 'pending',
      payment_status: 'pending',
      date: null,
      time: null,
    };
    assert.equal(validateParticipantAccess(clientUser, pendingBooking, consultantRecord, false).code, 'BOOKING_PENDING');
    assert.equal(calculateRejoinEligibility(pendingBooking).canJoin, false);

    // Approved – Awaiting Schedule -> blocked
    const awaitingBooking = {
      ...pendingBooking,
      status: 'approved_awaiting_schedule',
      payment_status: 'paid',
    };
    assert.equal(validateParticipantAccess(clientUser, awaitingBooking, consultantRecord, false).code, 'AWAITING_SCHEDULE');
    assert.equal(validateParticipantAccess(consultantUser, awaitingBooking, consultantRecord, false).code, 'AWAITING_SCHEDULE');
    assert.equal(hasValidBookingSchedule(awaitingBooking), false);
    assert.equal(calculateRejoinEligibility(awaitingBooking).canJoin, false);

    // Meeting Scheduled for 2099-06-15 at 10:00 AM IST (04:30 UTC)
    const scheduledBooking = {
      ...awaitingBooking,
      status: 'scheduled',
      date: '2099-06-15',
      time: '10:00 AM',
      session_duration: 60,
      meeting_room_id: `foundarly-${BOOKING_ID}`,
    };

    // Unauthorized stranger is ALWAYS denied
    const strangerAuth = validateParticipantAccess(strangerUser, scheduledBooking, consultantRecord, false);
    assert.equal(strangerAuth.authorized, false);
    assert.equal(strangerAuth.code, 'UNAUTHORIZED_PARTICIPANT');

    // Authorized client & consultant before 5-min window (04:00 UTC = 30 min early) -> canJoin MUST be false
    assert.equal(validateParticipantAccess(clientUser, scheduledBooking, consultantRecord, false).authorized, true);
    assert.equal(validateParticipantAccess(consultantUser, scheduledBooking, consultantRecord, false).authorized, true);
    const tooEarly = calculateRejoinEligibility(scheduledBooking, new Date('2099-06-15T04:00:00Z'));
    assert.equal(tooEarly.sessionStatus, 'upcoming');
    assert.equal(tooEarly.canJoin, false);

    // 4 minutes before start (04:26 UTC) -> live & joinable
    const within5Min = calculateRejoinEligibility(scheduledBooking, new Date('2099-06-15T04:26:00Z'));
    assert.equal(within5Min.sessionStatus, 'live');
    assert.equal(within5Min.canJoin, true);

    // During meeting (05:00 UTC) -> live & joinable
    const duringCall = calculateRejoinEligibility(scheduledBooking, new Date('2099-06-15T05:00:00Z'));
    assert.equal(duringCall.sessionStatus, 'live');
    assert.equal(duringCall.canJoin, true);

    // After meeting within 7 days (2099-06-18) -> rejoin_eligible & joinable
    const rejoin = calculateRejoinEligibility(scheduledBooking, new Date('2099-06-18T05:00:00Z'));
    assert.equal(rejoin.sessionStatus, 'rejoin_eligible');
    assert.equal(rejoin.canJoin, true);

    // After 7-day window (2099-06-25) -> expired & blocked
    const expired = calculateRejoinEligibility(scheduledBooking, new Date('2099-06-25T05:00:00Z'));
    assert.equal(expired.sessionStatus, 'expired');
    assert.equal(expired.canJoin, false);

    // Verify Meeting.tsx has removed pre-window host/client bypass buttons
    const meetingSource = fs.readFileSync(path.resolve('src/pages/Meeting.tsx'), 'utf8');
    assert.ok(!meetingSource.includes('Start Meeting as Host'), 'Meeting.tsx must not render an early Start Meeting as Host bypass button');
    assert.ok(meetingSource.includes('AWAITING_SCHEDULE'), 'Meeting.tsx must handle AWAITING_SCHEDULE state');

    // Verify email helpers compile & include key details
    const consHtml = generateConsultantEmailHTML({
      bookingId: BOOKING_ID,
      userName: 'Aarav Mehta',
      userEmail: 'aarav@example.com',
      consultantName: 'Dr. Kavita Rao',
      date: '2099-06-15',
      time: '10:00 AM',
      duration: 60,
      meetingLink: `https://www.foundarlybusinessworld.in/meeting/foundarly-${BOOKING_ID}`,
    });
    const consText = generateConsultantEmailText({
      bookingId: BOOKING_ID,
      userName: 'Aarav Mehta',
      userEmail: 'aarav@example.com',
      consultantName: 'Dr. Kavita Rao',
      date: '2099-06-15',
      time: '10:00 AM',
      duration: 60,
      meetingLink: `https://www.foundarlybusinessworld.in/meeting/foundarly-${BOOKING_ID}`,
    });
    const userHtml = generateUserEmailHTML({
      bookingId: BOOKING_ID,
      userName: 'Aarav Mehta',
      userEmail: 'aarav@example.com',
      consultantName: 'Dr. Kavita Rao',
      date: '2099-06-15',
      time: '10:00 AM',
      duration: 60,
      meetingLink: `https://www.foundarlybusinessworld.in/meeting/foundarly-${BOOKING_ID}`,
    });
    assert.ok(consHtml.includes('10:00 AM (IST)'));
    assert.ok(consHtml.includes('Open Consultant Dashboard'));
    assert.ok(!consHtml.includes('/meeting/'));
    assert.ok(consText.includes('HOW TO ACCESS THE MEETING ON FOUNDARLY:'));
    assert.ok(!consText.includes('/meeting/'));
    assert.ok(userHtml.includes('June 15, 2099'));
    assert.ok(userHtml.includes('Access Meeting on Foundarly'));
    assert.ok(!userHtml.includes('/meeting/'));
  });

  it('9. Admin IST date/time validation accepts near-future IST slots, handles UTC midnight rollover, and avoids browser-timezone date shifts', async () => {
    // Now = 2026-12-03T10:00:00Z = 2026-12-03 15:30 IST
    const harnessWithinSameDay = createInMemoryWorkflowHarness({
      initialBooking: {
        status: 'approved_awaiting_schedule',
        payment_status: 'paid',
      },
    });

    // 5 minutes in future IST (15:35 IST) MUST succeed for admin coordination (not blocked by 15-min client buffer)
    const fiveMinsFuture = await scheduleBookingWorkflow(harnessWithinSameDay.deps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      date: '2026-12-03',
      time: '15:35',
    });
    assert.equal(fiveMinsFuture.statusCode, 200);
    assert.equal(fiveMinsFuture.body.booking.time, '03:35 PM');

    // Exact current minute (15:30 IST) and past minute (15:29 IST) MUST fail with PAST_SCHEDULE
    const harnessCurrentMin = createInMemoryWorkflowHarness({
      initialBooking: {
        status: 'approved_awaiting_schedule',
        payment_status: 'paid',
      },
    });
    const currentMinuteAttempt = await scheduleBookingWorkflow(harnessCurrentMin.deps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      date: '2026-12-03',
      time: '15:30',
    });
    assert.equal(currentMinuteAttempt.statusCode, 400);
    assert.equal(currentMinuteAttempt.body.code, 'PAST_SCHEDULE');

    const pastMinuteAttempt = await scheduleBookingWorkflow(harnessCurrentMin.deps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      date: '2026-12-03',
      time: '15:29 IST',
    });
    assert.equal(pastMinuteAttempt.statusCode, 400);
    assert.equal(pastMinuteAttempt.body.code, 'PAST_SCHEDULE');

    // UTC midnight rollover: 2026-12-03T20:00:00Z == 2026-12-04 01:30 IST
    const rolloverDeps: BookingWorkflowDeps = {
      ...harnessCurrentMin.deps,
      now: () => new Date('2026-12-03T20:00:00Z'),
    };
    const nextIstMorningAttempt = await scheduleBookingWorkflow(rolloverDeps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      date: '2026-12-04',
      time: '01:35',
    });
    assert.equal(nextIstMorningAttempt.statusCode, 200);
    assert.equal(nextIstMorningAttempt.body.booking.date, '2026-12-04');
    assert.equal(nextIstMorningAttempt.body.booking.time, '01:35 AM');

    // 2026-12-03 23:30 IST is 2 hours in the past when IST is already 2026-12-04 01:30
    const pastIstDayAttempt = await scheduleBookingWorkflow(
      { ...rolloverDeps, getBookingById: async () => ({ ...harnessCurrentMin.getBooking(), status: 'approved_awaiting_schedule', payment_status: 'paid' }) },
      {
        bookingId: BOOKING_ID,
        adminUserId: ADMIN_USER_ID,
        date: '2026-12-03',
        time: '23:30',
      }
    );
    assert.equal(pastIstDayAttempt.statusCode, 400);
    assert.equal(pastIstDayAttempt.body.code, 'PAST_SCHEDULE');

    // Time validation & formatting edge cases
    for (const validInput of ['00:30', '9:30', '14:30', '10:30 AM', '02:30 PM IST', '12:30 AM']) {
      assert.equal(validateTime(validInput), true, `Expected validateTime(${validInput}) to be true`);
    }
    assert.equal(normalizeTimeSlot('00:30'), '12:30 AM');
    assert.equal(normalizeTimeSlot('14:30 IST'), '02:30 PM');

    // Default client slot helper still keeps its 15-minute buffer
    assert.equal(isSlotInPast('2026-12-03', '03:35 PM', new Date('2026-12-03T10:00:00Z')), true);
    assert.equal(isSlotInPast('2026-12-03', '03:35 PM', new Date('2026-12-03T10:00:00Z'), 0), false);

    // formatDateInIST never shifts YYYY-MM-DD backwards regardless of host timezone
    assert.ok(formatDateInIST('2026-12-03').includes('3'));
    assert.ok(formatDateInIST('2026-12-03').includes('2026'));
  });
});

