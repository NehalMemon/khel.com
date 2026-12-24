-- Hybrid Platform Admin Invite Flow: public.platform_admin_invites + strict RLS

CREATE TABLE IF NOT EXISTS public.platform_admin_invites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL,
    role_id UUID NOT NULL REFERENCES public.platform_admin_roles(id) ON DELETE RESTRICT,
    invited_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    token TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '7 days'),
    accepted_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_admin_invites_email_status
    ON public.platform_admin_invites (LOWER(email), status);

ALTER TABLE public.platform_admin_invites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "platform_admin_invites_select" ON public.platform_admin_invites;
CREATE POLICY "platform_admin_invites_select"
    ON public.platform_admin_invites
    FOR SELECT
    TO authenticated
    USING (public.has_platform_permission('manage_roles'));

DROP POLICY IF EXISTS "platform_admin_invites_insert" ON public.platform_admin_invites;
CREATE POLICY "platform_admin_invites_insert"
    ON public.platform_admin_invites
    FOR INSERT
    TO authenticated
    WITH CHECK (public.has_platform_permission('manage_roles'));

DROP POLICY IF EXISTS "platform_admin_invites_update" ON public.platform_admin_invites;
CREATE POLICY "platform_admin_invites_update"
    ON public.platform_admin_invites
    FOR UPDATE
    TO authenticated
    USING (public.has_platform_permission('manage_roles'))
    WITH CHECK (public.has_platform_permission('manage_roles'));

DROP POLICY IF EXISTS "platform_admin_invites_delete" ON public.platform_admin_invites;
CREATE POLICY "platform_admin_invites_delete"
    ON public.platform_admin_invites
    FOR DELETE
    TO authenticated
    USING (public.has_platform_permission('manage_roles'));
