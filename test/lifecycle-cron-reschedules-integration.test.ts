import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  evaluateBookingAutoCompletion,
  getCanonicalBookingStatus,
  canParticipantRequestReschedule,
} from '../src/utils/bookingLifecycle.js';
import {
  syncEligibleCompletedBookings,
  runScheduledBookingCompletionCron,
} from '../src/server/bookingCompletion.js';
import { createCronCompleteBookingsHandler } from '../src/server/diagnostics.js';
import {
  createReschedulesHandler,
  resolveRescheduleRoute,
} from '../src/server/reschedules.js';
import type { BookingWorkflowDeps, WorkflowEmailMessage } from '../src/server/bookingWorkflow.js';

const BOOKING_ID = '11111111-1111-4111-8111-111111111111';
const BOOKING_2_ID = '22222222-2222-4222-8222-222222222222';
const CONSULTANT_ID = '33333333-3333-4333-8333-333333333333';
const CLIENT_USER_ID = '44444444-4444-4444-8444-444444444444';
const CONSULTANT_USER_ID = '55555555-5555-4555-8555-555555555555';
const ADMIN_USER_ID = '66666666-6666-4666-8666-666666666666';
const STRANGER_USER_ID = '77777777-7777-4777-8777-777777777777';

function createMockResponse() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: any = null;
  let ended = false;

  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(data: any) {
      body = data;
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
    getBody: () => body,
    getHeaders: () => headers,
    isEnded: () => ended,
  };
}

