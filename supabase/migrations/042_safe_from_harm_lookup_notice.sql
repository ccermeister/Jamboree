BEGIN;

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
  safe_from_harm BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id_number TEXT := UPPER(BTRIM(COALESCE(p_id_number, '')));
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
    group_row.district,
    FALSE,
    FALSE,
    EXISTS (
      SELECT 1
      FROM public.safe_from_harm_names AS flagged
      WHERE LOWER(REGEXP_REPLACE(BTRIM(flagged.full_name), '\s+', ' ', 'g')) =
        LOWER(REGEXP_REPLACE(BTRIM(participant.full_name), '\s+', ' ', 'g'))
    ) OR UPPER(participant.participant_code) = 'AGU-022-0029'
  FROM public.participants AS participant
  JOIN public.registration_groups AS group_row ON group_row.id = participant.group_id
  WHERE UPPER(participant.participant_code) = v_id_number
    AND participant.archived_at IS NULL
    AND group_row.archived_at IS NULL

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
      SELECT 1
      FROM public.safe_from_harm_names AS flagged
      WHERE LOWER(REGEXP_REPLACE(BTRIM(flagged.full_name), '\s+', ' ', 'g')) =
        LOWER(REGEXP_REPLACE(BTRIM(staff.full_name), '\s+', ' ', 'g'))
    )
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
      SELECT 1
      FROM public.safe_from_harm_names AS flagged
      WHERE LOWER(REGEXP_REPLACE(BTRIM(flagged.full_name), '\s+', ' ', 'g')) =
        LOWER(REGEXP_REPLACE(BTRIM(service_team.full_name), '\s+', ' ', 'g'))
    )
  FROM public.service_team_members AS service_team
  WHERE service_team.id_number = v_id_number;
END;
$$;

REVOKE ALL ON FUNCTION public.search_registration_id(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_registration_id(TEXT) TO anon, authenticated;

DROP FUNCTION public.lookup_palaro_participant(TEXT);

CREATE FUNCTION public.lookup_palaro_participant(p_participant_code TEXT)
RETURNS TABLE (
  id_number TEXT,
  record_type TEXT,
  full_name TEXT,
  designation TEXT,
  category TEXT,
  district TEXT,
  car_pass_issued BOOLEAN,
  car_pass_deactivated BOOLEAN,
  safe_from_harm BOOLEAN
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
    FALSE,
    EXISTS (
      SELECT 1
      FROM public.safe_from_harm_names AS flagged
      WHERE LOWER(REGEXP_REPLACE(BTRIM(flagged.full_name), '\s+', ' ', 'g')) =
        LOWER(REGEXP_REPLACE(BTRIM(registration.full_name), '\s+', ' ', 'g'))
    )
  FROM public.palaro_registrations AS registration
  WHERE UPPER(registration.participant_code) = UPPER(BTRIM(COALESCE(p_participant_code, '')))
    AND registration.archived_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.lookup_palaro_participant(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_palaro_participant(TEXT) TO anon, authenticated;

COMMIT;