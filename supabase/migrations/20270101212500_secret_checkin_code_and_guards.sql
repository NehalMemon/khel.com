-- Security fix: keep online booking check-in codes strictly secret to the customer.
-- 1. Move check-in secrets into public.booking_check_in_secrets (customer-only SELECT RLS).
-- 2. Generate brand-new codes for any unused paid online bookings (never reuse old exposed codes)
--    and clear public.bookings.check_in_code across all rows.
-- 3. Add public.booking_check_in_attempts (server-only) + verify_online_booking_check_in RPC
--    returning structured failure results (not raising on wrong code) so attempt limits persist.
-- 4. Lock immutable booking fields, block direct online checked_in / skipped completed / early no_show,
--    and tighten staff & customer INSERT policies.
-- 5. Keep walk-ins working without a check-in code.

-- 1. Customer-only secret table
CREATE TABLE IF NOT EXISTS public.booking_check_in_secrets (
    booking_id UUID PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
    venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    code TEXT NOT NULL CHECK (code ~ '^[A-Z0-9]{6}$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (venue_id, code)
);

CREATE INDEX IF NOT EXISTS idx_booking_check_in_secrets_venue_code
    ON public.booking_check_in_secrets (venue_id, code);

ALTER TABLE public.booking_check_in_secrets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customers_select_own_checkin_secret" ON public.booking_check_in_secrets;
CREATE POLICY "customers_select_own_checkin_secret"
    ON public.booking_check_in_secrets
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.bookings b
            WHERE b.id = booking_check_in_secrets.booking_id
              AND b.customer_id = (SELECT auth.uid())
        )
    );

