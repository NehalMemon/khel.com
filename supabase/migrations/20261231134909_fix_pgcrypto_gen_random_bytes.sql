-- Fix unqualified gen_random_bytes() calls where pgcrypto is installed in `extensions`.
-- Keeps existing permission checks, grants, existing check-in codes, and existing QR tokens unchanged.

CREATE OR REPLACE FUNCTION public.generate_check_in_code()
RETURNS text
LANGUAGE plpgsql
SET search_path = public, extensions
AS $function$
DECLARE
    v_alphabet CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    v_bytes BYTEA := extensions.gen_random_bytes(6);
    v_code TEXT := '';
    v_i INT;
BEGIN
    FOR v_i IN 0..5 LOOP
        v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, v_i) % length(v_alphabet)) + 1, 1);
    END LOOP;
    RETURN v_code;
END;
$function$;

CREATE OR REPLACE FUNCTION public.regenerate_venue_checkin_qr(p_venue_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $function$
DECLARE
    v_token TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: sign in required';
    END IF;

    IF NOT (
        (SELECT public.is_admin())
        OR (SELECT public.has_venue_permission(p_venue_id, 'edit_venue_profile'))
        OR (SELECT public.has_venue_permission(p_venue_id, 'manage_team'))
        OR (SELECT public.has_venue_permission(p_venue_id, 'bookings.operate'))
    ) THEN
        RAISE EXCEPTION 'Forbidden: insufficient permissions to regenerate branch check-in QR';
    END IF;

    v_token := encode(extensions.gen_random_bytes(16), 'hex');
    UPDATE public.venues
    SET checkin_qr_token = v_token
    WHERE id = p_venue_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Venue not found';
    END IF;

    RETURN v_token;
END;
$function$;

ALTER TABLE public.venues
    ALTER COLUMN checkin_qr_token SET DEFAULT encode(extensions.gen_random_bytes(16), 'hex');
