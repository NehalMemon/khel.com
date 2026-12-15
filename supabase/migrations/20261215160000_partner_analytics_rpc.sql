-- Phase A: Partner Admin Dashboard Analytics RPC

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
        IF auth.uid() IS NULL OR NOT (SELECT public.is_venue_member(p_venue_id)) THEN
            RAISE EXCEPTION 'Unauthorized: you do not have access to analytics for this venue';
        END IF;
    END IF;

    WITH scoped_bookings AS (
        SELECT
            b.id,
            b.resource_id,
            b.status,
            b.total_charged,
            b.start_time,
            b.end_time,
            COALESCE(b.start_time, b.created_at) AS effective_ts
        FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND COALESCE(b.start_time, b.created_at) >= p_start_ts
          AND COALESCE(b.start_time, b.created_at) <= p_end_ts
    ),
    confirmed_bookings AS (
        SELECT * FROM scoped_bookings WHERE status = 'confirmed'::public.booking_status
    ),
    extras_agg AS (
        SELECT COALESCE(SUM(be.line_total), 0)::NUMERIC(12,2) AS extras_earnings_pkr
        FROM public.booking_extras be
        JOIN confirmed_bookings cb ON cb.id = be.booking_id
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
            COALESCE(SUM(total_charged), 0)::NUMERIC(12,2) AS total_earnings_pkr,
            COUNT(*)::INT AS total_bookings
        FROM confirmed_bookings
    ),
    cancelled_totals AS (
        SELECT COUNT(*)::INT AS cancelled_bookings
        FROM scoped_bookings
        WHERE status IN ('cancelled_by_customer'::public.booking_status, 'cancelled_by_venue'::public.booking_status)
    )
    SELECT jsonb_build_object(
        'total_earnings_pkr', bt.total_earnings_pkr,
        'extras_earnings_pkr', ea.extras_earnings_pkr,
        'total_bookings', bt.total_bookings,
        'cancelled_bookings', ct.cancelled_bookings,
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
    CROSS JOIN cancelled_totals ct;

    WITH days AS (
        SELECT generate_series(p_start_ts::DATE, p_end_ts::DATE, INTERVAL '1 day')::DATE AS day
    ),
    daily_bookings AS (
        SELECT
            COALESCE(b.start_time, b.created_at)::DATE AS day,
            COALESCE(SUM(b.total_charged), 0)::NUMERIC(12,2) AS earnings_pkr,
            COUNT(*)::INT AS bookings_count
        FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.status = 'confirmed'::public.booking_status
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
            COALESCE(SUM(b.total_charged), 0)::NUMERIC(12,2) AS earnings_pkr
        FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.status = 'confirmed'::public.booking_status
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

    WITH confirmed AS (
        SELECT b.id, b.resource_id, b.total_charged
        FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.status = 'confirmed'::public.booking_status
          AND COALESCE(b.start_time, b.created_at) >= p_start_ts
          AND COALESCE(b.start_time, b.created_at) <= p_end_ts
    ),
    extras_by_booking AS (
        SELECT be.booking_id, COALESCE(SUM(be.line_total), 0)::NUMERIC(12,2) AS extras_total
        FROM public.booking_extras be
        JOIN confirmed c ON c.id = be.booking_id
        GROUP BY be.booking_id
    ),
    cat_rows AS (
        SELECT
            COALESCE(NULLIF(btrim(r.category), ''), 'Other') AS category,
            COUNT(*)::INT AS bookings_count,
            COALESCE(SUM(GREATEST(c.total_charged - COALESCE(eb.extras_total, 0), 0)), 0)::NUMERIC(12,2) AS earnings_pkr
        FROM confirmed c
        JOIN public.resources r ON r.id = c.resource_id
        LEFT JOIN extras_by_booking eb ON eb.booking_id = c.id
        GROUP BY 1
    ),
    extras_row AS (
        SELECT
            'Add-On Extras'::TEXT AS category,
            COUNT(DISTINCT be.booking_id)::INT AS bookings_count,
            COALESCE(SUM(be.line_total), 0)::NUMERIC(12,2) AS earnings_pkr
        FROM public.booking_extras be
        JOIN confirmed c ON c.id = be.booking_id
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
            COALESCE(SUM(b.total_charged), 0)::NUMERIC(12,2) AS earnings_pkr
        FROM public.bookings b
        JOIN public.resources r ON r.id = b.resource_id
        WHERE b.venue_id = p_venue_id
          AND b.status = 'confirmed'::public.booking_status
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
