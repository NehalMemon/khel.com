-- Companion migration for Partner Portal operational persistence and overnight hours alignment.
-- Leaves the pre-existing 0-byte 20261229135048_partner_operational_persistence.sql untouched
-- so migration ordering remains strictly append-only after 20261230114356_venue_posts_scheduling.sql.

-- 1. Branch metadata on public.venues
ALTER TABLE public.venues
    ADD COLUMN IF NOT EXISTS area_label TEXT NULL,
    ADD COLUMN IF NOT EXISTS out_of_service_policy TEXT NOT NULL DEFAULT 'keep_room_open';

ALTER TABLE public.venues
    DROP CONSTRAINT IF EXISTS chk_venues_area_label_len,
    ADD CONSTRAINT chk_venues_area_label_len
        CHECK (area_label IS NULL OR char_length(btrim(area_label)) BETWEEN 1 AND 80),
    DROP CONSTRAINT IF EXISTS chk_venues_out_of_service_policy,
    ADD CONSTRAINT chk_venues_out_of_service_policy
        CHECK (out_of_service_policy IN ('keep_room_open', 'auto_block_room', 'manual_review'));

-- 2. Stock pooling and booking limits on public.venue_extras
ALTER TABLE public.venue_extras
    ADD COLUMN IF NOT EXISTS total_stock INTEGER NULL,
    ADD COLUMN IF NOT EXISTS max_per_booking INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.venue_extras
    DROP CONSTRAINT IF EXISTS chk_venue_extras_total_stock,
    ADD CONSTRAINT chk_venue_extras_total_stock
        CHECK (total_stock IS NULL OR total_stock >= 0),
    DROP CONSTRAINT IF EXISTS chk_venue_extras_max_per_booking,
    ADD CONSTRAINT chk_venue_extras_max_per_booking
        CHECK (max_per_booking >= 1),
    DROP CONSTRAINT IF EXISTS chk_venue_extras_max_le_stock,
    ADD CONSTRAINT chk_venue_extras_max_le_stock
        CHECK (total_stock IS NULL OR total_stock = 0 OR max_per_booking <= total_stock);

