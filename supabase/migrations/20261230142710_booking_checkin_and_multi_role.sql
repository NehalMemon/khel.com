-- Additive migration: Booking Check-In tracking + Multi-Role Union RBAC.
-- Leaves 20261230103650_venue_reviews.sql, 20261230112350_live_venue_feed.sql,
-- and 20261230114356_venue_posts_scheduling.sql completely untouched.

-- 1. Support explicit 'checked_in' booking status (additive enum value; never referenced as literal below)
ALTER TYPE public.booking_status ADD VALUE IF NOT EXISTS 'checked_in';

-- 2. Check-in tracking and source columns on public.bookings
ALTER TABLE public.bookings
    ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS checked_in_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS check_in_code TEXT NULL,
    ADD COLUMN IF NOT EXISTS booking_source TEXT NOT NULL DEFAULT 'online';

ALTER TABLE public.bookings
    DROP CONSTRAINT IF EXISTS chk_bookings_source,
    ADD CONSTRAINT chk_bookings_source
        CHECK (booking_source IN ('online', 'walk_in')),
    DROP CONSTRAINT IF EXISTS chk_bookings_check_in_code_fmt,
    ADD CONSTRAINT chk_bookings_check_in_code_fmt
        CHECK (check_in_code IS NULL OR check_in_code ~ '^[A-Z0-9]{6}$');

CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_venue_check_in_code
    ON public.bookings (venue_id, check_in_code)
    WHERE check_in_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_check_in_code
    ON public.bookings (check_in_code)
    WHERE check_in_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_venue_checked_in
    ON public.bookings (venue_id, checked_in_at)
    WHERE checked_in_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.generate_check_in_code()
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
AS $$
DECLARE
    v_alphabet CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    v_bytes BYTEA := gen_random_bytes(6);
    v_code TEXT := '';
    v_i INT;
BEGIN
    FOR v_i IN 0..5 LOOP
        v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, v_i) % length(v_alphabet)) + 1, 1);
    END LOOP;
    RETURN v_code;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_booking_check_in_code()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_candidate TEXT;
    v_attempt INT := 0;
BEGIN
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
$$;

DROP TRIGGER IF EXISTS trg_set_booking_check_in_code ON public.bookings;
CREATE TRIGGER trg_set_booking_check_in_code
    BEFORE INSERT ON public.bookings
    FOR EACH ROW
    EXECUTE FUNCTION public.set_booking_check_in_code();

-- Backfill check_in_code for existing bookings
DO $$
DECLARE
    v_row RECORD;
    v_candidate TEXT;
BEGIN
    FOR v_row IN SELECT id, venue_id FROM public.bookings WHERE check_in_code IS NULL LOOP
        LOOP
            v_candidate := public.generate_check_in_code();
            EXIT WHEN NOT EXISTS (
                SELECT 1
                FROM public.bookings b
                WHERE b.venue_id = v_row.venue_id
                  AND b.check_in_code = v_candidate
            );
        END LOOP;
        UPDATE public.bookings SET check_in_code = v_candidate WHERE id = v_row.id;
    END LOOP;
END;
$$;

