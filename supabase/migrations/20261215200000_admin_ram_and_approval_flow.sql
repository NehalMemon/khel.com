-- Platform Admin RAM Roles, Coordinates, Approval/Rejection RPCs, and Platform Audit Logs

ALTER TABLE public.venue_applications
    ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION NULL,
    ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION NULL,
    ADD COLUMN IF NOT EXISTS rejection_reason TEXT NULL;

ALTER TABLE public.venue_applications
    DROP CONSTRAINT IF EXISTS chk_venue_applications_latitude,
    ADD CONSTRAINT chk_venue_applications_latitude CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
    DROP CONSTRAINT IF EXISTS chk_venue_applications_longitude,
    ADD CONSTRAINT chk_venue_applications_longitude CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180));

ALTER TABLE public.venues
    ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION NULL,
    ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION NULL;

ALTER TABLE public.venues
    DROP CONSTRAINT IF EXISTS chk_venues_latitude,
    ADD CONSTRAINT chk_venues_latitude CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
    DROP CONSTRAINT IF EXISTS chk_venues_longitude,
    ADD CONSTRAINT chk_venues_longitude CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180));

CREATE TABLE IF NOT EXISTS public.platform_admin_roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    is_system_preset BOOLEAN NOT NULL DEFAULT true,
    permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.platform_admin_roles (name, slug, is_system_preset, permissions)
VALUES
    (
        'Super Admin',
        'super_admin',
        true,
        '["review_applications","manage_venues","manage_platform_admins","view_platform_logs"]'::jsonb
    ),
    (
        'Verification Reviewer',
        'verification_reviewer',
        true,
        '["review_applications","view_platform_logs"]'::jsonb
    ),
    (
        'Platform Support',
        'platform_support',
        true,
        '["manage_venues","view_platform_logs"]'::jsonb
    )
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.platform_admins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
    role_id UUID NOT NULL REFERENCES public.platform_admin_roles(id) ON DELETE RESTRICT,
    assigned_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.platform_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id UUID NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_audit_logs_created
    ON public.platform_audit_logs (created_at DESC);

