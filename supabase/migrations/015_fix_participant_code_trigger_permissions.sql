BEGIN;

CREATE OR REPLACE FUNCTION public.assign_contingent_participant_code()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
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

COMMIT;
