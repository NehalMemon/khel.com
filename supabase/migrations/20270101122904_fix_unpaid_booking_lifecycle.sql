-- Fix unpaid online booking lifecycle:
-- 1. Default status is 'pending' (only verified webhook moves online bookings to 'confirmed' + 'paid').
-- 2. Add refund-tracking columns for late payments that arrive after slot expiry / conflict.
-- 3. Update the 4 existing wrong online 'confirmed' + 'pending' rows to 'pending' (no deletes).
-- 4. Skip check_in_code generation for unpaid online inserts; generate code on payment (walk-ins keep immediate codes).
-- 5. Server-side trigger blocks check-in, complete, no-show, and time extension for unpaid online bookings.
-- 6. Require payment_status = 'paid' (or walk_in) for QR self-check-in, auto no-show, and analytics/revenue.
-- 7. confirm_booking_with_payment enforces exact amount match, accepts late/post-failed payments when slot is free,
--    checks paid bookings + walk-ins + other customers' active holds, and flags conflicts for refund without double-booking.
-- 8. hold_resource_time frees failed/expired unpaid holds; process_booking_lifecycle_sweeps expires stale pending holds.

-- 1. Default booking status -> 'pending'
ALTER TABLE public.bookings
    ALTER COLUMN status SET DEFAULT 'pending'::public.booking_status;

-- 2. Refund tracking for late payments after slot expiry/conflict
ALTER TABLE public.bookings
    ADD COLUMN IF NOT EXISTS needs_refund BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS refund_reason TEXT;

-- 3. Fix existing wrong unpaid online rows (status 'confirmed' -> 'pending', no deletes)
UPDATE public.bookings
SET status = 'pending'::public.booking_status,
    updated_at = now()
WHERE booking_source = 'online'
  AND status = 'confirmed'::public.booking_status
  AND payment_status = 'pending'::public.payment_status;

-- 4. Generate check_in_code only for walk-ins or paid bookings (unpaid online stays NULL)
CREATE OR REPLACE FUNCTION public.set_booking_check_in_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $function$
DECLARE
    v_candidate TEXT;
    v_attempt INT := 0;
BEGIN
    IF NEW.booking_source = 'online' AND NEW.payment_status <> 'paid'::public.payment_status THEN
        NEW.check_in_code := NULL;
        RETURN NEW;
    END IF;

    IF NEW.check_in_code IS NOT NULL AND btrim(NEW.check_in_code) <> '' THEN
        NEW.check_in_code := upper(btrim(NEW.check_in_code));
        RETURN NEW;
    END IF;

    LOOP
        v_attempt := v_attempt + 1;
        v_candidate := public.generate_check_in_code();
        EXIT WHEN NOT EXISTS (
            SELECT 1
            FROM public.bookings b
            WHERE b.venue_id = NEW.venue_id
              AND b.check_in_code = v_candidate
        );
        IF v_attempt >= 20 THEN
            RAISE EXCEPTION 'Unable to allocate unique check-in code for venue %', NEW.venue_id;
        END IF;
    END LOOP;

    NEW.check_in_code := v_candidate;
    RETURN NEW;
END;
$function$;

-- 5. Server-side guard blocking staff/owner mutations on unpaid online bookings
CREATE OR REPLACE FUNCTION public.enforce_unpaid_online_booking_guards()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
    IF OLD.booking_source = 'online'
       AND OLD.payment_status <> 'paid'::public.payment_status
       AND NEW.payment_status <> 'paid'::public.payment_status THEN
        IF NEW.status IN (
            'checked_in'::public.booking_status,
            'completed'::public.booking_status,
            'no_show'::public.booking_status
        ) AND NEW.status IS DISTINCT FROM OLD.status THEN
            RAISE EXCEPTION 'Unpaid online bookings cannot be checked in, completed, or marked no-show.';
        END IF;

        IF NEW.end_time IS DISTINCT FROM OLD.end_time THEN
            RAISE EXCEPTION 'Unpaid online bookings cannot be extended.';
        END IF;
    END IF;

    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_enforce_unpaid_online_booking_guards ON public.bookings;
CREATE TRIGGER trg_enforce_unpaid_online_booking_guards
    BEFORE UPDATE ON public.bookings
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_unpaid_online_booking_guards();

