BEGIN;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS voided_by UUID REFERENCES public.user_profiles(id),
  ADD COLUMN IF NOT EXISTS void_reason TEXT;

UPDATE public.participants p
SET archived_at = g.archived_at,
    archived_by = g.archived_by
FROM public.registration_groups g
WHERE p.group_id = g.id
  AND g.archived_at IS NOT NULL
  AND p.archived_at IS NULL;

UPDATE public.payments pay
SET voided_at = p.archived_at,
    voided_by = p.archived_by,
    void_reason = CASE
      WHEN g.archived_at IS NOT NULL THEN 'Contingent cancelled or archived'
      ELSE 'Participant removed from contingent roster'
    END
FROM public.participants p
JOIN public.registration_groups g ON g.id = p.group_id
WHERE pay.participant_id = p.id
  AND p.archived_at IS NOT NULL
  AND pay.voided_at IS NULL;

WITH cancelled AS (
  SELECT
    p.archived_by AS actor_id,
    p.id,
    p.participant_code,
    g.group_ref_no,
    COUNT(pay.id) AS payment_count,
    COALESCE(SUM(pay.amount), 0) AS amount_voided,
    CASE
      WHEN g.archived_at IS NOT NULL THEN 'Contingent cancelled or archived'
      ELSE 'Participant removed from contingent roster'
    END AS reason
  FROM public.participants p
  JOIN public.registration_groups g ON g.id = p.group_id
  LEFT JOIN public.payments pay
    ON pay.participant_id = p.id
    AND pay.voided_at = p.archived_at
  WHERE p.archived_at IS NOT NULL
  GROUP BY p.archived_by, p.id, p.participant_code, g.group_ref_no, g.archived_at
)
INSERT INTO public.audit_logs (actor_id, action, table_name, record_id, details)
SELECT
  cancelled.actor_id,
  'CANCEL_REGISTRATION',
  'participants',
  cancelled.id::TEXT,
  JSONB_BUILD_OBJECT(
    'group_ref_no', cancelled.group_ref_no,
    'participant_code', cancelled.participant_code,
    'payment_count', cancelled.payment_count,
    'amount_voided', cancelled.amount_voided,
    'reason', cancelled.reason
  )
FROM cancelled
WHERE NOT EXISTS (
  SELECT 1
  FROM public.audit_logs log
  WHERE log.action = 'CANCEL_REGISTRATION'
    AND log.table_name = 'participants'
    AND log.record_id = cancelled.id::TEXT
);

CREATE OR REPLACE FUNCTION public.void_archived_participant_payments()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group_ref_no TEXT;
  v_group_archived BOOLEAN;
  v_reason TEXT;
  v_payment_count BIGINT;
  v_amount_voided NUMERIC(14,2);
BEGIN
  IF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN
    SELECT group_ref_no, archived_at IS NOT NULL
    INTO v_group_ref_no, v_group_archived
    FROM public.registration_groups
    WHERE id = NEW.group_id;

    v_reason := CASE
      WHEN v_group_archived THEN 'Contingent cancelled or archived'
      ELSE 'Participant removed from contingent roster'
    END;

    WITH voided_payments AS (
      UPDATE public.payments
      SET voided_at = NEW.archived_at,
          voided_by = NEW.archived_by,
          void_reason = v_reason
      WHERE participant_id = NEW.id
        AND voided_at IS NULL
      RETURNING amount
    )
    SELECT COUNT(*), COALESCE(SUM(amount), 0)
    INTO v_payment_count, v_amount_voided
    FROM voided_payments;

    INSERT INTO public.audit_logs (actor_id, action, table_name, record_id, details)
    VALUES (
      NEW.archived_by,
      'CANCEL_REGISTRATION',
      'participants',
      NEW.id::TEXT,
      JSONB_BUILD_OBJECT(
        'group_ref_no', v_group_ref_no,
        'participant_code', NEW.participant_code,
        'payment_count', v_payment_count,
        'amount_voided', v_amount_voided,
        'reason', v_reason
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS void_archived_participant_payments ON public.participants;
CREATE TRIGGER void_archived_participant_payments
AFTER UPDATE OF archived_at ON public.participants
FOR EACH ROW
WHEN (OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL)
EXECUTE FUNCTION public.void_archived_participant_payments();

CREATE OR REPLACE FUNCTION public.archive_registration_group(
  p_group_id UUID
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group_ref_no TEXT;
  v_archived_at TIMESTAMPTZ;
  v_participants_archived INTEGER;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() IS DISTINCT FROM 'System Administrator' THEN
    RAISE EXCEPTION 'Only System Administrators can archive contingents.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived') THEN
    RAISE EXCEPTION 'Jamboree is Archived; registrations are locked.';
  END IF;

  UPDATE public.registration_groups
  SET archived_at = NOW(), archived_by = auth.uid()
  WHERE id = p_group_id AND archived_at IS NULL
  RETURNING group_ref_no, archived_at INTO v_group_ref_no, v_archived_at;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This contingent does not exist or has already been archived.';
  END IF;

  UPDATE public.participants
  SET archived_at = v_archived_at, archived_by = auth.uid()
  WHERE group_id = p_group_id AND archived_at IS NULL;
  GET DIAGNOSTICS v_participants_archived = ROW_COUNT;

  INSERT INTO public.audit_logs (actor_id, action, table_name, record_id, details)
  VALUES (
    auth.uid(),
    'ARCHIVE_CONTINGENT',
    'registration_groups',
    p_group_id::TEXT,
    JSONB_BUILD_OBJECT(
      'group_ref_no', v_group_ref_no,
      'participants_archived', v_participants_archived,
      'registration_payments_voided', TRUE
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.archive_registration_group(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archive_registration_group(UUID) TO authenticated;

COMMIT;
