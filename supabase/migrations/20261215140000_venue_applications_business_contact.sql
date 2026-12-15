ALTER TABLE public.venue_applications
  ADD COLUMN IF NOT EXISTS business_whatsapp TEXT NULL;
