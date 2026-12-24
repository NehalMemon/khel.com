-- Decoupled venue application & ownership: allow NULL owner_id + pending_owner_email + auto-claim

ALTER TABLE public.venues
    ALTER COLUMN owner_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS pending_owner_email TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_venues_pending_owner_email
    ON public.venues (lower(pending_owner_email))
    WHERE owner_id IS NULL AND pending_owner_email IS NOT NULL;

ALTER TABLE public.venue_applications
    ADD COLUMN IF NOT EXISTS applicant_user_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS applicant_email TEXT NULL,
    ADD COLUMN IF NOT EXISTS business_email TEXT NULL,
    ADD COLUMN IF NOT EXISTS business_phone TEXT NULL;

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
    v_claim_email TEXT;
    v_venue_id UUID;
    v_slug TEXT;
    v_lat DOUBLE PRECISION;
    v_lng DOUBLE PRECISION;
    v_address TEXT;
    v_amenities JSONB;
    v_biz_email TEXT;
    v_biz_phone TEXT;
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

    v_claim_email := lower(btrim(COALESCE(NULLIF(v_app.applicant_email, ''), v_app.email)));

    IF v_app.applicant_user_id IS NOT NULL THEN
        SELECT p.id
        INTO v_owner_id
        FROM public.profiles p
        WHERE p.id = v_app.applicant_user_id
        LIMIT 1;
    END IF;

    IF v_owner_id IS NULL AND COALESCE(v_claim_email, '') <> '' THEN
        SELECT p.id
        INTO v_owner_id
        FROM public.profiles p
        WHERE lower(btrim(p.email)) = v_claim_email
        LIMIT 1;
    END IF;

    IF v_owner_id IS NOT NULL THEN
        UPDATE public.profiles
        SET role = 'venue_owner'::public.user_role
        WHERE id = v_owner_id
          AND role = 'customer'::public.user_role;
    END IF;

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

    v_biz_email := COALESCE(NULLIF(btrim(v_app.business_email), ''), v_app.email);
    v_biz_phone := COALESCE(NULLIF(btrim(v_app.business_phone), ''), v_app.phone);

    INSERT INTO public.venues (
        owner_id,
        pending_owner_email,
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
        CASE WHEN v_owner_id IS NULL THEN v_claim_email ELSE NULL END,
        v_app.venue_name,
        v_slug,
        NULLIF(btrim(v_app.description), ''),
        v_address,
        format('POINT(%s %s)', v_lng, v_lat)::extensions.geography,
        v_lat,
        v_lng,
        'draft'::public.venue_status,
        v_amenities,
        v_biz_email,
        v_biz_phone,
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
            'notes', p_notes,
            'pending_owner_claim', (v_owner_id IS NULL),
            'pending_owner_email', CASE WHEN v_owner_id IS NULL THEN v_claim_email ELSE NULL END
        )
    );

    RETURN v_venue_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_pending_venue_ownership()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID;
    v_email TEXT;
    v_claimed_count INTEGER := 0;
BEGIN
    v_uid := auth.uid();
    v_email := lower(btrim(COALESCE(auth.jwt()->>'email', '')));

    IF v_uid IS NULL OR v_email = '' THEN
        RETURN 0;
    END IF;

    UPDATE public.venues
    SET owner_id = v_uid,
        pending_owner_email = NULL,
        updated_at = now()
    WHERE owner_id IS NULL
      AND lower(btrim(pending_owner_email)) = v_email;

    GET DIAGNOSTICS v_claimed_count = ROW_COUNT;

    IF v_claimed_count > 0 THEN
        UPDATE public.profiles
        SET role = 'venue_owner'::public.user_role
        WHERE id = v_uid
          AND role = 'customer'::public.user_role;
    END IF;

    RETURN v_claimed_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_pending_venue_ownership() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_pending_venue_ownership() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.claim_pending_venue_on_profile_create()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_claimed_count INTEGER := 0;
BEGIN
    IF COALESCE(btrim(NEW.email), '') = '' THEN
        RETURN NEW;
    END IF;

    UPDATE public.venues
    SET owner_id = NEW.id,
        pending_owner_email = NULL,
        updated_at = now()
    WHERE owner_id IS NULL
      AND lower(btrim(pending_owner_email)) = lower(btrim(NEW.email));

    GET DIAGNOSTICS v_claimed_count = ROW_COUNT;

    IF v_claimed_count > 0 AND NEW.role = 'customer'::public.user_role THEN
        UPDATE public.profiles
        SET role = 'venue_owner'::public.user_role
        WHERE id = NEW.id;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_claim_pending_venue_on_profile_create ON public.profiles;
CREATE TRIGGER trg_claim_pending_venue_on_profile_create
AFTER INSERT ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.claim_pending_venue_on_profile_create();
