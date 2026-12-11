CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.user_role;
BEGIN
  BEGIN
    v_role := COALESCE(
      (NEW.raw_app_meta_data->>'role')::public.user_role,
      'customer'::public.user_role
    );
  EXCEPTION WHEN OTHERS THEN
    v_role := 'customer'::public.user_role;
  END;

  INSERT INTO public.profiles (id, role, name, email, phone)
  VALUES (
    NEW.id,
    v_role,
    COALESCE(NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    NEW.email,
    NEW.raw_user_meta_data->>'phone'
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = EXCLUDED.email,
    name = COALESCE(EXCLUDED.name, public.profiles.name),
    updated_at = now();

  RETURN NEW;
END;
$$;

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
    IF current_user NOT IN ('postgres', 'supabase_admin')
       AND COALESCE(auth.jwt()->>'role', '') <> 'service_role'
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

    IF p_amount_paid IS NULL OR p_amount_paid <= 0 OR p_amount_paid < COALESCE(v_total_charged, 0) THEN
        RAISE EXCEPTION 'Payment amount (%) is less than booking total (%)', p_amount_paid, v_total_charged;
    END IF;

    SELECT commission_rate
    INTO v_commission_rate
    FROM public.app_config
    WHERE id = 1;

    IF v_commission_rate IS NULL THEN
        v_commission_rate := 0.00;
    END IF;

    v_commission_amount := ROUND((p_amount_paid * v_commission_rate / 100.0), 2);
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

DROP POLICY IF EXISTS "Customers can insert bookings" ON public.bookings;
DROP POLICY IF EXISTS "Customers can insert their own bookings" ON public.bookings;
DROP POLICY IF EXISTS "customers_insert_own_bookings" ON public.bookings;
CREATE POLICY "customers_insert_own_bookings"
ON public.bookings
FOR INSERT
TO authenticated
WITH CHECK (
    customer_id = (SELECT auth.uid())
    AND status = 'pending'::public.booking_status
    AND payment_status = 'pending'::public.payment_status
);
