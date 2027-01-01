-- Add dedicated 'expired' status for unpaid/abandoned/late-conflict online bookings
-- Kept in its own migration so PostgreSQL commits the new enum value before use.
ALTER TYPE public.booking_status ADD VALUE IF NOT EXISTS 'expired';
