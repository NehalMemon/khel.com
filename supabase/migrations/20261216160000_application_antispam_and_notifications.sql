-- Anti-spam duplicate/cooldown guards and outbound notification tracking on venue_applications

ALTER TABLE public.venue_applications
    ADD COLUMN IF NOT EXISTS last_notified_status TEXT NULL,
    ADD COLUMN IF NOT EXISTS last_notified_at TIMESTAMPTZ NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_venue_applications_pending_email
    ON public.venue_applications (lower(COALESCE(NULLIF(applicant_email, ''), email)))
    WHERE status = 'pending'::public.application_status;

CREATE OR REPLACE FUNCTION public.enforce_application_cooldown()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_email TEXT;
BEGIN
    v_email := lower(btrim(COALESCE(NULLIF(NEW.applicant_email, ''), NEW.email)));

    IF EXISTS (
        SELECT 1
        FROM public.venue_applications va
        WHERE lower(btrim(COALESCE(NULLIF(va.applicant_email, ''), va.email))) = v_email
          AND va.status = 'rejected'::public.application_status
          AND va.updated_at > (now() - INTERVAL '24 hours')
    ) THEN
        RAISE EXCEPTION 'Please wait 24 hours before resubmitting an application after a rejection';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_application_cooldown ON public.venue_applications;
CREATE TRIGGER trg_enforce_application_cooldown
BEFORE INSERT ON public.venue_applications
FOR EACH ROW
EXECUTE FUNCTION public.enforce_application_cooldown();
