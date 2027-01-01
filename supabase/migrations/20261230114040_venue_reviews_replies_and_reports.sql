-- Separate owner replies and moderation reports for venue_reviews.
-- Owners cannot mutate customer rating/comment columns or delete customer reviews.

CREATE TABLE IF NOT EXISTS public.venue_review_replies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    review_id UUID NOT NULL UNIQUE REFERENCES public.venue_reviews(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_venue_review_replies_author_id
    ON public.venue_review_replies (author_id);

DROP TRIGGER IF EXISTS trg_venue_review_replies_updated_at ON public.venue_review_replies;
CREATE TRIGGER trg_venue_review_replies_updated_at
    BEFORE UPDATE ON public.venue_review_replies
    FOR EACH ROW
    EXECUTE FUNCTION public.set_venue_review_updated_at();

CREATE TABLE IF NOT EXISTS public.venue_review_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    review_id UUID NOT NULL REFERENCES public.venue_reviews(id) ON DELETE CASCADE,
    reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'dismissed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_venue_review_reports_review_reporter UNIQUE (review_id, reporter_id)
);

CREATE INDEX IF NOT EXISTS idx_venue_review_reports_review_id
    ON public.venue_review_reports (review_id);

CREATE INDEX IF NOT EXISTS idx_venue_review_reports_reporter_id
    ON public.venue_review_reports (reporter_id);

GRANT SELECT ON public.venue_review_replies TO anon, authenticated;
GRANT INSERT, UPDATE ON public.venue_review_replies TO authenticated;

GRANT SELECT, INSERT ON public.venue_review_reports TO authenticated;

ALTER TABLE public.venue_review_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_review_reports ENABLE ROW LEVEL SECURITY;

-- venue_review_replies policies
DROP POLICY IF EXISTS "venue_review_replies_public_select" ON public.venue_review_replies;
CREATE POLICY "venue_review_replies_public_select" ON public.venue_review_replies
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "venue_review_replies_member_insert" ON public.venue_review_replies;
CREATE POLICY "venue_review_replies_member_insert" ON public.venue_review_replies
    FOR INSERT
    TO authenticated
    WITH CHECK (
        (SELECT auth.uid()) = author_id
        AND EXISTS (
            SELECT 1
            FROM public.venue_reviews vr
            WHERE vr.id = venue_review_replies.review_id
              AND (
                  (SELECT public.is_venue_member(vr.venue_id))
                  OR (SELECT public.is_admin())
              )
        )
    );

DROP POLICY IF EXISTS "venue_review_replies_member_update" ON public.venue_review_replies;
CREATE POLICY "venue_review_replies_member_update" ON public.venue_review_replies
    FOR UPDATE
    TO authenticated
    USING (
        (SELECT auth.uid()) = author_id
        AND EXISTS (
            SELECT 1
            FROM public.venue_reviews vr
            WHERE vr.id = venue_review_replies.review_id
              AND (
                  (SELECT public.is_venue_member(vr.venue_id))
                  OR (SELECT public.is_admin())
              )
        )
    )
    WITH CHECK (
        (SELECT auth.uid()) = author_id
        AND EXISTS (
            SELECT 1
            FROM public.venue_reviews vr
            WHERE vr.id = venue_review_replies.review_id
              AND (
                  (SELECT public.is_venue_member(vr.venue_id))
                  OR (SELECT public.is_admin())
              )
        )
    );

-- venue_review_reports policies
DROP POLICY IF EXISTS "venue_review_reports_insert_own" ON public.venue_review_reports;
CREATE POLICY "venue_review_reports_insert_own" ON public.venue_review_reports
    FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = reporter_id);

DROP POLICY IF EXISTS "venue_review_reports_select_own_or_admin" ON public.venue_review_reports;
CREATE POLICY "venue_review_reports_select_own_or_admin" ON public.venue_review_reports
    FOR SELECT
    TO authenticated
    USING (
        (SELECT auth.uid()) = reporter_id
        OR (SELECT public.is_admin())
    );
