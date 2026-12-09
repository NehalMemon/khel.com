-- ==============================================================================
-- Migration: add_remaining_verification_fields
-- Description:
--   Add remaining 3-step partner onboarding verification fields to
--   public.venue_applications: cnic, city, and verification_images.
-- ==============================================================================

ALTER TABLE public.venue_applications
    ADD COLUMN IF NOT EXISTS cnic TEXT,
    ADD COLUMN IF NOT EXISTS city TEXT,
    ADD COLUMN IF NOT EXISTS verification_images TEXT[] NOT NULL DEFAULT '{}'::text[];
