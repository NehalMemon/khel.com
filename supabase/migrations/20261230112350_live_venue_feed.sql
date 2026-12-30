-- Live Venue Feed: posts, likes, threaded comments, comment reports, and dynamic registrations.

CREATE OR REPLACE FUNCTION public.set_feed_updated_at()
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

CREATE TABLE IF NOT EXISTS public.venue_posts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    content TEXT NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 2000),
    image_url TEXT NULL CHECK (image_url IS NULL OR image_url ~ '^https://'),
    image_public_id TEXT NULL,
    has_registration BOOLEAN NOT NULL DEFAULT false,
    registration_title TEXT NULL CHECK (registration_title IS NULL OR char_length(btrim(registration_title)) <= 160),
    registration_fields JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(registration_fields) = 'array'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_venue_posts_created_at
    ON public.venue_posts (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_venue_posts_venue_created_at
    ON public.venue_posts (venue_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_venue_posts_author_id
    ON public.venue_posts (author_id);

DROP TRIGGER IF EXISTS trg_venue_posts_updated_at ON public.venue_posts;
CREATE TRIGGER trg_venue_posts_updated_at
    BEFORE UPDATE ON public.venue_posts
    FOR EACH ROW
    EXECUTE FUNCTION public.set_feed_updated_at();

CREATE TABLE IF NOT EXISTS public.venue_post_likes (
    post_id UUID NOT NULL REFERENCES public.venue_posts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_venue_post_likes_user_id
    ON public.venue_post_likes (user_id);

CREATE TABLE IF NOT EXISTS public.venue_post_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id UUID NOT NULL REFERENCES public.venue_posts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    parent_comment_id UUID NULL REFERENCES public.venue_post_comments(id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_venue_post_comments_post_created
    ON public.venue_post_comments (post_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_venue_post_comments_parent_id
    ON public.venue_post_comments (parent_comment_id)
    WHERE parent_comment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_venue_post_comments_user_id
    ON public.venue_post_comments (user_id);

DROP TRIGGER IF EXISTS trg_venue_post_comments_updated_at ON public.venue_post_comments;
CREATE TRIGGER trg_venue_post_comments_updated_at
    BEFORE UPDATE ON public.venue_post_comments
    FOR EACH ROW
    EXECUTE FUNCTION public.set_feed_updated_at();

CREATE TABLE IF NOT EXISTS public.venue_post_comment_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    comment_id UUID NOT NULL REFERENCES public.venue_post_comments(id) ON DELETE CASCADE,
    reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'dismissed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_venue_post_comment_reports_comment_reporter UNIQUE (comment_id, reporter_id)
);

CREATE INDEX IF NOT EXISTS idx_venue_post_comment_reports_comment_id
    ON public.venue_post_comment_reports (comment_id);

CREATE INDEX IF NOT EXISTS idx_venue_post_comment_reports_reporter_id
    ON public.venue_post_comment_reports (reporter_id);

CREATE TABLE IF NOT EXISTS public.venue_post_registrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id UUID NOT NULL REFERENCES public.venue_posts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    responses JSONB NOT NULL CHECK (jsonb_typeof(responses) = 'object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_venue_post_registrations_post_user UNIQUE (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_venue_post_registrations_post_created
    ON public.venue_post_registrations (post_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_venue_post_registrations_user_id
    ON public.venue_post_registrations (user_id);

-- Explicit Data API grants
GRANT SELECT ON public.venue_posts TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.venue_posts TO authenticated;

GRANT SELECT ON public.venue_post_likes TO anon, authenticated;
GRANT INSERT, DELETE ON public.venue_post_likes TO authenticated;

GRANT SELECT ON public.venue_post_comments TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.venue_post_comments TO authenticated;

GRANT SELECT, INSERT ON public.venue_post_comment_reports TO authenticated;

GRANT SELECT, INSERT ON public.venue_post_registrations TO authenticated;

-- Enable RLS on all 5 tables
ALTER TABLE public.venue_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_post_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_post_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_post_comment_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_post_registrations ENABLE ROW LEVEL SECURITY;

-- venue_posts policies
DROP POLICY IF EXISTS "venue_posts_public_select" ON public.venue_posts;
CREATE POLICY "venue_posts_public_select" ON public.venue_posts
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "venue_posts_member_insert" ON public.venue_posts;
CREATE POLICY "venue_posts_member_insert" ON public.venue_posts
    FOR INSERT
    TO authenticated
    WITH CHECK (
        (SELECT auth.uid()) = author_id
        AND (
            (SELECT public.is_venue_member(venue_id))
            OR (SELECT public.is_admin())
        )
    );

DROP POLICY IF EXISTS "venue_posts_member_update" ON public.venue_posts;
CREATE POLICY "venue_posts_member_update" ON public.venue_posts
    FOR UPDATE
    TO authenticated
    USING (
        (SELECT public.is_venue_member(venue_id))
        OR (SELECT public.is_admin())
    )
    WITH CHECK (
        (SELECT public.is_venue_member(venue_id))
        OR (SELECT public.is_admin())
    );

DROP POLICY IF EXISTS "venue_posts_member_delete" ON public.venue_posts;
CREATE POLICY "venue_posts_member_delete" ON public.venue_posts
    FOR DELETE
    TO authenticated
    USING (
        (SELECT public.is_venue_member(venue_id))
        OR (SELECT public.is_admin())
    );

-- venue_post_likes policies
DROP POLICY IF EXISTS "venue_post_likes_public_select" ON public.venue_post_likes;
CREATE POLICY "venue_post_likes_public_select" ON public.venue_post_likes
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "venue_post_likes_insert_own" ON public.venue_post_likes;
CREATE POLICY "venue_post_likes_insert_own" ON public.venue_post_likes
    FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "venue_post_likes_delete_own" ON public.venue_post_likes;
CREATE POLICY "venue_post_likes_delete_own" ON public.venue_post_likes
    FOR DELETE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

-- venue_post_comments policies (strictly anti-censorship: author ONLY for UPDATE/DELETE)
DROP POLICY IF EXISTS "venue_post_comments_public_select" ON public.venue_post_comments;
CREATE POLICY "venue_post_comments_public_select" ON public.venue_post_comments
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "venue_post_comments_insert_own" ON public.venue_post_comments;
CREATE POLICY "venue_post_comments_insert_own" ON public.venue_post_comments
    FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "venue_post_comments_update_own" ON public.venue_post_comments;
CREATE POLICY "venue_post_comments_update_own" ON public.venue_post_comments
    FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "venue_post_comments_delete_own" ON public.venue_post_comments;
CREATE POLICY "venue_post_comments_delete_own" ON public.venue_post_comments
    FOR DELETE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

-- venue_post_comment_reports policies
DROP POLICY IF EXISTS "venue_post_comment_reports_insert_own" ON public.venue_post_comment_reports;
CREATE POLICY "venue_post_comment_reports_insert_own" ON public.venue_post_comment_reports
    FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = reporter_id);

DROP POLICY IF EXISTS "venue_post_comment_reports_select_own_or_admin" ON public.venue_post_comment_reports;
CREATE POLICY "venue_post_comment_reports_select_own_or_admin" ON public.venue_post_comment_reports
    FOR SELECT
    TO authenticated
    USING (
        (SELECT auth.uid()) = reporter_id
        OR (SELECT public.is_admin())
    );

-- venue_post_registrations policies
DROP POLICY IF EXISTS "venue_post_registrations_insert_own" ON public.venue_post_registrations;
CREATE POLICY "venue_post_registrations_insert_own" ON public.venue_post_registrations
    FOR INSERT
    TO authenticated
    WITH CHECK (
        (SELECT auth.uid()) = user_id
        AND EXISTS (
            SELECT 1
            FROM public.venue_posts vp
            WHERE vp.id = venue_post_registrations.post_id
              AND vp.has_registration = true
        )
    );

DROP POLICY IF EXISTS "venue_post_registrations_select_own_or_member" ON public.venue_post_registrations;
CREATE POLICY "venue_post_registrations_select_own_or_member" ON public.venue_post_registrations
    FOR SELECT
    TO authenticated
    USING (
        (SELECT auth.uid()) = user_id
        OR EXISTS (
            SELECT 1
            FROM public.venue_posts vp
            WHERE vp.id = venue_post_registrations.post_id
              AND (
                  (SELECT public.is_venue_member(vp.venue_id))
                  OR (SELECT public.is_admin())
              )
        )
    );
