-- Canonical 4 Platform Admin RAM Roles, Legacy Preset Migration, and Permission Normalization

-- 1. Upsert the 4 canonical system preset roles
INSERT INTO public.platform_admin_roles (name, slug, is_system_preset, permissions)
VALUES
    (
        'Super Admin',
        'super_admin',
        true,
        '["manage_applications","manage_venues","manage_bookings","view_analytics","manage_roles","view_audit_logs","manage_notifications"]'::jsonb
    ),
    (
        'Partner Onboarding Lead',
        'onboarding_lead',
        true,
        '["manage_applications","view_venues","view_analytics","manage_notifications"]'::jsonb
    ),
    (
        'Venue Operations Manager',
        'operations_manager',
        true,
        '["view_venues","manage_venues","manage_bookings","view_analytics","manage_notifications"]'::jsonb
    ),
    (
        'Platform Analyst',
        'platform_analyst',
        true,
        '["view_analytics","view_audit_logs"]'::jsonb
    )
ON CONFLICT (slug) DO UPDATE
SET
    name = EXCLUDED.name,
    is_system_preset = true,
    permissions = EXCLUDED.permissions;

-- 2. Migrate legacy preset assignments (verification_reviewer -> onboarding_lead, platform_support -> operations_manager)
DO $$
DECLARE
    v_old_id UUID;
    v_new_id UUID;
BEGIN
    SELECT id INTO v_old_id FROM public.platform_admin_roles WHERE slug = 'verification_reviewer';
    SELECT id INTO v_new_id FROM public.platform_admin_roles WHERE slug = 'onboarding_lead';
    IF v_old_id IS NOT NULL AND v_new_id IS NOT NULL THEN
        UPDATE public.platform_admins SET role_id = v_new_id WHERE role_id = v_old_id;
        DELETE FROM public.platform_admin_roles WHERE id = v_old_id;
    END IF;

    SELECT id INTO v_old_id FROM public.platform_admin_roles WHERE slug = 'platform_support';
    SELECT id INTO v_new_id FROM public.platform_admin_roles WHERE slug = 'operations_manager';
    IF v_old_id IS NOT NULL AND v_new_id IS NOT NULL THEN
        UPDATE public.platform_admins SET role_id = v_new_id WHERE role_id = v_old_id;
        DELETE FROM public.platform_admin_roles WHERE id = v_old_id;
    END IF;
END;
$$;

-- 3. Protect system preset roles and in-use roles from deletion
CREATE OR REPLACE FUNCTION public.guard_platform_admin_role_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF OLD.is_system_preset THEN
        RAISE EXCEPTION 'System preset roles cannot be deleted';
    END IF;

    IF EXISTS (SELECT 1 FROM public.platform_admins WHERE role_id = OLD.id) THEN
        RAISE EXCEPTION 'Cannot delete role while admins are assigned to it';
    END IF;

    RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_platform_admin_role_delete ON public.platform_admin_roles;
CREATE TRIGGER trg_guard_platform_admin_role_delete
    BEFORE DELETE ON public.platform_admin_roles
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_platform_admin_role_delete();

-- 4. Update has_platform_permission with canonical keys + legacy RPC key compatibility
CREATE OR REPLACE FUNCTION public.has_platform_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID;
    v_canonical TEXT;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RETURN false;
    END IF;

    IF (SELECT public.is_admin()) THEN
        RETURN true;
    END IF;

    v_canonical := CASE p_permission
        WHEN 'review_applications' THEN 'manage_applications'
        WHEN 'manage_platform_admins' THEN 'manage_roles'
        WHEN 'view_platform_logs' THEN 'view_audit_logs'
        ELSE p_permission
    END;

    RETURN EXISTS (
        SELECT 1
        FROM public.platform_admins pa
        JOIN public.platform_admin_roles par ON par.id = pa.role_id
        WHERE pa.user_id = v_uid
          AND pa.is_active = true
          AND (par.permissions ? v_canonical OR par.permissions ? p_permission)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.has_platform_permission(TEXT) TO anon, authenticated, service_role;
