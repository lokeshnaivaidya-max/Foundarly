import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateBookingAutoCompletion,
  getCanonicalBookingStatus,
  POST_SESSION_COMPLETION_WINDOW_MS,
} from '../src/utils/bookingLifecycle';
import {
  calculateRejoinEligibility,
  checkBookingFollowUpEligibility,
} from '../src/utils/meetingRejoin';
import {
  buildBookingCompletionAuditReport,
  syncEligibleCompletedBookings,
} from '../src/server/bookingCompletion';

test('AuthContext guards resolveInFlightRef BEFORE bumping activeResolutionIdRef so concurrent startup events cannot stall /my-bookings for 12s', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'src', 'contexts', 'AuthContext.tsx'), 'utf8');

  const resolveStart = source.indexOf('const resolveProfile = async');
  const resolveEnd = source.indexOf('// Expose the effect-scoped resolver');
  const resolveBlock = source.slice(resolveStart, resolveEnd);

  const inFlightGuardIdx = resolveBlock.indexOf('if (resolveInFlightRef.current && retryCount === 0 && !force)');
  const skipGuardIdx = resolveBlock.indexOf('if (!force && shouldSkipResolution(userId))');
  const bumpIdx = resolveBlock.indexOf('const resolutionId = ++activeResolutionIdRef.current;');

  assert.ok(inFlightGuardIdx !== -1 && skipGuardIdx !== -1 && bumpIdx !== -1);
  assert.ok(
    inFlightGuardIdx < bumpIdx && skipGuardIdx < bumpIdx,
    'resolveInFlightRef and shouldSkipResolution guards MUST run before incrementing activeResolutionIdRef'
  );

  // Simulation: INITIAL_SESSION + getSession fire concurrently on mount.
  // The first call must commit the profile cleanly (not get discarded as stale) and clear loading quickly.
  let activeResolutionId = 0;
  let resolveInFlight = false;
  let committedProfile: string | null = null;
  let loading = true;

  const resolveProfileFixed = async (userId: string) => {
    if (resolveInFlight) return;
    const resolutionId = ++activeResolutionId;
    resolveInFlight = true;
    try {
      await new Promise((r) => setTimeout(r, 15));
      if (activeResolutionId !== resolutionId) return; // stale check
      committedProfile = `client:${userId}`;
    } finally {
      resolveInFlight = false;
      if (activeResolutionId === resolutionId) {
        loading = false;
      }
    }
  };

  await Promise.all([resolveProfileFixed('u-1'), resolveProfileFixed('u-1')]);
  assert.equal(committedProfile, 'client:u-1', 'Concurrent auth events must preserve first valid profile resolution');
  assert.equal(loading, false, 'Loading state must resolve immediately after fetch completes');
});

test('AuthContext avoids redundant blocking getSession/me roundtrips for regular clients and MyBookings deduplicates fetches', () => {
  const authSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'contexts', 'AuthContext.tsx'), 'utf8');
  const myBookingsSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'pages', 'MyBookings.tsx'), 'utf8');

  assert.ok(
    authSrc.includes('definitivelyRegularClient'),
    'AuthContext must skip sequential /api/consultant/me blocking for definitively verified regular clients'
  );
  assert.ok(
    authSrc.includes('activeSessionRef.current?.access_token'),
    'AuthContext must reuse cached in-memory access_token before calling getSession()'
  );
  assert.ok(
    myBookingsSrc.includes('loadedBookingsUserRef'),
    'MyBookings must deduplicate initial loadBookings per user ID to prevent double loading'
  );
});

