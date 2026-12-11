CREATE OR REPLACE FUNCTION public.has_valid_operating_hours(p_hours JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_key TEXT;
    v_entry JSONB;
    v_open TEXT;
    v_close TEXT;
    v_open_days INT := 0;
BEGIN
    IF p_hours IS NULL OR jsonb_typeof(p_hours) <> 'object' THEN
        RETURN false;
    END IF;

    FOR v_key, v_entry IN SELECT key, value FROM jsonb_each(p_hours)
    LOOP
        IF v_key NOT IN (
            'monday',
            'tuesday',
            'wednesday',
            'thursday',
            'friday',
            'saturday',
            'sunday'
        ) THEN
            RETURN false;
        END IF;

        IF jsonb_typeof(v_entry) = 'null' THEN
            CONTINUE;
        END IF;

        IF jsonb_typeof(v_entry) <> 'object' THEN
            RETURN false;
        END IF;

        v_open := v_entry ->> 'open';
        v_close := v_entry ->> 'close';
        IF v_open IS NULL
           OR v_close IS NULL
           OR v_open !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
           OR v_close !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
           OR v_open::time >= v_close::time THEN
            RETURN false;
        END IF;

        v_open_days := v_open_days + 1;
    END LOOP;

    RETURN v_open_days >= 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_venue_publish_prerequisites()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_is_privileged BOOLEAN;
BEGIN
    v_is_privileged :=
        session_user IN ('postgres', 'supabase_admin')
        OR COALESCE(auth.jwt()->>'role', '') = 'service_role'
        OR (SELECT public.is_admin());

    IF NOT v_is_privileged THEN
        IF NEW.subscription_tier IS DISTINCT FROM OLD.subscription_tier
           OR NEW.avg_rating IS DISTINCT FROM OLD.avg_rating THEN
            RAISE EXCEPTION 'Unauthorized: only platform admins can modify venue tier or rating';
        END IF;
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

DROP TRIGGER IF EXISTS trg_enforce_venue_publish_prerequisites ON public.venues;
CREATE TRIGGER trg_enforce_venue_publish_prerequisites
    BEFORE UPDATE ON public.venues
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_venue_publish_prerequisites();

DROP POLICY IF EXISTS "Owners can insert their own venues" ON public.venues;
DROP POLICY IF EXISTS "owners_insert_own_venues" ON public.venues;
CREATE POLICY "owners_insert_own_venues"
ON public.venues
FOR INSERT
TO authenticated
WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND status = 'draft'::public.venue_status
);

CREATE OR REPLACE FUNCTION public.prevent_removing_last_published_resource()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_venue_status public.venue_status;
BEGIN
    SELECT status INTO v_venue_status
    FROM public.venues
    WHERE id = OLD.venue_id;

    IF v_venue_status = 'published'::public.venue_status
       AND (TG_OP = 'DELETE' OR COALESCE(NEW.is_active, true) = false) THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.resources r
            WHERE r.venue_id = OLD.venue_id
              AND r.id <> OLD.id
              AND COALESCE(r.is_active, true) = true
        ) THEN
            RAISE EXCEPTION 'Cannot deactivate or delete the last active resource of a published venue';
        END IF;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_removing_last_published_resource ON public.resources;
CREATE TRIGGER trg_prevent_removing_last_published_resource
    BEFORE UPDATE OR DELETE ON public.resources
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_removing_last_published_resource();

ALTER TABLE public.resources
    DROP CONSTRAINT IF EXISTS chk_resources_no_self_parent;
ALTER TABLE public.resources
    ADD CONSTRAINT chk_resources_no_self_parent CHECK (parent_id IS NULL OR parent_id <> id);

CREATE OR REPLACE FUNCTION public.prevent_resource_parent_cycle()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.parent_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF EXISTS (
        WITH RECURSIVE ancestors AS (
            SELECT id, parent_id
            FROM public.resources
            WHERE id = NEW.parent_id
            UNION
            SELECT r.id, r.parent_id
            FROM public.resources r
            JOIN ancestors a ON a.parent_id = r.id
        )
        SELECT 1 FROM ancestors WHERE id = NEW.id
    ) THEN
        RAISE EXCEPTION 'Resource hierarchy cycle detected';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_resource_parent_cycle ON public.resources;
CREATE TRIGGER trg_prevent_resource_parent_cycle
    BEFORE INSERT OR UPDATE OF parent_id ON public.resources
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_resource_parent_cycle();
