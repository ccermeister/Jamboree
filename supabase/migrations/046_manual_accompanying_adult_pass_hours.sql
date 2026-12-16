BEGIN;

ALTER TABLE public.accompanying_adult_car_passes
  ADD COLUMN valid_from TIME NOT NULL DEFAULT TIME '18:00',
  ADD COLUMN valid_until TIME NOT NULL DEFAULT TIME '08:00',
  ADD CONSTRAINT accompanying_adult_pass_validity_times_differ
    CHECK (valid_from <> valid_until);

CREATE OR REPLACE FUNCTION public.set_accompanying_adult_car_pass_validity(
  p_pass_id UUID,
  p_valid_from TIME,
  p_valid_until TIME
) RETURNS public.accompanying_adult_car_passes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pass public.accompanying_adult_car_passes%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() IS DISTINCT FROM 'System Administrator' THEN
    RAISE EXCEPTION 'Only a System Administrator can change accompanying adult Car Pass validity hours.';
  END IF;
  IF p_valid_from IS NULL OR p_valid_until IS NULL OR p_valid_from = p_valid_until THEN
    RAISE EXCEPTION 'Choose different start and end times for the valid window.';
  END IF;

  UPDATE public.accompanying_adult_car_passes
  SET valid_from = p_valid_from,
      valid_until = p_valid_until,
      updated_at = NOW()
  WHERE id = p_pass_id
  RETURNING * INTO v_pass;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Accompanying adult pass was not found.';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, table_name, record_id, details)
  VALUES (
    auth.uid(),
    'ADULT_CAR_PASS_VALIDITY_UPDATED',
    'accompanying_adult_car_passes',
    v_pass.id::TEXT,
    JSONB_BUILD_OBJECT(
      'pass_code', v_pass.pass_code,
      'valid_from', v_pass.valid_from,
      'valid_until', v_pass.valid_until
    )
  );
  RETURN v_pass;
END;
$$;

REVOKE ALL ON FUNCTION public.set_accompanying_adult_car_pass_validity(UUID, TIME, TIME) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_accompanying_adult_car_pass_validity(UUID, TIME, TIME) TO authenticated;

DROP FUNCTION public.search_registration_id(TEXT);

CREATE FUNCTION public.search_registration_id(p_id_number TEXT)
RETURNS TABLE (
  id_number TEXT,
  record_type TEXT,
  full_name TEXT,
  designation TEXT,
  category TEXT,
  district TEXT,
  car_pass_issued BOOLEAN,
  car_pass_deactivated BOOLEAN,
  safe_from_harm BOOLEAN,
  car_pass_restricted BOOLEAN,
  car_pass_restriction_exempt BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id_number TEXT := UPPER(BTRIM(COALESCE(p_id_number, '')));
  v_local_time TIME := (NOW() AT TIME ZONE 'Asia/Manila')::TIME;
BEGIN
  IF LENGTH(v_id_number) NOT BETWEEN 1 AND 64 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    participant.participant_code,
    'Participant'::TEXT,
    participant.full_name,
    NULL::TEXT,
    participant.category::TEXT,
    registration_group.district,
    FALSE,
    FALSE,
    EXISTS (
      SELECT 1 FROM public.safe_from_harm_names AS flagged
      WHERE LOWER(REGEXP_REPLACE(BTRIM(flagged.full_name), '\s+', ' ', 'g')) =
        LOWER(REGEXP_REPLACE(BTRIM(participant.full_name), '\s+', ' ', 'g'))
    ) OR UPPER(participant.participant_code) = 'AGU-022-0029',
    FALSE,
    FALSE
  FROM public.participants AS participant
  JOIN public.registration_groups AS registration_group ON registration_group.id = participant.group_id
  WHERE UPPER(participant.participant_code) = v_id_number
    AND participant.archived_at IS NULL
    AND registration_group.archived_at IS NULL

  UNION ALL

  SELECT
    staff.id_number,
    'Staff'::TEXT,
    staff.full_name,
    staff.designation,
    NULL::TEXT,
    NULL::TEXT,
    staff.car_pass_issued,
    staff.car_pass_deactivated,
    EXISTS (
      SELECT 1 FROM public.safe_from_harm_names AS flagged
      WHERE LOWER(REGEXP_REPLACE(BTRIM(flagged.full_name), '\s+', ' ', 'g')) =
        LOWER(REGEXP_REPLACE(BTRIM(staff.full_name), '\s+', ' ', 'g'))
    ),
    FALSE,
    FALSE
  FROM public.staff_members AS staff
  WHERE staff.id_number = v_id_number

  UNION ALL

  SELECT
    service_team.id_number,
    'Service Team'::TEXT,
    service_team.full_name,
    service_team.designation,
    NULL::TEXT,
    NULL::TEXT,
    FALSE,
    FALSE,
    EXISTS (
      SELECT 1 FROM public.safe_from_harm_names AS flagged
      WHERE LOWER(REGEXP_REPLACE(BTRIM(flagged.full_name), '\s+', ' ', 'g')) =
        LOWER(REGEXP_REPLACE(BTRIM(service_team.full_name), '\s+', ' ', 'g'))
    ),
    FALSE,
    FALSE
  FROM public.service_team_members AS service_team
  WHERE service_team.id_number = v_id_number

  UNION ALL

  SELECT
    adult.pass_code,
    'Accompanying Adult'::TEXT,
    adult.full_name,
    CASE
      WHEN adult.restriction_exempt THEN 'Time restriction lifted by System Administrator'
      ELSE 'Car Pass valid ' || TO_CHAR(adult.valid_from, 'HH12:MI AM') || '–' || TO_CHAR(adult.valid_until, 'HH12:MI AM') || ' daily'
    END,
    NULL::TEXT,
    NULL::TEXT,
    adult.car_pass_issued,
    FALSE,
    FALSE,
    adult.car_pass_issued
      AND NOT adult.restriction_exempt
      AND CASE
        WHEN adult.valid_from < adult.valid_until THEN
          v_local_time < adult.valid_from OR v_local_time >= adult.valid_until
        ELSE
          v_local_time < adult.valid_from AND v_local_time >= adult.valid_until
      END,
    adult.restriction_exempt
  FROM public.accompanying_adult_car_passes AS adult
  WHERE adult.pass_code = v_id_number;
END;
$$;

REVOKE ALL ON FUNCTION public.search_registration_id(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_registration_id(TEXT) TO anon, authenticated;

COMMIT;