test('Automatic booking completion transitions ONLY verified scheduled sessions after session end + 7 full days', () => {
  // Scheduled: 2026-11-01 10:00 AM IST (04:30 UTC), duration 60m -> sessionEnd = 2026-11-01 05:30:00Z
  // 7-day post-session deadline = 2026-11-08 05:30:00Z
  const baseBooking = {
    id: 'bk-verified-scheduled',
    status: 'scheduled',
    payment_status: 'paid',
    date: '2026-11-01',
    time: '10:00 AM',
    session_duration: 60,
  };

  // 1. Before session starts -> NOT eligible, remains meeting_scheduled
  const beforeStart = new Date('2026-11-01T04:00:00Z');
  assert.equal(evaluateBookingAutoCompletion(baseBooking, beforeStart).eligible, false);
  assert.equal(getCanonicalBookingStatus(baseBooking, beforeStart), 'meeting_scheduled');

  // 2. During live session -> NOT eligible
  const duringSession = new Date('2026-11-01T05:00:00Z');
  assert.equal(evaluateBookingAutoCompletion(baseBooking, duringSession).eligible, false);
  assert.equal(getCanonicalBookingStatus(baseBooking, duringSession), 'meeting_scheduled');

  // 3. 3 days after session (inside 7-day rejoin window) -> NOT eligible, rejoin & follow-up STILL active!
  const day3 = new Date('2026-11-04T05:30:00Z');
  assert.equal(evaluateBookingAutoCompletion(baseBooking, day3).eligible, false);
  assert.equal(getCanonicalBookingStatus(baseBooking, day3), 'meeting_scheduled');
  assert.equal(calculateRejoinEligibility(baseBooking, day3).canJoin, true);
  assert.equal(calculateRejoinEligibility(baseBooking, day3).isRejoin, true);
  assert.equal(checkBookingFollowUpEligibility(baseBooking, day3).eligible, true);

  // 4. Exact 7-day boundary (<= sessionEnd + 7d) -> NOT eligible yet
  const exactBoundary = new Date('2026-11-08T05:30:00Z');
  assert.equal(evaluateBookingAutoCompletion(baseBooking, exactBoundary).eligible, false);
  assert.equal(getCanonicalBookingStatus(baseBooking, exactBoundary), 'meeting_scheduled');
  assert.equal(calculateRejoinEligibility(baseBooking, exactBoundary).canJoin, true);

  // 5. 1 millisecond AFTER full 7-day post-session window -> ELIGIBLE & canonical 'completed'!
  const afterSevenDays = new Date(new Date('2026-11-08T05:30:00Z').getTime() + 1);
  const evalAfter = evaluateBookingAutoCompletion(baseBooking, afterSevenDays);
  assert.equal(evalAfter.eligible, true);
  assert.equal(getCanonicalBookingStatus(baseBooking, afterSevenDays), 'completed');

  // 6. Legacy 'confirmed' + verified upi_payment also transitions after 7 days
  const legacyConfirmed = {
    id: 'bk-legacy-confirmed',
    status: 'confirmed',
    payment_status: 'pending',
    upi_payment: { status: 'verified' },
    date: '2026-11-01',
    time: '10:00 AM',
    session_duration: 60,
  };
  assert.equal(evaluateBookingAutoCompletion(legacyConfirmed, afterSevenDays).eligible, true);
  assert.equal(getCanonicalBookingStatus(legacyConfirmed, afterSevenDays), 'completed');
});

test('Automatic booking completion strictly excludes pending, awaiting schedule, rejected, cancelled, unpaid, and invalid/flexible dates', () => {
  const veryOldNow = new Date('2026-12-10T12:00:00Z');

  const excludedCases = [
    { id: 'pending', status: 'pending', payment_status: 'pending', date: '2026-01-01', time: '10:00 AM' },
    { id: 'pending_approval', status: 'pending_approval', payment_status: 'paid', date: '2026-01-01', time: '10:00 AM' },
    { id: 'awaiting_schedule', status: 'approved_awaiting_schedule', payment_status: 'paid', date: '2026-01-01', time: '10:00 AM' },
    { id: 'rejected', status: 'rejected', payment_status: 'paid', date: '2026-01-01', time: '10:00 AM' },
    { id: 'cancelled', status: 'cancelled', payment_status: 'paid', date: '2026-01-01', time: '10:00 AM' },
    { id: 'already_completed', status: 'completed', payment_status: 'paid', date: '2026-01-01', time: '10:00 AM' },
    { id: 'unpaid', status: 'scheduled', payment_status: 'pending', date: '2026-01-01', time: '10:00 AM' },
    { id: 'payment_rejected', status: 'scheduled', payment_status: 'rejected', date: '2026-01-01', time: '10:00 AM' },
    { id: 'payment_failed', status: 'scheduled', payment_status: 'failed', date: '2026-01-01', time: '10:00 AM' },
    { id: 'null_date', status: 'scheduled', payment_status: 'paid', date: null, time: '10:00 AM' },
    { id: 'empty_time', status: 'scheduled', payment_status: 'paid', date: '2026-01-01', time: '' },
    { id: 'flexible', status: 'scheduled', payment_status: 'paid', date: '2026-01-01', time: 'Flexible' },
    { id: 'tbd', status: 'scheduled', payment_status: 'paid', date: '2026-01-01', time: 'TBD' },
    { id: 'not_scheduled', status: 'scheduled', payment_status: 'paid', date: '2026-01-01', time: 'Not scheduled' },
    { id: 'invalid_calendar_date', status: 'scheduled', payment_status: 'paid', date: '2026-02-30', time: '10:00 AM' },
    { id: 'invalid_time', status: 'scheduled', payment_status: 'paid', date: '2026-01-01', time: '99:99' },
  ];

  for (const row of excludedCases) {
    const evalRes = evaluateBookingAutoCompletion(row, veryOldNow);
    assert.equal(
      evalRes.eligible,
      false,
      `Booking "${row.id}" must NEVER auto-complete (reason: ${evalRes.reason})`
    );
  }
});

