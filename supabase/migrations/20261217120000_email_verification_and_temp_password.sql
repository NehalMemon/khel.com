-- One-click email verification for venue_applications & must_change_password on profiles

ALTER TYPE public.application_status ADD VALUE IF NOT EXISTS 'awaiting_email_verification';

ALTER TABLE public.venue_applications
    ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS verification_token_hash TEXT NULL,
    ADD COLUMN IF NOT EXISTS verification_expires_at TIMESTAMPTZ NULL;

DROP INDEX IF EXISTS public.uq_venue_applications_pending_email;
CREATE UNIQUE INDEX uq_venue_applications_pending_email
    ON public.venue_applications (lower(COALESCE(NULLIF(applicant_email, ''), email)))
    WHERE status IN ('awaiting_email_verification'::public.application_status, 'pending'::public.application_status);

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;
