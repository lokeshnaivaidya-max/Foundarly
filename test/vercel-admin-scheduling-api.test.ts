import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  createAdminBookingsHandler,
  resolveAdminBookingRoute,
  type AdminRequestLike,
} from '../src/server/admin/bookings.js';
import {
  createAgoraTokenHandler,
  type AgoraRequestLike,
} from '../src/server/meeting/agora-token.js';
import {
  scheduleBookingWorkflow,
  resendScheduleEmailWorkflow,
  type BookingWorkflowDeps,
  type WorkflowEmailMessage,
} from '../src/server/bookingWorkflow.js';
import { formatTime12Hour } from '../src/utils/timeSlots.js';

const BOOKING_ID = '11111111-1111-4111-8111-111111111111';
const CONSULTANT_ID = '22222222-2222-4222-8222-222222222222';
const CLIENT_USER_ID = '33333333-3333-4333-8333-333333333333';
const CONSULTANT_USER_ID = '55555555-5555-4555-8555-555555555555';
const ADMIN_USER_ID = '44444444-4444-4444-8444-444444444444';

function createMockResponse() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let jsonBody: any = null;
  let ended = false;

  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(data: any) {
      jsonBody = data;
      return res;
    },
    end() {
      ended = true;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
  };

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => jsonBody,
    getHeaders: () => headers,
    isEnded: () => ended,
  };
}

function createAdminHandlerHarness(options?: {
  missingServiceCredentials?: boolean;
  authRole?: 'admin' | 'client' | 'unauthenticated';
  initialBooking?: Record<string, any>;
  conflictingBooking?: Record<string, any> | null;
  emailConfigured?: boolean;
  failEmailForRecipient?: string | null;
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
    consultant_notified_at: null,
    client_notified_at: null,
    message: 'Need GTM strategy',
    consultants: {
      id: CONSULTANT_ID,
      user_id: CONSULTANT_USER_ID,
      name: 'Dr. Kavita Rao',
      email: 'kavita.rao@foundarly.test',
    },
    ...(options?.initialBooking || {}),
  };

  const sentEmails: WorkflowEmailMessage[] = [];
  const upiTransitions: Array<{ status: string; adminId: string | null; notes: string }> = [];
  let currentFailRecipient = options?.failEmailForRecipient ?? null;

  const fakeSupabaseClient = {
    from(table: string) {
      if (table === 'bookings') {
        const chain: any = {
          select() {
            return chain;
          },
          order() {
            return Promise.resolve({ data: [{ ...booking }], error: null });
          },
          in() {
            return chain;
          },
          eq() {
            return chain;
          },
          neq() {
            return chain;
          },
          or() {
            return chain;
          },
        };
        return chain;
      }
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        maybeSingle: async () => ({ data: null, error: null }),
      };
    },
  };

  const workflowDeps: BookingWorkflowDeps = {
    getBookingById: async (id: string) => (id === booking.id ? { ...booking } : null),
    updateBooking: async (id: string, fields: Record<string, any>) => {
      assert.equal(id, booking.id);
      booking = { ...booking, ...fields };
      return { ...booking };
    },
    markUpiPaymentsStatus: async (_bookingId, status, adminId, notes) => {
      upiTransitions.push({ status, adminId, notes });
    },
    getLatestUpiPaymentPhone: async () => '+91 9876543210',
    findConflictingBooking: async () => options?.conflictingBooking ?? null,
    sendEmail: async (msg: WorkflowEmailMessage) => {
      if (currentFailRecipient && msg.to === currentFailRecipient) {
        return { success: false, error: `Simulated SMTP failure for ${msg.to}` };
      }
      sentEmails.push(msg);
      return { success: true, messageId: `<msg-${sentEmails.length}@foundarly.test>` };
    },
    isEmailConfigured: () => options?.emailConfigured ?? true,
    siteUrl: 'https://www.foundarlybusinessworld.in',
    now: () => new Date('2026-12-03T10:00:00Z'),
  };

  const handler = createAdminBookingsHandler({
    getServiceClient: () => (options?.missingServiceCredentials ? null : fakeSupabaseClient),
    authenticateAdmin: async (req) => {
      const authHeader = req.headers?.authorization || req.headers?.Authorization;
      const headerStr = Array.isArray(authHeader) ? authHeader[0] : authHeader;
      if (options?.authRole === 'unauthenticated' || !headerStr || !headerStr.startsWith('Bearer ')) {
        return {
          ok: false,
          status: 401,
          error: 'Unauthorized: Missing or invalid Authorization header.',
          code: 'UNAUTHENTICATED',
        };
      }
      if (options?.authRole === 'client') {
        return {
          ok: false,
          status: 403,
          error: 'Forbidden: Administrator authorization is required.',
          code: 'FORBIDDEN',
        };
      }
      return {
        ok: true,
        user: { id: ADMIN_USER_ID, email: 'admin@foundarlybusinessworld.in' },
        profile: { role: 'super_admin', full_name: 'Admin' },
      };
    },
    buildWorkflowDeps: () => workflowDeps,
  });

  return {
    handler,
    workflowDeps,
    getBooking: () => ({ ...booking }),
    getSentEmails: () => [...sentEmails],
    getUpiTransitions: () => [...upiTransitions],
    setFailEmailRecipient: (email: string | null) => {
      currentFailRecipient = email;
    },
  };
}

