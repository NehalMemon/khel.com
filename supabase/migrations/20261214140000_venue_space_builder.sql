-- 2-Level Venue Zone & Inventory Builder, Dynamic Bundle Pricing, Maintenance Rules, and Resource-Scoped Extras

ALTER TABLE public.resources
  ADD COLUMN IF NOT EXISTS is_zone BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS container_booking_mode TEXT NOT NULL DEFAULT 'hybrid',
  ADD COLUMN IF NOT EXISTS bundle_discount_type TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS bundle_discount_value NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS auto_fallback_on_maintenance BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS operational_status TEXT NOT NULL DEFAULT 'operational',
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.resources
  DROP CONSTRAINT IF EXISTS chk_resources_container_booking_mode,
  ADD CONSTRAINT chk_resources_container_booking_mode
    CHECK (container_booking_mode IN ('hybrid', 'bundle_only')),
  DROP CONSTRAINT IF EXISTS chk_resources_bundle_discount_type,
  ADD CONSTRAINT chk_resources_bundle_discount_type
    CHECK (bundle_discount_type IN ('none', 'percentage', 'fixed')),
  DROP CONSTRAINT IF EXISTS chk_resources_bundle_discount_value,
  ADD CONSTRAINT chk_resources_bundle_discount_value
    CHECK (bundle_discount_value >= 0),
  DROP CONSTRAINT IF EXISTS chk_resources_operational_status,
  ADD CONSTRAINT chk_resources_operational_status
    CHECK (operational_status IN ('operational', 'maintenance'));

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

DROP TRIGGER IF EXISTS trg_enforce_resource_two_level_hierarchy ON public.resources;
CREATE TRIGGER trg_enforce_resource_two_level_hierarchy
BEFORE INSERT OR UPDATE ON public.resources
FOR EACH ROW
EXECUTE FUNCTION public.enforce_resource_two_level_hierarchy();

CREATE OR REPLACE FUNCTION public.calculate_resource_hourly_rate(p_resource_id UUID)
RETURNS NUMERIC
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_is_zone BOOLEAN;
    v_hourly_rate NUMERIC;
    v_discount_type TEXT;
    v_discount_value NUMERIC;
    v_child_count INT;
    v_subtotal NUMERIC;
    v_total NUMERIC;
BEGIN
    SELECT is_zone, hourly_rate, bundle_discount_type, bundle_discount_value
    INTO v_is_zone, v_hourly_rate, v_discount_type, v_discount_value
    FROM public.resources
    WHERE id = p_resource_id;

    IF v_is_zone IS NULL THEN
        RAISE EXCEPTION 'Resource not found';
    END IF;

    IF v_is_zone = false THEN
        RETURN v_hourly_rate;
    END IF;

    SELECT COUNT(*), COALESCE(SUM(hourly_rate), 0)
    INTO v_child_count, v_subtotal
    FROM public.resources
    WHERE parent_id = p_resource_id
      AND COALESCE(is_active, true) = true
      AND operational_status = 'operational';

    IF v_child_count = 0 THEN
        RAISE EXCEPTION 'Zone has no operational child units';
    END IF;

    IF v_discount_type = 'percentage' THEN
        v_total := ROUND(v_subtotal * (1 - COALESCE(v_discount_value, 0) / 100.0), 2);
    ELSIF v_discount_type = 'fixed' THEN
        v_total := ROUND(v_subtotal - COALESCE(v_discount_value, 0), 2);
    ELSE
        v_total := v_subtotal;
    END IF;

    IF v_total <= 0 THEN
        RAISE EXCEPTION 'Calculated bundle hourly rate must be greater than zero';
    END IF;

    RETURN v_total;
END;
$$;

GRANT EXECUTE ON FUNCTION public.calculate_resource_hourly_rate(UUID) TO authenticated, service_role, anon;

CREATE OR REPLACE FUNCTION public.enforce_resource_maintenance_and_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_affected_ids UUID[];
    v_parent_mode TEXT;
    v_parent_auto_fallback BOOLEAN;
BEGIN
    IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.operational_status = 'operational' AND NEW.operational_status = 'maintenance') THEN
        v_affected_ids := ARRAY[OLD.id];
        IF OLD.parent_id IS NOT NULL THEN
            v_affected_ids := array_append(v_affected_ids, OLD.parent_id);
        END IF;
        IF OLD.is_zone = true THEN
            SELECT v_affected_ids || COALESCE(array_agg(id), ARRAY[]::UUID[])
            INTO v_affected_ids
            FROM public.resources
            WHERE parent_id = OLD.id;
        END IF;

        IF EXISTS (
            SELECT 1
            FROM public.bookings b
            WHERE b.resource_id = ANY(v_affected_ids)
              AND b.status IN ('confirmed'::public.booking_status, 'pending'::public.booking_status)
              AND b.start_time IS NOT NULL
              AND b.end_time IS NOT NULL
              AND b.start_time <= (now() + INTERVAL '24 hours')
              AND b.end_time > now()
        ) THEN
            RAISE EXCEPTION 'Cannot mark maintenance or delete resource with bookings within 24 hours';
        END IF;
    END IF;

    IF TG_OP = 'UPDATE'
       AND OLD.operational_status = 'operational'
       AND NEW.operational_status = 'maintenance'
       AND NEW.parent_id IS NOT NULL THEN
        SELECT container_booking_mode, auto_fallback_on_maintenance
        INTO v_parent_mode, v_parent_auto_fallback
        FROM public.resources
        WHERE id = NEW.parent_id;

        IF v_parent_mode = 'bundle_only' AND v_parent_auto_fallback = true THEN
            UPDATE public.resources
            SET container_booking_mode = 'hybrid',
                updated_at = now()
            WHERE id = NEW.parent_id;
        END IF;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_resource_maintenance_and_delete ON public.resources;
