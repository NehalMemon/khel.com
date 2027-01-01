-- Additive migration: Partner Payouts Ledger, Finance/Export Union RBAC,
-- and extended get_venue_analytics RPC (confirmed + checked_in + completed,
-- online vs walk-in breakdown, no-show counts, platform fee & net payout).
-- Leaves all existing migrations completely untouched.

-- 1. Payout Ledger Table
CREATE TABLE IF NOT EXISTS public.partner_payouts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    gross_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    platform_fee NUMERIC(12, 2) NOT NULL DEFAULT 0,
    net_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'PKR',
    status TEXT NOT NULL DEFAULT 'pending',
    payout_method TEXT NULL,
    reference_code TEXT NULL,
    paid_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_partner_payouts_period CHECK (period_end >= period_start),
    CONSTRAINT chk_partner_payouts_amounts CHECK (
        gross_amount >= 0 AND platform_fee >= 0 AND net_amount >= 0
    ),
    CONSTRAINT chk_partner_payouts_status CHECK (
        status IN ('pending', 'processing', 'paid', 'failed')
    )
);

CREATE INDEX IF NOT EXISTS idx_partner_payouts_venue_period
    ON public.partner_payouts (venue_id, period_start DESC);

CREATE INDEX IF NOT EXISTS idx_partner_payouts_status
    ON public.partner_payouts (status);

ALTER TABLE public.partner_payouts ENABLE ROW LEVEL SECURITY;

