-- Phase B: RAM Users & Staff RBAC, Manual Discount Gating, and Immutable Venue Audit Logs

CREATE TABLE IF NOT EXISTS public.venue_roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id UUID NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    slug TEXT NOT NULL,
    is_system_preset BOOLEAN NOT NULL DEFAULT false,
    permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_venue_roles_preset_slug
    ON public.venue_roles (slug)
    WHERE venue_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_venue_roles_venue_slug
    ON public.venue_roles (venue_id, slug)
    WHERE venue_id IS NOT NULL;

INSERT INTO public.venue_roles (venue_id, name, slug, is_system_preset, permissions)
VALUES
    (
        NULL,
        'Branch Manager',
        'branch-manager',
        true,
        '["view_analytics","manage_zones","toggle_maintenance","manage_bookings","apply_manual_discount","manage_team","view_logs","edit_venue_profile"]'::jsonb
    ),
    (
        NULL,
        'Floor Operator',
        'floor-operator',
        true,
        '["manage_zones","toggle_maintenance","manage_bookings"]'::jsonb
    ),
    (
        NULL,
        'Cashier',
        'cashier',
        true,
        '["manage_bookings","apply_manual_discount"]'::jsonb
    )
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.venue_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role_id UUID NOT NULL REFERENCES public.venue_roles(id) ON DELETE RESTRICT,
    invited_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (venue_id, user_id)
);

CREATE OR REPLACE FUNCTION public.has_venue_permission(
    p_venue_id UUID,
    p_permission TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL OR p_venue_id IS NULL THEN
        RETURN false;
    END IF;

    IF (SELECT public.is_admin()) THEN
        RETURN true;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.venues v
        WHERE v.id = p_venue_id
          AND v.owner_id = v_uid
    ) THEN
        RETURN true;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.venue_members vm
        JOIN public.venue_roles vr ON vr.id = vm.role_id
        WHERE vm.venue_id = p_venue_id
          AND vm.user_id = v_uid
          AND vm.is_active = true
          AND vr.permissions ? p_permission
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_venue_permissions(
    p_venue_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID;
    v_is_owner BOOLEAN := false;
    v_role_name TEXT := 'Guest';
    v_permissions JSONB := '[]'::jsonb;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL OR p_venue_id IS NULL THEN
        RETURN jsonb_build_object(
            'is_owner', false,
            'role_name', 'Guest',
            'permissions', '[]'::jsonb
        );
    END IF;

    SELECT (v.owner_id = v_uid)
    INTO v_is_owner
    FROM public.venues v
    WHERE v.id = p_venue_id;

    IF COALESCE(v_is_owner, false) OR (SELECT public.is_admin()) THEN
        RETURN jsonb_build_object(
            'is_owner', true,
            'role_name', 'Owner',
            'permissions', '["view_analytics","manage_zones","toggle_maintenance","manage_bookings","apply_manual_discount","manage_team","view_logs","edit_venue_profile"]'::jsonb
        );
    END IF;

    SELECT vr.name, vr.permissions
    INTO v_role_name, v_permissions
    FROM public.venue_members vm
    JOIN public.venue_roles vr ON vr.id = vm.role_id
    WHERE vm.venue_id = p_venue_id
      AND vm.user_id = v_uid
      AND vm.is_active = true
    LIMIT 1;

    RETURN jsonb_build_object(
        'is_owner', false,
        'role_name', COALESCE(v_role_name, 'Guest'),
        'permissions', COALESCE(v_permissions, '[]'::jsonb)
    );
END;
$$;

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
          AND v.owner_id = auth.uid()
    )
    OR EXISTS (
        SELECT 1
        FROM public.venue_members vm
        WHERE vm.venue_id = p_venue_id
          AND vm.user_id = auth.uid()
          AND vm.is_active = true
    )
    OR EXISTS (
        SELECT 1
        FROM public.venue_team vt
        WHERE vt.venue_id = p_venue_id
          AND vt.user_id = auth.uid()
    );
$$;

