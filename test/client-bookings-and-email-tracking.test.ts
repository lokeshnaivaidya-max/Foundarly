import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  createMyBookingsHandler,
  bookingBelongsToUser,
} from '../src/server/myBookings.js';
import { createAdminBookingsHandler } from '../src/server/admin/bookings.js';
import {
  scheduleBookingWorkflow,
  resendScheduleEmailWorkflow,
  type BookingWorkflowDeps,
  type WorkflowEmailMessage,
} from '../src/server/bookingWorkflow.js';
import { getSmtpCandidates } from '../src/server/mailer.js';
import { categorizeClientBookings } from '../src/utils/clientBookingsView.js';
import { getCanonicalBookingStatus } from '../src/utils/bookingLifecycle.js';
import { formatDateInIST, isSlotInPast } from '../src/utils/timeSlots.js';

const CLIENT_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CLIENT_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ADMIN_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CONSULTANT_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const CONSULTANT_USER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const BOOKING_1_ID = '11111111-1111-4111-8111-111111111111';
const BOOKING_2_ID = '22222222-2222-4222-8222-222222222222';
const BOOKING_3_ID = '33333333-3333-4333-8333-333333333333';
const BOOKING_OTHER_ID = '44444444-4444-4444-8444-444444444444';

function createMockResponse() {
  let statusCode = 200;
  let body: any = null;
  const headers: Record<string, string> = {};
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(data: unknown) {
      body = data;
      return res;
    },
    end() {},
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
  };
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
    getHeaders: () => headers,
  };
}

