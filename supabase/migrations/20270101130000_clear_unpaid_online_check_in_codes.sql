-- Clear check_in_code on unpaid online rows only (never touches paid or walk-in rows).
UPDATE public.bookings
SET check_in_code = NULL,
    updated_at = now()
WHERE booking_source = 'online'
  AND payment_status <> 'paid'::public.payment_status
  AND check_in_code IS NOT NULL;
