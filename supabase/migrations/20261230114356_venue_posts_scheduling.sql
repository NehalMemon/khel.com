-- Add draft and scheduled publishing support to public.venue_posts.

ALTER TABLE public.venue_posts
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published',
    ADD COLUMN IF NOT EXISTS scheduled_for TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ NULL;

ALTER TABLE public.venue_posts
    DROP CONSTRAINT IF EXISTS chk_venue_posts_status,
    ADD CONSTRAINT chk_venue_posts_status
        CHECK (status IN ('draft', 'scheduled', 'published'));

UPDATE public.venue_posts
SET published_at = created_at
WHERE status = 'published'
  AND published_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_venue_posts_status_scheduled_for
    ON public.venue_posts (status, scheduled_for);

-- Replace public SELECT policy so signed-out/player feeds only see due published posts,
-- while venue members and admins can still manage drafts and scheduled posts.
DROP POLICY IF EXISTS "venue_posts_public_select" ON public.venue_posts;
DROP POLICY IF EXISTS "venue_posts_anon_select" ON public.venue_posts;
DROP POLICY IF EXISTS "venue_posts_auth_select" ON public.venue_posts;

CREATE POLICY "venue_posts_anon_select" ON public.venue_posts
    FOR SELECT
    TO anon
    USING (
        status = 'published'
        AND (published_at IS NULL OR published_at <= now())
    );

CREATE POLICY "venue_posts_auth_select" ON public.venue_posts
    FOR SELECT
    TO authenticated
    USING (
        (status = 'published' AND (published_at IS NULL OR published_at <= now()))
        OR (SELECT public.is_venue_member(venue_id))
        OR (SELECT public.is_admin())
    );

-- Safe due-post promotion helper so scheduled posts publish automatically without external cron.
CREATE OR REPLACE FUNCTION public.promote_due_scheduled_posts()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_promoted INTEGER := 0;
BEGIN
    UPDATE public.venue_posts
    SET status = 'published',
        published_at = scheduled_for
    WHERE status = 'scheduled'
      AND scheduled_for IS NOT NULL
      AND scheduled_for <= now();

    GET DIAGNOSTICS v_promoted = ROW_COUNT;
    RETURN v_promoted;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.promote_due_scheduled_posts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.promote_due_scheduled_posts() TO anon, authenticated, service_role;
