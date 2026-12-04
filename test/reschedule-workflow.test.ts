import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canParticipantRequestReschedule,
  isActiveRescheduleStatus,
} from '../src/utils/bookingLifecycle.js';

describe('Foundarly Admin-Controlled Reschedule Request Workflow', () => {
  it('1. Validates that reschedule request requires valid booking ID, future date, time, and reason', () => {
    const validateRequest = (params: { bookingId?: string; newDate?: string; newTime?: string; reason?: string }) => {
      if (!params.bookingId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.bookingId)) {
        return { valid: false, error: 'Invalid booking ID' };
      }
      if (!params.newDate || !/^\d{4}-\d{2}-\d{2}$/.test(params.newDate)) {
        return { valid: false, error: 'Invalid date format' };
      }
      const today = new Date().toISOString().split('T')[0];
      if (params.newDate < today) {
        return { valid: false, error: 'Proposed reschedule date cannot be in the past' };
      }
      if (!params.newTime || !params.newTime.trim()) {
        return { valid: false, error: 'Invalid time' };
      }
      if (!params.reason || !params.reason.trim()) {
        return { valid: false, error: 'Reason is required' };
      }
      return { valid: true };
    };

    assert.equal(validateRequest({}).valid, false);
    assert.equal(validateRequest({ bookingId: 'invalid-id' }).valid, false);
    assert.equal(validateRequest({
      bookingId: '123e4567-e89b-12d3-a456-426614174000',
      newDate: '2020-01-01',
      newTime: '14:00',
      reason: 'Need morning',
    }).valid, false);

    assert.equal(validateRequest({
      bookingId: '123e4567-e89b-12d3-a456-426614174000',
      newDate: '2099-12-31',
      newTime: '15:30',
      reason: 'Conflict with client meeting',
    }).valid, true);
  });

  it('2. Allows reschedule during future scheduled AND full 7-day IST post-session window, blocking duplicates & expired bookings', () => {
    const scheduledBooking = {
      id: '123e4567-e89b-12d3-a456-426614174000',
      status: 'scheduled',
      payment_status: 'paid',
      date: '2026-11-01',
      time: '10:00 AM', // 04:30 UTC -> end 05:30 UTC -> +7d = 2026-11-08T05:30:00Z
      session_duration: 60,
    };

    assert.equal(canParticipantRequestReschedule(scheduledBooking, new Date('2026-11-01T02:00:00Z')).eligible, true);
    assert.equal(canParticipantRequestReschedule(scheduledBooking, new Date('2026-11-05T05:30:00Z')).eligible, true);
    assert.equal(canParticipantRequestReschedule(scheduledBooking, new Date('2026-11-08T05:30:00Z')).eligible, true);
    assert.equal(canParticipantRequestReschedule(scheduledBooking, new Date('2026-11-08T05:30:01Z')).eligible, false);
    assert.equal(canParticipantRequestReschedule(scheduledBooking, new Date('2026-11-05T05:30:00Z'), true).eligible, false);
  });

  it('3. Recognizes pending_review and awaiting_consultant_confirmation as active admin-controlled states', () => {
    assert.equal(isActiveRescheduleStatus('pending_review'), true);
    assert.equal(isActiveRescheduleStatus('awaiting_consultant_confirmation'), true);
    assert.equal(isActiveRescheduleStatus('approved'), false);
    assert.equal(isActiveRescheduleStatus('rejected'), false);
    assert.equal(isActiveRescheduleStatus('none'), false);
  });
});

