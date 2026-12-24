ALTER TABLE public.venue_applications
    DROP CONSTRAINT IF EXISTS chk_venue_applications_paired_coords,
    ADD CONSTRAINT chk_venue_applications_paired_coords CHECK (
        (latitude IS NULL AND longitude IS NULL)
        OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
    );

ALTER TABLE public.venues
    DROP CONSTRAINT IF EXISTS chk_venues_paired_coords,
    ADD CONSTRAINT chk_venues_paired_coords CHECK (
        (latitude IS NULL AND longitude IS NULL)
        OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
    );