-- 6a. QR check-in candidate list: require paid online (or walk_in), exclude refund-flagged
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
                'check_in_code', b.check_in_code,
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

-- 6b. Player self-check-in RPC: refuse unpaid online and refund-flagged bookings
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
        b.check_in_code,
        v.name AS venue_name,
        v.checkin_qr_token
    INTO v_booking
    FROM public.bookings b
    JOIN public.venues v ON v.id = b.venue_id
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

-- 7. confirm_booking_with_payment:
--    - exact amount match (no underpayment OR overpayment)
--    - strict commission_rate 0-1 check (no clamp/default)
--    - accepts payment.succeeded after payment.failed or expiry if slot is free
--    - late-payment conflict check includes paid bookings, walk-ins, and other customers' active holds
--    - conflicts never double-book; marked expired + paid + needs_refund = true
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
    v_check_in_code TEXT;
    v_expiry_minutes INT;
    v_commission_rate NUMERIC;
    v_commission_amount NUMERIC;
    v_venue_payout NUMERIC;
    v_conflict_count INT := 0;
    v_candidate TEXT;
    v_attempt INT := 0;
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
        b.total_charged,
        b.check_in_code
    INTO
        v_slot_id,
        v_venue_id,
        v_resource_id,
        v_customer_id,
        v_start_time,
        v_end_time,
        v_payment_status,
        v_booking_ref,
        v_total_charged,
        v_check_in_code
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

    -- Serialize concurrent confirmations / holds for this venue
    PERFORM 1 FROM public.venues WHERE id = v_venue_id FOR UPDATE;

    -- Late-payment conflict check against paid bookings, walk-ins, and other customers' active holds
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
        -- Slot was taken before late payment settled: never double-book, flag for refund.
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

    IF v_check_in_code IS NULL OR btrim(v_check_in_code) = '' THEN
        LOOP
            v_attempt := v_attempt + 1;
            v_candidate := public.generate_check_in_code();
            EXIT WHEN NOT EXISTS (
                SELECT 1
                FROM public.bookings b
                WHERE b.venue_id = v_venue_id
                  AND b.check_in_code = v_candidate
            );
            IF v_attempt >= 20 THEN
                RAISE EXCEPTION 'Unable to allocate unique check-in code for venue %', v_venue_id;
            END IF;
        END LOOP;
        v_check_in_code := v_candidate;
    END IF;

    v_commission_amount := ROUND((v_total_charged * v_commission_rate), 2);
    v_venue_payout := v_total_charged - v_commission_amount;

    UPDATE public.bookings
    SET status = 'confirmed'::public.booking_status,
        payment_status = 'paid'::public.payment_status,
        payment_gateway_ref = p_gateway_ref,
        check_in_code = v_check_in_code,
        needs_refund = false,
        refund_reason = NULL,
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

