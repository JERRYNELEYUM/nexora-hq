
-- Nexora HQ: secure activity audit infrastructure
-- Created: 2026-12-01
-- Does not replace existing RLS policies or business triggers.

BEGIN;

-- 1. Activity timeline and attachment lookup indexes.
CREATE INDEX IF NOT EXISTS audit_logs_org_created_idx
ON public.audit_logs (organization_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS audit_logs_org_entity_created_idx
ON public.audit_logs (organization_id, entity_type, entity_id, created_at DESC);

CREATE INDEX IF NOT EXISTS audit_logs_actor_idx
ON public.audit_logs (actor_user_id);

CREATE INDEX IF NOT EXISTS attachments_org_entity_created_idx
ON public.attachments (organization_id, entity_type, entity_id, created_at DESC);


-- 2. Central audit trigger function.
CREATE OR REPLACE FUNCTION public.capture_hq_audit_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_new jsonb;
  v_old jsonb;
  v_org_id uuid;
  v_entity_id uuid;
  v_entity_type text;
  v_action text;
  v_details jsonb := '{}'::jsonb;
BEGIN
  IF TG_OP <> 'DELETE' THEN
    v_new := to_jsonb(NEW);
  END IF;

  IF TG_OP <> 'INSERT' THEN
    v_old := to_jsonb(OLD);
  END IF;

  v_org_id := COALESCE(
    (v_new ->> 'organization_id')::uuid,
    (v_old ->> 'organization_id')::uuid
  );

  IF v_org_id IS NULL THEN
    IF TG_OP = 'DELETE' THEN
  RETURN OLD;
END IF;

RETURN NEW;
  END IF;

  -- Clients
  IF TG_TABLE_NAME = 'clients' THEN
    v_entity_type := 'client';
    v_entity_id := COALESCE(
      (v_new ->> 'id')::uuid,
      (v_old ->> 'id')::uuid
    );

    IF TG_OP = 'INSERT' THEN
      v_action := 'client.created';
    ELSIF TG_OP = 'UPDATE' THEN
      v_action := 'client.updated';
    ELSE
      v_action := 'client.deleted';
    END IF;

    v_details := jsonb_strip_nulls(jsonb_build_object(
      'client_name', COALESCE(v_new ->> 'client_name', v_old ->> 'client_name'),
      'business_type', COALESCE(v_new ->> 'business_type', v_old ->> 'business_type'),
      'status', COALESCE(v_new ->> 'status', v_old ->> 'status')
    ));

  -- Applications
  ELSIF TG_TABLE_NAME = 'applications' THEN
    v_entity_type := 'application';
    v_entity_id := COALESCE(
      (v_new ->> 'id')::uuid,
      (v_old ->> 'id')::uuid
    );

    IF TG_OP = 'INSERT' THEN
      v_action := 'application.created';
    ELSIF TG_OP = 'DELETE' THEN
      v_action := 'application.deleted';
    ELSIF v_old ->> 'status' IS DISTINCT FROM v_new ->> 'status'
       AND v_new ->> 'status' = 'archived' THEN
      v_action := 'application.archived';
    ELSIF v_old ->> 'status' IS DISTINCT FROM v_new ->> 'status'
       AND v_old ->> 'status' = 'archived' THEN
      v_action := 'application.restored';
    ELSE
      v_action := 'application.updated';
    END IF;

    v_details := jsonb_strip_nulls(jsonb_build_object(
      'app_name', COALESCE(v_new ->> 'app_name', v_old ->> 'app_name'),
      'app_code', COALESCE(v_new ->> 'app_code', v_old ->> 'app_code'),
      'status', COALESCE(v_new ->> 'status', v_old ->> 'status')
    ));

  -- Client application assignments
  ELSIF TG_TABLE_NAME = 'client_applications' THEN
    v_entity_type := 'client_application';
    v_entity_id := COALESCE(
      (v_new ->> 'id')::uuid,
      (v_old ->> 'id')::uuid
    );

    IF TG_OP = 'INSERT' THEN
      v_action := 'client_application.assigned';
    ELSIF TG_OP = 'DELETE' THEN
      v_action := 'client_application.removed';
    ELSE
      v_action := 'client_application.updated';
    END IF;

    v_details := jsonb_strip_nulls(jsonb_build_object(
      'client_id', COALESCE(v_new ->> 'client_id', v_old ->> 'client_id'),
      'application_id', COALESCE(v_new ->> 'application_id', v_old ->> 'application_id'),
      'status', COALESCE(v_new ->> 'status', v_old ->> 'status')
    ));

  -- Projects
  ELSIF TG_TABLE_NAME = 'projects' THEN
    v_entity_type := 'project';
    v_entity_id := COALESCE(
      (v_new ->> 'id')::uuid,
      (v_old ->> 'id')::uuid
    );

    IF TG_OP = 'INSERT' THEN
      v_action := 'project.created';
    ELSIF TG_OP = 'UPDATE' THEN
      v_action := 'project.updated';
    ELSE
      v_action := 'project.deleted';
    END IF;

    v_details := jsonb_strip_nulls(jsonb_build_object(
      'name', COALESCE(v_new ->> 'name', v_old ->> 'name'),
      'status', COALESCE(v_new ->> 'status', v_old ->> 'status'),
      'priority', COALESCE(v_new ->> 'priority', v_old ->> 'priority'),
      'client_id', COALESCE(v_new ->> 'client_id', v_old ->> 'client_id'),
      'application_id', COALESCE(v_new ->> 'application_id', v_old ->> 'application_id')
    ));

  -- Project tasks
  ELSIF TG_TABLE_NAME = 'project_tasks' THEN
    v_entity_type := 'project_task';
    v_entity_id := COALESCE(
      (v_new ->> 'id')::uuid,
      (v_old ->> 'id')::uuid
    );

    IF TG_OP = 'INSERT' THEN
      v_action := 'project_task.created';
    ELSIF TG_OP = 'DELETE' THEN
      v_action := 'project_task.deleted';
    ELSIF v_old ->> 'status' IS DISTINCT FROM v_new ->> 'status' THEN
      v_action := 'project_task.status_changed';
    ELSE
      v_action := 'project_task.updated';
    END IF;

    v_details := jsonb_strip_nulls(jsonb_build_object(
      'project_id', COALESCE(v_new ->> 'project_id', v_old ->> 'project_id'),
      'title', COALESCE(v_new ->> 'title', v_old ->> 'title'),
      'status', COALESCE(v_new ->> 'status', v_old ->> 'status')
    ));

  -- Support tickets
  ELSIF TG_TABLE_NAME = 'support_tickets' THEN
    v_entity_type := 'ticket';
    v_entity_id := COALESCE(
      (v_new ->> 'id')::uuid,
      (v_old ->> 'id')::uuid
    );

    IF TG_OP = 'INSERT' THEN
      v_action := 'support_ticket.created';
    ELSIF TG_OP = 'UPDATE' THEN
      v_action := 'support_ticket.updated';
    ELSE
      v_action := 'support_ticket.deleted';
    END IF;

    v_details := jsonb_strip_nulls(jsonb_build_object(
      'status', COALESCE(v_new ->> 'status', v_old ->> 'status'),
      'priority', COALESCE(v_new ->> 'priority', v_old ->> 'priority'),
      'client_id', COALESCE(v_new ->> 'client_id', v_old ->> 'client_id'),
      'application_id', COALESCE(v_new ->> 'application_id', v_old ->> 'application_id')
    ));

  -- Ticket notes: never capture note contents.
  ELSIF TG_TABLE_NAME = 'ticket_notes' THEN
    v_entity_type := 'ticket';
    v_entity_id := COALESCE(
      (v_new ->> 'ticket_id')::uuid,
      (v_old ->> 'ticket_id')::uuid
    );

    IF TG_OP = 'INSERT' THEN
      v_action := 'ticket_note.created';
    ELSE
      v_action := 'ticket_note.deleted';
    END IF;

  -- Invoices: creation is logged by the frontend only after
  -- all invoice items have been saved successfully.
  ELSIF TG_TABLE_NAME = 'invoices' THEN
    v_entity_type := 'invoice';
    v_entity_id := COALESCE(
      (v_new ->> 'id')::uuid,
      (v_old ->> 'id')::uuid
    );

    IF TG_OP = 'DELETE' THEN
      v_action := 'invoice.deleted';
    ELSIF TG_OP = 'UPDATE'
      AND v_old ->> 'status' IS DISTINCT FROM v_new ->> 'status' THEN
      v_action := 'invoice.status_changed';
    END IF;

    v_details := jsonb_strip_nulls(jsonb_build_object(
      'invoice_number', COALESCE(v_new ->> 'invoice_number', v_old ->> 'invoice_number'),
      'status', COALESCE(v_new ->> 'status', v_old ->> 'status')
    ));

  -- Payments: never capture payment references or void reasons.
  ELSIF TG_TABLE_NAME = 'payments' THEN
    v_entity_type := 'payment';
    v_entity_id := COALESCE(
      (v_new ->> 'id')::uuid,
      (v_old ->> 'id')::uuid
    );

    IF TG_OP = 'INSERT' THEN
      v_action := 'payment.recorded';
    ELSIF TG_OP = 'UPDATE'
      AND COALESCE((v_new ->> 'is_voided')::boolean, false)
      AND NOT COALESCE((v_old ->> 'is_voided')::boolean, false) THEN
      v_action := 'payment.voided';
    END IF;

    v_details := jsonb_strip_nulls(jsonb_build_object(
      'invoice_id', COALESCE(v_new ->> 'invoice_id', v_old ->> 'invoice_id')
    ));

  -- Expenses: never capture private descriptions or void reasons.
  ELSIF TG_TABLE_NAME = 'expenses' THEN
    v_entity_type := 'expense';
    v_entity_id := COALESCE(
      (v_new ->> 'id')::uuid,
      (v_old ->> 'id')::uuid
    );

    IF TG_OP = 'INSERT' THEN
      v_action := 'expense.recorded';
    ELSIF TG_OP = 'UPDATE'
      AND COALESCE((v_new ->> 'is_voided')::boolean, false)
      AND NOT COALESCE((v_old ->> 'is_voided')::boolean, false) THEN
      v_action := 'expense.voided';
    END IF;

    v_details := jsonb_strip_nulls(jsonb_build_object(
      'project_id', COALESCE(v_new ->> 'project_id', v_old ->> 'project_id'),
      'category', COALESCE(v_new ->> 'category', v_old ->> 'category')
    ));

  -- Attachments: entity_id points to the parent record, not the file.
  ELSIF TG_TABLE_NAME = 'attachments' THEN
    v_entity_type := COALESCE(v_new ->> 'entity_type', v_old ->> 'entity_type');
    v_entity_id := COALESCE(
      (v_new ->> 'entity_id')::uuid,
      (v_old ->> 'entity_id')::uuid
    );

    IF TG_OP = 'INSERT' THEN
      v_action := 'attachment.uploaded';
    ELSE
      v_action := 'attachment.deleted';
    END IF;

    v_details := jsonb_strip_nulls(jsonb_build_object(
      'file_name', COALESCE(v_new ->> 'file_name', v_old ->> 'file_name'),
      'mime_type', COALESCE(v_new ->> 'mime_type', v_old ->> 'mime_type'),
      'size_bytes', COALESCE(v_new ->> 'size_bytes', v_old ->> 'size_bytes')
    ));
  END IF;

  -- Ignore operations that are not meaningful audit events.
  IF v_action IS NULL OR v_entity_id IS NULL THEN
    IF TG_OP = 'DELETE' THEN
  RETURN OLD;
END IF;

RETURN NEW;
  END IF;

  INSERT INTO public.audit_logs (
    organization_id,
    actor_user_id,
    action,
    entity_type,
    entity_id,
    details
  )
  VALUES (
    v_org_id,
    auth.uid(),
    v_action,
    v_entity_type,
    v_entity_id,
    v_details
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$function$;


-- 3. Revoke direct execution. The function is used by database triggers.
REVOKE ALL ON FUNCTION public.capture_hq_audit_event() FROM PUBLIC;


-- 4. Install audit triggers.
-- Existing business triggers are not dropped or replaced.

CREATE TRIGGER hq_audit_clients
AFTER INSERT OR UPDATE OR DELETE ON public.clients
FOR EACH ROW EXECUTE FUNCTION public.capture_hq_audit_event();

CREATE TRIGGER hq_audit_applications
AFTER INSERT OR UPDATE OR DELETE ON public.applications
FOR EACH ROW EXECUTE FUNCTION public.capture_hq_audit_event();

CREATE TRIGGER hq_audit_client_applications
AFTER INSERT OR UPDATE OR DELETE ON public.client_applications
FOR EACH ROW EXECUTE FUNCTION public.capture_hq_audit_event();

CREATE TRIGGER hq_audit_projects
AFTER INSERT OR UPDATE OR DELETE ON public.projects
FOR EACH ROW EXECUTE FUNCTION public.capture_hq_audit_event();

CREATE TRIGGER hq_audit_project_tasks
AFTER INSERT OR UPDATE OR DELETE ON public.project_tasks
FOR EACH ROW EXECUTE FUNCTION public.capture_hq_audit_event();

CREATE TRIGGER hq_audit_support_tickets
AFTER INSERT OR UPDATE OR DELETE ON public.support_tickets
FOR EACH ROW EXECUTE FUNCTION public.capture_hq_audit_event();

CREATE TRIGGER hq_audit_ticket_notes
AFTER INSERT OR DELETE ON public.ticket_notes
FOR EACH ROW EXECUTE FUNCTION public.capture_hq_audit_event();

CREATE TRIGGER hq_audit_invoices
AFTER UPDATE ON public.invoices
FOR EACH ROW EXECUTE FUNCTION public.capture_hq_audit_event();

CREATE TRIGGER hq_audit_payments
AFTER INSERT OR UPDATE ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.capture_hq_audit_event();

CREATE TRIGGER hq_audit_expenses
AFTER INSERT OR UPDATE ON public.expenses
FOR EACH ROW EXECUTE FUNCTION public.capture_hq_audit_event();

CREATE TRIGGER hq_audit_attachments
AFTER INSERT OR DELETE ON public.attachments
FOR EACH ROW EXECUTE FUNCTION public.capture_hq_audit_event();


COMMENT ON FUNCTION public.capture_hq_audit_event()
IS 'Records safe, organisation-scoped Nexora HQ activity from successful database changes.';

COMMIT;
