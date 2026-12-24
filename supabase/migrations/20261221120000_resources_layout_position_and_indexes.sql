-- Phase 1: Solidify public.resources schema for layout_position and composite indexes
-- Preserves all existing column names (category, is_active, hourly_rate, operational_status, is_zone, container_booking_mode, metadata, sort_order).
-- Exclusivity Rules A/B/C are enforced in public.hold_resource_time (recursive ancestors + descendants CTEs with venue FOR UPDATE lock).

ALTER TABLE public.resources
    ADD COLUMN IF NOT EXISTS layout_position JSONB NULL;

ALTER TABLE public.resources
    ALTER COLUMN metadata SET DEFAULT '{}'::jsonb;

ALTER TABLE public.resources
    DROP CONSTRAINT IF EXISTS chk_resources_layout_position_object,
    ADD CONSTRAINT chk_resources_layout_position_object
        CHECK (layout_position IS NULL OR jsonb_typeof(layout_position) = 'object');

CREATE INDEX IF NOT EXISTS idx_resources_venue_parent
    ON public.resources (venue_id, parent_id);

CREATE INDEX IF NOT EXISTS idx_resources_venue_operational_status
    ON public.resources (venue_id, operational_status);
