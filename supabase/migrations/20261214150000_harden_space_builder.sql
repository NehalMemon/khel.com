-- Hardening fixes for 2-level Space Builder (security & state invariants)

ALTER TABLE public.resources
  DROP CONSTRAINT IF EXISTS chk_resources_bundle_discount_pct_lt_100,
  ADD CONSTRAINT chk_resources_bundle_discount_pct_lt_100
    CHECK (bundle_discount_type <> 'percentage' OR bundle_discount_value < 100);

CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_pending_customer_window
  ON public.bookings (customer_id, resource_id, start_time, end_time)
  WHERE payment_status = 'pending'::public.payment_status
    AND status IN ('confirmed'::public.booking_status, 'pending'::public.booking_status);

CREATE OR REPLACE FUNCTION public.enforce_resource_two_level_hierarchy()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_parent_is_zone BOOLEAN;
    v_parent_venue_id UUID;
BEGIN
    IF NEW.is_zone = true AND NEW.parent_id IS NOT NULL THEN
        RAISE EXCEPTION 'Zones cannot be nested inside another zone';
    END IF;

    IF TG_OP = 'UPDATE' AND OLD.is_zone = true AND NEW.is_zone = false THEN
        IF EXISTS (SELECT 1 FROM public.resources WHERE parent_id = NEW.id) THEN
            RAISE EXCEPTION 'Cannot convert a zone with child units to a standalone unit';
        END IF;
    END IF;

    IF TG_OP = 'UPDATE' AND OLD.is_zone = true AND NEW.venue_id IS DISTINCT FROM OLD.venue_id THEN
        IF EXISTS (SELECT 1 FROM public.resources WHERE parent_id = NEW.id) THEN
            RAISE EXCEPTION 'Cannot move a zone to another venue while it has child units';
        END IF;
    END IF;

    IF NEW.is_zone = false AND NEW.parent_id IS NOT NULL THEN
        SELECT is_zone, venue_id
        INTO v_parent_is_zone, v_parent_venue_id
        FROM public.resources
        WHERE id = NEW.parent_id;

        IF v_parent_venue_id IS NULL OR v_parent_venue_id <> NEW.venue_id THEN
            RAISE EXCEPTION 'Unit parent_id must belong to the same venue';
        END IF;

        IF v_parent_is_zone IS DISTINCT FROM true THEN
            RAISE EXCEPTION 'Unit parent_id must reference a zone (is_zone = true)';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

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
    v_hold_id UUID;
    v_expiry_minutes INT := 5;
    v_venue_id UUID;
    v_venue_status TEXT;
    v_is_active BOOLEAN;
    v_is_zone BOOLEAN;
    v_parent_id UUID;
    v_operational_status TEXT;
    v_container_mode TEXT;
    v_parent_mode TEXT;
    v_parent_operational TEXT;
    v_parent_active BOOLEAN;
    v_conflict_count INT := 0;
    v_caller_id UUID;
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
        SELECT container_booking_mode, operational_status, COALESCE(is_active, true)
        INTO v_parent_mode, v_parent_operational, v_parent_active
        FROM public.resources
        WHERE id = v_parent_id;

        IF v_parent_active = false THEN
            RAISE EXCEPTION 'Parent zone is currently inactive';
        END IF;

        IF v_parent_operational = 'maintenance' THEN
            RAISE EXCEPTION 'Parent zone is currently under maintenance';
        END IF;

        IF v_parent_mode = 'bundle_only' THEN
            RAISE EXCEPTION 'Individual units in a bundle-only zone cannot be booked separately';
        END IF;
    END IF;

    IF v_is_zone = true THEN
        IF v_container_mode = 'bundle_only' AND EXISTS (
            SELECT 1
            FROM public.resources c
            WHERE c.parent_id = p_resource_id
              AND c.operational_status = 'maintenance'
        ) THEN
            RAISE EXCEPTION 'Zone bundle is unavailable while a unit is under maintenance';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.resources c
            WHERE c.parent_id = p_resource_id
              AND COALESCE(c.is_active, true) = true
              AND c.operational_status = 'operational'
        ) THEN
            RAISE EXCEPTION 'Zone has no operational units available';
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
        WHERE b.status = 'confirmed'
          AND b.start_time < p_end_time
          AND b.end_time > p_start_time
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
