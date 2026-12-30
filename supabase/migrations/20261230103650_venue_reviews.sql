-- Venue reviews submitted by authenticated players, visible on public venue pages
-- and in the owner Partner Portal Reviews tab.

CREATE TABLE IF NOT EXISTS public.venue_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    author_name TEXT NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 120),
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[] CHECK (cardinality(tags) <= 6),
    comment TEXT NOT NULL CHECK (char_length(btrim(comment)) BETWEEN 5 AND 500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_venue_reviews_venue_author UNIQUE (venue_id, author_id)
);

CREATE INDEX IF NOT EXISTS idx_venue_reviews_venue_updated
    ON public.venue_reviews (venue_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_venue_reviews_venue_rating
    ON public.venue_reviews (venue_id, rating);

CREATE INDEX IF NOT EXISTS idx_venue_reviews_author
    ON public.venue_reviews (author_id);

GRANT SELECT ON public.venue_reviews TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.venue_reviews TO authenticated;

ALTER TABLE public.venue_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "venue_reviews_public_read" ON public.venue_reviews;
DROP POLICY IF EXISTS "venue_reviews_member_and_author_read" ON public.venue_reviews;
DROP POLICY IF EXISTS "venue_reviews_anon_read" ON public.venue_reviews;
DROP POLICY IF EXISTS "venue_reviews_auth_read" ON public.venue_reviews;

CREATE POLICY "venue_reviews_anon_read" ON public.venue_reviews
    FOR SELECT
    TO anon
    USING (
        EXISTS (
            SELECT 1
            FROM public.venues v
            WHERE v.id = venue_reviews.venue_id
              AND v.status = 'published'
        )
    );

CREATE POLICY "venue_reviews_auth_read" ON public.venue_reviews
    FOR SELECT
    TO authenticated
    USING (
        (SELECT auth.uid()) = author_id
        OR (SELECT public.is_venue_member(venue_id))
        OR (SELECT public.is_admin())
        OR EXISTS (
            SELECT 1
            FROM public.venues v
            WHERE v.id = venue_reviews.venue_id
              AND v.status = 'published'
        )
    );

DROP POLICY IF EXISTS "venue_reviews_insert_own" ON public.venue_reviews;
CREATE POLICY "venue_reviews_insert_own" ON public.venue_reviews
    FOR INSERT
    TO authenticated
    WITH CHECK (
        (SELECT auth.uid()) = author_id
        AND EXISTS (
            SELECT 1
            FROM public.venues v
            WHERE v.id = venue_reviews.venue_id
              AND v.status = 'published'
        )
    );

DROP POLICY IF EXISTS "venue_reviews_update_own" ON public.venue_reviews;
CREATE POLICY "venue_reviews_update_own" ON public.venue_reviews
    FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = author_id)
    WITH CHECK (
        (SELECT auth.uid()) = author_id
        AND EXISTS (
            SELECT 1
            FROM public.venues v
            WHERE v.id = venue_reviews.venue_id
              AND v.status = 'published'
        )
    );

DROP POLICY IF EXISTS "venue_reviews_delete_own_or_admin" ON public.venue_reviews;
CREATE POLICY "venue_reviews_delete_own_or_admin" ON public.venue_reviews
    FOR DELETE
    TO authenticated
    USING (
        (SELECT auth.uid()) = author_id
        OR (SELECT public.is_admin())
    );

CREATE OR REPLACE FUNCTION public.set_venue_review_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_venue_reviews_updated_at ON public.venue_reviews;
CREATE TRIGGER trg_venue_reviews_updated_at
    BEFORE UPDATE ON public.venue_reviews
    FOR EACH ROW
    EXECUTE FUNCTION public.set_venue_review_updated_at();

-- Permit the internal venue_reviews trigger to refresh venues.avg_rating while keeping
-- direct client updates to subscription_tier and avg_rating blocked.
CREATE OR REPLACE FUNCTION public.enforce_venue_publish_prerequisites()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_is_privileged BOOLEAN;
    v_is_rating_recalc BOOLEAN;
BEGIN
    v_is_privileged :=
        session_user IN ('postgres', 'supabase_admin')
        OR COALESCE(auth.jwt()->>'role', '') = 'service_role'
        OR (SELECT public.is_admin());

    v_is_rating_recalc :=
        pg_trigger_depth() > 1
        AND current_setting('khel.recalculating_avg_rating', true) = '1';

    IF NOT v_is_privileged THEN
        IF NEW.subscription_tier IS DISTINCT FROM OLD.subscription_tier THEN
            RAISE EXCEPTION 'Unauthorized: only platform admins can modify venue tier or rating';
        END IF;
        IF NOT v_is_rating_recalc AND NEW.avg_rating IS DISTINCT FROM OLD.avg_rating THEN
            RAISE EXCEPTION 'Unauthorized: only platform admins can modify venue tier or rating';
        END IF;
    END IF;

    IF v_is_rating_recalc THEN
        RETURN NEW;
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

CREATE OR REPLACE FUNCTION public.recalculate_venue_avg_rating()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_target_venue_id UUID;
    v_prev_flag TEXT;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_target_venue_id := OLD.venue_id;
    ELSE
        v_target_venue_id := NEW.venue_id;
    END IF;

    v_prev_flag := COALESCE(current_setting('khel.recalculating_avg_rating', true), '');
    PERFORM set_config('khel.recalculating_avg_rating', '1', true);

    BEGIN
        UPDATE public.venues v
        SET avg_rating = COALESCE(
            (
                SELECT ROUND(AVG(r.rating)::numeric, 1)
                FROM public.venue_reviews r
                WHERE r.venue_id = v_target_venue_id
            ),
            0.0
        )
        WHERE v.id = v_target_venue_id;

        IF TG_OP = 'UPDATE' AND OLD.venue_id IS DISTINCT FROM NEW.venue_id THEN
            UPDATE public.venues v
            SET avg_rating = COALESCE(
                (
                    SELECT ROUND(AVG(r.rating)::numeric, 1)
                    FROM public.venue_reviews r
                    WHERE r.venue_id = OLD.venue_id
                ),
                0.0
            )
            WHERE v.id = OLD.venue_id;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        PERFORM set_config('khel.recalculating_avg_rating', v_prev_flag, true);
        RAISE;
    END;

    PERFORM set_config('khel.recalculating_avg_rating', v_prev_flag, true);

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.recalculate_venue_avg_rating() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_venue_reviews_avg_rating ON public.venue_reviews;
CREATE TRIGGER trg_venue_reviews_avg_rating
    AFTER INSERT OR UPDATE OF rating, venue_id OR DELETE ON public.venue_reviews
    FOR EACH ROW
    EXECUTE FUNCTION public.recalculate_venue_avg_rating();