-- 3. Multi-Role Foundation (Union Semantics per user per branch)
CREATE TABLE IF NOT EXISTS public.venue_member_roles (
    venue_member_id UUID NOT NULL REFERENCES public.venue_members(id) ON DELETE CASCADE,
    role_id UUID NOT NULL REFERENCES public.venue_roles(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (venue_member_id, role_id)
);

CREATE INDEX IF NOT EXISTS idx_venue_member_roles_role_id
    ON public.venue_member_roles (role_id);

-- Backfill legacy single role_id from venue_members into venue_member_roles
INSERT INTO public.venue_member_roles (venue_member_id, role_id)
SELECT id, role_id
FROM public.venue_members
WHERE role_id IS NOT NULL
ON CONFLICT (venue_member_id, role_id) DO NOTHING;

-- Keep venue_member_roles synced when legacy inserts/updates write venue_members.role_id
CREATE OR REPLACE FUNCTION public.sync_venue_member_primary_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.role_id IS NOT NULL THEN
        INSERT INTO public.venue_member_roles (venue_member_id, role_id)
        VALUES (NEW.id, NEW.role_id)
        ON CONFLICT (venue_member_id, role_id) DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_venue_member_primary_role ON public.venue_members;
CREATE TRIGGER trg_sync_venue_member_primary_role
    AFTER INSERT OR UPDATE OF role_id ON public.venue_members
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_venue_member_primary_role();

ALTER TABLE public.venue_member_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "venue_member_roles_select" ON public.venue_member_roles;
CREATE POLICY "venue_member_roles_select"
    ON public.venue_member_roles
    FOR SELECT
    TO authenticated
    USING (
        (SELECT public.is_admin())
        OR EXISTS (
            SELECT 1
            FROM public.venue_members vm
            WHERE vm.id = venue_member_roles.venue_member_id
              AND (SELECT public.is_venue_member(vm.venue_id))
        )
    );

DROP POLICY IF EXISTS "venue_member_roles_insert" ON public.venue_member_roles;
CREATE POLICY "venue_member_roles_insert"
    ON public.venue_member_roles
    FOR INSERT
    TO authenticated
    WITH CHECK (
        (SELECT public.is_admin())
        OR EXISTS (
            SELECT 1
            FROM public.venue_members vm
            WHERE vm.id = venue_member_roles.venue_member_id
              AND (SELECT public.has_venue_permission(vm.venue_id, 'manage_team'))
        )
    );

DROP POLICY IF EXISTS "venue_member_roles_delete" ON public.venue_member_roles;
CREATE POLICY "venue_member_roles_delete"
    ON public.venue_member_roles
    FOR DELETE
    TO authenticated
    USING (
        (SELECT public.is_admin())
        OR EXISTS (
            SELECT 1
            FROM public.venue_members vm
            WHERE vm.id = venue_member_roles.venue_member_id
              AND (SELECT public.has_venue_permission(vm.venue_id, 'manage_team'))
        )
    );

-- Evaluate UNION of permissions across ALL roles assigned to the user on the venue,
-- bridging granular booking keys ('bookings.view', 'bookings.operate', 'bookings.refund_cancel')
-- with legacy 'manage_bookings' so existing preset roles continue working seamlessly.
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
        JOIN (
            SELECT vmr.venue_member_id, vmr.role_id
            FROM public.venue_member_roles vmr
            UNION
            SELECT vm_legacy.id AS venue_member_id, vm_legacy.role_id
            FROM public.venue_members vm_legacy
            WHERE vm_legacy.role_id IS NOT NULL
        ) assigned ON assigned.venue_member_id = vm.id
        JOIN public.venue_roles vr ON vr.id = assigned.role_id
        WHERE vm.venue_id = p_venue_id
          AND vm.user_id = v_uid
          AND vm.is_active = true
          AND (
              vr.permissions ? p_permission
              OR (
                  p_permission IN ('bookings.view', 'bookings.operate', 'bookings.refund_cancel')
                  AND vr.permissions ? 'manage_bookings'
              )
          )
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
    v_role_names TEXT[] := ARRAY[]::TEXT[];
    v_permissions JSONB := '[]'::jsonb;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL OR p_venue_id IS NULL THEN
        RETURN jsonb_build_object(
            'is_owner', false,
            'role_name', 'Guest',
            'role_names', '[]'::jsonb,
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
            'role_names', '["Owner"]'::jsonb,
            'permissions', '["view_analytics","manage_zones","toggle_maintenance","manage_bookings","bookings.view","bookings.operate","bookings.refund_cancel","apply_manual_discount","manage_team","view_logs","edit_venue_profile"]'::jsonb
        );
    END IF;

    WITH user_roles AS (
        SELECT DISTINCT vr.id, vr.name, vr.permissions
        FROM public.venue_members vm
        JOIN (
            SELECT vmr.venue_member_id, vmr.role_id
            FROM public.venue_member_roles vmr
            UNION
            SELECT vm_legacy.id AS venue_member_id, vm_legacy.role_id
            FROM public.venue_members vm_legacy
            WHERE vm_legacy.role_id IS NOT NULL
        ) assigned ON assigned.venue_member_id = vm.id
        JOIN public.venue_roles vr ON vr.id = assigned.role_id
        WHERE vm.venue_id = p_venue_id
          AND vm.user_id = v_uid
          AND vm.is_active = true
    ),
    raw_perms AS (
        SELECT DISTINCT jsonb_array_elements_text(ur.permissions) AS perm
        FROM user_roles ur
    ),
    expanded_perms AS (
        SELECT perm FROM raw_perms
        UNION
        SELECT unnest(ARRAY['bookings.view', 'bookings.operate', 'bookings.refund_cancel']) AS perm
        FROM raw_perms
        WHERE perm = 'manage_bookings'
    )
    SELECT
        COALESCE((SELECT array_agg(name ORDER BY name) FROM user_roles), ARRAY[]::TEXT[]),
        COALESCE((SELECT jsonb_agg(perm ORDER BY perm) FROM expanded_perms), '[]'::jsonb)
    INTO v_role_names, v_permissions;

    RETURN jsonb_build_object(
        'is_owner', false,
        'role_name', CASE
            WHEN array_length(v_role_names, 1) > 0 THEN array_to_string(v_role_names, ', ')
            ELSE 'Guest'
        END,
        'role_names', to_jsonb(v_role_names),
        'permissions', v_permissions
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.has_venue_permission(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_venue_permission(UUID, TEXT) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.get_my_venue_permissions(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_venue_permissions(UUID) TO authenticated, service_role;

-- 4. RLS on public.bookings for union-role staff read & front-desk operations
DROP POLICY IF EXISTS "bookings_staff_select" ON public.bookings;
CREATE POLICY "bookings_staff_select"
    ON public.bookings
    FOR SELECT
    TO authenticated
    USING (
        (SELECT public.has_venue_permission(venue_id, 'bookings.view'))
        OR (SELECT public.is_venue_member(venue_id))
    );

DROP POLICY IF EXISTS "bookings_staff_update" ON public.bookings;
CREATE POLICY "bookings_staff_update"
    ON public.bookings
    FOR UPDATE
    TO authenticated
    USING (
        (SELECT public.has_venue_permission(venue_id, 'bookings.operate'))
        OR (SELECT public.has_venue_permission(venue_id, 'bookings.refund_cancel'))
        OR (SELECT public.is_admin())
    )
    WITH CHECK (
        (SELECT public.has_venue_permission(venue_id, 'bookings.operate'))
        OR (SELECT public.has_venue_permission(venue_id, 'bookings.refund_cancel'))
        OR (SELECT public.is_admin())
    );