-- 2. Extend Multi-Role Union RBAC with finance.view and exports.run
--    (bridges legacy 'view_analytics' -> 'finance.view' + 'exports.run',
--     preserving all existing 'bookings.*' -> 'manage_bookings' mappings).
CREATE OR REPLACE FUNCTION public.has_venue_permission(
    p_venue_id UUID,
    p_permission TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL OR p_venue_id IS NULL THEN
        RETURN false;
    END IF;

    IF (SELECT public.is_admin()) THEN
        RETURN true;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.venues v
        WHERE v.id = p_venue_id
          AND v.owner_id = v_uid
    ) THEN
        RETURN true;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.venue_members vm
        JOIN (
            SELECT vmr.venue_member_id, vmr.role_id
            FROM public.venue_member_roles vmr
            UNION
            SELECT vm_legacy.id AS venue_member_id, vm_legacy.role_id
            FROM public.venue_members vm_legacy
            WHERE vm_legacy.role_id IS NOT NULL
        ) assigned ON assigned.venue_member_id = vm.id
        JOIN public.venue_roles vr ON vr.id = assigned.role_id
        WHERE vm.venue_id = p_venue_id
          AND vm.user_id = v_uid
          AND vm.is_active = true
          AND (
              vr.permissions ? p_permission
              OR (
                  p_permission IN ('bookings.view', 'bookings.operate', 'bookings.refund_cancel')
                  AND vr.permissions ? 'manage_bookings'
              )
              OR (
                  p_permission IN ('finance.view', 'exports.run')
                  AND vr.permissions ? 'view_analytics'
              )
          )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_venue_permissions(
    p_venue_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID;
    v_is_owner BOOLEAN := false;
    v_role_names TEXT[] := ARRAY[]::TEXT[];
    v_permissions JSONB := '[]'::jsonb;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL OR p_venue_id IS NULL THEN
        RETURN jsonb_build_object(
            'is_owner', false,
            'role_name', 'Guest',
            'role_names', '[]'::jsonb,
            'permissions', '[]'::jsonb
        );
    END IF;

    SELECT (v.owner_id = v_uid)
    INTO v_is_owner
    FROM public.venues v
    WHERE v.id = p_venue_id;

    IF COALESCE(v_is_owner, false) OR (SELECT public.is_admin()) THEN
        RETURN jsonb_build_object(
            'is_owner', true,
            'role_name', 'Owner',
            'role_names', '["Owner"]'::jsonb,
            'permissions', '["view_analytics","finance.view","exports.run","manage_zones","toggle_maintenance","manage_bookings","bookings.view","bookings.operate","bookings.refund_cancel","apply_manual_discount","manage_team","view_logs","edit_venue_profile"]'::jsonb
        );
    END IF;

    WITH user_roles AS (
        SELECT DISTINCT vr.id, vr.name, vr.permissions
        FROM public.venue_members vm
        JOIN (
            SELECT vmr.venue_member_id, vmr.role_id
            FROM public.venue_member_roles vmr
            UNION
            SELECT vm_legacy.id AS venue_member_id, vm_legacy.role_id
            FROM public.venue_members vm_legacy
            WHERE vm_legacy.role_id IS NOT NULL
        ) assigned ON assigned.venue_member_id = vm.id
        JOIN public.venue_roles vr ON vr.id = assigned.role_id
        WHERE vm.venue_id = p_venue_id
          AND vm.user_id = v_uid
          AND vm.is_active = true
    ),
    raw_perms AS (
        SELECT DISTINCT jsonb_array_elements_text(ur.permissions) AS perm
        FROM user_roles ur
    ),
    expanded_perms AS (
        SELECT perm FROM raw_perms
        UNION
        SELECT unnest(ARRAY['bookings.view', 'bookings.operate', 'bookings.refund_cancel']) AS perm
        FROM raw_perms
        WHERE perm = 'manage_bookings'
        UNION
        SELECT unnest(ARRAY['finance.view', 'exports.run']) AS perm
        FROM raw_perms
        WHERE perm = 'view_analytics'
    )
    SELECT
        COALESCE((SELECT array_agg(name ORDER BY name) FROM user_roles), ARRAY[]::TEXT[]),
        COALESCE((SELECT jsonb_agg(perm ORDER BY perm) FROM expanded_perms), '[]'::jsonb)
    INTO v_role_names, v_permissions;

    RETURN jsonb_build_object(
        'is_owner', false,
        'role_name', CASE
            WHEN array_length(v_role_names, 1) > 0 THEN array_to_string(v_role_names, ', ')
            ELSE 'Guest'
        END,
        'role_names', to_jsonb(v_role_names),
        'permissions', v_permissions
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.has_venue_permission(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_venue_permission(UUID, TEXT) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.get_my_venue_permissions(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_venue_permissions(UUID) TO authenticated, service_role;

-- 3. RLS Policies on public.partner_payouts
DROP POLICY IF EXISTS "partner_payouts_select" ON public.partner_payouts;
CREATE POLICY "partner_payouts_select"
    ON public.partner_payouts
    FOR SELECT
    TO authenticated
    USING (
        (SELECT public.has_venue_permission(venue_id, 'finance.view'))
        OR (SELECT public.is_admin())
    );

DROP POLICY IF EXISTS "partner_payouts_admin_write" ON public.partner_payouts;
CREATE POLICY "partner_payouts_admin_write"
    ON public.partner_payouts
    FOR ALL
    TO authenticated
    USING ((SELECT public.is_admin()))
    WITH CHECK ((SELECT public.is_admin()));

-- 4. Extend get_venue_analytics RPC (backward-compatible additive fields)
CREATE OR REPLACE FUNCTION public.get_venue_analytics(
    p_venue_id UUID,
    p_start_ts TIMESTAMPTZ,
    p_end_ts TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_is_privileged BOOLEAN;
    v_fee_rate NUMERIC := 0;
    v_summary JSONB;
    v_daily_trend JSONB;
    v_peak_hours JSONB;
    v_category_breakdown JSONB;
    v_top_resources JSONB;
BEGIN
    IF p_venue_id IS NULL OR p_start_ts IS NULL OR p_end_ts IS NULL OR p_start_ts > p_end_ts THEN
        RAISE EXCEPTION 'Invalid analytics parameters: venue_id and valid [start_ts, end_ts] range are required';
    END IF;

    v_is_privileged :=
        session_user IN ('postgres', 'supabase_admin')
        OR COALESCE(auth.jwt()->>'role', '') = 'service_role'
        OR (SELECT public.is_admin());

    IF NOT v_is_privileged THEN
        IF auth.uid() IS NULL OR NOT (
            (SELECT public.has_venue_permission(p_venue_id, 'finance.view'))
            OR (SELECT public.has_venue_permission(p_venue_id, 'view_analytics'))
        ) THEN
            RAISE EXCEPTION 'Unauthorized: finance.view or view_analytics permission required for this venue';
        END IF;
    END IF;

    SELECT GREATEST(0, LEAST(COALESCE(commission_rate, 0), 1))
    INTO v_fee_rate
    FROM public.app_config
    WHERE id = 1;
    v_fee_rate := COALESCE(v_fee_rate, 0);

    WITH scoped_bookings AS (
        SELECT
            b.id,
            b.resource_id,
            b.status,
            b.booking_source,
            b.total_charged,
            b.start_time,
            b.end_time,
            COALESCE(b.start_time, b.created_at) AS effective_ts
        FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND COALESCE(b.start_time, b.created_at) >= p_start_ts
          AND COALESCE(b.start_time, b.created_at) <= p_end_ts
    ),
    revenue_bookings AS (
        SELECT *
        FROM scoped_bookings
        WHERE status IN (
            'confirmed'::public.booking_status,
            'checked_in'::public.booking_status,
            'completed'::public.booking_status
        )
    ),
    extras_agg AS (
        SELECT COALESCE(SUM(be.line_total), 0)::NUMERIC(12, 2) AS extras_earnings_pkr
        FROM public.booking_extras be
        JOIN revenue_bookings rb ON rb.id = be.booking_id
    ),
    inventory_agg AS (
        SELECT
            COUNT(*) FILTER (WHERE operational_status = 'operational')::INT AS active_units_count,
            COUNT(*) FILTER (WHERE operational_status = 'maintenance')::INT AS maintenance_units_count
        FROM public.resources
        WHERE venue_id = p_venue_id
          AND is_zone = false
          AND COALESCE(is_active, true) = true
    ),
    booking_totals AS (
        SELECT
            COALESCE(SUM(total_charged), 0)::NUMERIC(12, 2) AS total_earnings_pkr,
            COUNT(*)::INT AS total_bookings,
            COUNT(*) FILTER (WHERE status = 'completed'::public.booking_status)::INT AS completed_bookings,
            COUNT(*) FILTER (WHERE COALESCE(booking_source, 'online') = 'online')::INT AS online_bookings_count,
            COALESCE(SUM(total_charged) FILTER (WHERE COALESCE(booking_source, 'online') = 'online'), 0)::NUMERIC(12, 2) AS online_revenue_pkr,
            COUNT(*) FILTER (WHERE booking_source = 'walk_in')::INT AS walk_in_bookings_count,
            COALESCE(SUM(total_charged) FILTER (WHERE booking_source = 'walk_in'), 0)::NUMERIC(12, 2) AS walk_in_revenue_pkr
        FROM revenue_bookings
    ),
    outcome_totals AS (
        SELECT
            COUNT(*) FILTER (
                WHERE status IN ('cancelled_by_customer'::public.booking_status, 'cancelled_by_venue'::public.booking_status)
            )::INT AS cancelled_bookings,
            COUNT(*) FILTER (WHERE status = 'no_show'::public.booking_status)::INT AS no_show_bookings
        FROM scoped_bookings
    ),
    payout_totals AS (
        SELECT
            COALESCE(SUM(net_amount) FILTER (WHERE status = 'paid'), 0)::NUMERIC(12, 2) AS settled_payout_pkr
        FROM public.partner_payouts
        WHERE venue_id = p_venue_id
          AND period_start <= p_end_ts::DATE
          AND period_end >= p_start_ts::DATE
    )
    SELECT jsonb_build_object(
        'total_earnings_pkr', bt.total_earnings_pkr,
        'extras_earnings_pkr', ea.extras_earnings_pkr,
        'total_bookings', bt.total_bookings,
        'completed_bookings', bt.completed_bookings,
        'cancelled_bookings', ot.cancelled_bookings,
        'no_show_bookings', ot.no_show_bookings,
        'online_bookings_count', bt.online_bookings_count,
        'online_revenue_pkr', bt.online_revenue_pkr,
        'walk_in_bookings_count', bt.walk_in_bookings_count,
        'walk_in_revenue_pkr', bt.walk_in_revenue_pkr,
        'platform_fee_rate', v_fee_rate,
        'platform_fee_pkr', ROUND(bt.total_earnings_pkr * v_fee_rate, 2),
        'net_payout_pkr', ROUND(bt.total_earnings_pkr * (1 - v_fee_rate), 2),
        'settled_payout_pkr', pt.settled_payout_pkr,
        'avg_booking_value_pkr',
            CASE
                WHEN bt.total_bookings > 0 THEN ROUND(bt.total_earnings_pkr / bt.total_bookings, 2)
                ELSE 0
            END,
        'active_units_count', ia.active_units_count,
        'maintenance_units_count', ia.maintenance_units_count
    )
    INTO v_summary
    FROM booking_totals bt
    CROSS JOIN extras_agg ea
    CROSS JOIN inventory_agg ia
    CROSS JOIN outcome_totals ot
    CROSS JOIN payout_totals pt;

    WITH days AS (
        SELECT generate_series(p_start_ts::DATE, p_end_ts::DATE, INTERVAL '1 day')::DATE AS day
    ),
    daily_bookings AS (
        SELECT
            COALESCE(b.start_time, b.created_at)::DATE AS day,
            COALESCE(SUM(b.total_charged), 0)::NUMERIC(12, 2) AS earnings_pkr,
            COUNT(*)::INT AS bookings_count
        FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.status IN (
              'confirmed'::public.booking_status,
              'checked_in'::public.booking_status,
              'completed'::public.booking_status
          )
          AND COALESCE(b.start_time, b.created_at) >= p_start_ts
          AND COALESCE(b.start_time, b.created_at) <= p_end_ts
        GROUP BY 1
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'date', to_char(d.day, 'YYYY-MM-DD'),
                'earnings_pkr', COALESCE(db.earnings_pkr, 0),
                'bookings_count', COALESCE(db.bookings_count, 0)
            )
            ORDER BY d.day
        ),
        '[]'::JSONB
    )
    INTO v_daily_trend
    FROM days d
    LEFT JOIN daily_bookings db ON db.day = d.day;

    WITH hours AS (
        SELECT generate_series(0, 23) AS hour
    ),
    hourly_bookings AS (
        SELECT
            EXTRACT(HOUR FROM (COALESCE(b.start_time, b.created_at) AT TIME ZONE 'Asia/Karachi'))::INT AS hour,
            COUNT(*)::INT AS bookings_count,
            COALESCE(SUM(b.total_charged), 0)::NUMERIC(12, 2) AS earnings_pkr
        FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.status IN (
              'confirmed'::public.booking_status,
              'checked_in'::public.booking_status,
              'completed'::public.booking_status
          )
          AND COALESCE(b.start_time, b.created_at) >= p_start_ts
          AND COALESCE(b.start_time, b.created_at) <= p_end_ts
        GROUP BY 1
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'hour', h.hour,
                'bookings_count', COALESCE(hb.bookings_count, 0),
                'earnings_pkr', COALESCE(hb.earnings_pkr, 0)
            )
            ORDER BY h.hour
        ),
        '[]'::JSONB
    )
    INTO v_peak_hours
    FROM hours h
    LEFT JOIN hourly_bookings hb ON hb.hour = h.hour;

    WITH revenue_rows AS (
        SELECT b.id, b.resource_id, b.total_charged
        FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.status IN (
              'confirmed'::public.booking_status,
              'checked_in'::public.booking_status,
              'completed'::public.booking_status
          )
          AND COALESCE(b.start_time, b.created_at) >= p_start_ts
          AND COALESCE(b.start_time, b.created_at) <= p_end_ts
    ),
    extras_by_booking AS (
        SELECT be.booking_id, COALESCE(SUM(be.line_total), 0)::NUMERIC(12, 2) AS extras_total
        FROM public.booking_extras be
        JOIN revenue_rows c ON c.id = be.booking_id
        GROUP BY be.booking_id
    ),
    cat_rows AS (
        SELECT
            COALESCE(NULLIF(btrim(r.category), ''), 'Other') AS category,
            COUNT(*)::INT AS bookings_count,
            COALESCE(SUM(GREATEST(c.total_charged - COALESCE(eb.extras_total, 0), 0)), 0)::NUMERIC(12, 2) AS earnings_pkr
        FROM revenue_rows c
        JOIN public.resources r ON r.id = c.resource_id
        LEFT JOIN extras_by_booking eb ON eb.booking_id = c.id
        GROUP BY 1
    ),
    extras_row AS (
        SELECT
            'Add-On Extras'::TEXT AS category,
            COUNT(DISTINCT be.booking_id)::INT AS bookings_count,
            COALESCE(SUM(be.line_total), 0)::NUMERIC(12, 2) AS earnings_pkr
        FROM public.booking_extras be
        JOIN revenue_rows c ON c.id = be.booking_id
        HAVING COALESCE(SUM(be.line_total), 0) > 0
    ),
    combined AS (
        SELECT * FROM cat_rows
        UNION ALL
        SELECT * FROM extras_row
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'category', category,
                'bookings_count', bookings_count,
                'earnings_pkr', earnings_pkr
            )
            ORDER BY earnings_pkr DESC
        ),
        '[]'::JSONB
    )
    INTO v_category_breakdown
    FROM combined;

    WITH resource_stats AS (
        SELECT
            r.id AS resource_id,
            r.name,
            COALESCE(NULLIF(btrim(r.category), ''), 'Other') AS category,
            r.is_zone,
            COUNT(b.id)::INT AS bookings_count,
            COALESCE(
                ROUND(
                    SUM(
                        CASE
                            WHEN b.start_time IS NOT NULL AND b.end_time IS NOT NULL AND b.end_time > b.start_time
                            THEN EXTRACT(EPOCH FROM (b.end_time - b.start_time)) / 3600.0
                            ELSE 1.0
                        END
                    )::NUMERIC,
                    2
                ),
                0
            ) AS booked_hours,
            COALESCE(SUM(b.total_charged), 0)::NUMERIC(12, 2) AS earnings_pkr
        FROM public.bookings b
        JOIN public.resources r ON r.id = b.resource_id
        WHERE b.venue_id = p_venue_id
          AND b.status IN (
              'confirmed'::public.booking_status,
              'checked_in'::public.booking_status,
              'completed'::public.booking_status
          )
          AND COALESCE(b.start_time, b.created_at) >= p_start_ts
          AND COALESCE(b.start_time, b.created_at) <= p_end_ts
        GROUP BY r.id, r.name, r.category, r.is_zone
        ORDER BY earnings_pkr DESC, booked_hours DESC
        LIMIT 10
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'resource_id', resource_id,
                'name', name,
                'category', category,
                'is_zone', is_zone,
                'bookings_count', bookings_count,
                'booked_hours', booked_hours,
                'earnings_pkr', earnings_pkr
            )
        ),
        '[]'::JSONB
    )
    INTO v_top_resources
    FROM resource_stats;

    RETURN jsonb_build_object(
        'summary', v_summary,
        'daily_trend', v_daily_trend,
        'peak_hours', v_peak_hours,
        'category_breakdown', v_category_breakdown,
        'top_resources', v_top_resources
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_venue_analytics(UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_venue_analytics(UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated, service_role;
