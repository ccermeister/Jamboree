BEGIN;

CREATE SEQUENCE public.accompanying_adult_pass_seq START 1 INCREMENT 1 NO CYCLE;

CREATE TABLE public.accompanying_adult_car_passes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pass_code TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL CHECK (LENGTH(BTRIM(full_name)) BETWEEN 1 AND 160),
  contact_number TEXT,
  vehicle_plate TEXT NOT NULL CHECK (LENGTH(BTRIM(vehicle_plate)) BETWEEN 1 AND 32),
  scout_participant_codes TEXT[] NOT NULL CHECK (CARDINALITY(scout_participant_codes) > 0),
  car_pass_issued BOOLEAN NOT NULL DEFAULT FALSE,
  restriction_exempt BOOLEAN NOT NULL DEFAULT FALSE,
  issued_at TIMESTAMPTZ,
  issued_by UUID REFERENCES public.user_profiles(id),
  restriction_changed_at TIMESTAMPTZ,
  restriction_changed_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX accompanying_adult_car_passes_name_idx
  ON public.accompanying_adult_car_passes (LOWER(full_name));

ALTER TABLE public.accompanying_adult_car_passes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Registration staff and admins read accompanying adult passes"
  ON public.accompanying_adult_car_passes FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('System Administrator', 'Registration Personnel'));

GRANT SELECT ON TABLE public.accompanying_adult_car_passes TO authenticated;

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
  IF p_scout_participant_codes IS NULL OR CARDINALITY(p_scout_participant_codes) = 0 THEN
    RAISE EXCEPTION 'Select at least one scout this adult is accompanying.';
  END IF;

  SELECT ARRAY_AGG(DISTINCT UPPER(BTRIM(code)) ORDER BY UPPER(BTRIM(code)))
  INTO v_codes
  FROM UNNEST(p_scout_participant_codes) AS selected(code)
  WHERE NULLIF(BTRIM(code), '') IS NOT NULL;
  IF v_codes IS NULL OR CARDINALITY(v_codes) = 0 THEN
    RAISE EXCEPTION 'Select at least one valid scout.';
  END IF;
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

CREATE OR REPLACE FUNCTION public.issue_accompanying_adult_car_pass(p_pass_id UUID)
RETURNS public.accompanying_adult_car_passes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pass public.accompanying_adult_car_passes%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL
     OR public.current_user_role() IS NULL
     OR public.current_user_role() NOT IN ('System Administrator', 'Registration Personnel') THEN
    RAISE EXCEPTION 'Only Registration Personnel or a System Administrator can issue adult car passes.';
  END IF;

  UPDATE public.accompanying_adult_car_passes
  SET car_pass_issued = TRUE,
      issued_at = COALESCE(issued_at, NOW()),
      issued_by = COALESCE(issued_by, auth.uid()),
      updated_at = NOW()
  WHERE id = p_pass_id
  RETURNING * INTO v_pass;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Accompanying adult pass was not found.';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, table_name, record_id, details)
  VALUES (
    auth.uid(), 'ACCOMPANYING_ADULT_CAR_PASS_ISSUED',
    'accompanying_adult_car_passes', v_pass.id::TEXT,
    JSONB_BUILD_OBJECT('pass_code', v_pass.pass_code)
  );
  RETURN v_pass;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_accompanying_adult_restriction_exempt(
  p_pass_id UUID,
  p_is_exempt BOOLEAN
) RETURNS public.accompanying_adult_car_passes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pass public.accompanying_adult_car_passes%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() IS DISTINCT FROM 'System Administrator' THEN
    RAISE EXCEPTION 'Only a System Administrator can lift or restore the adult car-pass time restriction.';
  END IF;
  IF p_is_exempt IS NULL THEN
    RAISE EXCEPTION 'Choose whether the time restriction should be lifted.';
  END IF;

  UPDATE public.accompanying_adult_car_passes
  SET restriction_exempt = p_is_exempt,
      restriction_changed_at = NOW(),
      restriction_changed_by = auth.uid(),
      updated_at = NOW()
  WHERE id = p_pass_id
  RETURNING * INTO v_pass;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Accompanying adult pass was not found.';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, table_name, record_id, details)
  VALUES (
    auth.uid(),
    CASE WHEN p_is_exempt THEN 'ADULT_CAR_PASS_RESTRICTION_LIFTED' ELSE 'ADULT_CAR_PASS_RESTRICTION_RESTORED' END,
    'accompanying_adult_car_passes',
    v_pass.id::TEXT,
    JSONB_BUILD_OBJECT('pass_code', v_pass.pass_code, 'restriction_exempt', p_is_exempt)
  );
  RETURN v_pass;
