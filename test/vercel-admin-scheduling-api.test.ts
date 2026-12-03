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
    assert.equal(findRewrite('/api/my-bookings')?.destination, '/api/health?action=my-bookings');

    const wildcardIdx = rewrites.findIndex((r: any) => r.source === '/api/:match*');
    const scheduleRewriteIdx = rewrites.findIndex((r: any) => r.source === '/api/admin/bookings/:id/:action');
    const myBookingsIdx = rewrites.findIndex((r: any) => r.source === '/api/my-bookings');
    assert.ok(scheduleRewriteIdx >= 0 && scheduleRewriteIdx < wildcardIdx, 'Admin booking rewrite must precede /api/:match*');
    assert.ok(myBookingsIdx >= 0 && myBookingsIdx < wildcardIdx, '/api/my-bookings rewrite must precede /api/:match*');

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

    // AdminBookings reads emailDelivery & idempotent cleanly and uses IST date formatting
    assert.ok(adminBookingsSrc.includes('res.emailDelivery'), 'AdminBookings must inspect res.emailDelivery');
    assert.ok(adminBookingsSrc.includes('res.idempotent'), 'AdminBookings must inspect res.idempotent');
    assert.ok(!adminBookingsSrc.includes('res.email?.'), 'AdminBookings must not check nonexistent res.email');
    assert.ok(!adminBookingsSrc.includes('res.duplicate'), 'AdminBookings must not check nonexistent res.duplicate');
    assert.ok(!adminBookingsSrc.includes('sendBookingRejection'), 'AdminBookings must not send duplicate client rejection email');
    assert.ok(adminBookingsSrc.includes('parseTimeString(booking.time)'), 'AdminBookings must convert 12h time to 24h for time input');
    assert.ok(adminBookingsSrc.includes('formatDateInIST('), 'AdminBookings must format booking dates in IST');
    assert.ok(!adminBookingsSrc.includes('new Date(b.date).toLocaleDateString'), 'AdminBookings must not use browser-timezone toLocaleDateString on YYYY-MM-DD');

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

  it('7. Real handler default auth & DB deps: Developer Admin approves and schedules on both migrated and legacy schemas without dropping approval', async () => {
    function createSimulatedDbHandler(dbOptions: {
      missingColumns?: Set<string>;
      enforceLegacyStatusCheck?: boolean;
      initialUpiStatus?: 'pending' | 'verified';
      initialBookingStatus?: string;
      initialPaymentStatus?: string;
      userEmail?: string;
      userRole?: string | null;
      omitProfileRow?: boolean;
    }) {
      const DEV_ADMIN_ID = '99999999-aaaa-4aaa-8aaa-999999999999';
      const userEmail = dbOptions.userEmail ?? 'foundarly@developer.in';

      const dbState = {
        booking: {
          id: BOOKING_ID,
          user_id: CLIENT_USER_ID,
          consultant_id: CONSULTANT_ID,
          name: 'Aarav Mehta',
          email: 'aarav@example.com',
          date: null as string | null,
          time: null as string | null,
          session_duration: 60,
          session_price: 2999,
          status: dbOptions.initialBookingStatus ?? 'pending',
          payment_status: dbOptions.initialPaymentStatus ?? 'pending',
          meeting_room_id: null as string | null,
          approved_at: null as string | null,
          approved_by: null as string | null,
          scheduled_at: null as string | null,
          scheduled_by: null as string | null,
          schedule_version: 0,
          consultant_notified_version: 0,
          consultant_notified_at: null as string | null,
          client_notified_at: null as string | null,
          admin_schedule_notes: null as string | null,
          message: 'Need GTM review',
        } as Record<string, any>,
        upi: {
          id: '77777777-bbbb-4bbb-8bbb-777777777777',
          booking_id: BOOKING_ID,
          status: dbOptions.initialUpiStatus ?? 'pending',
          transaction_id: 'UTR-123456',
          customer_name: 'Aarav Mehta',
          customer_phone: '+91 9876543210',
          customer_email: 'aarav@example.com',
          payment_amount: 2999,
          payment_method: 'UPI',
          verified_by: dbOptions.initialUpiStatus === 'verified' ? DEV_ADMIN_ID : null,
          verified_at: dbOptions.initialUpiStatus === 'verified' ? '2026-12-03T09:00:00.000Z' : null,
          admin_notes: null as string | null,
          created_at: '2026-12-03T08:00:00.000Z',
        } as Record<string, any>,
        consultant: {
          id: CONSULTANT_ID,
          user_id: CONSULTANT_USER_ID,
          name: 'Dr. Kavita Rao',
          title: 'Principal Partner',
          email: 'kavita.rao@foundarly.test',
        },
        profile: dbOptions.omitProfileRow
          ? null
          : {
              id: DEV_ADMIN_ID,
              role: dbOptions.userRole ?? 'developer_admin',
              full_name: 'Developer Admin',
            },
      };

      const fakeDbClient = {
        auth: {
          getUser: async (token: string) => {
            if (token === 'dev-admin-tok') {
              return {
                data: {
                  user: {
                    id: DEV_ADMIN_ID,
                    email: userEmail,
                    user_metadata: { role: dbOptions.userRole ?? 'developer_admin' },
                    app_metadata: {},
                  },
                },
                error: null,
              };
            }
            return { data: { user: null }, error: { message: 'Invalid token' } };
          },
        },
        from(table: string) {
          if (table === 'profiles') {
            return {
              select() {
                return {
                  eq() {
                    return {
                      maybeSingle: async () => ({ data: dbState.profile, error: null }),
                    };
                  },
                };
              },
              upsert: async (row: any) => {
                dbState.profile = row;
                return { data: row, error: null };
              },
            };
          }

          if (table === 'upi_payments') {
            return {
              select() {
                const chain: any = {
                  eq() { return chain; },
                  order() { return chain; },
                  limit() { return chain; },
                  maybeSingle: async () => ({ data: { ...dbState.upi }, error: null }),
                  then(resolve: any) {
                    return resolve({ data: [{ ...dbState.upi }], error: null });
                  },
                };
                return chain;
              },
              update(vals: Record<string, any>) {
                return {
                  eq: async (_col: string, bId: string) => {
                    if (bId === dbState.booking.id) {
                      dbState.upi = { ...dbState.upi, ...vals };
                    }
                    return { error: null };
                  },
                };
              },
            };
          }

          if (table === 'bookings') {
            return {
              select() {
                const chain: any = {
                  _excludeId: null as string | null,
                  _eqId: null as string | null,
                  eq(col: string, val: any) {
                    if (col === 'id') chain._eqId = val;
                    return chain;
                  },
                  neq(col: string, val: any) {
                    if (col === 'id') chain._excludeId = val;
                    return chain;
                  },
                  order: async () => ({
                    data: [{ ...dbState.booking, consultants: dbState.consultant }],
                    error: null,
                  }),
                  maybeSingle: async () => {
                    if (chain._eqId && chain._eqId !== dbState.booking.id) {
                      return { data: null, error: null };
                    }
                    return {
                      data: { ...dbState.booking, consultants: dbState.consultant },
                      error: null,
                    };
                  },
                  then(resolve: any) {
                    const rows =
                      chain._excludeId === dbState.booking.id ? [] : [{ ...dbState.booking }];
                    return resolve({ data: rows, error: null });
                  },
                };
                return chain;
              },
              update(vals: Record<string, any>) {
                return {
                  eq(_col: string, targetId: string) {
                    return {
                      select() {
                        return {
                          maybeSingle: async () => {
                            if (targetId !== dbState.booking.id) {
                              return { data: null, error: null };
                            }
                            for (const col of dbOptions.missingColumns || []) {
                              if (col in vals) {
                                return {
                                  data: null,
                                  error: {
                                    code: 'PGRST204',
                                    message: `Could not find the '${col}' column of 'bookings' in the schema cache`,
                                  },
                                };
                              }
                            }
                            if (
                              dbOptions.enforceLegacyStatusCheck &&
                              (vals.status === 'approved_awaiting_schedule' || vals.status === 'scheduled')
                            ) {
                              return {
                                data: null,
                                error: {
                                  code: '23514',
                                  message:
                                    'new row for relation "bookings" violates check constraint "bookings_status_check"',
                                },
                              };
                            }
                            dbState.booking = { ...dbState.booking, ...vals };
                            return {
                              data: { ...dbState.booking, consultants: dbState.consultant },
                              error: null,
                            };
                          },
                        };
                      },
                    };
                  },
                };
              },
            };
          }

          throw new Error(`Unexpected table ${table}`);
        },
      };

      const handler = createAdminBookingsHandler({
        getServiceClient: () => fakeDbClient,
      });

      return { handler, dbState };
    }

    // Scenario A: Partial schema where only `admin_schedule_notes` is missing; `approved_at` & `approved_by` MUST still persist
    const scenarioA = createSimulatedDbHandler({
      missingColumns: new Set(['admin_schedule_notes']),
      omitProfileRow: true, // Developer admin authenticated via allowlist even if profile row missing
    });

    const approveA = createMockResponse();
    await scenarioA.handler(
      {
        method: 'POST',
        url: `/api/admin/bookings/${BOOKING_ID}/approve`,
        headers: { authorization: 'Bearer dev-admin-tok' },
      },
      approveA.res
    );
    assert.equal(approveA.getStatus(), 200);
    assert.equal(scenarioA.dbState.booking.status, 'approved_awaiting_schedule');
    assert.equal(scenarioA.dbState.booking.payment_status, 'paid');
    assert.ok(scenarioA.dbState.booking.approved_at, 'approved_at must NOT be stripped when a different optional column is missing');
    assert.ok(scenarioA.dbState.booking.approved_by, 'approved_by must NOT be stripped when a different optional column is missing');
    assert.equal(scenarioA.dbState.upi.status, 'verified');

    const scheduleA = createMockResponse();
    await scenarioA.handler(
      {
        method: 'POST',
        url: `/api/admin/bookings/${BOOKING_ID}/schedule`,
        headers: { authorization: 'Bearer dev-admin-tok' },
        body: { date: '2099-10-15', time: '14:30', adminNotes: 'Confirmed on call' },
      },
      scheduleA.res
    );
    assert.equal(scheduleA.getStatus(), 200);
    assert.equal(scheduleA.getBody().success, true);
    assert.equal(scenarioA.dbState.booking.date, '2099-10-15');
    assert.equal(scenarioA.dbState.booking.time, '02:30 PM');

    // Scenario B: Pre-migration DB missing approved_at/schedule_version AND enforcing legacy bookings_status_check
    const scenarioB = createSimulatedDbHandler({
      missingColumns: new Set([
        'approved_at',
        'approved_by',
        'scheduled_at',
        'scheduled_by',
        'schedule_version',
        'consultant_notified_at',
        'consultant_notified_version',
        'client_notified_at',
        'admin_schedule_notes',
      ]),
      enforceLegacyStatusCheck: true,
    });

    const approveB = createMockResponse();
    await scenarioB.handler(
      {
        method: 'POST',
        url: `/api/admin/bookings/${BOOKING_ID}/approve`,
        headers: { authorization: 'Bearer dev-admin-tok' },
      },
      approveB.res
    );
    assert.equal(approveB.getStatus(), 200);
    assert.equal(scenarioB.dbState.booking.status, 'confirmed', 'Legacy DB fallback must use confirmed, NEVER pending');
    assert.equal(scenarioB.dbState.booking.payment_status, 'paid');
    assert.equal(scenarioB.dbState.booking.meeting_room_id, null);

    // Scheduling immediately after approval MUST succeed (200), never return 409 APPROVAL_REQUIRED
    const scheduleB = createMockResponse();
    await scenarioB.handler(
      {
        method: 'POST',
        url: `/api/admin/bookings/${BOOKING_ID}/schedule`,
        headers: { authorization: 'Bearer dev-admin-tok' },
        body: { date: '2099-10-16', time: '10:30 AM' },
      },
      scheduleB.res
    );
    assert.equal(scheduleB.getStatus(), 200);
    assert.equal(scheduleB.getBody().success, true);
    assert.equal(scenarioB.dbState.booking.status, 'confirmed');
    assert.equal(scenarioB.dbState.booking.date, '2099-10-16');
    assert.equal(scenarioB.dbState.booking.time, '10:30 AM');

    // Scenario C: UI shows Awaiting Schedule because upi_payments.status = 'verified', even though bookings row lagged behind as pending
    const scenarioC = createSimulatedDbHandler({
      initialBookingStatus: 'pending',
      initialPaymentStatus: 'pending',
      initialUpiStatus: 'verified',
    });

    // Re-approving must actually sync the bookings row rather than skipping as idempotent no-op
    const approveC = createMockResponse();
    await scenarioC.handler(
      {
        method: 'POST',
        url: `/api/admin/bookings/${BOOKING_ID}/approve`,
        headers: { authorization: 'Bearer dev-admin-tok' },
      },
      approveC.res
    );
    assert.equal(approveC.getStatus(), 200);
    assert.notEqual(approveC.getBody().idempotent, true);
    assert.equal(scenarioC.dbState.booking.status, 'approved_awaiting_schedule');
    assert.equal(scenarioC.dbState.booking.payment_status, 'paid');
    assert.ok(scenarioC.dbState.booking.approved_at);

    // Scheduling directly when upi_payments is already verified also synchronizes payment_status & approved_at
    const scenarioC2 = createSimulatedDbHandler({
      initialBookingStatus: 'pending',
      initialPaymentStatus: 'pending',
      initialUpiStatus: 'verified',
    });
    const scheduleC2 = createMockResponse();
    await scenarioC2.handler(
      {
        method: 'POST',
        url: `/api/admin/bookings/${BOOKING_ID}/schedule`,
        headers: { authorization: 'Bearer dev-admin-tok' },
        body: { date: '2099-10-17', time: '11:00' },
      },
      scheduleC2.res
    );
    assert.equal(scheduleC2.getStatus(), 200);
    assert.equal(scenarioC2.dbState.booking.status, 'scheduled');
    assert.equal(scenarioC2.dbState.booking.payment_status, 'paid');
    assert.ok(scenarioC2.dbState.booking.approved_at);

    // Scenario D: Genuinely unapproved pending booking MUST STILL be rejected with 409 APPROVAL_REQUIRED
    const scenarioD = createSimulatedDbHandler({
      initialBookingStatus: 'pending',
      initialPaymentStatus: 'pending',
      initialUpiStatus: 'pending',
    });
    const unapprovedSchedule = createMockResponse();
    await scenarioD.handler(
      {
        method: 'POST',
        url: `/api/admin/bookings/${BOOKING_ID}/schedule`,
        headers: { authorization: 'Bearer dev-admin-tok' },
        body: { date: '2099-10-18', time: '11:00 AM' },
      },
      unapprovedSchedule.res
    );
    assert.equal(unapprovedSchedule.getStatus(), 409);
    assert.equal(unapprovedSchedule.getBody().code, 'APPROVAL_REQUIRED');

    // Non-admin user must be denied with 403 Forbidden
    const nonAdmin = createSimulatedDbHandler({
      userEmail: 'client@example.com',
      userRole: 'client',
    });
    const nonAdminRes = createMockResponse();
    await nonAdmin.handler(
      {
        method: 'POST',
        url: `/api/admin/bookings/${BOOKING_ID}/approve`,
        headers: { authorization: 'Bearer dev-admin-tok' },
      },
      nonAdminRes.res
    );
    assert.equal(nonAdminRes.getStatus(), 403);
  });
});

