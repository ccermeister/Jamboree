BEGIN;

ALTER TABLE public.accompanying_adult_car_passes
  ALTER COLUMN scout_participant_codes SET DEFAULT ARRAY[]::TEXT[],
  DROP CONSTRAINT IF EXISTS accompanying_adult_car_passes_scout_participant_codes_check;

CREATE OR REPLACE FUNCTION public.create_accompanying_adult_car_pass(
  p_full_name TEXT,
  p_contact_number TEXT,
  p_vehicle_plate TEXT,
  p_scout_participant_codes TEXT[]
) RETURNS public.accompanying_adult_car_passes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_codes TEXT[];
  v_pass public.accompanying_adult_car_passes%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL
     OR public.current_user_role() IS NULL
     OR public.current_user_role() NOT IN ('System Administrator', 'Registration Personnel') THEN
    RAISE EXCEPTION 'Only Registration Personnel or a System Administrator can register accompanying adults.';
  END IF;
  IF NULLIF(BTRIM(p_full_name), '') IS NULL
     OR LENGTH(BTRIM(p_full_name)) > 160
     OR NULLIF(BTRIM(p_vehicle_plate), '') IS NULL
     OR LENGTH(BTRIM(p_vehicle_plate)) > 32 THEN
    RAISE EXCEPTION 'Enter the adult name and vehicle plate.';
  END IF;

  SELECT COALESCE(ARRAY_AGG(DISTINCT UPPER(BTRIM(code)) ORDER BY UPPER(BTRIM(code))), ARRAY[]::TEXT[])
  INTO v_codes
  FROM UNNEST(COALESCE(p_scout_participant_codes, ARRAY[]::TEXT[])) AS selected(code)
  WHERE NULLIF(BTRIM(code), '') IS NOT NULL;

  IF EXISTS (
    SELECT 1
    FROM UNNEST(v_codes) AS selected(code)
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.participants AS participant
      JOIN public.registration_groups AS registration_group
        ON registration_group.id = participant.group_id
      WHERE UPPER(participant.participant_code) = selected.code
        AND participant.archived_at IS NULL
        AND registration_group.archived_at IS NULL
    )
  ) THEN
    RAISE EXCEPTION 'One or more selected scout IDs are not active registrations.';
  END IF;

  INSERT INTO public.accompanying_adult_car_passes (
    pass_code, full_name, contact_number, vehicle_plate,
    scout_participant_codes, created_at, updated_at
  ) VALUES (
    'AAD-' || LPAD(NEXTVAL('public.accompanying_adult_pass_seq')::TEXT, 6, '0'),
    BTRIM(p_full_name), NULLIF(BTRIM(p_contact_number), ''),
    UPPER(BTRIM(p_vehicle_plate)), v_codes, NOW(), NOW()
  ) RETURNING * INTO v_pass;

  INSERT INTO public.audit_logs (actor_id, action, table_name, record_id, details)
  VALUES (
    auth.uid(),
    'ACCOMPANYING_ADULT_REGISTERED',
    'accompanying_adult_car_passes',
    v_pass.id::TEXT,
    JSONB_BUILD_OBJECT(
      'pass_code', v_pass.pass_code,
      'full_name', v_pass.full_name,
      'scout_participant_codes', v_pass.scout_participant_codes,
      'vehicle_plate', v_pass.vehicle_plate
    )
  );

  RETURN v_pass;
END;
$$;

REVOKE ALL ON FUNCTION public.create_accompanying_adult_car_pass(TEXT, TEXT, TEXT, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_accompanying_adult_car_pass(TEXT, TEXT, TEXT, TEXT[]) TO authenticated;

COMMIT;