describe('Vercel Admin Scheduling API, Routing, Contracts & Security Suite', () => {
  it('1. Vercel API routing & Hobby 12-function limit are correctly configured', () => {
    const apiDir = path.resolve('api');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.ts') && !entry.name.startsWith('_')) files.push(full);
      }
    };
    walk(apiDir);

    assert.ok(files.length <= 12, `Expected <= 12 Vercel serverless functions, found ${files.length}`);
    assert.ok(fs.existsSync(path.join(apiDir, 'admin', 'bookings.ts')), 'api/admin/bookings.ts must exist');

    const vercelJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8'));
    const rewrites = vercelJson.rewrites || [];
    const findRewrite = (src: string) => rewrites.find((r: any) => r.source === src);

    assert.equal(findRewrite('/api/admin/bookings')?.destination, '/api/admin/bookings');
    assert.equal(findRewrite('/api/admin/bookings/:id/:action')?.destination, '/api/admin/bookings?id=:id&action=:action');
    assert.equal(findRewrite('/api/agora/token')?.destination, '/api/meeting/agora-token');
    assert.equal(findRewrite('/api/verify-smtp')?.destination, '/api/health?action=verify-smtp');
    assert.equal(findRewrite('/api/send-test-email')?.destination, '/api/health?action=send-test-email');
    assert.equal(findRewrite('/api/consultants/:id/available-slots')?.destination, '/api/available-slots?id=:id');

    const wildcardIdx = rewrites.findIndex((r: any) => r.source === '/api/:match*');
    const scheduleRewriteIdx = rewrites.findIndex((r: any) => r.source === '/api/admin/bookings/:id/:action');
    assert.ok(scheduleRewriteIdx >= 0 && scheduleRewriteIdx < wildcardIdx, 'Admin booking rewrite must precede /api/:match*');

    // Route resolver handles Vercel query-mapped URLs and Express URL params identically
    assert.deepEqual(resolveAdminBookingRoute({ url: '/api/admin/bookings', query: {} }), {
      action: 'list',
    });
    assert.deepEqual(
      resolveAdminBookingRoute({ url: '/api/admin/bookings', query: { id: BOOKING_ID, action: 'schedule' } }),
      { action: 'schedule', bookingId: BOOKING_ID }
    );
    assert.deepEqual(
      resolveAdminBookingRoute({ originalUrl: `/api/admin/bookings/${BOOKING_ID}/approve`, params: { id: BOOKING_ID } }),
      { action: 'approve', bookingId: BOOKING_ID }
    );
    assert.deepEqual(
      resolveAdminBookingRoute({ originalUrl: `/api/admin/bookings/${BOOKING_ID}/resend-schedule-email`, params: { id: BOOKING_ID } }),
      { action: 'resend-schedule-email', bookingId: BOOKING_ID }
    );
  });

  it('2. Admin endpoints enforce credentials (503), auth (401), admin role (403), methods (405), and unknown actions (404)', async () => {
    // Missing SUPABASE_SERVICE_ROLE_KEY -> explicit 503
    const noCreds = createAdminHandlerHarness({ missingServiceCredentials: true });
    const noCredsRes = createMockResponse();
    await noCreds.handler(
      { method: 'POST', url: `/api/admin/bookings/${BOOKING_ID}/schedule`, headers: { authorization: 'Bearer tok' } },
      noCredsRes.res
    );
    assert.equal(noCredsRes.getStatus(), 503);
    assert.equal(noCredsRes.getBody().code, 'MISSING_SERVER_CREDENTIALS');

    // Unauthenticated -> 401
    const unauth = createAdminHandlerHarness({ authRole: 'unauthenticated' });
    const unauthRes = createMockResponse();
    await unauth.handler(
      { method: 'GET', url: '/api/admin/bookings', headers: {} },
      unauthRes.res
    );
    assert.equal(unauthRes.getStatus(), 401);

    // Non-admin user -> 403
    const clientAuth = createAdminHandlerHarness({ authRole: 'client' });
    const clientRes = createMockResponse();
    await clientAuth.handler(
      { method: 'POST', url: `/api/admin/bookings/${BOOKING_ID}/schedule`, headers: { authorization: 'Bearer client-tok' } },
      clientRes.res
    );
    assert.equal(clientRes.getStatus(), 403);

    // Unknown action -> 404
    const valid = createAdminHandlerHarness();
    const unknownRes = createMockResponse();
    await valid.handler(
      { method: 'POST', url: `/api/admin/bookings/${BOOKING_ID}/nonexistent`, headers: { authorization: 'Bearer admin-tok' } },
      unknownRes.res
    );
    assert.equal(unknownRes.getStatus(), 404);

    // Wrong HTTP method -> 405
    const wrongMethodRes = createMockResponse();
    await valid.handler(
      { method: 'GET', url: `/api/admin/bookings/${BOOKING_ID}/schedule`, headers: { authorization: 'Bearer admin-tok' } },
      wrongMethodRes.res
    );
    assert.equal(wrongMethodRes.getStatus(), 405);
  });

  it('3. Full admin booking API lifecycle: list -> approve -> schedule (with notes & sendEmails aliases) -> reschedule -> conflict/stale checks', async () => {
    const harness = createAdminHandlerHarness();

    // GET /api/admin/bookings
    const listRes = createMockResponse();
    await harness.handler(
      { method: 'GET', url: '/api/admin/bookings', headers: { authorization: 'Bearer admin-tok' } },
      listRes.res
    );
    assert.equal(listRes.getStatus(), 200);
    assert.equal(listRes.getBody().success, true);
    assert.equal(listRes.getBody().bookings.length, 1);

    // POST /api/admin/bookings/:id/approve
    const approveRes = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: '/api/admin/bookings',
        query: { id: BOOKING_ID, action: 'approve' },
        headers: { authorization: 'Bearer admin-tok' },
        body: { adminNotes: 'Verified UTR #7788' },
      },
      approveRes.res
    );
    assert.equal(approveRes.getStatus(), 200);
    assert.equal(approveRes.getBody().booking.status, 'approved_awaiting_schedule');
    assert.equal(approveRes.getBody().booking.payment_status, 'paid');
    assert.equal(harness.getUpiTransitions()[0].status, 'verified');

    // POST /api/admin/bookings/:id/schedule accepting legacy `notes` and `sendEmails` aliases
    const schedRes = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: '/api/admin/bookings',
        query: { id: BOOKING_ID, action: 'schedule' },
        headers: { authorization: 'Bearer admin-tok' },
        body: {
          date: '2099-08-20',
          time: '14:30',
          notes: 'Mutually confirmed by phone',
          expectedScheduleVersion: 0,
          sendEmails: true,
        },
      },
      schedRes.res
    );
    assert.equal(schedRes.getStatus(), 200);
    const body = schedRes.getBody();
    assert.equal(body.success, true);
    assert.equal(body.isReschedule, false);
    assert.equal(body.booking.status, 'scheduled');
    assert.equal(body.booking.payment_status, 'paid');
    assert.equal(body.booking.time, '02:30 PM');
    assert.equal(body.booking.admin_schedule_notes, 'Mutually confirmed by phone');
    assert.equal(body.emailDelivery.consultantSent, true);
    assert.equal(body.emailDelivery.clientSent, true);

    // Approving an already-scheduled booking must NOT reset it to awaiting schedule
    const reApproveRes = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: '/api/admin/bookings',
        query: { id: BOOKING_ID, action: 'approve' },
        headers: { authorization: 'Bearer admin-tok' },
      },
      reApproveRes.res
    );
    assert.equal(reApproveRes.getStatus(), 200);
    assert.equal(reApproveRes.getBody().idempotent, true);
    assert.equal(harness.getBooking().status, 'scheduled');

    // Reschedule updates schedule_version & preserves payment verification
    const reschedRes = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: `/api/admin/bookings/${BOOKING_ID}/schedule`,
        headers: { authorization: 'Bearer admin-tok' },
        body: {
          date: '2099-08-21',
          time: '16:00',
          adminNotes: 'Moved 1 day by client request',
          expectedScheduleVersion: 1,
          sendClientEmail: true,
        },
      },
      reschedRes.res
    );
    assert.equal(reschedRes.getStatus(), 200);
    assert.equal(reschedRes.getBody().isReschedule, true);
    assert.equal(reschedRes.getBody().booking.schedule_version, 2);
    assert.equal(reschedRes.getBody().booking.payment_status, 'paid');

    // Double-booking conflict check via handler
    const conflictHarness = createAdminHandlerHarness({
      initialBooking: {
        status: 'approved_awaiting_schedule',
        payment_status: 'paid',
        schedule_version: 0,
      },
      conflictingBooking: {
        id: '99999999-9999-4999-8999-999999999999',
        date: '2099-08-25',
        time: '11:00 AM',
        status: 'scheduled',
      },
    });
    const conflictRes = createMockResponse();
    await conflictHarness.handler(
      {
        method: 'POST',
        url: `/api/admin/bookings/${BOOKING_ID}/schedule`,
        headers: { authorization: 'Bearer admin-tok' },
        body: { date: '2099-08-25', time: '11:00 AM' },
      },
      conflictRes.res
    );
    assert.equal(conflictRes.getStatus(), 409);
    assert.equal(conflictRes.getBody().code, 'CONSULTANT_SLOT_CONFLICT');
  });

  it('4. Per-recipient email retry retries ONLY the failed recipient without duplicate sends and resets client_notified_at on reschedule', async () => {
    const harness = createAdminHandlerHarness({
      initialBooking: {
        status: 'approved_awaiting_schedule',
        payment_status: 'paid',
        schedule_version: 0,
      },
      failEmailForRecipient: 'aarav@example.com',
    });

    // Save schedule when consultant succeeds but client fails
    const sched = await scheduleBookingWorkflow(harness.workflowDeps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      date: '2099-09-01',
      time: '10:00 AM',
      sendClientEmail: true,
    });
    assert.equal(sched.statusCode, 200);
    assert.equal(sched.body.emailDelivery?.consultantSent, true);
    assert.equal(sched.body.emailDelivery?.clientSent, false);
    assert.equal(harness.getBooking().consultant_notified_version, 1);
    assert.equal(harness.getBooking().client_notified_at, null);
    assert.equal(harness.getSentEmails().length, 1);

    // Fix SMTP and click Resend with includeClient: true -> ONLY client gets email, consultant skipped
    harness.setFailEmailRecipient(null);
    const retryRes = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: `/api/admin/bookings/${BOOKING_ID}/resend-schedule-email`,
        headers: { authorization: 'Bearer admin-tok' },
        body: { includeClient: true, force: false },
      },
      retryRes.res
    );
    assert.equal(retryRes.getStatus(), 200);
    assert.equal(retryRes.getBody().success, true);
    assert.equal(retryRes.getBody().emailDelivery.consultantSent, false);
    assert.equal(retryRes.getBody().emailDelivery.consultantSkipped, true);
    assert.equal(retryRes.getBody().emailDelivery.clientSent, true);
    assert.equal(harness.getSentEmails().length, 2, 'Consultant must NOT receive a duplicate email');
    assert.equal(harness.getSentEmails()[1].to, 'aarav@example.com');
    assert.ok(harness.getBooking().client_notified_at);

    // Subsequent resend with both notified -> idempotent no-op, zero extra emails
    const noopRes = await resendScheduleEmailWorkflow(harness.workflowDeps, {
      bookingId: BOOKING_ID,
      includeClient: true,
      force: false,
    });
    assert.equal(noopRes.statusCode, 200);
    assert.equal(noopRes.body.idempotent, true);
    assert.equal(harness.getSentEmails().length, 2);

    // Reschedule while client email fails -> client_notified_at must reset to null so client retry works
    harness.setFailEmailRecipient('aarav@example.com');
    const resched = await scheduleBookingWorkflow(harness.workflowDeps, {
      bookingId: BOOKING_ID,
      adminUserId: ADMIN_USER_ID,
      date: '2099-09-02',
      time: '11:30 AM',
      expectedScheduleVersion: 1,
      sendClientEmail: true,
    });
    assert.equal(resched.body.emailDelivery?.consultantSent, true);
    assert.equal(resched.body.emailDelivery?.clientSent, false);
    assert.equal(harness.getBooking().client_notified_at, null, 'Stale client_notified_at must clear on reschedule');

    harness.setFailEmailRecipient(null);
    const retryAfterResched = await resendScheduleEmailWorkflow(harness.workflowDeps, {
      bookingId: BOOKING_ID,
      includeClient: true,
    });
    assert.equal(retryAfterResched.statusCode, 200);
    assert.equal(retryAfterResched.body.emailDelivery?.consultantSkipped, true);
    assert.equal(retryAfterResched.body.emailDelivery?.clientSent, true);
  });

  it('5. Agora token handler enforces credentials, auth, participant checks, and live join window', async () => {
    const sampleBooking: Record<string, any> = {
      id: BOOKING_ID,
      user_id: CLIENT_USER_ID,
      email: 'aarav@example.com',
      consultant_id: CONSULTANT_ID,
      status: 'scheduled',
      payment_status: 'paid',
      date: '2099-06-15',
      time: '10:00 AM',
      session_duration: 60,
      meeting_room_id: `foundarly-${BOOKING_ID}`,
      consultants: {
        id: CONSULTANT_ID,
        user_id: CONSULTANT_USER_ID,
        email: 'kavita.rao@foundarly.test',
      },
    };

    // Missing Agora config -> 503
    const noAgora = createAgoraTokenHandler({
      getAgoraCredentials: () => null,
      getServiceClient: () => null,
    });
    const noAgoraRes = createMockResponse();
    await noAgora({ method: 'POST', body: { channelName: `foundarly-${BOOKING_ID}` } }, noAgoraRes.res);
    assert.equal(noAgoraRes.getStatus(), 503);

    // Booking channel unauthenticated -> 401
    const makeHandler = (authEmail: string | null, authUserId: string | null, bookingData: any) =>
      createAgoraTokenHandler({
        getAgoraCredentials: () => ({ appId: 'app-id-123', appCertificate: 'cert-123' }),
        getServiceClient: () => ({
          auth: {
            getUser: async () =>
              authUserId
                ? { data: { user: { id: authUserId, email: authEmail } }, error: null }
                : { data: { user: null }, error: { message: 'Invalid' } },
          },
          from: () => ({
            select: () => ({
              or: () => ({
                limit: async () => ({ data: bookingData ? [bookingData] : [], error: null }),
              }),
            }),
          }),
        }),
        buildRtcToken: ({ channelName, uid }) => `rtc-token-${channelName}-${uid}`,
      });

    const strangerHandler = makeHandler('stranger@example.com', '77777777-7777-4777-8777-777777777777', sampleBooking);
    const strangerRes = createMockResponse();
    await strangerHandler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer user-tok' },
        body: { channelName: `foundarly-${BOOKING_ID}`, uid: 42 },
      },
      strangerRes.res
    );
    assert.equal(strangerRes.getStatus(), 403);

    // Client authorized but meeting unscheduled -> 403
    const unschedHandler = makeHandler('aarav@example.com', CLIENT_USER_ID, {
      ...sampleBooking,
      status: 'approved_awaiting_schedule',
      date: null,
      time: null,
    });
    const unschedRes = createMockResponse();
    await unschedHandler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer client-tok' },
        body: { channelName: `foundarly-${BOOKING_ID}`, uid: 42 },
      },
      unschedRes.res
    );
    assert.equal(unschedRes.getStatus(), 403);

    // Client authorized & currently live -> 200 with token
    const nowIst = new Date();
    const istDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(nowIst);
    const partMap: Record<string, string> = {};
    for (const p of istDate) partMap[p.type] = p.value;
    const h = partMap.hour === '24' ? '00' : partMap.hour;
    const hNum = parseInt(h, 10);
    const mNum = parseInt(partMap.minute, 10);
    const liveBooking = {
      ...sampleBooking,
      date: `${partMap.year}-${partMap.month}-${partMap.day}`,
      time: formatTime12Hour(hNum, mNum),
    };
    const liveHandler = makeHandler('aarav@example.com', CLIENT_USER_ID, liveBooking);
    const liveRes = createMockResponse();
    await liveHandler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer client-tok' },
        body: { channelName: `foundarly-${BOOKING_ID}`, uid: 42 },
      },
      liveRes.res
    );
    assert.equal(liveRes.getStatus(), 200);
    assert.equal(liveRes.getBody().success, true);
    assert.equal(liveRes.getBody().token, `rtc-token-foundarly-${BOOKING_ID}-42`);
  });

  it('6. Frontend service & UI contracts prevent silent fallbacks, false email alerts, and keep compact Booking notice', () => {
    const bookingsServiceSrc = fs.readFileSync(path.resolve('src/services/bookings.ts'), 'utf8');
    const adminBookingsSrc = fs.readFileSync(path.resolve('src/pages/admin/AdminBookings.tsx'), 'utf8');
    const upiVerificationSrc = fs.readFileSync(path.resolve('src/pages/admin/UPIVerification.tsx'), 'utf8');
    const bookingPageSrc = fs.readFileSync(path.resolve('src/pages/Booking.tsx'), 'utf8');

    // No silent fallback in approveBooking / rejectBooking / getAll
    const approveFnSlice = bookingsServiceSrc.slice(bookingsServiceSrc.indexOf('async approveBooking('));
    const rejectFnSlice = approveFnSlice.slice(0, approveFnSlice.indexOf('async scheduleBooking('));
    assert.ok(!rejectFnSlice.includes('this.update('), 'approveBooking/rejectBooking must never fall back to client-side this.update');

    const getAllSlice = bookingsServiceSrc.slice(
      bookingsServiceSrc.indexOf('async getAll('),
      bookingsServiceSrc.indexOf('async getById(')
    );
    assert.ok(!getAllSlice.includes("supabase\n        .from('bookings')"), 'getAll must not fall back to direct client DB queries');

    // AdminBookings reads emailDelivery & idempotent cleanly (not res.email or res.duplicate)
    assert.ok(adminBookingsSrc.includes('res.emailDelivery'), 'AdminBookings must inspect res.emailDelivery');
    assert.ok(adminBookingsSrc.includes('res.idempotent'), 'AdminBookings must inspect res.idempotent');
    assert.ok(!adminBookingsSrc.includes('res.email?.'), 'AdminBookings must not check nonexistent res.email');
    assert.ok(!adminBookingsSrc.includes('res.duplicate'), 'AdminBookings must not check nonexistent res.duplicate');
    assert.ok(!adminBookingsSrc.includes('sendBookingRejection'), 'AdminBookings must not send duplicate client rejection email');
    assert.ok(adminBookingsSrc.includes('parseTimeString(booking.time)'), 'AdminBookings must convert 12h time to 24h for time input');

    // UPIVerification delegates linked bookings exclusively to server approveBooking/rejectBooking
    assert.ok(!upiVerificationSrc.includes('sendBookingRejection'), 'UPIVerification must not send duplicate rejection email');

    // Booking page shows exact compact notice directly after consultant selector and removed old bullet list
    const selectConsultantIdx = bookingPageSrc.indexOf('Select Consultant');
    const sessionDurationIdx = bookingPageSrc.indexOf('Session Duration');
    const exactMessage = 'No date or time needed now. Our team will coordinate your session after payment approval.';
    const noticeIdx = bookingPageSrc.indexOf(exactMessage);
    assert.ok(noticeIdx > selectConsultantIdx && noticeIdx < sessionDurationIdx, 'Compact scheduling notice must appear below consultant dropdown and before session duration');
    assert.ok(!bookingPageSrc.includes('No Date or Time Needed Now'), 'Old bulky card heading must be removed');
  });
});
