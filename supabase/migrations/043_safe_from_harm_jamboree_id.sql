BEGIN;

CREATE OR REPLACE FUNCTION public.search_registration_id(p_id_number TEXT)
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

COMMIT;