-- 3. Persisted walk-in occupancy sessions (replaces localStorage-only state)
CREATE TABLE IF NOT EXISTS public.walk_in_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
    created_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    player_label TEXT NOT NULL DEFAULT 'Walk-in',
    source TEXT NOT NULL DEFAULT 'walk_in',
    status TEXT NOT NULL DEFAULT 'active',
    duration_minutes INTEGER NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ends_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_walk_in_player_label_len
        CHECK (char_length(btrim(player_label)) BETWEEN 1 AND 120),
    CONSTRAINT chk_walk_in_source
        CHECK (source IN ('walk_in', 'reserved')),
    CONSTRAINT chk_walk_in_status
        CHECK (status IN ('active', 'ended', 'auto_released')),
    CONSTRAINT chk_walk_in_duration
        CHECK (duration_minutes > 0 AND duration_minutes <= 1440),
    CONSTRAINT chk_walk_in_window
        CHECK (ends_at > started_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_walk_in_sessions_active_resource
    ON public.walk_in_sessions (resource_id)
    WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_walk_in_sessions_venue_status_ends
    ON public.walk_in_sessions (venue_id, status, ends_at);

CREATE INDEX IF NOT EXISTS idx_walk_in_sessions_active_ends
    ON public.walk_in_sessions (ends_at)
    WHERE status = 'active';

DROP TRIGGER IF EXISTS set_walk_in_sessions_updated_at ON public.walk_in_sessions;
CREATE TRIGGER set_walk_in_sessions_updated_at
    BEFORE UPDATE ON public.walk_in_sessions
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.walk_in_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "walk_in_sessions_select" ON public.walk_in_sessions;
CREATE POLICY "walk_in_sessions_select"
    ON public.walk_in_sessions
    FOR SELECT
    TO authenticated
    USING (
        (SELECT public.is_venue_member(venue_id))
        OR (SELECT public.is_admin())
    );

DROP POLICY IF EXISTS "walk_in_sessions_insert" ON public.walk_in_sessions;
CREATE POLICY "walk_in_sessions_insert"
    ON public.walk_in_sessions
    FOR INSERT
    TO authenticated
    WITH CHECK (
        (
            (SELECT public.has_venue_permission(venue_id, 'manage_bookings'))
            OR (SELECT public.is_admin())
        )
        AND (SELECT public.resource_belongs_to_venue(resource_id, venue_id))
    );

DROP POLICY IF EXISTS "walk_in_sessions_update" ON public.walk_in_sessions;
CREATE POLICY "walk_in_sessions_update"
    ON public.walk_in_sessions
    FOR UPDATE
    TO authenticated
    USING (
        (SELECT public.has_venue_permission(venue_id, 'manage_bookings'))
        OR (SELECT public.is_admin())
    )
    WITH CHECK (
        (
            (SELECT public.has_venue_permission(venue_id, 'manage_bookings'))
            OR (SELECT public.is_admin())
        )
        AND (SELECT public.resource_belongs_to_venue(resource_id, venue_id))
    );

DROP POLICY IF EXISTS "walk_in_sessions_delete_admin" ON public.walk_in_sessions;
CREATE POLICY "walk_in_sessions_delete_admin"
    ON public.walk_in_sessions
    FOR DELETE
    TO authenticated
    USING ((SELECT public.is_admin()));

CREATE OR REPLACE FUNCTION public.sweep_expired_walk_in_sessions(
    p_venue_id UUID DEFAULT NULL,
    p_grace_minutes INTEGER DEFAULT 10
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_grace INTEGER := GREATEST(0, LEAST(COALESCE(p_grace_minutes, 10), 120));
    v_released INTEGER := 0;
BEGIN
    IF p_venue_id IS NOT NULL
       AND NOT ((SELECT public.is_venue_member(p_venue_id)) OR (SELECT public.is_admin())) THEN
        RAISE EXCEPTION 'Forbidden: not authorized for venue %', p_venue_id;
    END IF;

    UPDATE public.walk_in_sessions
    SET status = 'auto_released',
        ended_at = now()
    WHERE status = 'active'
      AND (p_venue_id IS NULL OR venue_id = p_venue_id)
      AND (
          (SELECT public.is_admin())
          OR (SELECT public.is_venue_member(venue_id))
      )
      AND ends_at + make_interval(mins => v_grace) <= now();

    GET DIAGNOSTICS v_released = ROW_COUNT;
    RETURN v_released;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.sweep_expired_walk_in_sessions(UUID, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sweep_expired_walk_in_sessions(UUID, INTEGER) TO authenticated, service_role;

-- 4. Persisted reusable pricing rule templates per venue
CREATE TABLE IF NOT EXISTS public.venue_pricing_rule_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    rule_type TEXT NOT NULL,
    adjustment_type TEXT NOT NULL,
    rate NUMERIC(10, 2) NOT NULL,
    days TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    start_time TEXT NULL,
    end_time TEXT NULL,
    target_scope TEXT NOT NULL DEFAULT 'unit',
    assigned_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_pricing_template_name_len
        CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
    CONSTRAINT chk_pricing_template_rule_type
        CHECK (rule_type IN ('discount', 'peak', 'bundle')),
    CONSTRAINT chk_pricing_template_adjustment_type
        CHECK (adjustment_type IN ('fixed_discount', 'percent_discount', 'override_rate')),
    CONSTRAINT chk_pricing_template_rate
        CHECK (
            rate >= 0
            AND (adjustment_type <> 'percent_discount' OR rate <= 100)
        ),
    CONSTRAINT chk_pricing_template_target_scope
        CHECK (target_scope IN ('room', 'unit')),
    CONSTRAINT chk_pricing_template_start_time
        CHECK (start_time IS NULL OR start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    CONSTRAINT chk_pricing_template_end_time
        CHECK (end_time IS NULL OR end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);

CREATE INDEX IF NOT EXISTS idx_venue_pricing_rule_templates_venue
    ON public.venue_pricing_rule_templates (venue_id, rule_type);

DROP TRIGGER IF EXISTS set_venue_pricing_rule_templates_updated_at ON public.venue_pricing_rule_templates;
CREATE TRIGGER set_venue_pricing_rule_templates_updated_at
    BEFORE UPDATE ON public.venue_pricing_rule_templates
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.venue_pricing_rule_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pricing_templates_select" ON public.venue_pricing_rule_templates;
CREATE POLICY "pricing_templates_select"
    ON public.venue_pricing_rule_templates
    FOR SELECT
    TO authenticated
    USING (
        (SELECT public.is_venue_member(venue_id))
        OR (SELECT public.is_admin())
    );

DROP POLICY IF EXISTS "pricing_templates_insert" ON public.venue_pricing_rule_templates;
CREATE POLICY "pricing_templates_insert"
    ON public.venue_pricing_rule_templates
    FOR INSERT
    TO authenticated
    WITH CHECK (
        (SELECT public.has_venue_permission(venue_id, 'manage_zones'))
        OR (SELECT public.is_admin())
    );

DROP POLICY IF EXISTS "pricing_templates_update" ON public.venue_pricing_rule_templates;
CREATE POLICY "pricing_templates_update"
    ON public.venue_pricing_rule_templates
    FOR UPDATE
    TO authenticated
    USING (
        (SELECT public.has_venue_permission(venue_id, 'manage_zones'))
        OR (SELECT public.is_admin())
    )
    WITH CHECK (
        (SELECT public.has_venue_permission(venue_id, 'manage_zones'))
        OR (SELECT public.is_admin())
    );

DROP POLICY IF EXISTS "pricing_templates_delete" ON public.venue_pricing_rule_templates;
CREATE POLICY "pricing_templates_delete"
    ON public.venue_pricing_rule_templates
    FOR DELETE
    TO authenticated
    USING (
        (SELECT public.has_venue_permission(venue_id, 'manage_zones'))
        OR (SELECT public.is_admin())
    );

-- 5. Align overnight operating-hours validation with UI presets (e.g., 16:00 -> 02:00 and 24h mode)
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
    v_is_24h BOOLEAN;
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

        v_is_24h := COALESCE((v_entry ->> 'is_24h')::boolean, false);
        v_open := v_entry ->> 'open';
        v_close := v_entry ->> 'close';

        IF v_open IS NULL
           OR v_close IS NULL
           OR v_open !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
           OR v_close !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
            RETURN false;
        END IF;

        -- Allow overnight windows (open > close, e.g., 16:00 -> 02:00) and explicit 24h entries.
        -- Reject zero-length windows unless explicitly flagged as 24-hour.
        IF v_open::time = v_close::time AND NOT v_is_24h THEN
            RETURN false;
        END IF;

        v_open_days := v_open_days + 1;
    END LOOP;

    RETURN v_open_days >= 1;
END;
$$;