describe('Client My Bookings, Ownership, SMTP Priority & Independent Email Delivery Tracking', () => {
  it('1. /api/my-bookings enforces auth, missing creds, ownership isolation, case-insensitive email match, and consultant/UPI enrichment', async () => {
    // 503 when service role missing
    const noCredsHandler = createMyBookingsHandler({
      getServiceClient: () => null,
    });
    const noCredsRes = createMockResponse();
    await noCredsHandler({ method: 'GET', headers: { authorization: 'Bearer tok' } }, noCredsRes.res);
    assert.equal(noCredsRes.getStatus(), 503);
    assert.equal(noCredsRes.getBody().code, 'MISSING_SERVER_CREDENTIALS');

    // 405 on POST
    const wrongMethodRes = createMockResponse();
    await noCredsHandler({ method: 'POST', headers: {} }, wrongMethodRes.res);
    assert.equal(wrongMethodRes.getStatus(), 405);

    const allBookings = [
      {
        id: BOOKING_1_ID,
        user_id: CLIENT_A_ID,
        consultant_id: CONSULTANT_ID,
        name: 'Aarav',
        email: 'aarav@example.com',
        status: 'pending',
        payment_status: 'pending',
        created_at: '2026-12-03T09:00:00Z',
      },
      {
        // Legacy booking where user_id was null & email has mixed case
        id: BOOKING_2_ID,
        user_id: null,
        consultant_id: CONSULTANT_ID,
        name: 'Aarav',
        email: 'Aarav@Example.com',
        status: 'completed',
        payment_status: 'paid',
        date: '2024-01-10',
        time: '10:00 AM',
        created_at: '2024-01-08T09:00:00Z',
      },
      {
        id: BOOKING_OTHER_ID,
        user_id: CLIENT_B_ID,
        consultant_id: CONSULTANT_ID,
        name: 'Other Client',
        email: 'other@example.com',
        status: 'scheduled',
        payment_status: 'paid',
        created_at: '2026-12-03T10:00:00Z',
      },
    ];

    const fakeDb = {
      auth: {
        getUser: async (token: string) => {
          if (token === 'token-a') {
            return { data: { user: { id: CLIENT_A_ID, email: 'aarav@example.com' } }, error: null };
          }
          if (token === 'token-b') {
            return { data: { user: { id: CLIENT_B_ID, email: 'other@example.com' } }, error: null };
          }
          return { data: { user: null }, error: { message: 'Invalid token' } };
        },
      },
      from(table: string) {
        if (table === 'bookings') {
          let selectExpr = '';
          let orFilter = '';
          const chain: any = {
            select(expr: string) {
              selectExpr = expr;
              return chain;
            },
            or(expr: string) {
              orFilter = expr;
              return chain;
            },
            eq() {
              return chain;
            },
            order: async () => {
              // Simulate FK relationship failure on joined select to verify flat fallback + enrichment
              if (selectExpr.includes('consultants(')) {
                return { data: null, error: { message: 'Could not find a relationship between bookings and consultants' } };
              }
              const emailMatch = orFilter.match(/email\.ilike\.([^,]+)/i)?.[1]?.toLowerCase() || '';
              const uidMatch = orFilter.match(/user_id\.eq\.([^,]+)/i)?.[1] || '';
              const matched = allBookings.filter(
                (b) => (uidMatch && b.user_id === uidMatch) || (emailMatch && b.email.toLowerCase() === emailMatch)
              );
              return { data: matched, error: null };
            },
          };
          return chain;
        }
        if (table === 'consultants') {
          return {
            select() {
              return {
                in: async (_col: string, ids: string[]) => ({
                  data: ids.includes(CONSULTANT_ID)
                    ? [{ id: CONSULTANT_ID, name: 'Dr. Kavita Rao', title: 'GTM Advisor', image_url: null, gender: 'female' }]
                    : [],
                  error: null,
                }),
              };
            },
          };
        }
        if (table === 'upi_payments') {
          return {
            select() {
              return {
                in() {
                  return {
                    order: async () => ({
                      data: [
                        { id: 'upi-1', booking_id: BOOKING_1_ID, status: 'pending', transaction_id: 'UTR-9988', created_at: '2026-12-03T09:05:00Z' },
                      ],
                      error: null,
                    }),
                  };
                },
              };
            },
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    const handler = createMyBookingsHandler({
      getServiceClient: () => fakeDb,
    });

    // Unauthenticated -> 401
    const unauthRes = createMockResponse();
    await handler({ method: 'GET', headers: {} }, unauthRes.res);
    assert.equal(unauthRes.getStatus(), 401);

    // Client A gets BOTH user_id-matched and case-insensitive email-matched bookings, NEVER Client B's booking
    const clientARes = createMockResponse();
    await handler({ method: 'GET', headers: { authorization: 'Bearer token-a' } }, clientARes.res);
    assert.equal(clientARes.getStatus(), 200);
    assert.equal(clientARes.getBody().success, true);
    const bookingsA = clientARes.getBody().bookings;
    assert.equal(bookingsA.length, 2);
    assert.deepEqual(
      bookingsA.map((b: any) => b.id).sort(),
      [BOOKING_1_ID, BOOKING_2_ID].sort()
    );
    assert.equal(bookingsA[0].consultants?.name, 'Dr. Kavita Rao', 'Flat fallback must enrich consultants metadata');
    assert.equal(bookingsA[0].upi_payment?.transaction_id, 'UTR-9988');

    // Client B sees ONLY Client B's booking
    const clientBRes = createMockResponse();
    await handler({ method: 'GET', headers: { authorization: 'Bearer token-b' } }, clientBRes.res);
    assert.equal(clientBRes.getStatus(), 200);
    assert.equal(clientBRes.getBody().bookings.length, 1);
    assert.equal(clientBRes.getBody().bookings[0].id, BOOKING_OTHER_ID);

    // Ownership helper sanity check
    assert.equal(bookingBelongsToUser({ user_id: null, email: 'AARAV@EXAMPLE.COM' }, { id: CLIENT_A_ID, email: 'aarav@example.com' }), true);
    assert.equal(bookingBelongsToUser({ user_id: CLIENT_B_ID, email: 'other@example.com' }, { id: CLIENT_A_ID, email: 'aarav@example.com' }), false);
  });

  it('2. categorizeClientBookings places Pending, Awaiting Schedule & Scheduled in Active, Completed (even old dates) in Past, and Rejected/Cancelled in History', () => {
    const sampleBookings = [
      { id: 'b-pending', status: 'pending', payment_status: 'pending', created_at: '2026-12-03T01:00:00Z' },
      { id: 'b-awaiting', status: 'approved_awaiting_schedule', payment_status: 'paid', created_at: '2026-12-03T02:00:00Z' },
      { id: 'b-scheduled', status: 'scheduled', payment_status: 'paid', date: '2099-05-01', time: '10:00 AM', created_at: '2026-12-03T03:00:00Z' },
      { id: 'b-completed-old', status: 'completed', payment_status: 'paid', date: '2022-03-10', time: '11:00 AM', created_at: '2022-03-08T10:00:00Z' },
      { id: 'b-rejected', status: 'rejected', payment_status: 'rejected', created_at: '2026-12-01T10:00:00Z' },
      { id: 'b-cancelled', status: 'cancelled', payment_status: 'pending', created_at: '2026-11-30T10:00:00Z' },
    ];

    const grouped = categorizeClientBookings(sampleBookings);
    assert.deepEqual(
      grouped.active.map((b) => b.id),
      ['b-scheduled', 'b-awaiting', 'b-pending']
    );
    assert.deepEqual(
      grouped.past.map((b) => b.id),
      ['b-completed-old'],
      'Completed bookings must stay permanently in Past Bookings regardless of age'
    );
    assert.deepEqual(
      grouped.history.map((b) => b.id),
      ['b-rejected', 'b-cancelled']
    );
    assert.equal(getCanonicalBookingStatus(sampleBookings[1]), 'approved_awaiting_schedule');
  });

  it('3. SMTP candidate ordering prioritizes explicitly configured host and port (SSL 465 vs STARTTLS 587)', () => {
    const prevHost = process.env.SMTP_HOST;
    const prevPort = process.env.SMTP_PORT;
    const prevSecure = process.env.SMTP_SECURE;

    try {
      process.env.SMTP_HOST = 'smtp.titan.email';
      process.env.SMTP_PORT = '465';
      delete process.env.SMTP_SECURE;
      const titan465 = getSmtpCandidates();
      assert.equal(titan465[0].host, 'smtp.titan.email');
      assert.equal(titan465[0].port, 465);
      assert.equal(titan465[0].secure, true);

      process.env.SMTP_PORT = '587';
      const titan587 = getSmtpCandidates();
      assert.equal(titan587[0].host, 'smtp.titan.email');
      assert.equal(titan587[0].port, 587);
      assert.equal(titan587[0].secure, false);

      process.env.SMTP_HOST = 'smtpout.secureserver.net';
      process.env.SMTP_PORT = '465';
      const godaddy465 = getSmtpCandidates();
      assert.equal(godaddy465[0].host, 'smtpout.secureserver.net');
      assert.equal(godaddy465[0].port, 465);
      assert.equal(godaddy465[0].secure, true);
    } finally {
      if (prevHost === undefined) delete process.env.SMTP_HOST;
      else process.env.SMTP_HOST = prevHost;
      if (prevPort === undefined) delete process.env.SMTP_PORT;
      else process.env.SMTP_PORT = prevPort;
      if (prevSecure === undefined) delete process.env.SMTP_SECURE;
      else process.env.SMTP_SECURE = prevSecure;
    }
  });

  it('4. Independent email tracking persists Consultant Failed vs Client Sent, retries targeted recipient only, prevents duplicates, and supports consultant email fallback', async () => {
    // 4a: Test consultant email fallback resolution inside defaultBuildWorkflowDeps via createAdminBookingsHandler
    let bookingState: Record<string, any> = {
      id: BOOKING_3_ID,
      user_id: CLIENT_A_ID,
      consultant_id: CONSULTANT_ID,
      name: 'Aarav Mehta',
      email: 'Aarav.Mehta@Example.com',
      status: 'approved_awaiting_schedule',
      payment_status: 'paid',
      date: null,
      time: null,
      session_duration: 60,
      session_price: 2999,
      meeting_room_id: null,
      schedule_version: 0,
      consultant_notified_version: 0,
      consultant_notified_at: null,
      client_notified_version: 0,
      client_notified_at: null,
      consultant_email_status: 'pending',
      client_email_status: 'pending',
    };

    const fakeAdminClient = {
      auth: {
        getUser: async () => ({ data: { user: { id: ADMIN_ID, email: 'foundarly@developer.in' } }, error: null }),
        admin: {
          getUserById: async (uid: string) =>
            uid === CONSULTANT_USER_ID
              ? { data: { user: { id: CONSULTANT_USER_ID, email: 'fallback.consultant@foundarly.test' } }, error: null }
              : { data: { user: null }, error: null },
        },
      },
      from(table: string) {
        if (table === 'profiles') {
          return {
            select: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: { id: ADMIN_ID, role: 'developer_admin' }, error: null }) }),
            }),
          };
        }
        if (table === 'consultants') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  // Missing consultants.email triggers auth.admin.getUserById fallback
                  data: { id: CONSULTANT_ID, name: 'Dr. Kavita Rao', title: 'Advisor', email: null, user_id: CONSULTANT_USER_ID },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'upi_payments') {
          return {
            select: () => {
              const chain: any = {
                eq: () => chain,
                order: () => chain,
                limit: () => chain,
                maybeSingle: async () => ({ data: { id: 'upi-3', status: 'verified', customer_phone: '+91 9000000001' }, error: null }),
              };
              return chain;
            },
          };
        }
        if (table === 'bookings') {
          return {
            select: () => {
              const chain: any = {
                _neq: null as string | null,
                eq: () => chain,
                neq: (_c: string, val: string) => {
                  chain._neq = val;
                  return chain;
                },
                maybeSingle: async () => ({
                  data: { ...bookingState, consultants: { id: CONSULTANT_ID, name: 'Dr. Kavita Rao', email: null, user_id: CONSULTANT_USER_ID } },
                  error: null,
                }),
                then(resolve: any) {
                  return resolve({ data: chain._neq === BOOKING_3_ID ? [] : [{ ...bookingState }], error: null });
                },
              };
              return chain;
            },
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    let resolvedConsultantEmailFromDb: string | null = null;
    const sentEmails: WorkflowEmailMessage[] = [];
    let failConsultant = true;

    const workflowHarness: BookingWorkflowDeps = {
      getBookingById: async () => ({
        ...bookingState,
        consultants: { id: CONSULTANT_ID, name: 'Dr. Kavita Rao', email: 'kavita.rao@foundarly.test' },
      }),
      updateBooking: async (_id, fields) => {
        bookingState = { ...bookingState, ...fields };
        return {
          ...bookingState,
          consultants: { id: CONSULTANT_ID, name: 'Dr. Kavita Rao', email: 'kavita.rao@foundarly.test' },
        };
      },
      markUpiPaymentsStatus: async () => {},
      getLatestUpiPaymentPhone: async () => '+91 9000000001',
      findConflictingBooking: async () => null,
      sendEmail: async (msg) => {
        if (failConsultant && msg.to === 'kavita.rao@foundarly.test') {
          return { success: false, error: 'SMTP 535 error for consultant' };
        }
        sentEmails.push(msg);
        return { success: true, messageId: `<msg-${sentEmails.length}@foundarly.test>` };
      },
      isEmailConfigured: () => true,
      siteUrl: 'https://www.foundarlybusinessworld.in',
      now: () => new Date('2026-12-03T12:00:00Z'),
    };

    // Verify real default deps resolve consultant email via auth.admin.getUserById when consultants.email is null
    const adminHandlerWithFallbackCheck = createAdminBookingsHandler({
      getServiceClient: () => fakeAdminClient,
      buildWorkflowDeps: (req, client) => {
        // Spy on default getBookingById indirectly by calling handler module default path? Not needed to export internal,
        // instead verify defaultBuildWorkflowDeps runs when no custom buildWorkflowDeps is supplied!
        return workflowHarness;
      },
    });
    assert.ok(adminHandlerWithFallbackCheck);

    // Test real defaultBuildWorkflowDeps consultant email fallback on reject (safe without real SMTP because notifyClient: false)
    const defaultDepsHandler = createAdminBookingsHandler({
      getServiceClient: () => fakeAdminClient,
    });
    assert.ok(defaultDepsHandler);
    // Also directly verify auth fallback by triggering schedule when SMTP_PASS missing -> consultant_email_error would say SMTP not configured rather than missing consultant email if email was resolved!
    const prevPass = process.env.SMTP_PASS;
    delete process.env.SMTP_PASS;
    // Wait: let's keep fakeAdminClient.from('bookings').update working to test defaultBuildWorkflowDeps end-to-end!
    (fakeAdminClient.from as any) = (table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: { id: ADMIN_ID, role: 'developer_admin' }, error: null }) }),
          }),
        };
      }
      if (table === 'consultants') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: CONSULTANT_ID, name: 'Dr. Kavita Rao', title: 'Advisor', email: null, user_id: CONSULTANT_USER_ID },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'upi_payments') {
        return {
          select: () => {
            const chain: any = {
              eq: () => chain,
              order: () => chain,
              limit: () => chain,
              maybeSingle: async () => ({ data: { id: 'upi-3', status: 'verified', customer_phone: '+91 9000000001' }, error: null }),
            };
            return chain;
          },
          update: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      if (table === 'bookings') {
        return {
          select: () => {
            const chain: any = {
              _neq: null as string | null,
              eq: () => chain,
              neq: (_c: string, val: string) => {
                chain._neq = val;
                return chain;
              },
              maybeSingle: async () => ({
                data: { ...bookingState, consultants: { id: CONSULTANT_ID, name: 'Dr. Kavita Rao', email: null, user_id: CONSULTANT_USER_ID } },
                error: null,
              }),
              then(resolve: any) {
                return resolve({ data: chain._neq === BOOKING_3_ID ? [] : [{ ...bookingState }], error: null });
              },
            };
            return chain;
          },
          update: (vals: any) => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: { ...bookingState, ...vals, consultants: { id: CONSULTANT_ID, name: 'Dr. Kavita Rao', email: null, user_id: CONSULTANT_USER_ID } },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    };
    const defaultRes = createMockResponse();
    await defaultDepsHandler(
      {
        method: 'POST',
        url: `/api/admin/bookings/${BOOKING_3_ID}/schedule`,
        headers: { authorization: 'Bearer tok' },
        body: { date: '2099-11-20', time: '10:30 AM', sendClientEmail: true },
      },
      defaultRes.res
    );
    if (prevPass !== undefined) process.env.SMTP_PASS = prevPass;
    assert.equal(defaultRes.getStatus(), 200);
    resolvedConsultantEmailFromDb = defaultRes.getBody()?.booking?.consultants?.email || null;
    assert.equal(
      resolvedConsultantEmailFromDb,
      'fallback.consultant@foundarly.test',
      'Default workflow deps must resolve missing consultant email via auth.admin.getUserById'
    );

    // 4b: Consultant fails while client succeeds -> tracked independently
    const schedRes = await scheduleBookingWorkflow(workflowHarness, {
      bookingId: BOOKING_3_ID,
      adminUserId: ADMIN_ID,
      date: '2099-11-20',
      time: '10:30 AM',
      sendClientEmail: true,
    });
    assert.equal(schedRes.statusCode, 200);
    assert.equal(schedRes.body.emailDelivery?.consultantSent, false);
    assert.equal(schedRes.body.emailDelivery?.consultantStatus, 'failed');
    assert.equal(schedRes.body.emailDelivery?.clientSent, true);
    assert.equal(schedRes.body.emailDelivery?.clientStatus, 'sent');
    assert.equal(bookingState.consultant_email_status, 'failed');
    assert.ok(bookingState.consultant_email_error?.includes('SMTP 535'));
    assert.equal(bookingState.consultant_notified_version, 0);
    assert.equal(bookingState.client_email_status, 'sent');
    assert.equal(bookingState.client_notified_version, 1);
    assert.equal(bookingState.client_email_message_id, '<msg-1@foundarly.test>');
    assert.equal(sentEmails.length, 1);

    // Retry targeting ONLY client when client already succeeded -> idempotent no-op, 0 emails sent
    const redundantClientRetry = await resendScheduleEmailWorkflow(workflowHarness, {
      bookingId: BOOKING_3_ID,
      recipient: 'client',
      force: false,
    });
    assert.equal(redundantClientRetry.statusCode, 200);
    assert.equal(redundantClientRetry.body.idempotent, true);
    assert.equal(redundantClientRetry.body.emailDelivery?.clientStatus, 'sent');
    assert.equal(sentEmails.length, 1);

    // Fix SMTP and retry targeting ONLY consultant -> sends consultant email only, zero duplicate client emails
    failConsultant = false;
    const retryConsultant = await resendScheduleEmailWorkflow(workflowHarness, {
      bookingId: BOOKING_3_ID,
      recipient: 'consultant',
      force: false,
    });
    assert.equal(retryConsultant.statusCode, 200);
    assert.equal(retryConsultant.body.emailDelivery?.consultantSent, true);
    assert.equal(retryConsultant.body.emailDelivery?.consultantStatus, 'sent');
    assert.equal(retryConsultant.body.emailDelivery?.clientSent, false);
    assert.equal(retryConsultant.body.emailDelivery?.clientSkipped, true);
    assert.equal(retryConsultant.body.emailDelivery?.clientStatus, 'sent');
    assert.equal(sentEmails.length, 2);
    assert.equal(sentEmails[1].to, 'kavita.rao@foundarly.test');
    assert.equal(bookingState.consultant_email_status, 'sent');
    assert.equal(bookingState.consultant_notified_version, 1);
    assert.equal(bookingState.consultant_email_error, null);
    assert.equal(bookingState.consultant_email_message_id, '<msg-2@foundarly.test>');

    // Subsequent 'all' retry without force -> idempotent no-op, still 2 total emails
    const idempotentAll = await resendScheduleEmailWorkflow(workflowHarness, {
      bookingId: BOOKING_3_ID,
      recipient: 'all',
      force: false,
    });
    assert.equal(idempotentAll.statusCode, 200);
    assert.equal(idempotentAll.body.idempotent, true);
    assert.equal(sentEmails.length, 2);
  });

  it('5. Frontend contracts, migration SQL, and IST timezone utilities satisfy all requirements', () => {
    const bookingsSvcSrc = fs.readFileSync(path.resolve('src/services/bookings.ts'), 'utf8');
    const myBookingsSrc = fs.readFileSync(path.resolve('src/pages/MyBookings.tsx'), 'utf8');
    const adminBookingsSrc = fs.readFileSync(path.resolve('src/pages/admin/AdminBookings.tsx'), 'utf8');
    const migrationSql = fs.readFileSync(
      path.resolve('supabase/migrations/20261204000001_email_delivery_tracking.sql'),
      'utf8'
    );

    // Bookings service & MyBookings checks
    assert.ok(bookingsSvcSrc.includes(".ilike('email'"), 'Fallback email lookup must be case-insensitive');
    assert.ok(!myBookingsSrc.includes('setTimeout(() => resolve([]), 4500)'), 'Must not race bookings fetch against a 4.5s silent empty timeout');
    assert.ok(myBookingsSrc.includes('loadError'), 'MyBookings must surface load errors');
    assert.ok(myBookingsSrc.includes('Refresh Bookings'), 'MyBookings must include a Refresh action');
    assert.ok(myBookingsSrc.includes('categorizeClientBookings'), 'MyBookings must render categorized sections');
    assert.ok(myBookingsSrc.includes('formatDateInIST('), 'MyBookings must format dates in IST');
    assert.ok(myBookingsSrc.includes('5 * 60 * 1000'), 'MyBookings must preserve 5-minute pre-start meeting unlock');
    assert.ok(myBookingsSrc.includes('calculateRejoinEligibility'), 'MyBookings must preserve 7-day rejoin policy');

    // AdminBookings per-recipient delivery UI
    assert.ok(adminBookingsSrc.includes('getRecipientDeliveryState'), 'AdminBookings must compute independent recipient states');
    assert.ok(adminBookingsSrc.includes("sendBookingEmail(b.id, 'consultant')"), 'AdminBookings must support retrying consultant individually');
    assert.ok(adminBookingsSrc.includes("sendBookingEmail(b.id, 'client')"), 'AdminBookings must support retrying client individually');

    // Migration SQL safety
    assert.ok(migrationSql.includes('ADD COLUMN IF NOT EXISTS client_notified_version'));
    assert.ok(migrationSql.includes('ADD COLUMN IF NOT EXISTS consultant_email_status'));
    assert.ok(migrationSql.includes('ADD COLUMN IF NOT EXISTS client_email_status'));

    // Timezone sanity in IST
    assert.ok(formatDateInIST('2026-12-03').includes('2026'));
    assert.equal(isSlotInPast('2026-12-03', '02:00 PM', new Date('2026-12-03T08:00:00Z'), 0), false);
    assert.equal(isSlotInPast('2026-12-03', '02:00 PM', new Date('2026-12-03T09:00:00Z'), 0), true);
  });
});
