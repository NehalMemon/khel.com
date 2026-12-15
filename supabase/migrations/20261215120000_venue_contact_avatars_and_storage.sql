-- Venue business contact fields, avatar_url, brand_group_id, publish gating, and Storage RLS

ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS avatar_url TEXT NULL,
  ADD COLUMN IF NOT EXISTS business_email TEXT NULL,
  ADD COLUMN IF NOT EXISTS business_phone TEXT NULL,
  ADD COLUMN IF NOT EXISTS business_whatsapp TEXT NULL,
  ADD COLUMN IF NOT EXISTS brand_group_id UUID NULL;

CREATE OR REPLACE FUNCTION public.enforce_venue_publish_prerequisites()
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

    IF NOT v_is_privileged THEN
        IF NEW.subscription_tier IS DISTINCT FROM OLD.subscription_tier
           OR NEW.avg_rating IS DISTINCT FROM OLD.avg_rating THEN
            RAISE EXCEPTION 'Unauthorized: only platform admins can modify venue tier or rating';
        END IF;
    END IF;

    IF NEW.status = 'published'::public.venue_status THEN
        IF OLD.status IS DISTINCT FROM 'published'::public.venue_status
           AND NOT v_is_privileged
           AND OLD.status NOT IN ('draft'::public.venue_status, 'approved'::public.venue_status) THEN
            RAISE EXCEPTION 'Cannot publish venue from % status', OLD.status;
        END IF;

        IF NOT public.has_valid_operating_hours(NEW.operating_hours) THEN
            RAISE EXCEPTION 'Cannot publish venue without valid operating hours';
        END IF;

        IF COALESCE(NULLIF(btrim(NEW.business_email), ''), '') = ''
           OR COALESCE(NULLIF(btrim(NEW.business_phone), ''), '') = '' THEN
            RAISE EXCEPTION 'Cannot publish venue without business_email and business_phone';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.resources r
            WHERE r.venue_id = NEW.id
              AND COALESCE(r.is_active, true) = true
        ) THEN
            RAISE EXCEPTION 'Cannot publish venue without at least one active resource';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO UPDATE SET public = true;

INSERT INTO storage.buckets (id, name, public)
VALUES ('venue-assets', 'venue-assets', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "avatars_public_read" ON storage.objects;
CREATE POLICY "avatars_public_read" ON storage.objects
    FOR SELECT
    USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "avatars_owner_write" ON storage.objects;
CREATE POLICY "avatars_owner_write" ON storage.objects
    FOR INSERT
    WITH CHECK (
        bucket_id = 'avatars'
        AND auth.uid() IS NOT NULL
        AND (storage.foldername(name))[1] = auth.uid()::TEXT
    );

DROP POLICY IF EXISTS "avatars_owner_update" ON storage.objects;
CREATE POLICY "avatars_owner_update" ON storage.objects
    FOR UPDATE
    USING (
        bucket_id = 'avatars'
        AND auth.uid() IS NOT NULL
        AND (storage.foldername(name))[1] = auth.uid()::TEXT
    )
    WITH CHECK (
        bucket_id = 'avatars'
        AND auth.uid() IS NOT NULL
        AND (storage.foldername(name))[1] = auth.uid()::TEXT
    );

DROP POLICY IF EXISTS "avatars_owner_delete" ON storage.objects;
CREATE POLICY "avatars_owner_delete" ON storage.objects
    FOR DELETE
    USING (
        bucket_id = 'avatars'
        AND auth.uid() IS NOT NULL
        AND (storage.foldername(name))[1] = auth.uid()::TEXT
    );

DROP POLICY IF EXISTS "venue_assets_public_read" ON storage.objects;
CREATE POLICY "venue_assets_public_read" ON storage.objects
    FOR SELECT
    USING (bucket_id = 'venue-assets');

DROP POLICY IF EXISTS "venue_assets_member_write" ON storage.objects;
CREATE POLICY "venue_assets_member_write" ON storage.objects
    FOR INSERT
    WITH CHECK (
        bucket_id = 'venue-assets'
        AND auth.uid() IS NOT NULL
        AND (
            (
                (storage.foldername(name))[1] = 'applications'
                AND (storage.foldername(name))[2] = auth.uid()::TEXT
            )
            OR (
                (storage.foldername(name))[1] = 'venues'
                AND (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
                AND (SELECT public.is_venue_member(((storage.foldername(name))[2])::UUID))
            )
        )
    );

DROP POLICY IF EXISTS "venue_assets_member_update" ON storage.objects;
CREATE POLICY "venue_assets_member_update" ON storage.objects
    FOR UPDATE
    USING (
        bucket_id = 'venue-assets'
        AND auth.uid() IS NOT NULL
        AND (
            (
                (storage.foldername(name))[1] = 'applications'
                AND (storage.foldername(name))[2] = auth.uid()::TEXT
            )
            OR (
                (storage.foldername(name))[1] = 'venues'
                AND (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
                AND (SELECT public.is_venue_member(((storage.foldername(name))[2])::UUID))
            )
        )
    );

DROP POLICY IF EXISTS "venue_assets_member_delete" ON storage.objects;
CREATE POLICY "venue_assets_member_delete" ON storage.objects
    FOR DELETE
    USING (
        bucket_id = 'venue-assets'
        AND auth.uid() IS NOT NULL
        AND (
            (
                (storage.foldername(name))[1] = 'applications'
                AND (storage.foldername(name))[2] = auth.uid()::TEXT
            )
            OR (
                (storage.foldername(name))[1] = 'venues'
                AND (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
                AND (SELECT public.is_venue_member(((storage.foldername(name))[2])::UUID))
            )
        )
    );
