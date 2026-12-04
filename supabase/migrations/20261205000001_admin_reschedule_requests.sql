-- Migration: Admin-Controlled Reschedule Requests & Booking Lifecycle Support
-- Additive, idempotent, and preserves all existing booking and payment records.

-- 1. Ensure optional lifecycle & reschedule metadata columns exist on bookings
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS meeting_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS meeting_ended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS original_date TEXT,
  ADD COLUMN IF NOT EXISTS original_time TEXT,
  ADD COLUMN IF NOT EXISTS reschedule_status TEXT DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS reschedule_requested_by TEXT,
  ADD COLUMN IF NOT EXISTS reschedule_reason TEXT,
  ADD COLUMN IF NOT EXISTS reschedule_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reschedule_count INTEGER NOT NULL DEFAULT 0;

-- Index to accelerate automated completion cron candidate scans
CREATE INDEX IF NOT EXISTS idx_bookings_cron_completion_candidates
  ON public.bookings (status, payment_status, date)
  WHERE status IN ('scheduled', 'confirmed');

-- 2. Create admin-controlled reschedule_requests table
CREATE TABLE IF NOT EXISTS public.reschedule_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  requested_by_user_id UUID,
  requester_role TEXT NOT NULL CHECK (requester_role IN ('client', 'consultant')),
  client_name TEXT,
  client_email TEXT,
  client_phone TEXT,
  consultant_id UUID REFERENCES public.consultants(id) ON DELETE SET NULL,
  consultant_name TEXT,
  consultant_email TEXT,
  consultant_phone TEXT,
  original_date TEXT NOT NULL,
  original_time TEXT NOT NULL,
  proposed_date TEXT NOT NULL,
  proposed_time TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (
    status IN (
      'pending_review',
      'awaiting_consultant_confirmation',
      'approved',
      'rejected',
      'cancelled'
    )
  ),
  admin_notes TEXT,
  consultant_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  consultant_confirmed_at TIMESTAMPTZ,
  final_date TEXT,
  final_time TEXT,
  rejection_reason TEXT,
  resolved_by UUID,
  resolved_at TIMESTAMPTZ,
  resulting_schedule_version INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enforce single active pending reschedule request per booking
CREATE UNIQUE INDEX IF NOT EXISTS idx_reschedule_requests_one_active_per_booking
  ON public.reschedule_requests (booking_id)
  WHERE status IN ('pending_review', 'awaiting_consultant_confirmation');

CREATE INDEX IF NOT EXISTS idx_reschedule_requests_booking_id
  ON public.reschedule_requests (booking_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reschedule_requests_status_created
  ON public.reschedule_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reschedule_requests_requester_user
  ON public.reschedule_requests (requested_by_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reschedule_requests_consultant_id
  ON public.reschedule_requests (consultant_id, created_at DESC);

-- 3. Enable RLS & policies on reschedule_requests
ALTER TABLE public.reschedule_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Participants can view own reschedule requests" ON public.reschedule_requests;
DROP POLICY IF EXISTS "Participants can create reschedule requests" ON public.reschedule_requests;
DROP POLICY IF EXISTS "Admins manage all reschedule requests" ON public.reschedule_requests;

CREATE POLICY "Participants can view own reschedule requests"
ON public.reschedule_requests
FOR SELECT
TO authenticated
USING (
  requested_by_user_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.id = reschedule_requests.booking_id
      AND (
        b.user_id = auth.uid()
        OR LOWER(COALESCE(b.email, '')) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
      )
  )
  OR EXISTS (
    SELECT 1 FROM public.consultants c
    WHERE c.id = reschedule_requests.consultant_id
      AND (
        c.user_id = auth.uid()
        OR LOWER(COALESCE(c.email, '')) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
      )
  )
  OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role IN ('admin', 'super_admin', 'developer_admin')
  )
  OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN (
    'admin@foundarly.com',
    'admin@foundarlybusinessworld.in',
    'foundarly@developer.in'
  )
);

CREATE POLICY "Participants can create reschedule requests"
ON public.reschedule_requests
FOR INSERT
TO authenticated
WITH CHECK (
  status = 'pending_review'
  AND (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = reschedule_requests.booking_id
        AND (
          b.user_id = auth.uid()
          OR LOWER(COALESCE(b.email, '')) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
        )
    )
    OR EXISTS (
      SELECT 1 FROM public.consultants c
      WHERE c.id = reschedule_requests.consultant_id
        AND (
          c.user_id = auth.uid()
          OR LOWER(COALESCE(c.email, '')) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
        )
    )
  )
);

CREATE POLICY "Admins manage all reschedule requests"
ON public.reschedule_requests
FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role IN ('admin', 'super_admin', 'developer_admin')
  )
  OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN (
    'admin@foundarly.com',
    'admin@foundarlybusinessworld.in',
    'foundarly@developer.in'
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role IN ('admin', 'super_admin', 'developer_admin')
  )
  OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN (
    'admin@foundarly.com',
    'admin@foundarlybusinessworld.in',
    'foundarly@developer.in'
  )
);

GRANT SELECT, INSERT ON TABLE public.reschedule_requests TO authenticated;
GRANT ALL ON TABLE public.reschedule_requests TO service_role;