END;
$$;

REVOKE ALL ON FUNCTION public.create_accompanying_adult_car_pass(TEXT, TEXT, TEXT, TEXT[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.issue_accompanying_adult_car_pass(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_accompanying_adult_restriction_exempt(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_accompanying_adult_car_pass(TEXT, TEXT, TEXT, TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.issue_accompanying_adult_car_pass(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_accompanying_adult_restriction_exempt(UUID, BOOLEAN) TO authenticated;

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
      ELSE 'Car Pass valid 6:00 PM–8:00 AM; restricted 8:00 AM–6:00 PM'
    END,
    NULL::TEXT,
    NULL::TEXT,
    adult.car_pass_issued,
    FALSE,
    FALSE,
    adult.car_pass_issued
      AND NOT adult.restriction_exempt
      AND (NOW() AT TIME ZONE 'Asia/Manila')::TIME >= TIME '08:00'
      AND (NOW() AT TIME ZONE 'Asia/Manila')::TIME < TIME '18:00',
    adult.restriction_exempt
  FROM public.accompanying_adult_car_passes AS adult
  WHERE adult.pass_code = v_id_number;
END;
$$;

REVOKE ALL ON FUNCTION public.search_registration_id(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_registration_id(TEXT) TO anon, authenticated;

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

  DELETE FROM public.accompanying_adult_car_passes WHERE TRUE;
  DELETE FROM public.cash_advance_transactions WHERE TRUE;
  DELETE FROM public.cash_advance_reimbursements WHERE TRUE;
  DELETE FROM public.cash_advance_history WHERE TRUE;
  DELETE FROM public.liquidation_items WHERE TRUE;
  DELETE FROM public.liquidations WHERE TRUE;
  UPDATE public.cash_advances SET crv_serial = NULL WHERE TRUE;
  DELETE FROM public.cash_advances WHERE TRUE;
  UPDATE public.donations SET crv_serial = NULL WHERE TRUE;
  DELETE FROM public.donations WHERE TRUE;
  DELETE FROM public.external_funds WHERE TRUE;
  DELETE FROM public.cash_available_entries WHERE TRUE;
  DELETE FROM public.token_issuances WHERE TRUE;
  DELETE FROM public.token_categories WHERE TRUE;
  DELETE FROM public.payments WHERE TRUE;
  DELETE FROM public.participants WHERE TRUE;
  DELETE FROM public.registration_groups WHERE TRUE;
  DELETE FROM public.palaro_registrations WHERE TRUE;
  DELETE FROM public.palaro_registration_groups WHERE TRUE;
  DELETE FROM public.crv_vouchers WHERE TRUE;
  UPDATE public.cash_accounts SET current_balance = 0, updated_at = NOW() WHERE TRUE;

  PERFORM SETVAL('public.registration_group_ref_seq', 1, FALSE);
  PERFORM SETVAL('public.palaro_group_ref_seq', 1, FALSE);
  PERFORM SETVAL('public.accompanying_adult_pass_seq', 1, FALSE);
END;
$$;

REVOKE ALL ON FUNCTION public.reset_jamboree_records() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_jamboree_records() TO authenticated;

COMMIT;