-- 8. hold_resource_time: unpaid/failed/expired online bookings no longer block slots past hold expiry
CREATE OR REPLACE FUNCTION public.hold_resource_time(
    p_resource_id UUID,
    p_user_id UUID,
    p_start_time TIMESTAMPTZ,
    p_end_time TIMESTAMPTZ
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_id UUID;
    v_expiry_minutes INT;
    v_venue_id UUID;
    v_venue_status TEXT;
    v_is_active BOOLEAN;
    v_is_zone BOOLEAN;
    v_parent_id UUID;
    v_operational_status TEXT;
    v_container_mode TEXT;
    v_parent_is_active BOOLEAN;
    v_parent_operational_status TEXT;
    v_parent_container_mode TEXT;
    v_conflict_count INT;
    v_hold_id UUID;
BEGIN
    v_caller_id := auth.uid();
    IF COALESCE(auth.jwt()->>'role', '') <> 'service_role'
       AND session_user NOT IN ('postgres', 'supabase_admin') THEN
        IF v_caller_id IS NULL OR (v_caller_id <> p_user_id AND NOT (SELECT public.is_admin())) THEN
            RAISE EXCEPTION 'Unauthorized hold attempt';
        END IF;
    END IF;

    IF p_start_time IS NULL OR p_end_time IS NULL OR p_start_time >= p_end_time THEN
        RAISE EXCEPTION 'Invalid time window: start_time must be before end_time';
    END IF;

    SELECT COALESCE(hold_expiry_minutes, 5)
    INTO v_expiry_minutes
    FROM public.app_config
    WHERE id = 1;

    SELECT
        r.venue_id,
        v.status::TEXT,
        COALESCE(r.is_active, true),
        r.is_zone,
        r.parent_id,
        r.operational_status,
        r.container_booking_mode
    INTO
        v_venue_id,
        v_venue_status,
        v_is_active,
        v_is_zone,
        v_parent_id,
        v_operational_status,
        v_container_mode
    FROM public.resources r
    JOIN public.venues v ON v.id = r.venue_id
    WHERE r.id = p_resource_id;

    IF v_venue_id IS NULL THEN
        RAISE EXCEPTION 'Resource not found';
    END IF;

    IF v_venue_status <> 'published' THEN
        RAISE EXCEPTION 'Venue is not published';
    END IF;

    IF v_is_active = false THEN
        RAISE EXCEPTION 'Resource is currently inactive';
    END IF;

    IF v_operational_status = 'maintenance' THEN
        RAISE EXCEPTION 'Resource is currently under maintenance';
    END IF;

    IF v_parent_id IS NOT NULL THEN
        SELECT COALESCE(is_active, true), operational_status, container_booking_mode
        INTO v_parent_is_active, v_parent_operational_status, v_parent_container_mode
        FROM public.resources
        WHERE id = v_parent_id;

        IF v_parent_is_active = false THEN
            RAISE EXCEPTION 'Parent zone is currently inactive';
        END IF;

        IF v_parent_operational_status = 'maintenance' THEN
            RAISE EXCEPTION 'Parent zone is currently under maintenance';
        END IF;

        IF v_parent_container_mode = 'bundle_only' THEN
            RAISE EXCEPTION 'Individual units in a bundle-only zone cannot be booked separately';
        END IF;
    END IF;

    IF v_is_zone = true AND v_container_mode = 'bundle_only' THEN
        IF EXISTS (
            SELECT 1
            FROM public.resources child
            WHERE child.parent_id = p_resource_id
              AND child.operational_status = 'maintenance'
        ) THEN
            RAISE EXCEPTION 'Full-zone bundle is unavailable while a unit is under maintenance';
        END IF;
    END IF;

    PERFORM 1
    FROM public.venues
    WHERE id = v_venue_id
    FOR UPDATE;

    WITH RECURSIVE ancestors AS (
        SELECT id, parent_id
        FROM public.resources
        WHERE id = p_resource_id
        UNION
        SELECT r.id, r.parent_id
        FROM public.resources r
        JOIN ancestors a ON a.parent_id = r.id
    ),
    descendants AS (
        SELECT id
        FROM public.resources
        WHERE id = p_resource_id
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
    active_bookings AS (
        SELECT b.id
        FROM public.bookings b
        JOIN related_resources rr ON rr.id = b.resource_id
        WHERE b.start_time < p_end_time
          AND b.end_time > p_start_time
          AND COALESCE(b.needs_refund, false) = false
          AND (
              (b.payment_status = 'paid'::public.payment_status AND b.status IN ('confirmed', 'checked_in'))
              OR (b.booking_source = 'walk_in' AND b.status IN ('confirmed', 'checked_in'))
              OR (
                  b.status = 'pending'::public.booking_status
                  AND b.payment_status = 'pending'::public.payment_status
                  AND b.created_at > (now() - make_interval(mins => v_expiry_minutes))
              )
          )
    ),
    active_holds AS (
        SELECT h.id
        FROM public.hold_logs h
        JOIN related_resources rr ON rr.id = h.resource_id
        WHERE h.created_at > (now() - make_interval(mins => v_expiry_minutes))
          AND h.start_time < p_end_time
          AND h.end_time > p_start_time
    )
    SELECT (SELECT COUNT(*) FROM active_bookings) + (SELECT COUNT(*) FROM active_holds)
    INTO v_conflict_count;

    IF v_conflict_count > 0 THEN
        RAISE EXCEPTION 'Resource time slot is not available';
    END IF;

    INSERT INTO public.hold_logs (
        user_id,
        resource_id,
        start_time,
        end_time,
        created_at
    )
    VALUES (
        p_user_id,
        p_resource_id,
        p_start_time,
        p_end_time,
        now()
    )
    RETURNING id INTO v_hold_id;

    RETURN v_hold_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.hold_resource_time(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hold_resource_time(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated, service_role;

-- 9. Lifecycle sweep: exclude unpaid online from auto_no_show; expire stale unpaid pending rows
CREATE OR REPLACE FUNCTION public.process_booking_lifecycle_sweeps(
    p_venue_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_no_show INT := 0;
    v_completed INT := 0;
    v_expired INT := 0;
    v_expiry_minutes INT := 5;
BEGIN
    IF p_venue_id IS NOT NULL
       AND auth.uid() IS NOT NULL
       AND NOT ((SELECT public.is_venue_member(p_venue_id)) OR (SELECT public.is_admin())) THEN
        RAISE EXCEPTION 'Forbidden: not authorized for venue %', p_venue_id;
    END IF;

    SELECT COALESCE(hold_expiry_minutes, 5)
    INTO v_expiry_minutes
    FROM public.app_config
    WHERE id = 1;
    v_expiry_minutes := COALESCE(v_expiry_minutes, 5);

    -- Expire stale unpaid online pending bookings past hold window
    UPDATE public.bookings
    SET status = 'expired'::public.booking_status
    WHERE booking_source = 'online'
      AND status = 'pending'::public.booking_status
      AND payment_status <> 'paid'::public.payment_status
      AND created_at < now() - make_interval(mins => v_expiry_minutes)
      AND (p_venue_id IS NULL OR venue_id = p_venue_id)
      AND (
          auth.uid() IS NULL
          OR (SELECT public.is_admin())
          OR (SELECT public.is_venue_member(venue_id))
      );
    GET DIAGNOSTICS v_expired = ROW_COUNT;

    -- Auto No-Show: paid online confirmed bookings unchecked-in > 15 min after start_time
    UPDATE public.bookings
    SET status = 'no_show'
    WHERE booking_source = 'online'
      AND status = 'confirmed'
      AND payment_status = 'paid'::public.payment_status
      AND COALESCE(needs_refund, false) = false
      AND checked_in_at IS NULL
      AND start_time IS NOT NULL
      AND now() > start_time + interval '15 minutes'
      AND (p_venue_id IS NULL OR venue_id = p_venue_id)
      AND (
          auth.uid() IS NULL
          OR (SELECT public.is_admin())
          OR (SELECT public.is_venue_member(venue_id))
      );
    GET DIAGNOSTICS v_no_show = ROW_COUNT;

    -- Auto Complete: checked-in bookings > 10 min after end_time
    UPDATE public.bookings
    SET status = 'completed'
    WHERE status = 'checked_in'
      AND end_time IS NOT NULL
      AND now() > end_time + interval '10 minutes'
      AND (p_venue_id IS NULL OR venue_id = p_venue_id)
      AND (
          auth.uid() IS NULL
          OR (SELECT public.is_admin())
          OR (SELECT public.is_venue_member(venue_id))
      );
    GET DIAGNOSTICS v_completed = ROW_COUNT;

    RETURN jsonb_build_object(
        'auto_no_show', v_no_show,
        'auto_completed', v_completed,
        'auto_expired', v_expired
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.process_booking_lifecycle_sweeps(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_booking_lifecycle_sweeps(UUID) TO authenticated, service_role;

-- 10. get_venue_analytics: exclude unpaid online and refund-flagged rows from revenue/counts
CREATE OR REPLACE FUNCTION public.get_venue_analytics(
    p_venue_id UUID,
    p_start_ts TIMESTAMPTZ,
    p_end_ts TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_is_privileged BOOLEAN;
    v_fee_rate NUMERIC := 0;
    v_summary JSONB;
    v_daily_trend JSONB;
    v_peak_hours JSONB;
    v_category_breakdown JSONB;
    v_top_resources JSONB;
BEGIN
    IF p_venue_id IS NULL OR p_start_ts IS NULL OR p_end_ts IS NULL OR p_start_ts > p_end_ts THEN
        RAISE EXCEPTION 'Invalid analytics parameters: venue_id and valid [start_ts, end_ts] range are required';
    END IF;

    v_is_privileged :=
        session_user IN ('postgres', 'supabase_admin')
        OR COALESCE(auth.jwt()->>'role', '') = 'service_role'
        OR (SELECT public.is_admin());

    IF NOT v_is_privileged THEN
        IF auth.uid() IS NULL OR NOT (
            (SELECT public.has_venue_permission(p_venue_id, 'finance.view'))
            OR (SELECT public.has_venue_permission(p_venue_id, 'view_analytics'))
        ) THEN
            RAISE EXCEPTION 'Unauthorized: finance.view or view_analytics permission required for this venue';
        END IF;
    END IF;

    SELECT GREATEST(0, LEAST(COALESCE(commission_rate, 0), 1))
    INTO v_fee_rate
    FROM public.app_config
    WHERE id = 1;
    v_fee_rate := COALESCE(v_fee_rate, 0);

    WITH scoped_bookings AS (
        SELECT
            b.id,
            b.resource_id,
            b.status,
            b.payment_status,
            b.needs_refund,
            b.booking_source,
            b.total_charged,
            b.start_time,
            b.end_time,
            COALESCE(b.start_time, b.created_at) AS effective_ts
        FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND COALESCE(b.start_time, b.created_at) >= p_start_ts
          AND COALESCE(b.start_time, b.created_at) <= p_end_ts
    ),
    revenue_bookings AS (
        SELECT *
        FROM scoped_bookings
        WHERE status IN (
            'confirmed'::public.booking_status,
            'checked_in'::public.booking_status,
            'completed'::public.booking_status
        )
          AND (payment_status = 'paid'::public.payment_status OR booking_source = 'walk_in')
          AND COALESCE(needs_refund, false) = false
    ),
    extras_agg AS (
        SELECT COALESCE(SUM(be.line_total), 0)::NUMERIC(12, 2) AS extras_earnings_pkr
        FROM public.booking_extras be
        JOIN revenue_bookings rb ON rb.id = be.booking_id
    ),
    inventory_agg AS (
        SELECT
            COUNT(*) FILTER (WHERE operational_status = 'operational')::INT AS active_units_count,
            COUNT(*) FILTER (WHERE operational_status = 'maintenance')::INT AS maintenance_units_count
        FROM public.resources
        WHERE venue_id = p_venue_id
          AND is_zone = false
          AND COALESCE(is_active, true) = true
    ),
    booking_totals AS (
        SELECT
            COALESCE(SUM(total_charged), 0)::NUMERIC(12, 2) AS total_earnings_pkr,
            COUNT(*)::INT AS total_bookings,
            COUNT(*) FILTER (WHERE status = 'completed'::public.booking_status)::INT AS completed_bookings,
            COUNT(*) FILTER (WHERE COALESCE(booking_source, 'online') = 'online')::INT AS online_bookings_count,
            COALESCE(SUM(total_charged) FILTER (WHERE COALESCE(booking_source, 'online') = 'online'), 0)::NUMERIC(12, 2) AS online_revenue_pkr,
            COUNT(*) FILTER (WHERE booking_source = 'walk_in')::INT AS walk_in_bookings_count,
            COALESCE(SUM(total_charged) FILTER (WHERE booking_source = 'walk_in'), 0)::NUMERIC(12, 2) AS walk_in_revenue_pkr
        FROM revenue_bookings
    ),
    outcome_totals AS (
        SELECT
            COUNT(*) FILTER (
                WHERE status IN ('cancelled_by_customer'::public.booking_status, 'cancelled_by_venue'::public.booking_status)
            )::INT AS cancelled_bookings,
            COUNT(*) FILTER (WHERE status = 'no_show'::public.booking_status)::INT AS no_show_bookings
        FROM scoped_bookings
    ),
    payout_totals AS (
        SELECT
            COALESCE(SUM(net_amount) FILTER (WHERE status = 'paid'), 0)::NUMERIC(12, 2) AS settled_payout_pkr
        FROM public.partner_payouts
        WHERE venue_id = p_venue_id
          AND period_start <= p_end_ts::DATE
          AND period_end >= p_start_ts::DATE
    )
    SELECT jsonb_build_object(
        'total_earnings_pkr', bt.total_earnings_pkr,
        'extras_earnings_pkr', ea.extras_earnings_pkr,
        'total_bookings', bt.total_bookings,
        'completed_bookings', bt.completed_bookings,
        'cancelled_bookings', ot.cancelled_bookings,
        'no_show_bookings', ot.no_show_bookings,
        'online_bookings_count', bt.online_bookings_count,
        'online_revenue_pkr', bt.online_revenue_pkr,
        'walk_in_bookings_count', bt.walk_in_bookings_count,
        'walk_in_revenue_pkr', bt.walk_in_revenue_pkr,
        'platform_fee_rate', v_fee_rate,
        'platform_fee_pkr', ROUND(bt.total_earnings_pkr * v_fee_rate, 2),
        'net_payout_pkr', ROUND(bt.total_earnings_pkr * (1 - v_fee_rate), 2),
        'settled_payout_pkr', pt.settled_payout_pkr,
        'avg_booking_value_pkr',
            CASE
                WHEN bt.total_bookings > 0 THEN ROUND(bt.total_earnings_pkr / bt.total_bookings, 2)
                ELSE 0
            END,
        'active_units_count', ia.active_units_count,
        'maintenance_units_count', ia.maintenance_units_count
    )
    INTO v_summary
    FROM booking_totals bt
    CROSS JOIN extras_agg ea
    CROSS JOIN inventory_agg ia
    CROSS JOIN outcome_totals ot
    CROSS JOIN payout_totals pt;

    WITH days AS (
        SELECT generate_series(p_start_ts::DATE, p_end_ts::DATE, INTERVAL '1 day')::DATE AS day
    ),
    daily_bookings AS (
        SELECT
            COALESCE(b.start_time, b.created_at)::DATE AS day,
            COALESCE(SUM(b.total_charged), 0)::NUMERIC(12, 2) AS earnings_pkr,
            COUNT(*)::INT AS bookings_count
        FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.status IN (
              'confirmed'::public.booking_status,
              'checked_in'::public.booking_status,
              'completed'::public.booking_status
          )
          AND (b.payment_status = 'paid'::public.payment_status OR b.booking_source = 'walk_in')
          AND COALESCE(b.needs_refund, false) = false
          AND COALESCE(b.start_time, b.created_at) >= p_start_ts
          AND COALESCE(b.start_time, b.created_at) <= p_end_ts
        GROUP BY 1
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'date', to_char(d.day, 'YYYY-MM-DD'),
                'earnings_pkr', COALESCE(db.earnings_pkr, 0),
                'bookings_count', COALESCE(db.bookings_count, 0)
            )
            ORDER BY d.day
        ),
        '[]'::JSONB
    )
    INTO v_daily_trend
    FROM days d
    LEFT JOIN daily_bookings db ON db.day = d.day;

    WITH hours AS (
        SELECT generate_series(0, 23) AS hour
    ),
    hourly_bookings AS (
        SELECT
            EXTRACT(HOUR FROM (COALESCE(b.start_time, b.created_at) AT TIME ZONE 'Asia/Karachi'))::INT AS hour,
            COUNT(*)::INT AS bookings_count,
            COALESCE(SUM(b.total_charged), 0)::NUMERIC(12, 2) AS earnings_pkr
        FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.status IN (
              'confirmed'::public.booking_status,
              'checked_in'::public.booking_status,
              'completed'::public.booking_status
          )
          AND (b.payment_status = 'paid'::public.payment_status OR b.booking_source = 'walk_in')
          AND COALESCE(b.needs_refund, false) = false
          AND COALESCE(b.start_time, b.created_at) >= p_start_ts
          AND COALESCE(b.start_time, b.created_at) <= p_end_ts
        GROUP BY 1
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'hour', h.hour,
                'bookings_count', COALESCE(hb.bookings_count, 0),
                'earnings_pkr', COALESCE(hb.earnings_pkr, 0)
            )
            ORDER BY h.hour
        ),
        '[]'::JSONB
    )
    INTO v_peak_hours
    FROM hours h
    LEFT JOIN hourly_bookings hb ON hb.hour = h.hour;

    WITH revenue_rows AS (
        SELECT b.id, b.resource_id, b.total_charged
        FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.status IN (
              'confirmed'::public.booking_status,
              'checked_in'::public.booking_status,
              'completed'::public.booking_status
          )
          AND (b.payment_status = 'paid'::public.payment_status OR b.booking_source = 'walk_in')
          AND COALESCE(b.needs_refund, false) = false
          AND COALESCE(b.start_time, b.created_at) >= p_start_ts
          AND COALESCE(b.start_time, b.created_at) <= p_end_ts
    ),
    extras_by_booking AS (
        SELECT be.booking_id, COALESCE(SUM(be.line_total), 0)::NUMERIC(12, 2) AS extras_total
        FROM public.booking_extras be
        JOIN revenue_rows c ON c.id = be.booking_id
        GROUP BY be.booking_id
    ),
    cat_rows AS (
        SELECT
            COALESCE(NULLIF(btrim(r.category), ''), 'Other') AS category,
            COUNT(*)::INT AS bookings_count,
            COALESCE(SUM(GREATEST(c.total_charged - COALESCE(eb.extras_total, 0), 0)), 0)::NUMERIC(12, 2) AS earnings_pkr
        FROM revenue_rows c
        JOIN public.resources r ON r.id = c.resource_id
        LEFT JOIN extras_by_booking eb ON eb.booking_id = c.id
        GROUP BY 1
    ),
    extras_row AS (
        SELECT
            'Add-On Extras'::TEXT AS category,
            COUNT(DISTINCT be.booking_id)::INT AS bookings_count,
            COALESCE(SUM(be.line_total), 0)::NUMERIC(12, 2) AS earnings_pkr
        FROM public.booking_extras be
        JOIN revenue_rows c ON c.id = be.booking_id
        HAVING COALESCE(SUM(be.line_total), 0) > 0
    ),
    combined AS (
        SELECT * FROM cat_rows
        UNION ALL
        SELECT * FROM extras_row
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'category', category,
                'bookings_count', bookings_count,
                'earnings_pkr', earnings_pkr
            )
            ORDER BY earnings_pkr DESC
        ),
        '[]'::JSONB
    )
    INTO v_category_breakdown
    FROM combined;

    WITH resource_stats AS (
        SELECT
            r.id AS resource_id,
            r.name,
            COALESCE(NULLIF(btrim(r.category), ''), 'Other') AS category,
            r.is_zone,
            COUNT(b.id)::INT AS bookings_count,
            COALESCE(
                ROUND(
                    SUM(
                        CASE
                            WHEN b.start_time IS NOT NULL AND b.end_time IS NOT NULL AND b.end_time > b.start_time
                            THEN EXTRACT(EPOCH FROM (b.end_time - b.start_time)) / 3600.0
                            ELSE 1.0
                        END
                    )::NUMERIC,
                    2
                ),
                0
            ) AS booked_hours,
            COALESCE(SUM(b.total_charged), 0)::NUMERIC(12, 2) AS earnings_pkr
        FROM public.bookings b
        JOIN public.resources r ON r.id = b.resource_id
        WHERE b.venue_id = p_venue_id
          AND b.status IN (
              'confirmed'::public.booking_status,
              'checked_in'::public.booking_status,
              'completed'::public.booking_status
          )
          AND (b.payment_status = 'paid'::public.payment_status OR b.booking_source = 'walk_in')
          AND COALESCE(b.needs_refund, false) = false
          AND COALESCE(b.start_time, b.created_at) >= p_start_ts
          AND COALESCE(b.start_time, b.created_at) <= p_end_ts
        GROUP BY r.id, r.name, r.category, r.is_zone
        ORDER BY earnings_pkr DESC, booked_hours DESC
        LIMIT 10
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'resource_id', resource_id,
                'name', name,
                'category', category,
                'is_zone', is_zone,
                'bookings_count', bookings_count,
                'booked_hours', booked_hours,
                'earnings_pkr', earnings_pkr
            )
        ),
        '[]'::JSONB
    )
    INTO v_top_resources
    FROM resource_stats;

    RETURN jsonb_build_object(
        'summary', v_summary,
        'daily_trend', v_daily_trend,
        'peak_hours', v_peak_hours,
        'category_breakdown', v_category_breakdown,
        'top_resources', v_top_resources
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_venue_analytics(UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_venue_analytics(UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated, service_role;
