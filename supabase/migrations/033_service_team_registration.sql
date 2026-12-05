BEGIN;

CREATE TABLE public.service_team_members (
  id_number TEXT PRIMARY KEY
    CHECK (id_number = UPPER(BTRIM(id_number)) AND LENGTH(id_number) BETWEEN 1 AND 64),
  full_name TEXT NOT NULL CHECK (LENGTH(BTRIM(full_name)) BETWEEN 1 AND 160),
  designation TEXT NOT NULL CHECK (LENGTH(BTRIM(designation)) BETWEEN 1 AND 160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.service_team_members ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Registration staff and admins read service team roster"
  ON public.service_team_members FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('System Administrator', 'Registration Personnel'));

CREATE POLICY "Registration staff and admins add service team roster"
  ON public.service_team_members FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('System Administrator', 'Registration Personnel'));

CREATE POLICY "Registration staff and admins update service team roster"
  ON public.service_team_members FOR UPDATE TO authenticated
  USING (public.current_user_role() IN ('System Administrator', 'Registration Personnel'))
  WITH CHECK (public.current_user_role() IN ('System Administrator', 'Registration Personnel'));

CREATE POLICY "Registration staff and admins delete service team roster"
  ON public.service_team_members FOR DELETE TO authenticated
  USING (public.current_user_role() IN ('System Administrator', 'Registration Personnel'));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.service_team_members TO authenticated;

CREATE OR REPLACE FUNCTION public.search_registration_id(p_id_number TEXT)
RETURNS TABLE (
  id_number TEXT,
  record_type TEXT,
  full_name TEXT,
  designation TEXT,
  category TEXT,
  district TEXT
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
    group_row.district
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
    NULL::TEXT
  FROM public.staff_members AS staff
  WHERE staff.id_number = v_id_number

  UNION ALL

  SELECT
    service_team.id_number,
    'Service Team'::TEXT,
    service_team.full_name,
    service_team.designation,
    NULL::TEXT,
    NULL::TEXT
  FROM public.service_team_members AS service_team
  WHERE service_team.id_number = v_id_number;
END;
$$;

REVOKE ALL ON FUNCTION public.search_registration_id(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_registration_id(TEXT) TO anon, authenticated;

COMMIT;
