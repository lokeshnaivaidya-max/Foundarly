import { supabase } from '@/lib/supabase';
import type { Database } from '@/lib/database.types';
import {
  validateUUID,
  validateDate,
  validateTime,
  validateBookingStatus,
  validatePaymentStatus,
  sanitizeString,
  validateEmail,
  maskEmail,
} from '@/utils/security';
import {
  parseBookingDateTime,
  isSlotInPast,
  normalizeTimeSlot,
  parseAvailabilitySettings,
  checkDayAvailability,
  generateAvailableSlots,
} from '@/utils/timeSlots';

type Booking = Database['public']['Tables']['bookings']['Row'];
type BookingInsert = Database['public']['Tables']['bookings']['Insert'];
type BookingUpdate = Database['public']['Tables']['bookings']['Update'];

export const bookingsService = {
  /**
   * Fetch active booked time slots for a consultant on a given date to prevent double-booking.
   */
  async getBookedSlots(consultantId: string, date: string): Promise<string[]> {
    if (!validateUUID(consultantId) || !validateDate(date)) {
      return [];
    }

    try {
      // 1. Try server-side endpoint first (service_role privileges can read all bookings and filter cancelled/expired)
      if (typeof window !== 'undefined' && typeof fetch === 'function') {
        try {
          const res = await fetch(`/api/consultants/${encodeURIComponent(consultantId)}/available-slots?date=${encodeURIComponent(date)}`);
          if (res.ok) {
            const json = await res.json();
            if (json.success && Array.isArray(json.slots)) {
              return json.slots
                .filter((s: any) => s.reason === 'booked')
                .map((s: any) => (s.time || '').trim())
                .filter(Boolean);
            }
          }
        } catch {
          // Fall back to direct database query
        }
      }

      // 2. Fallback query to Supabase
      const { data, error } = await supabase
        .from('bookings')
        .select('time, status, payment_status, created_at')
        .eq('consultant_id', consultantId)
        .eq('date', date);

      if (error || !data) {
        console.warn('[BookingsService.getBookedSlots] Warning fetching booked slots:', error);
        return [];
      }

      const nowMs = Date.now();
      const PENDING_EXPIRY_MS = 15 * 60 * 1000; // 15-minute checkout hold

      return data
        .filter((b: any) => {
          const status = (b.status || '').toLowerCase().trim();
          const paymentStatus = (b.payment_status || '').toLowerCase().trim();

          // Cancelled or rejected bookings NEVER block slots
          if (status === 'cancelled' || status === 'rejected') return false;
          // Failed, rejected, or refunded payments NEVER block slots
          if (paymentStatus === 'failed' || paymentStatus === 'rejected' || paymentStatus === 'refunded') return false;

          // Scheduled / confirmed / completed bookings ALWAYS block slots
          if (status === 'scheduled' || status === 'confirmed' || status === 'completed') return true;

          // Pending checkout: blocks ONLY if created within the 15-minute window
          if (status === 'pending' || paymentStatus === 'pending') {
            const createdAtMs = b.created_at ? new Date(b.created_at).getTime() : 0;
            return (nowMs - createdAtMs) < PENDING_EXPIRY_MS;
          }

          return false;
        })
        .map((b: any) => (b.time || '').trim())
        .filter((t: string) => t && t.toLowerCase() !== 'flexible');
    } catch (err) {
      console.warn('[BookingsService.getBookedSlots] Error fetching booked slots:', err);
      return [];
    }
  },
  async getAll(
    statusFilter?:
      | 'all'
      | 'pending'
      | 'pending_approval'
      | 'approved_awaiting_schedule'
      | 'scheduled'
      | 'meeting_scheduled'
      | 'confirmed'
      | 'completed'
      | 'rejected'
      | 'cancelled'
      | string
  ) {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) {
      throw new Error('Admin authentication required to view bookings.');
    }

    const queryParam = statusFilter && statusFilter !== 'all' ? `?status=${encodeURIComponent(statusFilter)}` : '';
    const res = await fetch(`/api/admin/bookings${queryParam}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success || !Array.isArray(json?.bookings)) {
      throw new Error(json?.error || `Failed to load admin bookings (status ${res.status})`);
    }
    return json.bookings;
  },

  async getById(id: string) {
    if (!validateUUID(id)) {
      throw new Error('Invalid booking ID');
    }

    console.log('[BookingsService.getById] Fetching booking by ID:', id);

    const { data, error } = await supabase
      .from('bookings')
      .select(`
        *,
        consultants (
          name,
          title
        )
      `)
      .eq('id', id)
      .maybeSingle();

    console.log('[BookingsService.getById] Supabase response:', { data, error });

    if (error) {
      console.error('[BookingsService.getById] COMPLETE SUPABASE ERROR OBJECT:', JSON.stringify(error, null, 2), error);
      throw error;
    }

    return data;
  },

  async getByUserId(userId: string, email?: string) {
    if (!validateUUID(userId)) {
      throw new Error('Invalid user ID');
    }

    const cleanEmail = (email || '').trim().toLowerCase();
    console.log('[BookingsService.getByUserId] Fetching bookings for user ID:', userId, 'email:', maskEmail(cleanEmail));

    // 1. Authoritative server endpoint first (bypasses RLS issues and attaches consultants + UPI status)
    let fallbackAllowed = false;
    try {
      const session = (await supabase.auth.getSession()).data.session;
      const token = session?.access_token;
      if (token) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);
        try {
          const res = await fetch('/api/my-bookings', {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            signal: controller.signal,
          });
          const json = await res.json().catch(() => null);

          if (res.status === 401 || res.status === 403) {
            throw new Error(json?.error || 'Your session has expired. Please sign in again.');
          }

          if (res.ok && json?.success && Array.isArray(json?.bookings)) {
            return json.bookings;
          }

          if (res.status >= 500 || res.status === 404) {
            fallbackAllowed = true;
            console.warn('[BookingsService.getByUserId] /api/my-bookings unavailable, trying direct Supabase fallback:', res.status, json?.error);
          } else {
            throw new Error(json?.error || `Unable to load your bookings (status ${res.status}).`);
          }
        } finally {
          clearTimeout(timeoutId);
        }
      } else {
        fallbackAllowed = true;
      }
    } catch (apiErr: any) {
      if (apiErr?.message?.includes('session') || apiErr?.message?.includes('Unable to load your bookings')) {
        throw apiErr;
      }
      fallbackAllowed = true;
      console.warn('[BookingsService.getByUserId] /api/my-bookings network/timeout error, trying direct Supabase fallback:', apiErr);
    }

    if (!fallbackAllowed) {
      throw new Error('Failed to load your bookings from the server. Please retry.');
    }

    // 2. Direct Supabase query fallback (strictly scoped to user_id and case-insensitive email)
    const selectWithConsultant = `
      *,
      consultants (
        id,
        name,
        title,
        image_url,
        gender
      )
    `;

    let { data: byUserId, error: err1 } = await supabase
      .from('bookings')
      .select(selectWithConsultant)
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (err1 && (err1.message || '').toLowerCase().includes('consultants')) {
      const flatRes = await supabase
        .from('bookings')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
      byUserId = flatRes.data as any;
      err1 = flatRes.error;
    }

    let byEmail: any[] = [];
    let err2: any = null;
    if (cleanEmail) {
      let emailRes = await supabase
        .from('bookings')
        .select(selectWithConsultant)
        .ilike('email', cleanEmail)
        .order('created_at', { ascending: false });

      if (emailRes.error && (emailRes.error.message || '').toLowerCase().includes('consultants')) {
        emailRes = await supabase
          .from('bookings')
          .select('*')
          .ilike('email', cleanEmail)
          .order('created_at', { ascending: false }) as any;
      }
      byEmail = emailRes.data || [];
      err2 = emailRes.error;
    }

    if (err1 && (!cleanEmail || err2)) {
      console.error('[BookingsService.getByUserId] Supabase fallback failed:', err1, err2);
      throw new Error(err1.message || err2?.message || 'Unable to load bookings. Please try again.');
    }

    const map = new Map<string, any>();
    (byUserId || []).forEach(b => map.set(b.id, b));
    (byEmail || []).forEach(b => map.set(b.id, b));

    let merged = Array.from(map.values()).map((b: any) => ({
      ...b,
      consultants: Array.isArray(b.consultants) ? (b.consultants[0] || null) : (b.consultants || null),
    }));

    // Enrich missing consultants metadata cleanly if relation join was skipped
    const missingConsultantIds = Array.from(
      new Set(merged.filter(b => b.consultant_id && !b.consultants).map(b => b.consultant_id))
    );
    if (missingConsultantIds.length > 0) {
      try {
        const { data: consultants } = await supabase
          .from('consultants')
          .select('id, name, title, image_url, gender')
          .in('id', missingConsultantIds);
        if (Array.isArray(consultants)) {
          const cMap = new Map(consultants.map((c: any) => [c.id, c]));
          merged = merged.map(b => ({
            ...b,
            consultants: b.consultants || cMap.get(b.consultant_id) || null,
          }));
        }
      } catch {
        // Non-fatal
      }
    }

    // Attach latest UPI payment status if accessible via RLS
    const bookingIds = merged.map(b => b.id).filter(Boolean);
    if (bookingIds.length > 0) {
      try {
        const { data: payments } = await supabase
          .from('upi_payments')
          .select('id, booking_id, status, transaction_id, payment_amount, verified_at, created_at')
          .in('booking_id', bookingIds)
          .order('created_at', { ascending: false });
        if (Array.isArray(payments)) {
          const pMap = new Map<string, any>();
          for (const p of payments) {
            if (p?.booking_id && !pMap.has(p.booking_id)) {
              pMap.set(p.booking_id, p);
            }
          }
          merged = merged.map(b => ({
            ...b,
            upi_payment: b.upi_payment ?? pMap.get(b.id) ?? null,
          }));
        }
      } catch {
        // Non-fatal
      }
    }

    return merged.sort((a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  },

  async create(booking: BookingInsert) {
    console.log('[BookingsService.create] --- START BOOKING CREATION ---');
    console.log('[BookingsService.create] Raw input:', booking);

    if (!validateEmail(booking.email)) {
      throw new Error('Invalid email address');
    }

    const validConsultantId = validateUUID(booking.consultant_id) ? booking.consultant_id : null;
    if (!validConsultantId) {
      throw new Error('Invalid consultant ID');
    }

    const newBookingId = booking.id || crypto.randomUUID();
    const rawDate = typeof booking.date === 'string' ? booking.date.trim() : '';
    const rawTime = typeof booking.time === 'string' ? booking.time.trim() : '';
    const hasExplicitSchedule = Boolean(rawDate);

    let normalizedDate: string | null = null;
    let normalizedTime: string | null = null;

    if (hasExplicitSchedule) {
      if (!validateDate(rawDate)) {
        throw new Error('Invalid date format (must be YYYY-MM-DD)');
      }
      normalizedDate = rawDate;
      normalizedTime = !rawTime || rawTime.toLowerCase() === 'flexible'
        ? 'Flexible'
        : normalizeTimeSlot(rawTime);
    }

    const duration = booking.session_duration === 30 ? 30 : 60;

    // Fetch consultant to validate existence, availability settings, and authoritative pricing
    const { data: consultant } = await supabase
      .from('consultants')
      .select('id, name, pricing_30, pricing_60, preferred_time, availability, social_links')
      .eq('id', validConsultantId)
      .maybeSingle();

    let authoritativeBasePrice = duration === 30 ? 1000 : 1299;
    if (consultant) {
      const settings = parseAvailabilitySettings(consultant);
      authoritativeBasePrice = duration === 30
        ? (Number(consultant.pricing_30) || settings.pricing.pricing_30 || 1000)
        : (Number(consultant.pricing_60) || settings.pricing.pricing_60 || 1299);

      // Only check consultant schedule when an explicit date was passed
      if (normalizedDate) {
        const dayStatus = checkDayAvailability(normalizedDate, settings);
        if (dayStatus.isBlocked) {
          throw new Error(`Consultant is unavailable on ${normalizedDate} (${dayStatus.blockedReason || 'Blocked Date'}). Please select another date.`);
        }
        if (dayStatus.isDayOff) {
          throw new Error(`Consultant does not schedule consultations on ${normalizedDate}. Please select an available working day.`);
        }
      }
    }

    // Server-side authoritative price calculation: never trust arbitrary client prices
    let finalSessionPrice = authoritativeBasePrice;
    if (typeof booking.session_price === 'number') {
      finalSessionPrice = Math.max(0, Math.min(authoritativeBasePrice, booking.session_price));
    }

    // Validate slot only when both explicit date and non-Flexible time are present
    if (normalizedDate && normalizedTime && normalizedTime !== 'Flexible') {
      if (isSlotInPast(normalizedDate, normalizedTime)) {
        throw new Error('Selected consultation slot is in the past or starts too soon. Please select an upcoming slot.');
      }

      const { data: existingBookings, error: slotCheckError } = await supabase
        .from('bookings')
        .select('id, time, status, payment_status, created_at')
        .eq('consultant_id', validConsultantId)
        .eq('date', normalizedDate);

      if (!slotCheckError && existingBookings && existingBookings.length > 0) {
        const nowMs = Date.now();
        const PENDING_EXPIRY_MS = 15 * 60 * 1000;

        const isConflict = existingBookings.some((b: any) => {
          const bookedTime = (b.time || '').trim();
          if (!bookedTime || bookedTime.toLowerCase() === 'flexible') return false;
          if (normalizeTimeSlot(bookedTime) !== normalizedTime) return false;

          const status = (b.status || '').toLowerCase().trim();
          const paymentStatus = (b.payment_status || '').toLowerCase().trim();

          if (status === 'cancelled' || status === 'rejected') return false;
          if (paymentStatus === 'failed' || paymentStatus === 'rejected' || paymentStatus === 'refunded') return false;

          if (status === 'scheduled' || status === 'confirmed' || status === 'completed') return true;

          if (status === 'pending' || paymentStatus === 'pending') {
            const createdAtMs = b.created_at ? new Date(b.created_at).getTime() : 0;
            return (nowMs - createdAtMs) < PENDING_EXPIRY_MS;
          }

          return false;
        });

        if (isConflict) {
          throw new Error(`The time slot ${normalizedTime} on ${normalizedDate} is already booked for this consultant. Please choose another slot.`);
        }
      }
    }

    // Prepare payload (meeting_room_id stays null until admin confirms & schedules)
    const sanitizedBooking = {
      id: newBookingId,
      user_id: validateUUID(booking.user_id || '') ? booking.user_id : null,
      consultant_id: validConsultantId,
      name: sanitizeString(booking.name),
      email: booking.email.toLowerCase().trim(),
      date: normalizedDate,
      time: normalizedTime,
      message: booking.message ? sanitizeString(booking.message) : null,
      session_duration: duration,
      session_price: finalSessionPrice,
      status: booking.status || 'pending',
      payment_status: booking.payment_status || 'pending',
      meeting_room_id: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    console.log('[BookingsService.create] Executing supabase.from("bookings").insert with explicit ID:', newBookingId, sanitizedBooking);

    // Perform INSERT without .select() so RLS SELECT policy won't block unauthenticated creators
    let { error } = await supabase
      .from('bookings')
      .insert(sanitizedBooking);

    console.log('[BookingsService.create] First insert result error:', error);

    // Retry with user_id = null ONLY on a foreign-key constraint violation for user_id
    if (
      error &&
      sanitizedBooking.user_id &&
      (error.code === '23503' || (error.message || '').toLowerCase().includes('user_id'))
    ) {
      console.warn('[BookingsService.create] Insert hit user_id FK constraint, retrying with user_id = null:', error.message);
      sanitizedBooking.user_id = null;
      const retryResult = await supabase
        .from('bookings')
        .insert(sanitizedBooking);
      error = retryResult.error;
    }

    if (error) {
      console.error('[BookingsService.create] COMPLETE SUPABASE ERROR OBJECT:', JSON.stringify(error, null, 2), error);
      throw new Error(error.message || `Failed to insert booking into database (Code: ${error.code})`);
    }

    console.log('[BookingsService.create] Booking successfully inserted into Supabase with ID:', newBookingId);
    return sanitizedBooking as Booking;
  },

  async update(id: string, updates: BookingUpdate) {
    if (!validateUUID(id)) {
      throw new Error('Invalid booking ID');
    }

    console.log('[BookingsService.update] Updating booking ID:', id, 'with updates:', updates);

    const { data, error } = await supabase
      .from('bookings')
      .update(updates)
      .eq('id', id)
      .select()
      .maybeSingle();

    if (error) {
      console.error('[BookingsService.update] COMPLETE SUPABASE ERROR OBJECT:', JSON.stringify(error, null, 2), error);
      throw error;
    }

    return data as Booking;
  },

  async delete(id: string) {
    if (!validateUUID(id)) {
      throw new Error('Invalid booking ID');
    }

    console.log('[BookingsService.delete] Deleting booking ID:', id);

    const { error } = await supabase
      .from('bookings')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('[BookingsService.delete] COMPLETE SUPABASE ERROR OBJECT:', JSON.stringify(error, null, 2), error);
      throw error;
    }
  },

  async updateStatus(id: string, status: Booking['status']) {
    if (!validateBookingStatus(status)) {
      throw new Error('Invalid booking status');
    }
    return this.update(id, { status });
  },

  async updatePaymentStatus(id: string, paymentStatus: Booking['payment_status']) {
    if (!validatePaymentStatus(paymentStatus)) {
      throw new Error('Invalid payment status');
    }
    return this.update(id, { payment_status: paymentStatus });
  },

  /**
   * Request a reschedule for a booking.
   * Preserves existing consultant approval workflow: does NOT directly change confirmed booking date/time.
   * Tries server proxy /api/bookings/reschedule-request first, with fallback to Supabase RLS.
   */
  async requestReschedule(params: {
    bookingId: string;
    newDate: string;
    newTime: string;
    reason: string;
  }): Promise<{ success: boolean; booking?: any; error?: string; code?: string; message?: string }> {
    const { bookingId, newDate, newTime, reason } = params;

    if (!validateUUID(bookingId)) {
      return { success: false, error: 'Invalid booking ID', code: 'INVALID_ID' };
    }
    if (!validateDate(newDate)) {
      return { success: false, error: 'Invalid date format (must be YYYY-MM-DD)', code: 'INVALID_DATE' };
    }
    if (!newTime || typeof newTime !== 'string') {
      return { success: false, error: 'Invalid time format', code: 'INVALID_TIME' };
    }
    if (!reason || !reason.trim()) {
      return { success: false, error: 'A reason for rescheduling is required', code: 'MISSING_REASON' };
    }

    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData?.session?.access_token;
    const user = sessionData?.session?.user;

    // Attempt 1: Server proxy route /api/bookings/reschedule-request
    if (token) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 12000);

        const response = await fetch('/api/bookings/reschedule-request', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            bookingId,
            newDate,
            newTime,
            reason: reason.trim(),
          }),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);
        const resData = await response.json().catch(() => null);
        if (response.ok && resData?.success) {
          return resData;
        }
        if (resData && !resData.success) {
          return { success: false, error: resData.error, code: resData.code };
        }
      } catch {
        // Fall through to direct Supabase client call
      }
    }

    // Attempt 2: Direct Supabase client update using RLS
    try {
      const { data: booking, error: bErr } = await supabase
        .from('bookings')
        .select('*')
        .eq('id', bookingId)
        .maybeSingle();

      if (bErr || !booking) {
        return { success: false, error: 'Original booking record not found.', code: 'BOOKING_NOT_FOUND' };
      }

      if (booking.reschedule_status === 'requested' || booking.reschedule_status === 'pending') {
        return {
          success: false,
          error: 'A reschedule request is already pending consultant approval.',
          code: 'DUPLICATE_REQUEST',
        };
      }

      const formattedReason = `Proposed: ${newDate} at ${newTime} | Reason: ${reason.trim()}`;
      const payload: any = {
        reschedule_requested_by: user?.id || null,
        reschedule_requested_at: new Date().toISOString(),
        reschedule_reason: formattedReason,
        reschedule_status: 'requested',
        original_date: booking.date,
        original_time: booking.time,
        updated_at: new Date().toISOString(),
      };

      const { data: updated, error: updErr } = await (supabase as any)
        .from('bookings')
        .update(payload)
        .eq('id', bookingId)
        .select()
        .single();

      if (updErr) {
        // Retry with minimal payload if table lacks some newer columns
        console.warn('[BookingsService.requestReschedule] Primary update failed, trying minimal payload:', updErr);
        const minimalPayload: any = {
          reschedule_reason: formattedReason,
          reschedule_status: 'requested',
          updated_at: new Date().toISOString(),
        };
        const { data: minUpdated, error: minErr } = await (supabase as any)
          .from('bookings')
          .update(minimalPayload)
          .eq('id', bookingId)
          .select()
          .single();

        if (minErr) {
          return { success: false, error: updErr.message || minErr.message, code: updErr.code };
        }
        return { success: true, booking: minUpdated, message: 'Reschedule request sent to consultant!' };
      }

      return { success: true, booking: updated, message: 'Reschedule request sent to consultant!' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to submit reschedule request.', code: 'UNKNOWN_ERROR' };
    }
  },

  async reschedule(id: string, newDate: string, newTime: string) {
    if (!validateDate(newDate) || !validateTime(newTime)) {
      throw new Error('Invalid date or time format');
    }
    return this.update(id, {
      date: newDate,
      time: newTime,
      status: 'scheduled',
    });
  },

  /**
   * Admin Step 1: Approve booking & verify payment -> Approved – Awaiting Schedule.
   * Never activates the meeting room or sends scheduled confirmation emails yet.
   * Strictly requires server admin API authorization; never silently falls back to direct DB updates.
   */
  async approveBooking(
    bookingId: string,
    adminNotes?: string
  ): Promise<{ success: boolean; booking?: any; message?: string; error?: string; code?: string; idempotent?: boolean }> {
    if (!validateUUID(bookingId)) {
      return { success: false, error: 'Invalid booking ID', code: 'INVALID_BOOKING_ID' };
    }

    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData?.session?.access_token;

    if (!token) {
      return { success: false, error: 'Admin authentication required to approve bookings', code: 'UNAUTHENTICATED' };
    }

    try {
      const res = await fetch(`/api/admin/bookings/${encodeURIComponent(bookingId)}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ adminNotes }),
      });
      const json = await res.json().catch(() => null);
      if (json && typeof json === 'object') {
        return res.ok ? json : { ...json, success: false };
      }
      return { success: false, error: `Server returned status ${res.status}` };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error approving booking' };
    }
  },

  /**
   * Admin Step: Reject booking & payment consistently and notify client safely.
   * Strictly requires server admin API authorization; never silently falls back to direct DB updates.
   */
  async rejectBooking(
    bookingId: string,
    reason?: string,
    notifyClient = true
  ): Promise<{ success: boolean; booking?: any; message?: string; error?: string; code?: string; idempotent?: boolean; emailDelivery?: any }> {
    if (!validateUUID(bookingId)) {
      return { success: false, error: 'Invalid booking ID', code: 'INVALID_BOOKING_ID' };
    }

    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData?.session?.access_token;

    if (!token) {
      return { success: false, error: 'Admin authentication required to reject bookings', code: 'UNAUTHENTICATED' };
    }

    try {
      const res = await fetch(`/api/admin/bookings/${encodeURIComponent(bookingId)}/reject`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reason, notifyClient }),
      });
      const json = await res.json().catch(() => null);
      if (json && typeof json === 'object') {
        return res.ok ? json : { ...json, success: false };
      }
      return { success: false, error: `Server returned status ${res.status}` };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error rejecting booking' };
    }
  },

  /**
   * Admin Step 2: Enter & save confirmed meeting date and time -> Meeting Scheduled.
   * Assigns meeting room and triggers consultant + client emails safely on the server.
   */
  async scheduleBooking(params: {
    bookingId: string;
    date: string;
    time: string;
    adminNotes?: string;
    notes?: string;
    expectedScheduleVersion?: number;
    sendClientEmail?: boolean;
    sendEmails?: boolean;
  }): Promise<{
    success: boolean;
    booking?: any;
    message?: string;
    error?: string;
    code?: string;
    idempotent?: boolean;
    isReschedule?: boolean;
    emailDelivery?: {
      configured?: boolean;
      consultantSent?: boolean;
      consultantSkipped?: boolean;
      consultantMessageId?: string | null;
      consultantError?: string;
      clientSent?: boolean;
      clientSkipped?: boolean;
      clientMessageId?: string | null;
      clientError?: string;
    };
  }> {
    const {
      bookingId,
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
      return { success: false, error: 'Invalid booking ID', code: 'INVALID_BOOKING_ID' };
    }
    if (!validateDate(date)) {
      return { success: false, error: 'Invalid meeting date format (expected YYYY-MM-DD)', code: 'INVALID_DATE' };
    }
    if (!time || !validateTime(time)) {
      return { success: false, error: 'Invalid meeting time format', code: 'INVALID_TIME' };
    }

    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData?.session?.access_token;

    if (!token) {
      return { success: false, error: 'Admin authentication required to schedule consultations', code: 'UNAUTHENTICATED' };
    }

    try {
      const res = await fetch(`/api/admin/bookings/${encodeURIComponent(bookingId)}/schedule`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          date,
          time,
          adminNotes: effectiveAdminNotes,
          expectedScheduleVersion,
          sendClientEmail: shouldSendClientEmail,
        }),
      });
      const json = await res.json().catch(() => null);
      if (json && typeof json === 'object') {
        return res.ok ? json : { ...json, success: false };
      }
      return { success: false, error: `Server returned status ${res.status}` };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error saving meeting schedule' };
    }
  },

  /**
   * Admin Step 3 (Recovery): Safely resend scheduled email(s) for a specific recipient or missing parties.
   */
  async resendScheduleEmail(
    bookingId: string,
    options?: {
      recipient?: 'consultant' | 'client' | 'all';
      force?: boolean;
      includeClient?: boolean;
      consultantOnly?: boolean;
    }
  ): Promise<{
    success: boolean;
    booking?: any;
    message?: string;
    error?: string;
    code?: string;
    idempotent?: boolean;
    emailDelivery?: {
      configured?: boolean;
      consultantSent?: boolean;
      consultantStatus?: 'sent' | 'failed' | 'pending' | 'skipped';
      consultantSkipped?: boolean;
      consultantMessageId?: string | null;
      consultantError?: string;
      clientSent?: boolean;
      clientStatus?: 'sent' | 'failed' | 'pending' | 'skipped';
      clientSkipped?: boolean;
      clientMessageId?: string | null;
      clientError?: string;
    };
  }> {
    if (!validateUUID(bookingId)) {
      return { success: false, error: 'Invalid booking ID', code: 'INVALID_BOOKING_ID' };
    }

    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) {
      return { success: false, error: 'Admin authentication required', code: 'UNAUTHENTICATED' };
    }

    const resolvedIncludeClient =
      options?.recipient === 'client' || options?.recipient === 'all'
        ? true
        : options?.recipient === 'consultant'
          ? false
          : options?.consultantOnly !== undefined
            ? !options.consultantOnly
            : (options?.includeClient ?? true);

    try {
      const res = await fetch(`/api/admin/bookings/${encodeURIComponent(bookingId)}/resend-schedule-email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...(options?.recipient ? { recipient: options.recipient } : {}),
          force: Boolean(options?.force),
          includeClient: resolvedIncludeClient,
          ...(options?.consultantOnly !== undefined ? { consultantOnly: options.consultantOnly } : {}),
        }),
      });
      const json = await res.json().catch(() => null);
      if (json && typeof json === 'object') {
        return res.ok ? json : { ...json, success: false };
      }
      return { success: false, error: `Server returned status ${res.status}` };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error resending schedule email' };
    }
  },
};
