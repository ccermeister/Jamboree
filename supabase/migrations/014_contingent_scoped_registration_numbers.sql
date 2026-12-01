BEGIN;

ALTER TABLE public.participants
  ALTER COLUMN participant_code DROP DEFAULT;

UPDATE public.participants
SET participant_code = 'MIGRATING-' || id::TEXT;

WITH numbered_participants AS (
  SELECT
    participant.id,
    registration_group.group_ref_no,
    ROW_NUMBER() OVER (
      PARTITION BY participant.group_id
      ORDER BY participant.created_at, participant.id
    ) AS participant_number
  FROM public.participants AS participant
  JOIN public.registration_groups AS registration_group
    ON registration_group.id = participant.group_id
)
UPDATE public.participants AS participant
SET participant_code = numbered_participants.group_ref_no || '-' ||
  LPAD(
    numbered_participants.participant_number::TEXT,
    GREATEST(4, LENGTH(numbered_participants.participant_number::TEXT)),
    '0'
  )
FROM numbered_participants
WHERE numbered_participants.id = participant.id;

SELECT SETVAL(
  'public.registration_group_ref_seq',
  COALESCE(MAX(SUBSTRING(group_ref_no FROM '^AGU-([0-9]+)$')::BIGINT), 0) + 1,
  FALSE
)
FROM public.registration_groups;

CREATE OR REPLACE FUNCTION public.assign_contingent_participant_code()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group_ref_no TEXT;
  v_next_number BIGINT;
BEGIN
  SELECT group_ref_no
  INTO v_group_ref_no
  FROM public.registration_groups
  WHERE id = NEW.group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration group not found for participant.';
  END IF;

  SELECT COALESCE(
    MAX(SUBSTRING(
      participant_code
      FROM ('^' || v_group_ref_no || '-([0-9]+)$')
    )::BIGINT),
    0
  ) + 1
  INTO v_next_number
  FROM public.participants
  WHERE group_id = NEW.group_id;

  NEW.participant_code := v_group_ref_no || '-' ||
    LPAD(v_next_number::TEXT, GREATEST(4, LENGTH(v_next_number::TEXT)), '0');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS participants_assign_contingent_code ON public.participants;
CREATE TRIGGER participants_assign_contingent_code
BEFORE INSERT ON public.participants
FOR EACH ROW
EXECUTE FUNCTION public.assign_contingent_participant_code();

CREATE OR REPLACE FUNCTION public.reset_jamboree_records()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL
     OR public.current_user_role() IS DISTINCT FROM 'System Administrator' THEN
    RAISE EXCEPTION 'Only System Administrator can reset jamboree records.';
  END IF;

  DELETE FROM public.cash_advance_transactions WHERE TRUE;
  DELETE FROM public.cash_advance_reimbursements WHERE TRUE;
  DELETE FROM public.cash_advance_history WHERE TRUE;
  DELETE FROM public.liquidation_items WHERE TRUE;
  DELETE FROM public.liquidations WHERE TRUE;
  UPDATE public.cash_advances SET crv_serial = NULL WHERE TRUE;
  DELETE FROM public.cash_advances WHERE TRUE;
  UPDATE public.donations SET crv_serial = NULL WHERE TRUE;
  DELETE FROM public.donations WHERE TRUE;
  DELETE FROM public.token_issuances WHERE TRUE;
  DELETE FROM public.token_categories WHERE TRUE;
  DELETE FROM public.payments WHERE TRUE;
  DELETE FROM public.participants WHERE TRUE;
  DELETE FROM public.registration_groups WHERE TRUE;
  DELETE FROM public.crv_vouchers WHERE TRUE;
  UPDATE public.cash_accounts SET current_balance = 0, updated_at = NOW() WHERE TRUE;

  PERFORM SETVAL('public.registration_group_ref_seq', 1, FALSE);
END;
$$;

REVOKE ALL ON FUNCTION public.reset_jamboree_records() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_jamboree_records() TO authenticated;

COMMIT;
