-- Add banner_url (and ensure avatar_url) on public.venues for post-registration branding

ALTER TABLE public.venues
    ADD COLUMN IF NOT EXISTS avatar_url TEXT NULL,
    ADD COLUMN IF NOT EXISTS banner_url TEXT NULL;