test('syncEligibleCompletedBookings is strictly idempotent, never deletes rows, and only updates status', async () => {
  const referenceNow = new Date(Date.UTC(2026, 11, 1, 12, 0, 0));
  const eligibleRow = {
    id: 'bk-old-eligible',
    status: 'scheduled',
    payment_status: 'paid',
    date: '2026-10-01',
    time: '10:00 AM',
    session_duration: 60,
    amount: 1299,
  };
  const recentRow = {
    id: 'bk-within-7d',
    status: 'scheduled',
    payment_status: 'paid',
    date: new Date(referenceNow.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    time: '10:00 AM',
    session_duration: 60,
    amount: 1299,
  };

  const updates: Array<{ id: string; payload: any; guardedStatuses?: string[] }> = [];
  let deleted = false;
  const dbRows = new Map<string, any>([
    [eligibleRow.id, { ...eligibleRow }],
    [recentRow.id, { ...recentRow }],
  ]);

  const mockSupabase = {
    from(table: string) {
      assert.equal(table, 'bookings');
      return {
        delete() {
          deleted = true;
          throw new Error('Deletes are forbidden');
        },
        update(payload: any) {
          return {
            eq(_col: string, id: string) {
              return {
                in: async (_statusCol: string, statuses: string[]) => {
                  updates.push({ id, payload, guardedStatuses: statuses });
                  const row = dbRows.get(id);
                  if (row && statuses.includes(row.status)) {
                    row.status = payload.status;
                    return { error: null };
                  }
                  return { error: null };
                },
              };
            },
          };
        },
      };
    },
  };

  const rows = [dbRows.get(eligibleRow.id), dbRows.get(recentRow.id)];
  const firstRun = await syncEligibleCompletedBookings(mockSupabase, rows, referenceNow);
  assert.deepEqual(firstRun.eligibleIds, ['bk-old-eligible']);
  assert.deepEqual(firstRun.updatedIds, ['bk-old-eligible']);
  assert.equal(firstRun.bookings[0].status, 'completed');
  assert.equal(firstRun.bookings[0].amount, 1299);
  assert.equal(firstRun.bookings[1].status, 'scheduled');
  assert.equal(deleted, false);
  assert.equal(updates.length, 1);
  assert.deepEqual(Object.keys(updates[0].payload).sort(), ['status', 'updated_at']);
  assert.deepEqual(updates[0].guardedStatuses, ['scheduled', 'confirmed']);

  // Second run with updated DB state -> completely idempotent, 0 additional updates!
  const secondRun = await syncEligibleCompletedBookings(
    mockSupabase,
    [dbRows.get(eligibleRow.id), dbRows.get(recentRow.id)],
    referenceNow
  );
  assert.deepEqual(secondRun.eligibleIds, []);
  assert.deepEqual(secondRun.updatedIds, []);
  assert.equal(updates.length, 1);

  const report = buildBookingCompletionAuditReport([eligibleRow, recentRow], referenceNow);
  assert.equal(report.totalInspected, 2);
  assert.equal(report.eligibleCount, 1);
  assert.equal(report.ineligibleCount, 1);
  assert.equal(POST_SESSION_COMPLETION_WINDOW_MS, 7 * 24 * 60 * 60 * 1000);
});