CREATE OR REPLACE FUNCTION public.has_platform_permission(p_permission TEXT)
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
    IF v_uid IS NULL THEN
        RETURN false;
    END IF;

    IF (SELECT public.is_admin()) THEN
        RETURN true;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.platform_admins pa
        JOIN public.platform_admin_roles par ON par.id = pa.role_id
        WHERE pa.user_id = v_uid
          AND pa.is_active = true
          AND par.permissions ? p_permission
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
    v_role_name TEXT;
    v_permissions JSONB;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object(
            'is_admin', false,
            'role_name', 'Guest',
            'permissions', '[]'::jsonb
        );
    END IF;

    IF (SELECT public.is_admin()) THEN
        RETURN jsonb_build_object(
            'is_admin', true,
            'role_name', 'Super Admin',
            'permissions', '["review_applications","manage_venues","manage_platform_admins","view_platform_logs"]'::jsonb
        );
    END IF;

    SELECT par.name, par.permissions
    INTO v_role_name, v_permissions
    FROM public.platform_admins pa
    JOIN public.platform_admin_roles par ON par.id = pa.role_id
    WHERE pa.user_id = v_uid
      AND pa.is_active = true
    LIMIT 1;

    IF v_role_name IS NULL THEN
        RETURN jsonb_build_object(
            'is_admin', false,
            'role_name', 'User',
            'permissions', '[]'::jsonb
        );
    END IF;

    RETURN jsonb_build_object(
        'is_admin', true,
        'role_name', v_role_name,
        'permissions', COALESCE(v_permissions, '[]'::jsonb)
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.has_platform_permission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_platform_permission(TEXT) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.get_my_platform_admin_context() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_platform_admin_context() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.approve_venue_application(
    p_application_id UUID,
    p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_app public.venue_applications%ROWTYPE;
    v_owner_id UUID;
    v_venue_id UUID;
    v_slug TEXT;
    v_lat DOUBLE PRECISION;
    v_lng DOUBLE PRECISION;
    v_address TEXT;
    v_amenities JSONB;
BEGIN
    IF NOT (SELECT public.has_platform_permission('review_applications')) THEN
        RAISE EXCEPTION 'Unauthorized: review_applications permission is required';
    END IF;

    SELECT *
    INTO v_app
    FROM public.venue_applications
    WHERE id = p_application_id
    FOR UPDATE;

    IF v_app.id IS NULL THEN
        RAISE EXCEPTION 'Venue application not found';
    END IF;

    IF v_app.status <> 'pending'::public.application_status THEN
        RAISE EXCEPTION 'Application has already been %', v_app.status;
    END IF;

    SELECT p.id
    INTO v_owner_id
    FROM public.profiles p
    WHERE lower(p.email) = lower(v_app.email)
    LIMIT 1;

    IF v_owner_id IS NULL THEN
        RAISE EXCEPTION 'No user profile found for applicant email %', v_app.email;
    END IF;

    UPDATE public.profiles
    SET role = 'venue_owner'::public.user_role
    WHERE id = v_owner_id
      AND role = 'customer'::public.user_role;

    v_slug := regexp_replace(lower(v_app.venue_name), '[^a-z0-9]+', '-', 'g');
    v_slug := trim(both '-' from v_slug);
    IF v_slug = '' THEN
        v_slug := 'venue';
    END IF;
    v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 6);

    v_lat := COALESCE(v_app.latitude, 24.8607);
    v_lng := COALESCE(v_app.longitude, 67.0011);
    v_address := CASE
        WHEN COALESCE(NULLIF(btrim(v_app.city), ''), '') <> ''
        THEN v_app.venue_address || ', ' || v_app.city
        ELSE v_app.venue_address
    END;

    v_amenities := jsonb_build_object(
        'images', to_jsonb(COALESCE(v_app.verification_images, ARRAY[]::TEXT[])),
        'primary_category', COALESCE(v_app.primary_category, '')
    );

    INSERT INTO public.venues (
        owner_id,
        name,
        slug,
        description,
        address,
        coordinates,
        latitude,
        longitude,
        status,
        amenities,
        business_email,
        business_phone,
        business_whatsapp
    )
    VALUES (
        v_owner_id,
        v_app.venue_name,
        v_slug,
        NULLIF(btrim(v_app.description), ''),
        v_address,
        format('POINT(%s %s)', v_lng, v_lat)::extensions.geography,
        v_lat,
        v_lng,
        'draft'::public.venue_status,
        v_amenities,
        v_app.email,
        v_app.phone,
        v_app.business_whatsapp
    )
    RETURNING id INTO v_venue_id;

    UPDATE public.venue_applications
    SET status = 'approved'::public.application_status,
        admin_notes = COALESCE(NULLIF(btrim(p_notes), ''), admin_notes),
        updated_at = now()
    WHERE id = p_application_id;

    INSERT INTO public.platform_audit_logs (
        actor_id,
        action,
        target_type,
        target_id,
        metadata
    )
    VALUES (
        auth.uid(),
        'application.approved',
        'venue_application',
        p_application_id,
        jsonb_build_object(
            'venue_id', v_venue_id,
            'venue_name', v_app.venue_name,
            'notes', p_notes
        )
    );

    RETURN v_venue_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_venue_application(
    p_application_id UUID,
    p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_app public.venue_applications%ROWTYPE;
BEGIN
    IF NOT (SELECT public.has_platform_permission('review_applications')) THEN
        RAISE EXCEPTION 'Unauthorized: review_applications permission is required';
    END IF;

    IF COALESCE(NULLIF(btrim(p_reason), ''), '') = '' THEN
        RAISE EXCEPTION 'Rejection reason is required';
    END IF;

    SELECT *
    INTO v_app
    FROM public.venue_applications
    WHERE id = p_application_id
    FOR UPDATE;

    IF v_app.id IS NULL THEN
        RAISE EXCEPTION 'Venue application not found';
    END IF;

    IF v_app.status <> 'pending'::public.application_status THEN
        RAISE EXCEPTION 'Application has already been %', v_app.status;
    END IF;

    UPDATE public.venue_applications
    SET status = 'rejected'::public.application_status,
        rejection_reason = btrim(p_reason),
        admin_notes = btrim(p_reason),
        updated_at = now()
    WHERE id = p_application_id;

    INSERT INTO public.platform_audit_logs (
        actor_id,
        action,
        target_type,
        target_id,
        metadata
    )
    VALUES (
        auth.uid(),
        'application.rejected',
        'venue_application',
        p_application_id,
        jsonb_build_object(
            'venue_name', v_app.venue_name,
            'reason', btrim(p_reason)
        )
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.approve_venue_application(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_venue_application(UUID, TEXT) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.reject_venue_application(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_venue_application(UUID, TEXT) TO authenticated, service_role;

ALTER TABLE public.platform_admin_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "platform_admin_roles_select" ON public.platform_admin_roles;
CREATE POLICY "platform_admin_roles_select" ON public.platform_admin_roles
    FOR SELECT
    USING (
        (SELECT public.has_platform_permission('manage_platform_admins'))
        OR (SELECT public.has_platform_permission('review_applications'))
        OR (SELECT public.is_admin())
    );

DROP POLICY IF EXISTS "platform_admin_roles_manage" ON public.platform_admin_roles;
CREATE POLICY "platform_admin_roles_manage" ON public.platform_admin_roles
    FOR ALL
    USING ((SELECT public.has_platform_permission('manage_platform_admins')) OR (SELECT public.is_admin()))
    WITH CHECK ((SELECT public.has_platform_permission('manage_platform_admins')) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "platform_admins_select" ON public.platform_admins;
CREATE POLICY "platform_admins_select" ON public.platform_admins
    FOR SELECT
    USING (
        user_id = auth.uid()
        OR (SELECT public.has_platform_permission('manage_platform_admins'))
        OR (SELECT public.is_admin())
    );

DROP POLICY IF EXISTS "platform_admins_manage" ON public.platform_admins;
CREATE POLICY "platform_admins_manage" ON public.platform_admins
    FOR ALL
    USING ((SELECT public.has_platform_permission('manage_platform_admins')) OR (SELECT public.is_admin()))
    WITH CHECK ((SELECT public.has_platform_permission('manage_platform_admins')) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "platform_audit_logs_select" ON public.platform_audit_logs;
CREATE POLICY "platform_audit_logs_select" ON public.platform_audit_logs
    FOR SELECT
    USING ((SELECT public.has_platform_permission('view_platform_logs')) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS "venue_applications_own_read" ON public.venue_applications;
CREATE POLICY "venue_applications_own_read" ON public.venue_applications
    FOR SELECT
    USING (
        (SELECT public.has_platform_permission('review_applications'))
        OR lower(email) = lower(COALESCE(auth.jwt()->>'email', ''))
    );
