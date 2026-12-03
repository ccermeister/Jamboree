BEGIN;

ALTER TABLE public.participants
  ADD COLUMN IF NOT EXISTS school TEXT;

UPDATE public.participants AS participant
SET school = group_row.school
FROM public.registration_groups AS group_row
WHERE participant.group_id = group_row.id
  AND NULLIF(BTRIM(participant.school), '') IS NULL;

ALTER TABLE public.participants
  ALTER COLUMN school SET NOT NULL;

CREATE OR REPLACE FUNCTION public.register_contingent(
  p_division TEXT,
  p_district TEXT,
  p_school TEXT,
  p_bank_reference TEXT,
  p_participants JSONB
) RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group_id UUID;
  v_group_ref_no TEXT;
  v_group_number BIGINT;
  v_member JSONB;
  v_age INTEGER;
  v_sex TEXT;
  v_category public.scout_category;
  v_participant_school TEXT;
  v_fee NUMERIC(12,2);
  v_participant_id UUID;
  v_total_paid NUMERIC(12,2) := 0;
  v_participant_count INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() NOT IN (
    'System Administrator', 'Registration Personnel'
  ) THEN
    RAISE EXCEPTION 'Registration access denied.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived'
  ) THEN
    RAISE EXCEPTION 'Jamboree is Archived; new registrations are locked.';
  END IF;
  IF NULLIF(BTRIM(p_division), '') IS NULL
     OR NULLIF(BTRIM(p_district), '') IS NULL
     OR NULLIF(BTRIM(p_school), '') IS NULL
     OR NULLIF(BTRIM(p_bank_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Complete the contingent and participant details.';
  END IF;
  IF JSONB_TYPEOF(p_participants) IS DISTINCT FROM 'array'
     OR JSONB_ARRAY_LENGTH(p_participants) = 0 THEN
    RAISE EXCEPTION 'Complete the contingent and participant details.';
  END IF;

  PERFORM pg_advisory_xact_lock(726184001, 1);
  SELECT COALESCE(
    MAX(SUBSTRING(group_ref_no FROM '^AGU-([0-9]+)$')::BIGINT),
    0
  ) + 1
  INTO v_group_number
  FROM public.registration_groups;

  v_group_ref_no := 'AGU-' ||
    LPAD(v_group_number::TEXT, GREATEST(3, LENGTH(v_group_number::TEXT)), '0');

  INSERT INTO public.registration_groups (
    group_ref_no, division, district, school, bank_reference, registered_by
  ) VALUES (
    v_group_ref_no, BTRIM(p_division), BTRIM(p_district), BTRIM(p_school),
    BTRIM(p_bank_reference), auth.uid()
  )
  RETURNING id INTO v_group_id;

  FOR v_member IN SELECT VALUE FROM JSONB_ARRAY_ELEMENTS(p_participants)
  LOOP
    v_age := (v_member->>'age')::INTEGER;
    v_sex := v_member->>'sex';
    v_category := (v_member->>'category')::public.scout_category;
    v_participant_school := COALESCE(NULLIF(BTRIM(v_member->>'school'), ''), BTRIM(p_school));

    IF NULLIF(BTRIM(v_member->>'fullName'), '') IS NULL
       OR v_age IS NULL
       OR v_age NOT BETWEEN 0 AND 120
       OR v_sex IS NULL
       OR v_sex NOT IN ('Male', 'Female') THEN
      RAISE EXCEPTION 'A participant has invalid registration details.';
    END IF;

    SELECT amount INTO v_fee
    FROM public.fee_rates
    WHERE category = v_category;
    IF v_fee IS NULL THEN
      RAISE EXCEPTION 'No registration fee is configured for category %.', v_category;
    END IF;

    INSERT INTO public.participants (
      group_id, full_name, sex, age, date_of_birth, category, fee_snapshot, school
    ) VALUES (
      v_group_id, BTRIM(v_member->>'fullName'), v_sex, v_age,
      (CURRENT_DATE - MAKE_INTERVAL(YEARS => v_age))::DATE,
      v_category, v_fee, v_participant_school
    )
    RETURNING id INTO v_participant_id;

    IF v_fee > 0 THEN
      INSERT INTO public.payments (
        participant_id, amount, payment_date, payment_method,
        reference_number, recorded_by
      ) VALUES (
        v_participant_id, v_fee, CURRENT_DATE, 'Bank Transfer',
        BTRIM(p_bank_reference), auth.uid()
      );
    END IF;

    v_total_paid := v_total_paid + v_fee;
    v_participant_count := v_participant_count + 1;
  END LOOP;

  RETURN JSONB_BUILD_OBJECT(
    'id', v_group_id,
    'group_ref_no', v_group_ref_no,
    'total_paid', v_total_paid,
    'participant_count', v_participant_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.register_contingent(TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_contingent(TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_registration_group(
  p_group_id UUID,
  p_division TEXT,
  p_district TEXT,
  p_school TEXT,
  p_bank_reference TEXT,
  p_participants JSONB
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group_ref_no TEXT;
  v_item JSONB;
  v_participant_id UUID;
  v_kept_ids UUID[] := ARRAY[]::UUID[];
  v_age INTEGER;
  v_sex TEXT;
  v_category public.scout_category;
  v_participant_school TEXT;
  v_fee NUMERIC(12,2);
  v_inserted_count INTEGER := 0;
  v_updated_count INTEGER := 0;
  v_archived_count INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() IS DISTINCT FROM 'System Administrator' THEN
    RAISE EXCEPTION 'Only System Administrators can edit contingents.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived'
  ) THEN
    RAISE EXCEPTION 'Jamboree is Archived; registrations are locked.';
  END IF;
  IF NULLIF(BTRIM(p_division), '') IS NULL
     OR NULLIF(BTRIM(p_district), '') IS NULL
     OR NULLIF(BTRIM(p_school), '') IS NULL
     OR NULLIF(BTRIM(p_bank_reference), '') IS NULL THEN
    RAISE EXCEPTION 'Division, district, school or unit, and bank reference are required.';
  END IF;
  IF JSONB_TYPEOF(p_participants) IS DISTINCT FROM 'array'
     OR JSONB_ARRAY_LENGTH(p_participants) = 0 THEN
    RAISE EXCEPTION 'A contingent must have at least one active participant.';
  END IF;

  SELECT group_ref_no INTO v_group_ref_no
  FROM public.registration_groups
  WHERE id = p_group_id AND archived_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This contingent does not exist or has already been archived.';
  END IF;

  UPDATE public.registration_groups
  SET division = BTRIM(p_division),
      district = BTRIM(p_district),
      school = BTRIM(p_school),
      bank_reference = BTRIM(p_bank_reference)
  WHERE id = p_group_id;

  FOR v_item IN SELECT VALUE FROM JSONB_ARRAY_ELEMENTS(p_participants)
  LOOP
    IF NULLIF(BTRIM(v_item->>'fullName'), '') IS NULL
       OR NULLIF(BTRIM(v_item->>'sex'), '') IS NULL
       OR v_item->>'sex' NOT IN ('Male', 'Female')
       OR NULLIF(BTRIM(v_item->>'category'), '') IS NULL THEN
      RAISE EXCEPTION 'Each participant needs a name and a valid gender.';
    END IF;

    BEGIN
      v_age := (v_item->>'age')::INTEGER;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Participant age must be a whole number from 0 to 120.';
    END;
    IF v_age IS NULL OR v_age NOT BETWEEN 0 AND 120 THEN
      RAISE EXCEPTION 'Participant age must be a whole number from 0 to 120.';
    END IF;

    BEGIN
      v_category := (v_item->>'category')::public.scout_category;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'Choose a valid section for each participant.';
    END;

    v_participant_school := COALESCE(NULLIF(BTRIM(v_item->>'school'), ''), BTRIM(p_school));

    IF NULLIF(BTRIM(v_item->>'id'), '') IS NOT NULL THEN
      BEGIN
        v_participant_id := (v_item->>'id')::UUID;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'The participant list contains an invalid record.';
      END;
      IF v_participant_id = ANY(v_kept_ids) THEN
        RAISE EXCEPTION 'The participant list contains a duplicate record.';
      END IF;

      PERFORM 1
      FROM public.participants
      WHERE id = v_participant_id
        AND group_id = p_group_id
        AND archived_at IS NULL
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'A participant does not belong to this active contingent.';
      END IF;

      UPDATE public.participants
      SET full_name = BTRIM(v_item->>'fullName'),
          sex = v_item->>'sex',
          age = v_age,
          date_of_birth = (CURRENT_DATE - MAKE_INTERVAL(YEARS => v_age))::DATE,
          category = v_category,
          school = v_participant_school
      WHERE id = v_participant_id;
      v_updated_count := v_updated_count + 1;
    ELSE
      SELECT amount INTO v_fee
      FROM public.fee_rates
      WHERE category = v_category;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'No registration fee is configured for category %.', v_category;
      END IF;

      INSERT INTO public.participants (
        group_id, full_name, sex, age, date_of_birth, category, fee_snapshot, school
      ) VALUES (
        p_group_id, BTRIM(v_item->>'fullName'), v_item->>'sex', v_age,
        (CURRENT_DATE - MAKE_INTERVAL(YEARS => v_age))::DATE,
        v_category, v_fee, v_participant_school
      ) RETURNING id INTO v_participant_id;
      v_inserted_count := v_inserted_count + 1;
    END IF;

    v_kept_ids := ARRAY_APPEND(v_kept_ids, v_participant_id);
  END LOOP;

  UPDATE public.participants
  SET archived_at = NOW(), archived_by = auth.uid()
  WHERE group_id = p_group_id
    AND archived_at IS NULL
    AND NOT (id = ANY(v_kept_ids));
  GET DIAGNOSTICS v_archived_count = ROW_COUNT;

  INSERT INTO public.audit_logs (actor_id, action, table_name, record_id, details)
  VALUES (
    auth.uid(),
    'UPDATE_CONTINGENT',
    'registration_groups',
    p_group_id::TEXT,
    JSONB_BUILD_OBJECT(
      'group_ref_no', v_group_ref_no,
      'participants_added', v_inserted_count,
      'participants_updated', v_updated_count,
      'participants_archived', v_archived_count
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_registration_group(UUID, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_registration_group(UUID, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated;

COMMIT;
