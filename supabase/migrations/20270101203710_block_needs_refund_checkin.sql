-- Enforce server-side check-in guard for bookings flagged for refund.
-- Kept separate from enforce_unpaid_online_booking_guards() so late-payment
-- conflict flagging (setting needs_refund = true on expired/paid rows) stays allowed.

CREATE OR REPLACE FUNCTION public.enforce_needs_refund_checkin_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
BEGIN
    IF COALESCE(NEW.needs_refund, false) = true THEN
        IF (NEW.status = 'checked_in'::public.booking_status
            AND NEW.status IS DISTINCT FROM OLD.status)
           OR (NEW.checked_in_at IS NOT NULL AND OLD.checked_in_at IS NULL) THEN
            RAISE EXCEPTION 'Bookings flagged for refund cannot be checked in.';
        END IF;
    END IF;

    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_enforce_needs_refund_checkin_guard ON public.bookings;
CREATE TRIGGER trg_enforce_needs_refund_checkin_guard
    BEFORE UPDATE ON public.bookings
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_needs_refund_checkin_guard();