REVOKE EXECUTE ON FUNCTION public.has_venue_permission(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_venue_permission(UUID, TEXT) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.get_my_venue_permissions(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_venue_permissions(UUID) TO authenticated, service_role;

ALTER TABLE public.bookings
    ADD COLUMN IF NOT EXISTS manual_discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (manual_discount_amount >= 0);

CREATE OR REPLACE FUNCTION public.enforce_manual_discount_permission()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_is_privileged BOOLEAN;
BEGIN
    v_is_privileged :=
        session_user IN ('postgres', 'supabase_admin')
        OR COALESCE(auth.jwt()->>'role', '') = 'service_role'
        OR (SELECT public.is_admin());

    IF v_is_privileged THEN
        RETURN NEW;
    END IF;

    IF COALESCE(NEW.manual_discount_amount, 0) > 0 THEN
        IF TG_OP = 'INSERT' OR NEW.manual_discount_amount IS DISTINCT FROM OLD.manual_discount_amount THEN
            IF NOT (SELECT public.has_venue_permission(NEW.venue_id, 'apply_manual_discount')) THEN
                RAISE EXCEPTION 'Unauthorized: apply_manual_discount permission is required';
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_manual_discount_permission ON public.bookings;
CREATE TRIGGER trg_enforce_manual_discount_permission
BEFORE INSERT OR UPDATE ON public.bookings
FOR EACH ROW
EXECUTE FUNCTION public.enforce_manual_discount_permission();

CREATE TABLE IF NOT EXISTS public.venue_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    actor_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id UUID NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_venue_audit_logs_venue_created
    ON public.venue_audit_logs (venue_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.write_venue_audit_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_venue_id UUID;
    v_action TEXT;
    v_entity_type TEXT;
    v_entity_id UUID;
    v_metadata JSONB := '{}'::jsonb;
BEGIN
    IF TG_TABLE_NAME = 'resources' THEN
        v_entity_type := 'resource';
        v_venue_id := COALESCE(NEW.venue_id, OLD.venue_id);
        v_entity_id := COALESCE(NEW.id, OLD.id);
        IF TG_OP = 'UPDATE' AND NEW.operational_status IS DISTINCT FROM OLD.operational_status THEN
            v_action := 'resource.status_changed';
            v_metadata := jsonb_build_object(
                'name', NEW.name,
                'from', OLD.operational_status,
                'to', NEW.operational_status
            );
        ELSIF TG_OP = 'UPDATE' AND NEW.hourly_rate IS DISTINCT FROM OLD.hourly_rate THEN
            v_action := 'resource.rate_updated';
            v_metadata := jsonb_build_object(
                'name', NEW.name,
                'from', OLD.hourly_rate,
                'to', NEW.hourly_rate
            );
        ELSIF TG_OP = 'INSERT' THEN
            v_action := 'resource.created';
            v_metadata := jsonb_build_object('name', NEW.name, 'is_zone', NEW.is_zone);
        ELSIF TG_OP = 'DELETE' THEN
            v_action := 'resource.deleted';
            v_metadata := jsonb_build_object('name', OLD.name);
        ELSE
            RETURN COALESCE(NEW, OLD);
        END IF;
    ELSIF TG_TABLE_NAME = 'venue_members' THEN
        v_entity_type := 'venue_member';
        v_venue_id := COALESCE(NEW.venue_id, OLD.venue_id);
        v_entity_id := COALESCE(NEW.id, OLD.id);
        IF TG_OP = 'INSERT' THEN
            v_action := 'member.added';
            v_metadata := jsonb_build_object('user_id', NEW.user_id, 'role_id', NEW.role_id);
        ELSIF TG_OP = 'UPDATE' THEN
            v_action := 'member.role_updated';
            v_metadata := jsonb_build_object(
                'user_id', NEW.user_id,
                'from_role_id', OLD.role_id,
                'to_role_id', NEW.role_id,
                'is_active', NEW.is_active
            );
        ELSIF TG_OP = 'DELETE' THEN
            v_action := 'member.removed';
            v_metadata := jsonb_build_object('user_id', OLD.user_id);
        END IF;
    ELSIF TG_TABLE_NAME = 'venue_roles' THEN
        v_entity_type := 'venue_role';
        v_venue_id := COALESCE(NEW.venue_id, OLD.venue_id);
        IF v_venue_id IS NULL THEN
            RETURN COALESCE(NEW, OLD);
        END IF;
        v_entity_id := COALESCE(NEW.id, OLD.id);
        IF TG_OP = 'INSERT' THEN
            v_action := 'role.created';
            v_metadata := jsonb_build_object('name', NEW.name, 'permissions', NEW.permissions);
        ELSIF TG_OP = 'UPDATE' THEN
            v_action := 'role.updated';
            v_metadata := jsonb_build_object('name', NEW.name, 'permissions', NEW.permissions);
        ELSIF TG_OP = 'DELETE' THEN
            v_action := 'role.deleted';
            v_metadata := jsonb_build_object('name', OLD.name);
        END IF;
    ELSIF TG_TABLE_NAME = 'bookings' THEN
        v_entity_type := 'booking';
        v_venue_id := COALESCE(NEW.venue_id, OLD.venue_id);
        v_entity_id := COALESCE(NEW.id, OLD.id);
        IF COALESCE(NEW.manual_discount_amount, 0) > 0
           AND (TG_OP = 'INSERT' OR NEW.manual_discount_amount IS DISTINCT FROM OLD.manual_discount_amount) THEN
            v_action := 'booking.discount_applied';
            v_metadata := jsonb_build_object(
                'booking_ref', NEW.booking_ref,
                'discount_amount', NEW.manual_discount_amount,
                'total_charged', NEW.total_charged
            );
        ELSIF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status
              AND NEW.status IN ('cancelled_by_customer'::public.booking_status, 'cancelled_by_venue'::public.booking_status) THEN
            v_action := 'booking.cancelled';
            v_metadata := jsonb_build_object(
                'booking_ref', NEW.booking_ref,
                'from', OLD.status,
                'to', NEW.status
            );
        ELSE
            RETURN COALESCE(NEW, OLD);
        END IF;
    ELSE
        RETURN COALESCE(NEW, OLD);
    END IF;

    INSERT INTO public.venue_audit_logs (
        venue_id,
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata
    )
    VALUES (
        v_venue_id,
        auth.uid(),
        v_action,
        v_entity_type,
        v_entity_id,
        v_metadata
    );

    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_resources ON public.resources;
CREATE TRIGGER trg_audit_resources
AFTER INSERT OR UPDATE OR DELETE ON public.resources
FOR EACH ROW EXECUTE FUNCTION public.write_venue_audit_log();

DROP TRIGGER IF EXISTS trg_audit_venue_members ON public.venue_members;
CREATE TRIGGER trg_audit_venue_members
AFTER INSERT OR UPDATE OR DELETE ON public.venue_members
FOR EACH ROW EXECUTE FUNCTION public.write_venue_audit_log();

DROP TRIGGER IF EXISTS trg_audit_venue_roles ON public.venue_roles;
CREATE TRIGGER trg_audit_venue_roles
AFTER INSERT OR UPDATE OR DELETE ON public.venue_roles
FOR EACH ROW EXECUTE FUNCTION public.write_venue_audit_log();

DROP TRIGGER IF EXISTS trg_audit_bookings ON public.bookings;
CREATE TRIGGER trg_audit_bookings
AFTER INSERT OR UPDATE ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.write_venue_audit_log();

ALTER TABLE public.venue_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "venue_roles_select" ON public.venue_roles;
CREATE POLICY "venue_roles_select" ON public.venue_roles
    FOR SELECT
    USING (
        venue_id IS NULL
        OR (SELECT public.is_venue_member(venue_id))
        OR (SELECT public.is_admin())
    );

DROP POLICY IF EXISTS "venue_roles_manage" ON public.venue_roles;
CREATE POLICY "venue_roles_manage" ON public.venue_roles
    FOR ALL
    USING (
        venue_id IS NOT NULL
        AND ((SELECT public.has_venue_permission(venue_id, 'manage_team')) OR (SELECT public.is_admin()))
    )
    WITH CHECK (
        venue_id IS NOT NULL
        AND ((SELECT public.has_venue_permission(venue_id, 'manage_team')) OR (SELECT public.is_admin()))
    );

DROP POLICY IF EXISTS "venue_members_select" ON public.venue_members;
CREATE POLICY "venue_members_select" ON public.venue_members
    FOR SELECT
    USING (
        user_id = auth.uid()
        OR (SELECT public.has_venue_permission(venue_id, 'manage_team'))
        OR (SELECT public.is_admin())
    );

DROP POLICY IF EXISTS "venue_members_manage" ON public.venue_members;
CREATE POLICY "venue_members_manage" ON public.venue_members
    FOR ALL
    USING ((SELECT public.has_venue_permission(venue_id, 'manage_team')) OR (SELECT public.is_admin()))
    WITH CHECK ((SELECT public.has_venue_permission(venue_id, 'manage_team')) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "venue_audit_logs_select" ON public.venue_audit_logs;
CREATE POLICY "venue_audit_logs_select" ON public.venue_audit_logs
    FOR SELECT
    USING ((SELECT public.has_venue_permission(venue_id, 'view_logs')) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "bookings_staff_insert" ON public.bookings;
CREATE POLICY "bookings_staff_insert" ON public.bookings
    FOR INSERT
    WITH CHECK ((SELECT public.has_venue_permission(venue_id, 'manage_bookings')));
