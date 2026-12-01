BEGIN;

UPDATE public.registration_groups
SET group_ref_no = 'MIGRATING-' || id::TEXT;

WITH numbered_groups AS (
  SELECT
    id,
    ROW_NUMBER() OVER (ORDER BY created_at, id) AS group_number
  FROM public.registration_groups
)
UPDATE public.registration_groups AS registration_group
SET group_ref_no = 'AGU-' ||
  LPAD(
    numbered_groups.group_number::TEXT,
    GREATEST(3, LENGTH(numbered_groups.group_number::TEXT)),
    '0'
  )
FROM numbered_groups
WHERE numbered_groups.id = registration_group.id;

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
      group_id, full_name, sex, age, date_of_birth, category, fee_snapshot
    ) VALUES (
      v_group_id, BTRIM(v_member->>'fullName'), v_sex, v_age,
      (CURRENT_DATE - MAKE_INTERVAL(YEARS => v_age))::DATE,
      v_category, v_fee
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

COMMIT;
