-- Fix fail-open Super Admin fallback in get_my_platform_admin_context() and has_platform_permission()
-- Only profiles.role = 'super_admin' gets implicit Super Admin; profiles.role = 'admin' MUST have an active platform_admins row.

CREATE OR REPLACE FUNCTION public.has_platform_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID;
    v_role TEXT;
    v_canonical TEXT;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RETURN false;
    END IF;

    SELECT role::text INTO v_role FROM public.profiles WHERE id = v_uid;
    IF v_role = 'super_admin' THEN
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

CREATE OR REPLACE FUNCTION public.get_my_platform_admin_context()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID;
    v_profile_role TEXT;
    v_role_name TEXT;
    v_role_slug TEXT;
    v_permissions JSONB;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('is_admin', false, 'role_name', NULL, 'role_slug', NULL, 'permissions', '[]'::jsonb);
    END IF;

    SELECT role::text INTO v_profile_role FROM public.profiles WHERE id = v_uid;

    SELECT par.name, par.slug, par.permissions
    INTO v_role_name, v_role_slug, v_permissions
    FROM public.platform_admins pa
    JOIN public.platform_admin_roles par ON par.id = pa.role_id
    WHERE pa.user_id = v_uid
      AND pa.is_active = true
    LIMIT 1;

    IF v_role_name IS NOT NULL THEN
        RETURN jsonb_build_object(
            'is_admin', true,
            'role_name', v_role_name,
            'role_slug', v_role_slug,
            'permissions', COALESCE(v_permissions, '[]'::jsonb)
        );
    END IF;

    IF v_profile_role = 'super_admin' THEN
        RETURN jsonb_build_object(
            'is_admin', true,
            'role_name', 'Super Admin',
            'role_slug', 'super_admin',
            'permissions', '["manage_applications","manage_venues","manage_bookings","view_analytics","manage_roles","view_audit_logs","manage_notifications"]'::jsonb
        );
    END IF;

    RETURN jsonb_build_object('is_admin', false, 'role_name', NULL, 'role_slug', NULL, 'permissions', '[]'::jsonb);
END;
$$;

GRANT EXECUTE ON FUNCTION public.has_platform_permission(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_platform_admin_context() TO authenticated, service_role;
