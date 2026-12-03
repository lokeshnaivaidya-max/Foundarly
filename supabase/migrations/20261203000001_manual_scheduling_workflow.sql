-- Migration: Revised Consultation Booking & Manual Scheduling Workflow
-- 1. Allows creating bookings without client-selected date/time (consultant-only booking + payment).
-- 2. Supports 6-state booking lifecycle:
--    pending / pending_approval -> approved_awaiting_schedule -> scheduled (or legacy confirmed) -> completed / rejected / cancelled.
-- 3. Tracks admin approval, manual scheduling version (idempotency), and consultant notification timestamps.

DO $$
BEGIN
  -- Make bookings.date and bookings.time nullable so bookings can be created before manual scheduling
  ALTER TABLE public.bookings ALTER COLUMN date DROP NOT NULL;
  ALTER TABLE public.bookings ALTER COLUMN time DROP NOT NULL;
EXCEPTION
  WHEN undefined_table THEN NULL;
  WHEN undefined_column THEN NULL;
END $$;

-- Expand bookings.status CHECK constraint to support the revised workflow statuses alongside legacy values
DO $$
DECLARE
  constraint_rec RECORD;
BEGIN
  FOR constraint_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.bookings'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
      AND pg_get_constraintdef(oid) NOT ILIKE '%payment_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS %I', constraint_rec.conname);
  END LOOP;

  ALTER TABLE public.bookings
    ADD CONSTRAINT bookings_status_check
    CHECK (
      status IN (
        'pending',
        'pending_approval',
        'approved_awaiting_schedule',
        'scheduled',
        'confirmed',
        'completed',
        'rejected',
        'cancelled',
        'missed'
      )
    );
EXCEPTION
  WHEN undefined_table THEN NULL;
END $$;

-- Add admin approval, scheduling, and notification tracking columns cleanly
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approved_by UUID,
  ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS scheduled_by UUID,
  ADD COLUMN IF NOT EXISTS schedule_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS consultant_notified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS consultant_notified_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS client_notified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS admin_schedule_notes TEXT,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

-- Backfill legacy confirmed bookings that already have a valid date & time so schedule_version >= 1
UPDATE public.bookings
SET schedule_version = 1,
    scheduled_at = COALESCE(scheduled_at, updated_at, created_at)
WHERE status IN ('confirmed', 'scheduled', 'completed')
  AND date IS NOT NULL
  AND time IS NOT NULL
  AND LOWER(TRIM(time)) <> 'flexible'
  AND schedule_version = 0;

-- Ensure upi_payments booking_date / booking_time are nullable if those columns exist
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'upi_payments' AND column_name = 'booking_date'
  ) THEN
    ALTER TABLE public.upi_payments ALTER COLUMN booking_date DROP NOT NULL;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'upi_payments' AND column_name = 'booking_time'
  ) THEN
    ALTER TABLE public.upi_payments ALTER COLUMN booking_time DROP NOT NULL;
  END IF;
EXCEPTION
  WHEN undefined_table THEN NULL;
END $$;

-- Ensure partial unique double-booking index protects both 'scheduled' and legacy 'confirmed' active slots
-- when a meeting date and time have been assigned by the admin.
DROP INDEX IF EXISTS public.idx_bookings_no_double_booking;
CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_no_double_booking
ON public.bookings (consultant_id, date, UPPER(TRIM(time)))
WHERE date IS NOT NULL
  AND time IS NOT NULL
  AND LOWER(TRIM(time)) <> 'flexible'
  AND status IN ('scheduled', 'confirmed')
  AND payment_status NOT IN ('rejected', 'failed', 'refunded');