function createRescheduleHarness(options?: {
  now?: Date;
  initialBooking?: Record<string, any>;
  conflictingBooking?: Record<string, any> | null;
  failEmailForRecipient?: string | null;
  initialRequests?: Array<Record<string, any>>;
}) {
  const fixedNow = options?.now || new Date('2026-11-05T10:00:00Z');
  let booking: Record<string, any> = {
    id: BOOKING_ID,
    user_id: CLIENT_USER_ID,
    consultant_id: CONSULTANT_ID,
    name: 'Aarav Mehta',
    email: 'aarav@example.com',
    phone: '+91 9876543210',
    date: '2026-11-01', // Past within 7-day IST window relative to 2026-11-05
    time: '10:00 AM',
    session_duration: 60,
    session_price: 2999,
    status: 'scheduled',
    payment_status: 'paid',
    meeting_room_id: `foundarly-${BOOKING_ID}`,
    schedule_version: 1,
    reschedule_count: 0,
    meeting_started_at: '2026-11-01T04:30:00Z',
    meeting_ended_at: '2026-11-01T05:30:00Z',
    consultants: {
      id: CONSULTANT_ID,
      user_id: CONSULTANT_USER_ID,
      name: 'Dr. Kavita Rao',
      email: 'kavita.rao@foundarly.test',
      is_active: true,
    },
    ...(options?.initialBooking || {}),
  };

  const requests: Array<Record<string, any>> = [...(options?.initialRequests || [])];
  const sentEmails: WorkflowEmailMessage[] = [];
  let reqSeq = 1;

  const fakeClient = {
    from(table: string) {
      if (table === 'consultants') {
        let eqUserId: string | null = null;
        const chain: any = {
          select: () => chain,
          eq: (col: string, val: any) => {
            if (col === 'user_id') eqUserId = val;
            return chain;
          },
          or: (expr: string) => {
            if (expr.includes(CONSULTANT_USER_ID) || expr.includes('kavita.rao@foundarly.test')) {
              eqUserId = CONSULTANT_USER_ID;
            }
            return chain;
          },
          limit: async () => ({
            data: eqUserId === CONSULTANT_USER_ID ? [{ ...booking.consultants }] : [],
            error: null,
          }),
          maybeSingle: async () => ({ data: { ...booking.consultants }, error: null }),
        };
        return chain;
      }

      if (table === 'upi_payments') {
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => ({ data: { id: 'upi-1', status: 'verified', customer_phone: '+91 9876543210' }, error: null }),
        };
        return chain;
      }

      if (table === 'bookings') {
        const state: any = { eqId: null as string | null, eqConsultantId: null as string | null, orExpr: null as string | null };
        const chain: any = {
          select: () => chain,
          eq: (col: string, val: any) => {
            if (col === 'id') state.eqId = val;
            if (col === 'consultant_id') state.eqConsultantId = val;
            return chain;
          },
          in: () => chain,
          or: (expr: string) => {
            state.orExpr = expr;
            return chain;
          },
          order: async () => ({ data: [{ ...booking }], error: null }),
          maybeSingle: async () => ({
            data: !state.eqId || state.eqId === booking.id ? { ...booking } : null,
            error: null,
          }),
          then: (resolve: any) => {
            if (state.eqConsultantId === CONSULTANT_ID || (state.orExpr && state.orExpr.includes(CLIENT_USER_ID))) {
              return resolve({ data: [{ id: booking.id }], error: null });
            }
            return resolve({ data: [], error: null });
          },
          update: (vals: Record<string, any>) => ({
            eq: (_col: string, id: string) => {
              if (id === booking.id) {
                booking = { ...booking, ...vals };
              }
              return {
                error: null,
                select: () => ({
                  maybeSingle: async () => ({ data: id === booking.id ? { ...booking } : null, error: null }),
                }),
              };
            },
          }),
        };
        return chain;
      }

      if (table === 'reschedule_requests') {
        const filters: any = { eqId: null, eqBookingId: null, inStatuses: null as string[] | null };
        const chain: any = {
          select: () => chain,
          eq: (col: string, val: any) => {
            if (col === 'id') filters.eqId = val;
            if (col === 'booking_id') filters.eqBookingId = val;
            return chain;
          },
          in: (_col: string, vals: string[]) => {
            filters.inStatuses = vals;
            return chain;
          },
          order: async () => ({
            data: [...requests].reverse(),
            error: null,
          }),
          limit: async (n: number) => {
            const matched = requests.filter((r) => {
              if (filters.eqBookingId && r.booking_id !== filters.eqBookingId) return false;
              if (filters.inStatuses && !filters.inStatuses.includes(r.status)) return false;
              return true;
            });
            return { data: matched.slice(0, n), error: null };
          },
          maybeSingle: async () => {
            const matched = requests.find((r) => !filters.eqId || r.id === filters.eqId) || null;
            return { data: matched ? { ...matched } : null, error: null };
          },
          insert: (payload: Record<string, any>) => ({
            select: () => ({
              single: async () => {
                const duplicate = requests.find(
                  (r) =>
                    r.booking_id === payload.booking_id &&
                    (r.status === 'pending_review' || r.status === 'awaiting_consultant_confirmation')
                );
                if (duplicate) {
                  return { data: null, error: { code: '23505', message: 'duplicate key value' } };
                }
                const newRow = {
                  id: `aaaaaaaa-0000-4000-8000-00000000000${reqSeq++}`,
                  created_at: fixedNow.toISOString(),
                  updated_at: fixedNow.toISOString(),
                  ...payload,
                };
                requests.push(newRow);
                return { data: { ...newRow }, error: null };
              },
            }),
          }),
          update: (vals: Record<string, any>) => ({
            eq: (_col: string, targetId: string) => ({
              select: () => ({
                single: async () => {
                  const idx = requests.findIndex((r) => r.id === targetId);
                  if (idx === -1) return { data: null, error: { message: 'Not found' } };
                  requests[idx] = { ...requests[idx], ...vals };
                  return { data: { ...requests[idx] }, error: null };
                },
              }),
            }),
          }),
        };
        return chain;
      }

      throw new Error(`Unexpected table ${table}`);
    },
  };

  const workflowDeps: BookingWorkflowDeps = {
    getBookingById: async (id: string) => (id === booking.id ? { ...booking } : null),
    updateBooking: async (id: string, fields: Record<string, any>) => {
      assert.equal(id, booking.id);
      booking = { ...booking, ...fields };
      return { ...booking };
    },
    markUpiPaymentsStatus: async () => {},
    getLatestUpiPaymentPhone: async () => '+91 9876543210',
    findConflictingBooking: async () => options?.conflictingBooking ?? null,
    sendEmail: async (msg: WorkflowEmailMessage) => {
      if (options?.failEmailForRecipient && msg.to === options.failEmailForRecipient) {
        return { success: false, error: 'Simulated SMTP failure' };
      }
      sentEmails.push(msg);
      return { success: true, messageId: `<wf-${sentEmails.length}@foundarly.test>` };
    },
    isEmailConfigured: () => true,
    siteUrl: 'https://www.foundarlybusinessworld.in',
    now: () => fixedNow,
  };

  const handler = createReschedulesHandler({
    getServiceClient: () => fakeClient,
    authenticateUser: async (req) => {
      const auth = String(req.headers?.authorization || '');
      if (auth === 'Bearer client-tok') {
        return {
          ok: true,
          user: { id: CLIENT_USER_ID, email: 'aarav@example.com', user_metadata: { full_name: 'Aarav Mehta' } },
          profile: { id: CLIENT_USER_ID, role: 'client', full_name: 'Aarav Mehta' },
        };
      }
      if (auth === 'Bearer consultant-tok') {
        return {
          ok: true,
          user: { id: CONSULTANT_USER_ID, email: 'kavita.rao@foundarly.test', user_metadata: { full_name: 'Dr. Kavita Rao' } },
          profile: { id: CONSULTANT_USER_ID, role: 'consultant', full_name: 'Dr. Kavita Rao' },
        };
      }
      if (auth === 'Bearer stranger-tok') {
        return {
          ok: true,
          user: { id: STRANGER_USER_ID, email: 'stranger@example.com' },
          profile: { id: STRANGER_USER_ID, role: 'client', full_name: 'Stranger' },
        };
      }
      return { ok: false, status: 401, error: 'Unauthorized', code: 'UNAUTHENTICATED' };
    },
    authenticateAdmin: async (req) => {
      const auth = String(req.headers?.authorization || '');
      if (auth === 'Bearer admin-tok') {
        return {
          ok: true,
          user: { id: ADMIN_USER_ID, email: 'admin@foundarlybusinessworld.in' },
          profile: { id: ADMIN_USER_ID, role: 'super_admin', full_name: 'Foundarly Admin' },
        };
      }
      if (!auth) return { ok: false, status: 401, error: 'Unauthorized', code: 'UNAUTHENTICATED' };
      return { ok: false, status: 403, error: 'Forbidden', code: 'FORBIDDEN' };
    },
    buildWorkflowDeps: () => workflowDeps,
    sendNotificationEmail: async (msg) => {
      if (options?.failEmailForRecipient && msg.to === options.failEmailForRecipient) {
        return { success: false, error: 'Simulated SMTP failure' };
      }
      sentEmails.push({ to: msg.to, subject: msg.subject, html: msg.html, text: msg.text });
      return { success: true, messageId: `<res-${sentEmails.length}@foundarly.test>` };
    },
    isEmailReady: () => true,
    now: () => fixedNow,
  });

  return {
    handler,
    getBooking: () => ({ ...booking }),
    getRequests: () => [...requests],
    getSentEmails: () => [...sentEmails],
  };
}

