-- Additive migration: Digital Tickets, Static Venue Check-In QR, Automated Self-Check-In,
-- and Auto No-Show / Completion Lifecycle Sweeps.
-- Builds on 20261230142710_booking_checkin_and_multi_role.sql (multi-role union RBAC & venue_member_roles).
-- Leaves 20261230103650_venue_reviews.sql, 20261230112350_live_venue_feed.sql,
-- and 20261230114356_venue_posts_scheduling.sql untouched.

-- 1. Check-in method tracking on public.bookings (idempotent guards for core columns)
ALTER TABLE public.bookings
    ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS checked_in_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS check_in_code TEXT NULL,
    ADD COLUMN IF NOT EXISTS booking_source TEXT NOT NULL DEFAULT 'online',
    ADD COLUMN IF NOT EXISTS check_in_method TEXT NULL;

ALTER TABLE public.bookings
    DROP CONSTRAINT IF EXISTS chk_bookings_check_in_method,
    ADD CONSTRAINT chk_bookings_check_in_method
        CHECK (check_in_method IS NULL OR check_in_method IN ('qr_self', 'staff_code', 'staff_manual'));

-- 2. Static Check-In QR Token per Venue / Branch
ALTER TABLE public.venues
    ADD COLUMN IF NOT EXISTS checkin_qr_token TEXT;

UPDATE public.venues
SET checkin_qr_token = encode(gen_random_bytes(16), 'hex')
WHERE checkin_qr_token IS NULL OR btrim(checkin_qr_token) = '';

ALTER TABLE public.venues
    ALTER COLUMN checkin_qr_token SET DEFAULT encode(gen_random_bytes(16), 'hex'),
    ALTER COLUMN checkin_qr_token SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_venues_checkin_qr_token
    ON public.venues (checkin_qr_token);

CREATE OR REPLACE FUNCTION public.regenerate_venue_checkin_qr(p_venue_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_token TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: sign in required';
    END IF;

    IF NOT (
        (SELECT public.is_admin())
        OR (SELECT public.has_venue_permission(p_venue_id, 'edit_venue_profile'))
        OR (SELECT public.has_venue_permission(p_venue_id, 'manage_team'))
        OR (SELECT public.has_venue_permission(p_venue_id, 'bookings.operate'))
    ) THEN
        RAISE EXCEPTION 'Forbidden: insufficient permissions to regenerate branch check-in QR';
    END IF;

    v_token := encode(gen_random_bytes(16), 'hex');
    UPDATE public.venues
    SET checkin_qr_token = v_token
    WHERE id = p_venue_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Venue not found';
    END IF;

    RETURN v_token;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.regenerate_venue_checkin_qr(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.regenerate_venue_checkin_qr(UUID) TO authenticated, service_role;

-- 3. Player QR scan lookup (returns ONLY the signed-in caller's own candidate bookings at that venue)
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
    v_candidates JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: sign in to check in';
    END IF;

    SELECT id, name, slug, address
    INTO v_venue
    FROM public.venues
    WHERE checkin_qr_token = btrim(COALESCE(p_qr_token, ''));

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

-- 4. Automated Player Self-Check-In RPC ([-15m, +15m] window strictly enforced server-side)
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

    -- Idempotent success if already checked in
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

-- 5. Automated No-Show & Completion Lifecycle Sweep RPC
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
BEGIN
    IF p_venue_id IS NOT NULL
       AND auth.uid() IS NOT NULL
       AND NOT ((SELECT public.is_venue_member(p_venue_id)) OR (SELECT public.is_admin())) THEN
        RAISE EXCEPTION 'Forbidden: not authorized for venue %', p_venue_id;
    END IF;

    -- Auto No-Show: online confirmed bookings unchecked-in > 15 min after start_time
    UPDATE public.bookings
    SET status = 'no_show'
    WHERE booking_source = 'online'
      AND status = 'confirmed'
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
        'auto_completed', v_completed
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.process_booking_lifecycle_sweeps(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_booking_lifecycle_sweeps(UUID) TO authenticated, service_role;

-- Optional pg_cron schedule for production (run once in Supabase SQL editor if pg_cron is enabled):
-- SELECT cron.schedule(
--   'khel-booking-lifecycle-sweeps',
--   '*/2 * * * *',
--   $$SELECT public.process_booking_lifecycle_sweeps(NULL);$$
-- );