-- Helper: allocate a fresh 6-char secret unique within the venue
CREATE OR REPLACE FUNCTION public.allocate_booking_check_in_secret(
    p_booking_id UUID,
    p_venue_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_candidate TEXT;
    v_attempt INT := 0;
BEGIN
    LOOP
        v_attempt := v_attempt + 1;
        v_candidate := public.generate_check_in_code();
        EXIT WHEN NOT EXISTS (
            SELECT 1
            FROM public.booking_check_in_secrets s
            WHERE s.venue_id = p_venue_id
              AND s.code = v_candidate
        );
        IF v_attempt >= 30 THEN
            RAISE EXCEPTION 'Unable to allocate unique check-in code for venue %', p_venue_id;
        END IF;
    END LOOP;

    INSERT INTO public.booking_check_in_secrets (booking_id, venue_id, code)
    VALUES (p_booking_id, p_venue_id, v_candidate)
    ON CONFLICT (booking_id) DO UPDATE
        SET code = EXCLUDED.code,
            venue_id = EXCLUDED.venue_id,
            created_at = now();

    RETURN v_candidate;
END;
$$;

REVOKE ALL ON FUNCTION public.allocate_booking_check_in_secret(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_booking_check_in_secret(UUID, UUID) TO service_role;

-- 2. Rotate codes for unused paid online bookings (brand new, never reuse old exposed codes)
--    and wipe public.bookings.check_in_code on every row.
DO $$
DECLARE
    v_row RECORD;
BEGIN
    FOR v_row IN
        SELECT b.id, b.venue_id
        FROM public.bookings b
        WHERE b.booking_source = 'online'
          AND b.status = 'confirmed'::public.booking_status
          AND b.payment_status = 'paid'::public.payment_status
          AND b.checked_in_at IS NULL
          AND COALESCE(b.needs_refund, false) = false
    LOOP
        PERFORM public.allocate_booking_check_in_secret(v_row.id, v_row.venue_id);
    END LOOP;
END $$;

UPDATE public.bookings
SET check_in_code = NULL
WHERE check_in_code IS NOT NULL;

-- Stop storing codes on public.bookings going forward
CREATE OR REPLACE FUNCTION public.set_booking_check_in_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $function$
BEGIN
    NEW.check_in_code := NULL;
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_booking_check_in_secret_on_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $function$
BEGIN
    IF NEW.booking_source = 'online'
       AND NEW.payment_status = 'paid'::public.payment_status
       AND COALESCE(NEW.needs_refund, false) = false THEN
        PERFORM public.allocate_booking_check_in_secret(NEW.id, NEW.venue_id);
    END IF;
    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_create_booking_check_in_secret ON public.bookings;
CREATE TRIGGER trg_create_booking_check_in_secret
    AFTER INSERT ON public.bookings
    FOR EACH ROW
    EXECUTE FUNCTION public.create_booking_check_in_secret_on_insert();

-- 3. Rate-limit attempts table (server-only, zero client policies)
CREATE TABLE IF NOT EXISTS public.booking_check_in_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    actor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_booking_check_in_attempts_lookup
    ON public.booking_check_in_attempts (venue_id, actor_id, attempted_at DESC);

ALTER TABLE public.booking_check_in_attempts ENABLE ROW LEVEL SECURITY;

-- 4. Tighten INSERT policies so staff cannot forge paid/checked-in online bookings
--    and customers cannot forge walk-in bookings.
DROP POLICY IF EXISTS "bookings_staff_insert" ON public.bookings;
CREATE POLICY "bookings_staff_insert"
    ON public.bookings
    FOR INSERT
    TO authenticated
    WITH CHECK (
        (SELECT public.is_admin())
        OR (
            (SELECT public.has_venue_permission(bookings.venue_id, 'manage_bookings'))
            AND booking_source = 'walk_in'
            AND status = 'confirmed'::public.booking_status
            AND payment_status = 'pending'::public.payment_status
            AND checked_in_at IS NULL
            AND COALESCE(needs_refund, false) = false
            AND check_in_code IS NULL
        )
    );

DROP POLICY IF EXISTS "customers_insert_own_bookings" ON public.bookings;
CREATE POLICY "customers_insert_own_bookings"
    ON public.bookings
    FOR INSERT
    TO authenticated
    WITH CHECK (
        customer_id = (SELECT auth.uid())
        AND booking_source = 'online'
        AND status = 'pending'::public.booking_status
        AND payment_status = 'pending'::public.payment_status
        AND checked_in_at IS NULL
        AND COALESCE(needs_refund, false) = false
        AND check_in_code IS NULL
        AND total_charged > 0
        AND venue_payout_amount >= 0
        AND payment_gateway_ref IS NULL
        AND (SELECT public.is_bookable_venue_resource(bookings.resource_id, bookings.venue_id))
    );

-- 5. Hardened BEFORE UPDATE guard covering immutable columns, direct check-in bypass,
--    skipping checked_in -> completed, early no_show, and start_time / end_time tampering.
CREATE OR REPLACE FUNCTION public.enforce_booking_checkin_security()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
    v_is_privileged BOOLEAN := (
        COALESCE(auth.jwt()->>'role', '') = 'service_role'
        OR auth.uid() IS NULL
        OR (SELECT public.is_admin())
    );
    v_allow_checkin BOOLEAN := (COALESCE(current_setting('app.khel_allow_checkin', true), '') = '1');
BEGIN
    IF NOT v_is_privileged THEN
        IF NEW.booking_source IS DISTINCT FROM OLD.booking_source
           OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
           OR NEW.payment_status IS DISTINCT FROM OLD.payment_status
           OR NEW.venue_id IS DISTINCT FROM OLD.venue_id
           OR NEW.needs_refund IS DISTINCT FROM OLD.needs_refund
           OR NEW.resource_id IS DISTINCT FROM OLD.resource_id
           OR NEW.start_time IS DISTINCT FROM OLD.start_time
           OR NEW.check_in_code IS DISTINCT FROM OLD.check_in_code THEN
            RAISE EXCEPTION 'Not authorized to modify protected booking fields.';
        END IF;

        IF OLD.booking_source = 'online'
           AND OLD.end_time IS NOT NULL
           AND NEW.end_time IS DISTINCT FROM OLD.end_time
           AND (NEW.end_time IS NULL OR NEW.end_time < OLD.end_time) THEN
            RAISE EXCEPTION 'Not authorized to shorten an online booking end time.';
        END IF;
    END IF;

    IF OLD.booking_source = 'online' THEN
        -- Only verified RPC paths (verify_online_booking_check_in / self_check_in_booking) may check in online bookings
        IF NOT v_allow_checkin AND NOT v_is_privileged THEN
            IF (NEW.status = 'checked_in'::public.booking_status AND NEW.status IS DISTINCT FROM OLD.status)
               OR (NEW.checked_in_at IS NOT NULL AND OLD.checked_in_at IS NULL) THEN
                RAISE EXCEPTION 'Online bookings can only be checked in with the customer check-in code or player self-check-in.';
            END IF;
        END IF;

        -- Cannot skip check-in by marking a confirmed/pending online booking directly completed
        IF NOT v_is_privileged
           AND NEW.status = 'completed'::public.booking_status
           AND OLD.status <> 'checked_in'::public.booking_status THEN
            RAISE EXCEPTION 'Online bookings must be checked in before they can be marked completed.';
        END IF;

        -- Refuse marking an online booking no_show before start_time + 15 minutes
        IF NEW.status = 'no_show'::public.booking_status
           AND NEW.status IS DISTINCT FROM OLD.status
           AND OLD.start_time IS NOT NULL
           AND now() <= OLD.start_time + interval '15 minutes' THEN
            RAISE EXCEPTION 'Cannot mark an online booking as no-show before the 15-minute check-in window closes.';
        END IF;
    END IF;

    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_enforce_booking_checkin_security ON public.bookings;
CREATE TRIGGER trg_enforce_booking_checkin_security
    BEFORE UPDATE ON public.bookings
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_booking_checkin_security();

-- 6. Staff verification RPC: returns structured failure results so failed attempts commit!
CREATE OR REPLACE FUNCTION public.verify_online_booking_check_in(
    p_venue_id UUID,
    p_code TEXT,
    p_confirm BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_code TEXT := upper(btrim(COALESCE(p_code, '')));
    v_recent_failures INT := 0;
    v_booking RECORD;
    v_customer_name TEXT;
    v_customer_phone TEXT;
    v_checked_in_at TIMESTAMPTZ;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object(
            'ok', false,
            'status', 401,
            'code', 'unauthorized',
            'error', 'Sign in to verify check-in codes.'
        );
    END IF;

    IF NOT (
        (SELECT public.has_venue_permission(p_venue_id, 'bookings.operate'))
        OR (SELECT public.has_venue_permission(p_venue_id, 'manage_bookings'))
        OR (SELECT public.is_admin())
    ) THEN
        RETURN jsonb_build_object(
            'ok', false,
            'status', 403,
            'code', 'forbidden',
            'error', 'You do not have permission to check in bookings for this branch.'
        );
    END IF;

    -- Rate limit: 5 wrong attempts per 10 minutes per user per venue
    SELECT COUNT(*)
    INTO v_recent_failures
    FROM public.booking_check_in_attempts a
    WHERE a.venue_id = p_venue_id
      AND a.actor_id = v_uid
      AND a.attempted_at > now() - interval '10 minutes';

    IF v_recent_failures >= 5 THEN
        RETURN jsonb_build_object(
            'ok', false,
            'status', 429,
            'code', 'rate_limited',
            'error', 'Too many wrong check-in codes. Wait 10 minutes before trying again.'
        );
    END IF;

    IF v_code !~ '^[A-Z0-9]{6}$' THEN
        INSERT INTO public.booking_check_in_attempts (venue_id, actor_id)
        VALUES (p_venue_id, v_uid);
        RETURN jsonb_build_object(
            'ok', false,
            'status', 400,
            'code', 'invalid_format',
            'error', 'Enter a valid 6-character check-in code.'
        );
    END IF;

    SELECT
        b.id,
        b.booking_ref,
        b.venue_id,
        b.resource_id,
        b.customer_id,
        b.booking_source,
        b.status,
        b.payment_status,
        b.needs_refund,
        b.start_time,
        b.end_time,
        b.total_charged,
        b.checked_in_at,
        b.check_in_method
    INTO v_booking
    FROM public.booking_check_in_secrets s
    JOIN public.bookings b ON b.id = s.booking_id
    WHERE s.venue_id = p_venue_id
      AND s.code = v_code
    FOR UPDATE OF b;

    IF NOT FOUND THEN
        INSERT INTO public.booking_check_in_attempts (venue_id, actor_id)
        VALUES (p_venue_id, v_uid);
        RETURN jsonb_build_object(
            'ok', false,
            'status', 404,
            'code', 'wrong_code',
            'error', 'Invalid check-in code for this branch.'
        );
    END IF;

    IF v_booking.booking_source = 'online' AND v_booking.payment_status <> 'paid'::public.payment_status THEN
        RETURN jsonb_build_object(
            'ok', false,
            'status', 400,
            'code', 'payment_required',
            'error', 'Payment has not been completed for this online booking.'
        );
    END IF;

    IF COALESCE(v_booking.needs_refund, false) = true THEN
        RETURN jsonb_build_object(
            'ok', false,
            'status', 400,
            'code', 'needs_refund',
            'error', 'This booking is flagged for refund and cannot be checked in.'
        );
    END IF;

    IF v_booking.status = 'checked_in' OR v_booking.checked_in_at IS NOT NULL THEN
        RETURN jsonb_build_object(
            'ok', false,
            'status', 409,
            'code', 'already_checked_in',
            'error', format('Booking %s is already checked in.', v_booking.booking_ref),
            'checked_in_at', v_booking.checked_in_at
        );
    END IF;

    IF v_booking.status = 'no_show' THEN
        RETURN jsonb_build_object(
            'ok', false,
            'status', 409,
            'code', 'no_show',
            'error', format('Booking %s cannot be checked in — it was marked as no-show (check-in window passed).', v_booking.booking_ref)
        );
    END IF;

    IF v_booking.status = 'completed' THEN
        RETURN jsonb_build_object(
            'ok', false,
            'status', 409,
            'code', 'completed',
            'error', format('Booking %s is already completed.', v_booking.booking_ref)
        );
    END IF;

    IF v_booking.status IN ('cancelled_by_customer', 'cancelled_by_venue') THEN
        RETURN jsonb_build_object(
            'ok', false,
            'status', 409,
            'code', 'cancelled',
            'error', format('Booking %s was cancelled and cannot be checked in.', v_booking.booking_ref)
        );
    END IF;

    IF v_booking.status = 'expired' THEN
        RETURN jsonb_build_object(
            'ok', false,
            'status', 409,
            'code', 'expired',
            'error', format('Booking %s expired and cannot be checked in.', v_booking.booking_ref)
        );
    END IF;

    IF v_booking.status <> 'confirmed' THEN
        RETURN jsonb_build_object(
            'ok', false,
            'status', 409,
            'code', 'invalid_status',
            'error', format('Booking %s cannot be checked in (status: %s).', v_booking.booking_ref, v_booking.status)
        );
    END IF;

    IF v_booking.start_time IS NULL THEN
        RETURN jsonb_build_object(
            'ok', false,
            'status', 400,
            'code', 'missing_time',
            'error', 'This booking does not have a scheduled start time.'
        );
    END IF;

    IF now() < v_booking.start_time - interval '15 minutes' THEN
        RETURN jsonb_build_object(
            'ok', false,
            'status', 409,
            'code', 'too_early',
            'error', 'Too early to check in. Check-in opens 15 minutes before the slot starts.'
        );
    END IF;

    IF now() > v_booking.start_time + interval '15 minutes' THEN
        RETURN jsonb_build_object(
            'ok', false,
            'status', 409,
            'code', 'too_late',
            'error', format('Booking %s cannot be checked in — the 15-minute check-in window has passed.', v_booking.booking_ref)
        );
    END IF;

    SELECT p.name, p.phone
    INTO v_customer_name, v_customer_phone
    FROM public.profiles p
    WHERE p.id = v_booking.customer_id;

    IF v_customer_phone LIKE 'pending-%' THEN
        v_customer_phone := NULL;
    END IF;

    IF p_confirm THEN
        v_checked_in_at := now();
        PERFORM set_config('app.khel_allow_checkin', '1', true);

        UPDATE public.bookings
        SET status = 'checked_in'::public.booking_status,
            checked_in_at = v_checked_in_at,
            checked_in_by = v_uid,
            check_in_method = 'staff_code',
            updated_at = v_checked_in_at
        WHERE id = v_booking.id
          AND status = 'confirmed'::public.booking_status;

        RETURN jsonb_build_object(
            'ok', true,
            'booking', jsonb_build_object(
                'id', v_booking.id,
                'booking_ref', v_booking.booking_ref,
                'venue_id', v_booking.venue_id,
                'resource_id', v_booking.resource_id,
                'customer_name', v_customer_name,
                'customer_phone', v_customer_phone,
                'start_time', v_booking.start_time,
                'end_time', v_booking.end_time,
                'total_charged', v_booking.total_charged,
                'status', 'checked_in',
                'payment_status', v_booking.payment_status,
                'checked_in_at', v_checked_in_at,
                'check_in_method', 'staff_code'
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'booking', jsonb_build_object(
            'id', v_booking.id,
            'booking_ref', v_booking.booking_ref,
            'venue_id', v_booking.venue_id,
            'resource_id', v_booking.resource_id,
            'customer_name', v_customer_name,
            'customer_phone', v_customer_phone,
            'start_time', v_booking.start_time,
            'end_time', v_booking.end_time,
            'total_charged', v_booking.total_charged,
            'status', v_booking.status,
            'payment_status', v_booking.payment_status,
            'checked_in_at', v_booking.checked_in_at,
            'check_in_method', v_booking.check_in_method
        )
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.verify_online_booking_check_in(UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_online_booking_check_in(UUID, TEXT, BOOLEAN) TO authenticated, service_role;

-- 7. Update confirm_booking_with_payment to store new codes ONLY in booking_check_in_secrets
CREATE OR REPLACE FUNCTION public.confirm_booking_with_payment(
    p_booking_id UUID,
    p_gateway_ref TEXT,
    p_amount_paid NUMERIC
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_slot_id UUID;
    v_venue_id UUID;
    v_resource_id UUID;
    v_customer_id UUID;
    v_start_time TIMESTAMPTZ;
    v_end_time TIMESTAMPTZ;
    v_payment_status public.payment_status;
    v_booking_ref TEXT;
    v_total_charged NUMERIC;
    v_expiry_minutes INT;
    v_commission_rate NUMERIC;
    v_commission_amount NUMERIC;
    v_venue_payout NUMERIC;
    v_conflict_count INT := 0;
BEGIN
    IF COALESCE(auth.jwt()->>'role', '') <> 'service_role'
       AND session_user NOT IN ('postgres', 'supabase_admin')
       AND NOT (SELECT public.is_admin()) THEN
        RAISE EXCEPTION 'Unauthorized: only payment webhooks can confirm bookings';
    END IF;

    SELECT
        b.slot_id,
        b.venue_id,
        b.resource_id,
        b.customer_id,
        b.start_time,
        b.end_time,
        b.payment_status,
        b.booking_ref,
        b.total_charged
    INTO
        v_slot_id,
        v_venue_id,
        v_resource_id,
        v_customer_id,
        v_start_time,
        v_end_time,
        v_payment_status,
        v_booking_ref,
        v_total_charged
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

    IF p_amount_paid IS NULL OR p_amount_paid <= 0 OR ROUND(p_amount_paid, 2) <> ROUND(v_total_charged, 2) THEN
        RAISE EXCEPTION 'Payment amount (%) does not match booking total (%)', p_amount_paid, v_total_charged;
    END IF;

    SELECT commission_rate, COALESCE(hold_expiry_minutes, 5)
    INTO v_commission_rate, v_expiry_minutes
    FROM public.app_config
    WHERE id = 1;

    IF v_commission_rate IS NULL OR v_commission_rate < 0 OR v_commission_rate > 1 THEN
        RAISE EXCEPTION 'Invalid platform commission_rate: %. Expected a decimal fraction between 0 and 1.', v_commission_rate;
    END IF;

    PERFORM 1 FROM public.venues WHERE id = v_venue_id FOR UPDATE;

    IF v_resource_id IS NOT NULL AND v_start_time IS NOT NULL AND v_end_time IS NOT NULL THEN
        WITH RECURSIVE ancestors AS (
            SELECT id, parent_id
            FROM public.resources
            WHERE id = v_resource_id
            UNION
            SELECT r.id, r.parent_id
            FROM public.resources r
            JOIN ancestors a ON a.parent_id = r.id
        ),
        descendants AS (
            SELECT id
            FROM public.resources
            WHERE id = v_resource_id
            UNION
            SELECT r.id
            FROM public.resources r
            JOIN descendants d ON r.parent_id = d.id
        ),
        related_resources AS (
            SELECT id FROM ancestors
            UNION
            SELECT id FROM descendants
        ),
        booking_conflicts AS (
            SELECT b.id
            FROM public.bookings b
            JOIN related_resources rr ON rr.id = b.resource_id
            WHERE b.id <> p_booking_id
              AND b.start_time < v_end_time
              AND b.end_time > v_start_time
              AND COALESCE(b.needs_refund, false) = false
              AND (
                  (
                      b.payment_status = 'paid'::public.payment_status
                      AND b.status IN (
                          'confirmed'::public.booking_status,
                          'checked_in'::public.booking_status,
                          'completed'::public.booking_status
                      )
                  )
                  OR (
                      b.booking_source = 'walk_in'
                      AND b.status IN (
                          'confirmed'::public.booking_status,
                          'checked_in'::public.booking_status
                      )
                  )
              )
        ),
        hold_conflicts AS (
            SELECT h.id
            FROM public.hold_logs h
            JOIN related_resources rr ON rr.id = h.resource_id
            WHERE h.user_id <> v_customer_id
              AND h.created_at > (now() - make_interval(mins => v_expiry_minutes))
              AND h.start_time < v_end_time
              AND h.end_time > v_start_time
        )
        SELECT (SELECT COUNT(*) FROM booking_conflicts) + (SELECT COUNT(*) FROM hold_conflicts)
        INTO v_conflict_count;
    END IF;

    IF v_conflict_count > 0 THEN
        DELETE FROM public.booking_check_in_secrets WHERE booking_id = p_booking_id;
        UPDATE public.bookings
        SET status = 'expired'::public.booking_status,
            payment_status = 'paid'::public.payment_status,
            payment_gateway_ref = p_gateway_ref,
            needs_refund = true,
            refund_reason = 'late_payment_slot_taken',
            check_in_code = NULL,
            commission_amount_snapshot = 0,
            venue_payout_amount = 0,
            updated_at = now()
        WHERE id = p_booking_id;

        RETURN v_booking_ref;
    END IF;

    v_commission_amount := ROUND((v_total_charged * v_commission_rate), 2);
    v_venue_payout := v_total_charged - v_commission_amount;

    UPDATE public.bookings
    SET status = 'confirmed'::public.booking_status,
        payment_status = 'paid'::public.payment_status,
        payment_gateway_ref = p_gateway_ref,
        check_in_code = NULL,
        needs_refund = false,
        refund_reason = NULL,
        commission_amount_snapshot = v_commission_amount,
        venue_payout_amount = v_venue_payout,
        updated_at = now()
    WHERE id = p_booking_id;

    PERFORM public.allocate_booking_check_in_secret(p_booking_id, v_venue_id);

    IF v_slot_id IS NOT NULL THEN
        UPDATE public.slots
        SET status = 'booked'
        WHERE id = v_slot_id;
    END IF;

    RETURN v_booking_ref;
END;
$$;

-- 8. Update player QR self-check-in RPCs to read secret from booking_check_in_secrets
--    and set transaction-local app.khel_allow_checkin = '1'.
CREATE OR REPLACE FUNCTION public.get_my_checkin_candidates_for_qr(p_qr_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_venue RECORD;
    v_candidates JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: sign in to check in';
    END IF;

    SELECT id, name, slug, address, checkin_qr_token
    INTO v_venue
    FROM public.venues
    WHERE checkin_qr_token = btrim(COALESCE(p_qr_token, ''))
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'found_venue', false,
            'venue', NULL,
            'bookings', '[]'::jsonb
        );
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', b.id,
                'booking_ref', b.booking_ref,
                'status', b.status,
                'start_time', b.start_time,
                'end_time', b.end_time,
                'checked_in_at', b.checked_in_at,
                'check_in_code', s.code,
                'total_charged', b.total_charged,
                'resource_name', r.name,
                'window_state', CASE
                    WHEN b.checked_in_at IS NOT NULL OR b.status = 'checked_in' THEN 'already_checked_in'
                    WHEN b.start_time IS NULL THEN 'missing_time'
                    WHEN now() < b.start_time - interval '15 minutes' THEN 'too_early'
                    WHEN now() > b.start_time + interval '15 minutes' THEN 'too_late'
                    ELSE 'eligible'
                END
            )
            ORDER BY b.start_time ASC NULLS LAST
        ),
        '[]'::jsonb
    )
    INTO v_candidates
    FROM public.bookings b
    LEFT JOIN public.booking_check_in_secrets s ON s.booking_id = b.id
    LEFT JOIN public.resources r ON r.id = b.resource_id
    WHERE b.venue_id = v_venue.id
      AND b.customer_id = v_uid
      AND b.status IN ('confirmed', 'checked_in')
      AND (b.payment_status = 'paid'::public.payment_status OR b.booking_source = 'walk_in')
      AND COALESCE(b.needs_refund, false) = false
      AND (
          b.start_time IS NULL
          OR (b.start_time >= now() - interval '12 hours' AND b.start_time <= now() + interval '24 hours')
      );

    RETURN jsonb_build_object(
        'found_venue', true,
        'venue', jsonb_build_object(
            'id', v_venue.id,
            'name', v_venue.name,
            'slug', v_venue.slug,
            'address', v_venue.address
        ),
        'bookings', v_candidates
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_my_checkin_candidates_for_qr(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_checkin_candidates_for_qr(TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.self_check_in_booking(
    p_booking_id UUID,
    p_qr_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_booking RECORD;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: sign in to check in';
    END IF;

    SELECT
        b.id,
        b.booking_ref,
        b.customer_id,
        b.venue_id,
        b.status,
        b.payment_status,
        b.booking_source,
        b.needs_refund,
        b.start_time,
        b.end_time,
        b.checked_in_at,
        b.check_in_method,
        s.code AS check_in_code,
        v.name AS venue_name,
        v.checkin_qr_token
    INTO v_booking
    FROM public.bookings b
    JOIN public.venues v ON v.id = b.venue_id
    LEFT JOIN public.booking_check_in_secrets s ON s.booking_id = b.id
    WHERE b.id = p_booking_id
    FOR UPDATE OF b;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Booking not found';
    END IF;

    IF v_booking.customer_id <> v_uid AND NOT (SELECT public.is_admin()) THEN
        RAISE EXCEPTION 'Forbidden: this ticket belongs to another player';
    END IF;

    IF v_booking.checkin_qr_token <> btrim(COALESCE(p_qr_token, '')) THEN
        RAISE EXCEPTION 'Wrong branch QR code: please scan the QR displayed at %', v_booking.venue_name;
    END IF;

    IF v_booking.booking_source = 'online' AND v_booking.payment_status <> 'paid'::public.payment_status THEN
        RAISE EXCEPTION 'Payment is required before check-in.';
    END IF;

    IF COALESCE(v_booking.needs_refund, false) = true THEN
        RAISE EXCEPTION 'This booking is flagged for refund and cannot be checked in.';
    END IF;

    IF v_booking.status = 'checked_in' OR v_booking.checked_in_at IS NOT NULL THEN
        RETURN jsonb_build_object(
            'id', v_booking.id,
            'booking_ref', v_booking.booking_ref,
            'status', 'checked_in',
            'checked_in_at', v_booking.checked_in_at,
            'check_in_method', COALESCE(v_booking.check_in_method, 'qr_self'),
            'check_in_code', v_booking.check_in_code,
            'venue_name', v_booking.venue_name,
            'start_time', v_booking.start_time,
            'end_time', v_booking.end_time,
            'already_checked_in', true
        );
    END IF;

    IF v_booking.status <> 'confirmed' THEN
        RAISE EXCEPTION 'Cannot check in a booking with status "%"', v_booking.status;
    END IF;

    IF v_booking.start_time IS NULL THEN
        RAISE EXCEPTION 'This booking has no scheduled start time for QR self-check-in. Ask the front desk for manual check-in.';
    END IF;

    IF now() < v_booking.start_time - interval '15 minutes' THEN
        RAISE EXCEPTION 'Too early to check in. Self-check-in opens 15 minutes before your start time.';
    END IF;

    IF now() > v_booking.start_time + interval '15 minutes' THEN
        RAISE EXCEPTION 'Check-in window closed (15 minutes past start time). Ask the front desk for assistance.';
    END IF;

    PERFORM set_config('app.khel_allow_checkin', '1', true);

    UPDATE public.bookings
    SET status = 'checked_in',
        checked_in_at = now(),
        checked_in_by = v_uid,
        check_in_method = 'qr_self'
    WHERE id = v_booking.id;

    RETURN jsonb_build_object(
        'id', v_booking.id,
        'booking_ref', v_booking.booking_ref,
        'status', 'checked_in',
        'checked_in_at', now(),
        'check_in_method', 'qr_self',
        'check_in_code', v_booking.check_in_code,
        'venue_name', v_booking.venue_name,
        'start_time', v_booking.start_time,
        'end_time', v_booking.end_time,
        'already_checked_in', false
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.self_check_in_booking(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.self_check_in_booking(UUID, TEXT) TO authenticated, service_role;
