import { supabase } from '@/lib/supabase';

export type RescheduleRequestStatus =
  | 'pending_review'
  | 'awaiting_consultant_confirmation'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export interface RescheduleRequestRecord {
  id: string;
  booking_id: string;
  requested_by_user_id: string | null;
  requested_by_role: 'client' | 'consultant';
  requested_by_name: string | null;
  requested_by_email: string | null;
  client_name: string;
  client_email: string;
  client_phone?: string | null;
  consultant_id?: string | null;
  consultant_name: string;
  consultant_email?: string | null;
  original_date: string;
  original_time: string;
  proposed_date: string;
  proposed_time: string;
  reason: string;
  status: RescheduleRequestStatus;
  consultant_confirmed?: boolean;
  admin_notes?: string | null;
  rejection_reason?: string | null;
  final_date?: string | null;
  final_time?: string | null;
  reviewed_by_email?: string | null;
  created_at: string;
  updated_at?: string;
  resolved_at?: string | null;
  current_date?: string | null;
  current_time?: string | null;
  booking_status?: string | null;
  booking_session_duration?: number | null;
  booking_meeting_room_id?: string | null;
}

export interface RescheduleCounts {
  total: number;
  pendingReview: number;
  awaitingConsultant: number;
  approved: number;
  rejected: number;
  active: number;
}

export const RESCHEDULE_STATUS_LABELS: Record<string, string> = {
  pending_review: 'Pending Admin Review',
  requested: 'Pending Admin Review',
  pending: 'Pending Admin Review',
  awaiting_consultant_confirmation: 'Awaiting Consultant Confirmation',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export function getRescheduleStatusLabel(status?: string | null): string {
  const key = (status || '').toLowerCase().trim();
  return RESCHEDULE_STATUS_LABELS[key] || status || 'Pending Admin Review';
}

async function getAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token || null;
}

export const reschedulesService = {
  async listMyReschedules(): Promise<{
    success: boolean;
    requests: RescheduleRequestRecord[];
    migrationRequired?: boolean;
    error?: string;
  }> {
    try {
      const token = await getAccessToken();
      if (!token) {
        return { success: false, requests: [], error: 'Authentication required.' };
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);
      const res = await fetch('/api/reschedules', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        return {
          success: false,
          requests: [],
          error: json?.error || 'Failed to load reschedule requests.',
        };
      }

      return {
        success: true,
        requests: Array.isArray(json.requests) ? json.requests : [],
        migrationRequired: Boolean(json.migrationRequired),
      };
    } catch (err: any) {
      return {
        success: false,
        requests: [],
        error: err?.message || 'Network error loading reschedule requests.',
      };
    }
  },

  async requestReschedule(params: {
    bookingId: string;
    proposedDate: string;
    proposedTime: string;
    reason: string;
  }): Promise<{
    success: boolean;
    request?: RescheduleRequestRecord;
    message?: string;
    error?: string;
    code?: string;
  }> {
    try {
      const token = await getAccessToken();
      if (!token) {
        return {
          success: false,
          error: 'Please sign in again to submit a reschedule request.',
          code: 'UNAUTHENTICATED',
        };
      }

      const res = await fetch('/api/reschedules', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(params),
      });

      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        return {
          success: false,
          error: json?.error || 'Failed to submit reschedule request.',
          code: json?.code,
        };
      }

      return {
        success: true,
        request: json.request,
        message: json.message,
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Network error submitting reschedule request.',
        code: 'NETWORK_ERROR',
      };
    }
  },

  async adminListReschedules(params?: {
    status?: string;
    search?: string;
  }): Promise<{
    success: boolean;
    requests: RescheduleRequestRecord[];
    counts?: RescheduleCounts;
    migrationRequired?: boolean;
    error?: string;
  }> {
    try {
      const token = await getAccessToken();
      if (!token) {
        return { success: false, requests: [], error: 'Admin authentication required.' };
      }

      const qs = new URLSearchParams();
      if (params?.status) qs.set('status', params.status);
      if (params?.search) qs.set('search', params.search);
      const queryStr = qs.toString();

      const res = await fetch(`/api/admin/reschedules${queryStr ? `?${queryStr}` : ''}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        return {
          success: false,
          requests: [],
          error: json?.error || 'Failed to load reschedule requests.',
        };
      }

      return {
        success: true,
        requests: Array.isArray(json.requests) ? json.requests : [],
        counts: json.counts,
        migrationRequired: Boolean(json.migrationRequired),
      };
    } catch (err: any) {
      return {
        success: false,
        requests: [],
        error: err?.message || 'Network error loading admin reschedule requests.',
      };
    }
  },

  async adminAwaitConsultant(
    requestId: string,
    payload: { consultantConfirmed?: boolean; adminNotes?: string }
  ): Promise<{ success: boolean; request?: RescheduleRequestRecord; message?: string; error?: string }> {
    try {
      const token = await getAccessToken();
      if (!token) return { success: false, error: 'Admin authentication required.' };

      const res = await fetch(`/api/admin/reschedules/${encodeURIComponent(requestId)}/await-consultant`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        return { success: false, error: json?.error || 'Failed to update status.' };
      }
      return { success: true, request: json.request, message: json.message };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error updating status.' };
    }
  },

  async adminApproveReschedule(
    requestId: string,
    payload: {
      finalDate: string;
      finalTime: string;
      consultantConfirmed?: boolean;
      adminNotes?: string;
    }
  ): Promise<{
    success: boolean;
    request?: RescheduleRequestRecord;
    booking?: any;
    emailDelivery?: any;
    message?: string;
    error?: string;
    code?: string;
  }> {
    try {
      const token = await getAccessToken();
      if (!token) return { success: false, error: 'Admin authentication required.' };

      const res = await fetch(`/api/admin/reschedules/${encodeURIComponent(requestId)}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        return {
          success: false,
          error: json?.error || 'Failed to approve reschedule request.',
          code: json?.code,
        };
      }
      return {
        success: true,
        request: json.request,
        booking: json.booking,
        emailDelivery: json.emailDelivery,
        message: json.message,
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error approving reschedule.' };
    }
  },

  async adminRejectReschedule(
    requestId: string,
    payload: { rejectionReason: string; adminNotes?: string }
  ): Promise<{
    success: boolean;
    request?: RescheduleRequestRecord;
    message?: string;
    error?: string;
  }> {
    try {
      const token = await getAccessToken();
      if (!token) return { success: false, error: 'Admin authentication required.' };

      const res = await fetch(`/api/admin/reschedules/${encodeURIComponent(requestId)}/reject`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        return { success: false, error: json?.error || 'Failed to reject reschedule request.' };
      }
      return { success: true, request: json.request, message: json.message };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error rejecting reschedule.' };
    }
  },
};
