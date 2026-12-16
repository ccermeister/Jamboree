BEGIN;

ALTER TABLE public.palaro_registrations
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS archived_by UUID REFERENCES public.user_profiles(id);

CREATE OR REPLACE FUNCTION public.update_palaro_registration_group(
  p_group_id UUID,
  p_division TEXT,
  p_district TEXT,
  p_payment_method TEXT,
  p_payment_reference TEXT,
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
  v_category TEXT;
  v_school TEXT;
  v_fee NUMERIC(12,2);
  v_next_code INTEGER;
  v_inserted_count INTEGER := 0;
  v_updated_count INTEGER := 0;
  v_archived_count INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() IS DISTINCT FROM 'System Administrator' THEN
    RAISE EXCEPTION 'Only System Administrators can edit Palaro registrations.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived'
  ) THEN
    RAISE EXCEPTION 'Jamboree is Archived; registrations are locked.';
  END IF;
  IF NULLIF(BTRIM(p_division), '') IS NULL
     OR NULLIF(BTRIM(p_district), '') IS NULL THEN
    RAISE EXCEPTION 'Division and district are required.';
  END IF;
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('Cash', 'Bank Transfer', 'GCash') THEN
    RAISE EXCEPTION 'Choose a valid Palaro payment method.';
  END IF;
  IF JSONB_TYPEOF(p_participants) IS DISTINCT FROM 'array'
     OR JSONB_ARRAY_LENGTH(p_participants) = 0 THEN
    RAISE EXCEPTION 'A Palaro registration must have at least one active participant.';
  END IF;

  SELECT group_ref_no INTO v_group_ref_no
  FROM public.palaro_registration_groups
  WHERE id = p_group_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This Palaro registration does not exist.';
  END IF;

  UPDATE public.palaro_registration_groups
  SET division = BTRIM(p_division),
      district = BTRIM(p_district),
      payment_method = p_payment_method,
      payment_reference = NULLIF(BTRIM(p_payment_reference), '')
  WHERE id = p_group_id;

  SELECT COALESCE(MAX(SPLIT_PART(participant_code, '-', 3)::INTEGER), 0)
  INTO v_next_code
  FROM public.palaro_registrations
  WHERE group_id = p_group_id;

  FOR v_item IN SELECT VALUE FROM JSONB_ARRAY_ELEMENTS(p_participants)
  LOOP
    v_sex := v_item->>'sex';
    v_category := v_item->>'category';
    v_school := COALESCE(NULLIF(BTRIM(v_item->>'school'), ''), '');

    BEGIN
      v_age := (v_item->>'age')::INTEGER;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Participant age must be a whole number from 0 to 120.';
    END;

    IF NULLIF(BTRIM(v_item->>'fullName'), '') IS NULL
       OR v_age IS NULL OR v_age NOT BETWEEN 0 AND 120
       OR v_sex IS NULL OR v_sex NOT IN ('Male', 'Female')
       OR v_category IS NULL OR v_category NOT IN ('Kid Scouts', 'Kab Scouts', 'Kawan Leader', 'Langkay Leader') THEN
      RAISE EXCEPTION 'Each participant needs a valid name, age, gender, and section.';
    END IF;

    IF NULLIF(BTRIM(v_item->>'id'), '') IS NOT NULL THEN
      BEGIN
        v_participant_id := (v_item->>'id')::UUID;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'The participant list contains an invalid record.';
      END;
      IF v_participant_id = ANY(v_kept_ids) THEN
        RAISE EXCEPTION 'The participant list contains a duplicate record.';
      END IF;

      UPDATE public.palaro_registrations
      SET division = BTRIM(p_division),
          district = BTRIM(p_district),
          full_name = BTRIM(v_item->>'fullName'),
          age = v_age,
          sex = v_sex,
          category = v_category,
          school = v_school,
          payment_method = p_payment_method,
          payment_reference = NULLIF(BTRIM(p_payment_reference), '')
      WHERE id = v_participant_id
        AND group_id = p_group_id
        AND archived_at IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'A participant does not belong to this active Palaro registration.';
      END IF;
      v_updated_count := v_updated_count + 1;
    ELSE
      SELECT amount INTO v_fee
      FROM public.palaro_fee_rates
      WHERE category = v_category;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'No Palaro registration rate is configured for category %.', v_category;
      END IF;

      v_next_code := v_next_code + 1;
      INSERT INTO public.palaro_registrations (
        group_id, participant_code, division, district, full_name, age, sex, category,
        school, fee_snapshot, payment_method, payment_reference, registered_by
      ) VALUES (
        p_group_id,
        v_group_ref_no || '-' || LPAD(v_next_code::TEXT, 4, '0'),
        BTRIM(p_division), BTRIM(p_district), BTRIM(v_item->>'fullName'), v_age,
        v_sex, v_category, v_school, v_fee, p_payment_method,
        NULLIF(BTRIM(p_payment_reference), ''), auth.uid()
      ) RETURNING id INTO v_participant_id;
      v_inserted_count := v_inserted_count + 1;
    END IF;

    v_kept_ids := ARRAY_APPEND(v_kept_ids, v_participant_id);
  END LOOP;

  UPDATE public.palaro_registrations
  SET archived_at = NOW(), archived_by = auth.uid()
  WHERE group_id = p_group_id
    AND archived_at IS NULL
    AND NOT (id = ANY(v_kept_ids));
  GET DIAGNOSTICS v_archived_count = ROW_COUNT;

  INSERT INTO public.audit_logs (actor_id, action, table_name, record_id, details)
  VALUES (
    auth.uid(),
    'UPDATE_PALARO_REGISTRATION',
    'palaro_registration_groups',
    p_group_id::TEXT,
    JSONB_BUILD_OBJECT(
      'registration_ref_no', v_group_ref_no,
      'participants_added', v_inserted_count,
      'participants_updated', v_updated_count,
      'participants_archived', v_archived_count
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_palaro_registration_group(UUID, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_palaro_registration_group(UUID, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.lookup_palaro_participant(p_participant_code TEXT)
RETURNS TABLE (
  id_number TEXT,
  record_type TEXT,
  full_name TEXT,
  designation TEXT,
  category TEXT,
  district TEXT,
  car_pass_issued BOOLEAN,
  car_pass_deactivated BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    registration.participant_code,
    'Participant'::TEXT,
    registration.full_name,
    NULL::TEXT,
    registration.category,
    registration.district,
    FALSE,
    FALSE
  FROM public.palaro_registrations AS registration
  WHERE UPPER(registration.participant_code) = UPPER(BTRIM(COALESCE(p_participant_code, '')))
    AND registration.archived_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.lookup_palaro_participant(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_palaro_participant(TEXT) TO anon, authenticated;

COMMIT;