describe('Booking Auto-Completion Cron & Admin-Controlled Reschedule Integration Suite', () => {
  it('1. Scheduled completion cron transitions only expired 7-day paid bookings, respects active reschedule blocks, and enforces CRON_SECRET auth', async () => {
    const referenceNow = new Date('2026-11-15T12:00:00Z');
    const mockDbRows: Record<string, any>[] = [
      {
        id: 'bk-expired-complete',
        status: 'scheduled',
        payment_status: 'paid',
        date: '2026-11-01', // session ends 2026-11-01T05:30Z -> 7d ends 2026-11-08T05:30Z -> elapsed!
        time: '10:00 AM',
        session_duration: 60,
      },
      {
        id: 'bk-expired-but-pending-reschedule',
        status: 'scheduled',
        payment_status: 'paid',
        date: '2026-11-01',
        time: '10:00 AM',
        session_duration: 60,
      },
      {
        id: 'bk-within-7d',
        status: 'scheduled',
        payment_status: 'paid',
        date: '2026-11-10', // inside 7d window on Nov 15
        time: '10:00 AM',
        session_duration: 60,
      },
      {
        id: 'bk-future',
        status: 'scheduled',
        payment_status: 'paid',
        date: '2026-12-01',
        time: '10:00 AM',
        session_duration: 60,
      },
    ];

    const cronDb = {
      from(table: string) {
        if (table === 'bookings') {
          return {
            select: () => ({
              in: async () => ({ data: mockDbRows.map((r) => ({ ...r })), error: null }),
            }),
            update: (vals: any) => ({
              eq: (_c: string, id: string) => ({
                in: async (_c2: string, statuses: string[]) => {
                  const row = mockDbRows.find((r) => r.id === id);
                  if (row && statuses.includes(row.status)) {
                    row.status = vals.status;
                  }
                  return { error: null };
                },
              }),
            }),
          };
        }
        if (table === 'upi_payments') {
          return {
            select: () => ({
              in: () => ({ order: async () => ({ data: [], error: null }) }),
            }),
          };
        }
        if (table === 'reschedule_requests') {
          return {
            select: () => ({
              in: async () => ({
                data: [{ booking_id: 'bk-expired-but-pending-reschedule', status: 'pending_review' }],
                error: null,
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    const cronResult = await runScheduledBookingCompletionCron(cronDb, referenceNow);
    assert.equal(cronResult.success, true);
    assert.equal(cronResult.inspectedCount, 4);
    assert.equal(cronResult.completedCount, 1);
    assert.deepEqual(cronResult.completedIds, ['bk-expired-complete']);
    assert.equal(cronResult.skippedActiveRescheduleCount, 1);
    assert.equal(mockDbRows[0].status, 'completed');
    assert.equal(mockDbRows[1].status, 'scheduled', 'Active reschedule request must prevent auto-completion');
    assert.equal(mockDbRows[2].status, 'scheduled');
    assert.equal(mockDbRows[3].status, 'scheduled');

    // Vercel cron handler authentication via CRON_SECRET
    const prevSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'super-secret-cron-token-123';
    try {
      const cronHandler = createCronCompleteBookingsHandler({
        getServiceClient: () => cronDb,
        runCron: async (client) => runScheduledBookingCompletionCron(client, referenceNow),
      });

      const unauthRes = createMockResponse();
      await cronHandler({ method: 'GET', headers: {} }, unauthRes.res);
      assert.equal(unauthRes.getStatus(), 401);

      const authRes = createMockResponse();
      await cronHandler(
        { method: 'GET', headers: { authorization: 'Bearer super-secret-cron-token-123' } },
        authRes.res
      );
      assert.equal(authRes.getStatus(), 200);
      assert.equal(authRes.getBody().triggeredBy, 'cron_secret');
    } finally {
      if (prevSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prevSecret;
    }
  });

  it('2. Admin-controlled reschedule API enforces route parsing, auth, duplicate blocks, admin workflow transitions, lifecycle reset, and email non-leakage', async () => {
    // Route parser verification
    assert.deepEqual(resolveRescheduleRoute({ method: 'GET', url: '/api/reschedules' }), {
      scope: 'participant',
      action: 'list',
    });
    assert.deepEqual(resolveRescheduleRoute({ method: 'POST', url: '/api/reschedules' }), {
      scope: 'participant',
      action: 'create',
    });
    assert.deepEqual(resolveRescheduleRoute({ method: 'GET', url: '/api/admin/reschedules', query: { scope: 'admin' } }), {
      scope: 'admin',
      action: 'list',
    });
    assert.deepEqual(
      resolveRescheduleRoute({
        method: 'POST',
        url: '/api/reschedules',
        query: { scope: 'admin', id: BOOKING_ID, action: 'approve' },
      }),
      { scope: 'admin', action: 'approve', requestId: BOOKING_ID }
    );

    const harness = createRescheduleHarness({ now: new Date('2026-11-05T10:00:00Z') });

    // Unauthorized caller rejected
    const strangerRes = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: '/api/reschedules',
        headers: { authorization: 'Bearer stranger-tok' },
        body: { bookingId: BOOKING_ID, proposedDate: '2026-11-12', proposedTime: '14:00', reason: 'Travel' },
      },
      strangerRes.res
    );
    assert.equal(strangerRes.getStatus(), 403);

    // Past IST proposal rejected
    const pastRes = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: '/api/reschedules',
        headers: { authorization: 'Bearer client-tok' },
        body: { bookingId: BOOKING_ID, proposedDate: '2026-11-01', proposedTime: '09:00', reason: 'Past date' },
      },
      pastRes.res
    );
    assert.equal(pastRes.getStatus(), 400);
    assert.equal(pastRes.getBody().code, 'PAST_DATE');

    // Client submits valid reschedule inside 7-day post-session window -> 201, booking schedule UNCHANGED
    const createRes = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: '/api/reschedules',
        headers: { authorization: 'Bearer client-tok' },
        body: { bookingId: BOOKING_ID, proposedDate: '2026-11-12', proposedTime: '15:30', reason: 'Board travel conflict' },
      },
      createRes.res
    );
    assert.equal(createRes.getStatus(), 201);
    const reqId = createRes.getBody().request.id;
    assert.equal(createRes.getBody().request.status, 'pending_review');
    assert.equal(harness.getBooking().date, '2026-11-01', 'Original schedule must remain intact until admin approves');
    assert.equal(harness.getBooking().time, '10:00 AM');
    assert.ok(harness.getSentEmails().length >= 1);
    for (const email of harness.getSentEmails()) {
      assert.ok(!email.html.includes('/meeting/'), 'Submission notification must not leak meeting URL');
    }

    // Duplicate active request blocked with 409
    const dupRes = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: '/api/reschedules',
        headers: { authorization: 'Bearer consultant-tok' },
        body: { bookingId: BOOKING_ID, proposedDate: '2026-11-13', proposedTime: '11:00', reason: 'Duplicate check' },
      },
      dupRes.res
    );
    assert.equal(dupRes.getStatus(), 409);
    assert.equal(dupRes.getBody().code, 'DUPLICATE_RESCHEDULE_REQUEST');

    // Admin marks awaiting consultant confirmation
    const awaitRes = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: `/api/admin/reschedules/${reqId}/await-consultant`,
        query: { scope: 'admin', id: reqId, action: 'await-consultant' },
        headers: { authorization: 'Bearer admin-tok' },
        body: { adminNotes: 'Called consultant to confirm availability' },
      },
      awaitRes.res
    );
    assert.equal(awaitRes.getStatus(), 200);
    assert.equal(awaitRes.getBody().request.status, 'awaiting_consultant_confirmation');

    // Admin approves & finalizes updated IST schedule -> resets meeting_started_at / meeting_ended_at & 7-day window
    const approveRes = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: `/api/admin/reschedules/${reqId}/approve`,
        query: { scope: 'admin', id: reqId, action: 'approve' },
        headers: { authorization: 'Bearer admin-tok' },
        body: { finalDate: '2026-11-14', finalTime: '16:00', adminNotes: 'Confirmed with both participants' },
      },
      approveRes.res
    );
    assert.equal(approveRes.getStatus(), 200);
    assert.equal(approveRes.getBody().request.status, 'approved');
    assert.equal(approveRes.getBody().request.final_date, '2026-11-14');
    assert.equal(approveRes.getBody().request.final_time, '04:00 PM');

    const updatedBooking = harness.getBooking();
    assert.equal(updatedBooking.date, '2026-11-14');
    assert.equal(updatedBooking.time, '04:00 PM');
    assert.equal(updatedBooking.meeting_started_at, null, 'Approved reschedule must reset previous session timestamps');
    assert.equal(updatedBooking.meeting_ended_at, null, 'Approved reschedule must reset previous session end timestamps');
    assert.equal(getCanonicalBookingStatus(updatedBooking, new Date('2026-11-05T10:00:00Z')), 'meeting_scheduled');

    // Consultant submits another request after approval -> rejection requires reason & preserves confirmed schedule
    const consCreateRes = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: '/api/reschedules',
        headers: { authorization: 'Bearer consultant-tok' },
        body: { bookingId: BOOKING_ID, proposedDate: '2026-11-16', proposedTime: '12:00', reason: 'Keynote clash' },
      },
      consCreateRes.res
    );
    assert.equal(consCreateRes.getStatus(), 201);
    const req2Id = consCreateRes.getBody().request.id;

    const noReasonRej = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: `/api/admin/reschedules/${req2Id}/reject`,
        query: { scope: 'admin', id: req2Id, action: 'reject' },
        headers: { authorization: 'Bearer admin-tok' },
        body: { rejectionReason: '' },
      },
      noReasonRej.res
    );
    assert.equal(noReasonRej.getStatus(), 400);

    const rejRes = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: `/api/admin/reschedules/${req2Id}/reject`,
        query: { scope: 'admin', id: req2Id, action: 'reject' },
        headers: { authorization: 'Bearer admin-tok' },
        body: { rejectionReason: 'Client unavailable at proposed slot' },
      },
      rejRes.res
    );
    assert.equal(rejRes.getStatus(), 200);
    assert.equal(rejRes.getBody().request.status, 'rejected');
    assert.equal(harness.getBooking().date, '2026-11-14', 'Rejecting reschedule must preserve current confirmed schedule');
    assert.equal(harness.getBooking().time, '04:00 PM');
  });

  it('3. Admin approval enforces consultant slot conflict check (409) without mutating booking', async () => {
    const harness = createRescheduleHarness({
      now: new Date('2026-11-05T10:00:00Z'),
      conflictingBooking: { id: BOOKING_2_ID, date: '2026-11-12', time: '03:30 PM', status: 'scheduled' },
    });

    const createRes = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: '/api/reschedules',
        headers: { authorization: 'Bearer client-tok' },
        body: { bookingId: BOOKING_ID, proposedDate: '2026-11-12', proposedTime: '15:30', reason: 'Need Friday slot' },
      },
      createRes.res
    );
    assert.equal(createRes.getStatus(), 201);
    const reqId = createRes.getBody().request.id;

    const approveConflict = createMockResponse();
    await harness.handler(
      {
        method: 'POST',
        url: `/api/admin/reschedules/${reqId}/approve`,
        query: { scope: 'admin', id: reqId, action: 'approve' },
        headers: { authorization: 'Bearer admin-tok' },
        body: { finalDate: '2026-11-12', finalTime: '15:30' },
      },
      approveConflict.res
    );
    assert.equal(approveConflict.getStatus(), 409);
    assert.equal(approveConflict.getBody().code, 'CONSULTANT_SLOT_CONFLICT');
    assert.equal(harness.getBooking().date, '2026-11-01');
  });

  it('4. Source invariants: Vercel Hobby 12-fn cap, cron config, consistent UI gating & Admin Reschedules route exist', () => {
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
    assert.ok(files.length <= 12, `Vercel Hobby cap requires <= 12 functions, found ${files.length}`);

    const vercelJson = JSON.parse(fs.readFileSync(path.resolve('vercel.json'), 'utf8'));
    assert.ok(Array.isArray(vercelJson.crons) && vercelJson.crons.some((c: any) => c.path === '/api/cron/complete-bookings'));

    const myBookingsSrc = fs.readFileSync(path.resolve('src/pages/MyBookings.tsx'), 'utf8');
    const consultantDashSrc = fs.readFileSync(path.resolve('src/pages/ConsultantDashboard.tsx'), 'utf8');
    const meetingSrc = fs.readFileSync(path.resolve('src/pages/Meeting.tsx'), 'utf8');
    const adminSidebarSrc = fs.readFileSync(path.resolve('src/components/admin/AdminSidebar.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');

    assert.ok(myBookingsSrc.includes('canParticipantRequestReschedule'), 'MyBookings must use canonical reschedule eligibility');
    assert.ok(myBookingsSrc.includes('reschedulesService'), 'MyBookings must use admin-controlled reschedulesService');
    assert.ok(!myBookingsSrc.includes("localStatus === 'live'"), 'MyBookings must not keep stale client bypass helpers');
    assert.ok(consultantDashSrc.includes('canParticipantRequestReschedule'), 'ConsultantDashboard must use canonical reschedule eligibility');
    const upcomingSliceStart = consultantDashSrc.indexOf('canonical === "meeting_scheduled" && eligibility.sessionStatus === "upcoming"');
    const upcomingSliceEnd = consultantDashSrc.indexOf('return rescheduleBtn;', upcomingSliceStart);
    const upcomingBranch = upcomingSliceStart >= 0 && upcomingSliceEnd > upcomingSliceStart
      ? consultantDashSrc.slice(upcomingSliceStart, upcomingSliceEnd)
      : '';
    assert.ok(upcomingBranch.length > 0, 'ConsultantDashboard must handle upcoming scheduled state');
    assert.ok(!upcomingBranch.includes('Copy Link'), 'ConsultantDashboard must not expose advance Copy Link action before T-5m');
    assert.ok(!upcomingBranch.includes('/meeting/'), 'ConsultantDashboard upcoming card must not link directly to /meeting/ before T-5m');
    assert.ok(meetingSrc.includes('reschedulesService.requestReschedule'), 'Meeting page must route reschedule requests to admin review');
    assert.ok(!meetingSrc.includes("localStatus === 'live'"), 'Meeting page must not allow client-clock bypass of server validation');
    assert.ok(adminSidebarSrc.includes('/admin/reschedules'), 'AdminSidebar must link to /admin/reschedules');
    assert.ok(appSrc.includes('path="reschedules"') && appSrc.includes('AdminReschedules'), 'App.tsx must register /admin/reschedules nested route');

    // Verify canParticipantRequestReschedule blocks completed/unscheduled/rejected
    assert.equal(canParticipantRequestReschedule({ status: 'completed', payment_status: 'paid', date: '2026-01-01', time: '10:00 AM' }).eligible, false);
    assert.equal(canParticipantRequestReschedule({ status: 'approved_awaiting_schedule', payment_status: 'paid', date: null, time: null }).eligible, false);
    assert.equal(evaluateBookingAutoCompletion({ status: 'pending', payment_status: 'paid', date: '2026-01-01', time: '10:00 AM' }).eligible, false);
  });
});
