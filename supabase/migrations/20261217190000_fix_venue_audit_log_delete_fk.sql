-- Fix ERROR 23503 on venue_audit_logs_venue_id_fkey when deleting venues or cascading child records

ALTER TABLE public.venue_audit_logs
    ALTER COLUMN venue_id DROP NOT NULL;

ALTER TABLE public.venue_audit_logs
    DROP CONSTRAINT IF EXISTS venue_audit_logs_venue_id_fkey,
    ADD CONSTRAINT venue_audit_logs_venue_id_fkey
        FOREIGN KEY (venue_id)
        REFERENCES public.venues(id)
        ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.write_venue_audit_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_venue_id UUID;
    v_action TEXT;
    v_entity_type TEXT;
    v_entity_id UUID;
    v_metadata JSONB := '{}'::jsonb;
BEGIN
    IF TG_TABLE_NAME = 'resources' THEN
        v_entity_type := 'resource';
        v_venue_id := COALESCE(NEW.venue_id, OLD.venue_id);
        v_entity_id := COALESCE(NEW.id, OLD.id);
        IF TG_OP = 'UPDATE' AND NEW.operational_status IS DISTINCT FROM OLD.operational_status THEN
            v_action := 'resource.status_changed';
            v_metadata := jsonb_build_object(
                'name', NEW.name,
                'from', OLD.operational_status,
                'to', NEW.operational_status
            );
        ELSIF TG_OP = 'UPDATE' AND NEW.hourly_rate IS DISTINCT FROM OLD.hourly_rate THEN
            v_action := 'resource.rate_updated';
            v_metadata := jsonb_build_object(
                'name', NEW.name,
                'from', OLD.hourly_rate,
                'to', NEW.hourly_rate
            );
        ELSIF TG_OP = 'INSERT' THEN
            v_action := 'resource.created';
            v_metadata := jsonb_build_object('name', NEW.name, 'is_zone', NEW.is_zone);
        ELSIF TG_OP = 'DELETE' THEN
            v_action := 'resource.deleted';
            v_metadata := jsonb_build_object('name', OLD.name);
        ELSE
            RETURN COALESCE(NEW, OLD);
        END IF;
    ELSIF TG_TABLE_NAME = 'venue_members' THEN
        v_entity_type := 'venue_member';
        v_venue_id := COALESCE(NEW.venue_id, OLD.venue_id);
        v_entity_id := COALESCE(NEW.id, OLD.id);
        IF TG_OP = 'INSERT' THEN
            v_action := 'member.added';
            v_metadata := jsonb_build_object('user_id', NEW.user_id, 'role_id', NEW.role_id);
        ELSIF TG_OP = 'UPDATE' THEN
            v_action := 'member.role_updated';
            v_metadata := jsonb_build_object(
                'user_id', NEW.user_id,
                'from_role_id', OLD.role_id,
                'to_role_id', NEW.role_id,
                'is_active', NEW.is_active
            );
        ELSIF TG_OP = 'DELETE' THEN
            v_action := 'member.removed';
            v_metadata := jsonb_build_object('user_id', OLD.user_id);
        END IF;
    ELSIF TG_TABLE_NAME = 'venue_roles' THEN
        v_entity_type := 'venue_role';
        v_venue_id := COALESCE(NEW.venue_id, OLD.venue_id);
        IF v_venue_id IS NULL THEN
            RETURN COALESCE(NEW, OLD);
        END IF;
        v_entity_id := COALESCE(NEW.id, OLD.id);
        IF TG_OP = 'INSERT' THEN
            v_action := 'role.created';
            v_metadata := jsonb_build_object('name', NEW.name, 'permissions', NEW.permissions);
        ELSIF TG_OP = 'UPDATE' THEN
            v_action := 'role.updated';
            v_metadata := jsonb_build_object('name', NEW.name, 'permissions', NEW.permissions);
        ELSIF TG_OP = 'DELETE' THEN
            v_action := 'role.deleted';
            v_metadata := jsonb_build_object('name', OLD.name);
        END IF;
    ELSIF TG_TABLE_NAME = 'bookings' THEN
        v_entity_type := 'booking';
        v_venue_id := COALESCE(NEW.venue_id, OLD.venue_id);
        v_entity_id := COALESCE(NEW.id, OLD.id);
        IF COALESCE(NEW.manual_discount_amount, 0) > 0
           AND (TG_OP = 'INSERT' OR NEW.manual_discount_amount IS DISTINCT FROM OLD.manual_discount_amount) THEN
            v_action := 'booking.discount_applied';
            v_metadata := jsonb_build_object(
                'booking_ref', NEW.booking_ref,
                'discount_amount', NEW.manual_discount_amount,
                'total_charged', NEW.total_charged
            );
        ELSIF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status
              AND NEW.status IN ('cancelled_by_customer'::public.booking_status, 'cancelled_by_venue'::public.booking_status) THEN
            v_action := 'booking.cancelled';
            v_metadata := jsonb_build_object(
                'booking_ref', NEW.booking_ref,
                'from', OLD.status,
                'to', NEW.status
            );
        ELSE
            RETURN COALESCE(NEW, OLD);
        END IF;
    ELSE
        RETURN COALESCE(NEW, OLD);
    END IF;

    IF v_venue_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.venues WHERE id = v_venue_id) THEN
        v_metadata := jsonb_set(COALESCE(v_metadata, '{}'::jsonb), '{deleted_venue_id}', to_jsonb(v_venue_id), true);
        v_venue_id := NULL;
    END IF;

    INSERT INTO public.venue_audit_logs (
        venue_id,
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata
    )
    VALUES (
        v_venue_id,
        auth.uid(),
        v_action,
        v_entity_type,
        v_entity_id,
        v_metadata
    );

    RETURN COALESCE(NEW, OLD);
END;
$$;
