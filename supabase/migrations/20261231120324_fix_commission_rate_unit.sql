-- Fix commission_rate unit mismatch: enforce canonical 0-1 decimal fraction everywhere
-- (e.g., 0 = 0%, 0.10 = 10%, 1 = 100%) with no silent default or clamping.
-- Leaves get_venue_analytics untouched.

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'app_config_commission_rate_range_check'
          AND conrelid = 'public.app_config'::regclass
    ) THEN
        ALTER TABLE public.app_config
            ADD CONSTRAINT app_config_commission_rate_range_check
            CHECK (commission_rate >= 0 AND commission_rate <= 1);
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.confirm_booking_with_payment(
    p_booking_id UUID,
    p_gateway_ref TEXT,
    p_amount_paid NUMERIC
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_slot_id UUID;
    v_payment_status public.payment_status;
    v_booking_ref TEXT;
    v_total_charged NUMERIC;
    v_commission_rate NUMERIC;
    v_commission_amount NUMERIC;
    v_venue_payout NUMERIC;
BEGIN
    IF COALESCE(auth.jwt()->>'role', '') <> 'service_role'
       AND session_user NOT IN ('postgres', 'supabase_admin')
       AND NOT (SELECT public.is_admin()) THEN
        RAISE EXCEPTION 'Unauthorized: only payment webhooks can confirm bookings';
    END IF;

    SELECT b.slot_id, b.payment_status, b.booking_ref, b.total_charged
    INTO v_slot_id, v_payment_status, v_booking_ref, v_total_charged
    FROM public.bookings b
    WHERE b.id = p_booking_id
    FOR UPDATE;

    IF v_payment_status IS NULL THEN
        RAISE EXCEPTION 'Booking not found';
    END IF;

    IF v_payment_status = 'paid' THEN
        RAISE EXCEPTION 'Booking already paid';
    END IF;

    IF v_total_charged IS NULL OR v_total_charged <= 0 THEN
        RAISE EXCEPTION 'Booking total is invalid';
    END IF;

    IF p_amount_paid IS NULL OR p_amount_paid <= 0 OR p_amount_paid < v_total_charged THEN
        RAISE EXCEPTION 'Payment amount (%) is less than booking total (%)', p_amount_paid, v_total_charged;
    END IF;

    SELECT commission_rate
    INTO v_commission_rate
    FROM public.app_config
    WHERE id = 1;

    IF v_commission_rate IS NULL OR v_commission_rate < 0 OR v_commission_rate > 1 THEN
        RAISE EXCEPTION 'Invalid platform commission_rate: %. Expected a decimal fraction between 0 and 1.', v_commission_rate;
    END IF;

    v_commission_amount := ROUND((p_amount_paid * v_commission_rate), 2);
    v_venue_payout := p_amount_paid - v_commission_amount;

    UPDATE public.bookings
    SET status = 'confirmed',
        payment_status = 'paid',
        payment_gateway_ref = p_gateway_ref,
        total_charged = p_amount_paid,
        commission_amount_snapshot = v_commission_amount,
        venue_payout_amount = v_venue_payout,
        updated_at = now()
    WHERE id = p_booking_id;

    IF v_slot_id IS NOT NULL THEN
        UPDATE public.slots
        SET status = 'booked'
        WHERE id = v_slot_id;
    END IF;

    RETURN v_booking_ref;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_booking_with_payment(UUID, TEXT, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_booking_with_payment(UUID, TEXT, NUMERIC) TO service_role;
