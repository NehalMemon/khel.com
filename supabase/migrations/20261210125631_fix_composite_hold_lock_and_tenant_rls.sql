CREATE OR REPLACE FUNCTION public.hold_resource_time(
    p_resource_id UUID,
    p_user_id     UUID,
    p_start_time  TIMESTAMPTZ,
    p_end_time    TIMESTAMPTZ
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

    SELECT venue_id
    INTO v_venue_id
    FROM public.resources
    WHERE id = p_resource_id;

    IF v_venue_id IS NULL THEN
        RAISE EXCEPTION 'Resource not found';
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

REVOKE ALL ON FUNCTION public.hold_resource_time(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hold_resource_time(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_venue_member(p_venue_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.venues v
        WHERE v.id = p_venue_id
          AND (
              v.owner_id = (SELECT auth.uid())
              OR EXISTS (
                  SELECT 1
                  FROM public.venue_team vt
                  WHERE vt.venue_id = v.id
                    AND vt.user_id = (SELECT auth.uid())
              )
          )
    );
$$;

REVOKE ALL ON FUNCTION public.is_venue_member(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_venue_member(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_venue_staff(p_venue_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.venue_team vt
        WHERE vt.venue_id = p_venue_id
          AND vt.user_id = (SELECT auth.uid())
    );
$$;

REVOKE ALL ON FUNCTION public.is_venue_staff(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_venue_staff(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.resource_belongs_to_venue(p_resource_id UUID, p_venue_id UUID)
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
          AND r.venue_id = p_venue_id
    );
$$;

REVOKE ALL ON FUNCTION public.resource_belongs_to_venue(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resource_belongs_to_venue(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.restrict_booking_financial_updates()
RETURNS trigger AS $$
BEGIN
  IF OLD.total_charged IS DISTINCT FROM NEW.total_charged OR
     OLD.payment_status IS DISTINCT FROM NEW.payment_status OR
     OLD.venue_payout_amount IS DISTINCT FROM NEW.venue_payout_amount OR
     OLD.commission_amount_snapshot IS DISTINCT FROM NEW.commission_amount_snapshot OR
     OLD.payment_gateway_ref IS DISTINCT FROM NEW.payment_gateway_ref THEN
     RAISE EXCEPTION 'Not authorized to modify financial records. Contact system admin.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP POLICY IF EXISTS "staff_select_assigned_venues" ON public.venues;
CREATE POLICY "staff_select_assigned_venues"
ON public.venues
FOR SELECT
TO authenticated
USING ((SELECT public.is_venue_staff(id)));

DROP POLICY IF EXISTS "Owners can manage courts" ON public.resources;
DROP POLICY IF EXISTS "owners_manage_own_venue_courts" ON public.resources;
DROP POLICY IF EXISTS "venue_members_manage_own_venue_resources" ON public.resources;
CREATE POLICY "venue_members_manage_own_venue_resources"
ON public.resources
FOR ALL
TO authenticated
USING ((SELECT public.is_venue_member(venue_id)))
WITH CHECK (
    (SELECT public.is_venue_member(venue_id))
    AND (
        parent_id IS NULL
        OR (SELECT public.resource_belongs_to_venue(parent_id, venue_id))
    )
);

DROP POLICY IF EXISTS "venue_members_select_own_venue_bookings" ON public.bookings;
CREATE POLICY "venue_members_select_own_venue_bookings"
ON public.bookings
FOR SELECT
TO authenticated
USING ((SELECT public.is_venue_member(venue_id)));

DROP POLICY IF EXISTS "Owners can update their venue bookings" ON public.bookings;
DROP POLICY IF EXISTS "owners_update_own_venue_bookings" ON public.bookings;
DROP POLICY IF EXISTS "venue_members_update_own_venue_bookings" ON public.bookings;
CREATE POLICY "venue_members_update_own_venue_bookings"
ON public.bookings
FOR UPDATE
TO authenticated
USING ((SELECT public.is_venue_member(venue_id)))
WITH CHECK (
    (SELECT public.is_venue_member(venue_id))
    AND (SELECT public.resource_belongs_to_venue(resource_id, venue_id))
);

DROP POLICY IF EXISTS "venue_members_manage_own_venue_hold_logs" ON public.hold_logs;
DROP POLICY IF EXISTS "venue_members_select_own_venue_hold_logs" ON public.hold_logs;
CREATE POLICY "venue_members_select_own_venue_hold_logs"
ON public.hold_logs
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.resources r
        WHERE r.id = hold_logs.resource_id
          AND (SELECT public.is_venue_member(r.venue_id))
    )
);

DROP POLICY IF EXISTS "venue_members_delete_own_venue_hold_logs" ON public.hold_logs;
CREATE POLICY "venue_members_delete_own_venue_hold_logs"
ON public.hold_logs
FOR DELETE
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.resources r
        WHERE r.id = hold_logs.resource_id
          AND (SELECT public.is_venue_member(r.venue_id))
    )
);
