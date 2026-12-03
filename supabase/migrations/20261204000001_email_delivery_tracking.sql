-- Migration: Independent Email Delivery Tracking & Client Booking Lookup Indexes
-- Additive, idempotent, and backward-compatible.

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS client_notified_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS consultant_email_status TEXT DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS consultant_email_message_id TEXT,
  ADD COLUMN IF NOT EXISTS consultant_email_error TEXT,
  ADD COLUMN IF NOT EXISTS client_email_status TEXT DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS client_email_message_id TEXT,
  ADD COLUMN IF NOT EXISTS client_email_error TEXT;

-- Backfill existing notified rows so historical bookings display accurate Sent status
UPDATE public.bookings
SET consultant_email_status = 'sent',
    consultant_notified_version = GREATEST(COALESCE(consultant_notified_version, 0), COALESCE(schedule_version, 1), 1)
WHERE consultant_notified_at IS NOT NULL
  AND (consultant_email_status IS NULL OR consultant_email_status = 'pending');

UPDATE public.bookings
SET client_email_status = 'sent',
    client_notified_version = GREATEST(COALESCE(client_notified_version, 0), COALESCE(schedule_version, 1), 1)
WHERE client_notified_at IS NOT NULL
  AND (scheduled_at IS NULL OR client_notified_at >= scheduled_at)
  AND (client_email_status IS NULL OR client_email_status = 'pending');

-- Speed up authenticated client /api/my-bookings ownership queries
CREATE INDEX IF NOT EXISTS idx_bookings_user_id_created_at
  ON public.bookings (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bookings_lower_email_created_at
  ON public.bookings (LOWER(email), created_at DESC);