CREATE TRIGGER trg_enforce_resource_maintenance_and_delete
BEFORE UPDATE OR DELETE ON public.resources
FOR EACH ROW
EXECUTE FUNCTION public.enforce_resource_maintenance_and_delete();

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
    v_is_zone BOOLEAN;
    v_operational_status TEXT;
    v_container_mode TEXT;
    v_conflict_count INT := 0;
    v_caller_id UUID;
BEGIN
    v_caller_id := auth.uid();
    IF current_user NOT IN ('postgres', 'supabase_admin')
       AND COALESCE(auth.jwt()->>'role', '') <> 'service_role' THEN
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

    SELECT venue_id, is_zone, operational_status, container_booking_mode
    INTO v_venue_id, v_is_zone, v_operational_status, v_container_mode
    FROM public.resources
    WHERE id = p_resource_id;

    IF v_venue_id IS NULL THEN
        RAISE EXCEPTION 'Resource not found';
    END IF;

    IF v_operational_status = 'maintenance' THEN
        RAISE EXCEPTION 'Resource is currently under maintenance';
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

CREATE TABLE IF NOT EXISTS public.venue_extras (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    price NUMERIC(10,2) NOT NULL CHECK (price > 0),
    billing_type TEXT NOT NULL CHECK (billing_type IN ('per_hour', 'flat')),
    scope TEXT NOT NULL DEFAULT 'venue_wide' CHECK (scope IN ('venue_wide', 'selected_resources')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.resource_extras (
    resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
    extra_id UUID NOT NULL REFERENCES public.venue_extras(id) ON DELETE CASCADE,
    PRIMARY KEY (resource_id, extra_id)
);

CREATE TABLE IF NOT EXISTS public.booking_extras (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
    extra_id UUID NOT NULL REFERENCES public.venue_extras(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price_snapshot NUMERIC(10,2) NOT NULL,
    billing_type_snapshot TEXT NOT NULL,
    line_total NUMERIC(10,2) NOT NULL CHECK (line_total > 0)
);

ALTER TABLE public.venue_extras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_extras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_extras ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "venue_extras_public_read" ON public.venue_extras;
CREATE POLICY "venue_extras_public_read" ON public.venue_extras
    FOR SELECT
    USING (
        is_active = true
        AND EXISTS (
            SELECT 1 FROM public.venues v
            WHERE v.id = venue_extras.venue_id AND v.status = 'published'
        )
    );

DROP POLICY IF EXISTS "venue_extras_tenant_manage" ON public.venue_extras;
CREATE POLICY "venue_extras_tenant_manage" ON public.venue_extras
    FOR ALL
    USING ((SELECT public.is_venue_member(venue_id)) OR (SELECT public.is_admin()))
    WITH CHECK ((SELECT public.is_venue_member(venue_id)) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "resource_extras_public_read" ON public.resource_extras;
CREATE POLICY "resource_extras_public_read" ON public.resource_extras
    FOR SELECT
    USING (
        EXISTS (
            SELECT 1
            FROM public.venue_extras ve
            JOIN public.venues v ON v.id = ve.venue_id
            WHERE ve.id = resource_extras.extra_id
              AND ve.is_active = true
              AND v.status = 'published'
        )
    );

CREATE OR REPLACE FUNCTION public.resource_belongs_to_venue(p_resource_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.resources r
        WHERE r.id = p_resource_id
          AND public.is_venue_member(r.venue_id)
    );
$$;

DROP POLICY IF EXISTS "resource_extras_tenant_manage" ON public.resource_extras;
CREATE POLICY "resource_extras_tenant_manage" ON public.resource_extras
    FOR ALL
    USING (
        (SELECT public.resource_belongs_to_venue(resource_id))
        OR (SELECT public.is_admin())
    )
    WITH CHECK (
        (
            (SELECT public.resource_belongs_to_venue(resource_id))
            AND EXISTS (
                SELECT 1
                FROM public.resources r
                JOIN public.venue_extras ve ON ve.id = resource_extras.extra_id
                WHERE r.id = resource_extras.resource_id
                  AND ve.venue_id = r.venue_id
            )
        )
        OR (SELECT public.is_admin())
    );

DROP POLICY IF EXISTS "booking_extras_customer_and_tenant_read" ON public.booking_extras;
CREATE POLICY "booking_extras_customer_and_tenant_read" ON public.booking_extras
    FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.bookings b
            WHERE b.id = booking_extras.booking_id
              AND (
                  b.customer_id = auth.uid()
                  OR (SELECT public.is_venue_member(b.venue_id))
                  OR (SELECT public.is_admin())
              )
        )
    );

DROP POLICY IF EXISTS "booking_extras_service_only_write" ON public.booking_extras;
CREATE POLICY "booking_extras_service_only_write" ON public.booking_extras
    FOR ALL
    USING ((SELECT public.is_admin()))
    WITH CHECK ((SELECT public.is_admin()));
