BEGIN;

CREATE SEQUENCE public.palaro_group_ref_seq START 1 INCREMENT 1 NO CYCLE;

CREATE TABLE public.palaro_registration_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_ref_no TEXT UNIQUE NOT NULL,
  division TEXT NOT NULL,
  district TEXT NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('Cash', 'Bank Transfer', 'GCash')),
  payment_reference TEXT,
  registration_date DATE NOT NULL DEFAULT CURRENT_DATE,
  registered_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.palaro_registrations
  ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES public.palaro_registration_groups(id),
  ADD COLUMN IF NOT EXISTS participant_code TEXT UNIQUE;

DO $$
DECLARE
  v_registration RECORD;
  v_group_id UUID;
  v_group_ref_no TEXT;
BEGIN
  FOR v_registration IN
    SELECT *
    FROM public.palaro_registrations
    WHERE group_id IS NULL
    ORDER BY created_at, id
  LOOP
    v_group_ref_no := 'PAL-' || LPAD(NEXTVAL('public.palaro_group_ref_seq')::TEXT, 3, '0');

    INSERT INTO public.palaro_registration_groups (
      group_ref_no, division, district, payment_method, payment_reference,
      registration_date, registered_by
    ) VALUES (
      v_group_ref_no,
      COALESCE(NULLIF(BTRIM(v_registration.division), ''), 'Unspecified Division'),
      COALESCE(NULLIF(BTRIM(v_registration.district), ''), 'Unspecified District'),
      v_registration.payment_method,
      v_registration.payment_reference,
      v_registration.registration_date,
      v_registration.registered_by
    )
    RETURNING id INTO v_group_id;

    UPDATE public.palaro_registrations
    SET group_id = v_group_id,
        participant_code = v_group_ref_no || '-0001'
    WHERE id = v_registration.id;
  END LOOP;
END;
$$;

ALTER TABLE public.palaro_registrations
  ALTER COLUMN group_id SET NOT NULL,
  ALTER COLUMN participant_code SET NOT NULL;

CREATE INDEX idx_palaro_registration_groups_created_at
  ON public.palaro_registration_groups (created_at DESC);
CREATE INDEX idx_palaro_registrations_group
  ON public.palaro_registrations (group_id);

ALTER TABLE public.palaro_registration_groups ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users read Palaro registration groups"
  ON public.palaro_registration_groups FOR SELECT TO authenticated USING (true);

GRANT SELECT ON TABLE public.palaro_registration_groups TO authenticated;

CREATE OR REPLACE FUNCTION public.register_palaro_participants(
  p_division TEXT,
  p_district TEXT,
  p_participants JSONB,
  p_payment_method TEXT,
  p_payment_reference TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item JSONB;
  v_full_name TEXT;
  v_age INTEGER;
  v_sex TEXT;
  v_category TEXT;
  v_school TEXT;
  v_fee NUMERIC(12,2);
  v_registration public.palaro_registrations%ROWTYPE;
  v_group_id UUID;
  v_group_ref_no TEXT;
  v_participant_code TEXT;
  v_participant_count INTEGER := 0;
  v_total_collected NUMERIC(12,2) := 0;
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() NOT IN (
    'System Administrator', 'Registration Personnel'
  ) THEN
    RAISE EXCEPTION 'Palaro registration access denied.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived'
  ) THEN
    RAISE EXCEPTION 'Jamboree is Archived; new registrations are locked.';
  END IF;
  IF NULLIF(BTRIM(p_division), '') IS NULL OR NULLIF(BTRIM(p_district), '') IS NULL THEN
    RAISE EXCEPTION 'Division and district are required for Palaro registration.';
  END IF;
  IF JSONB_TYPEOF(p_participants) IS DISTINCT FROM 'array'
     OR JSONB_ARRAY_LENGTH(p_participants) = 0 THEN
    RAISE EXCEPTION 'Add at least one valid Palaro participant.';
  END IF;
  IF p_payment_method IS NULL
     OR p_payment_method NOT IN ('Cash', 'Bank Transfer', 'GCash') THEN
    RAISE EXCEPTION 'Choose a valid Palaro payment method.';
  END IF;

  v_group_ref_no := 'PAL-' || LPAD(NEXTVAL('public.palaro_group_ref_seq')::TEXT, 3, '0');
  INSERT INTO public.palaro_registration_groups (
    group_ref_no, division, district, payment_method, payment_reference, registered_by
  ) VALUES (
    v_group_ref_no, BTRIM(p_division), BTRIM(p_district), p_payment_method,
    NULLIF(BTRIM(p_payment_reference), ''), auth.uid()
  )
  RETURNING id INTO v_group_id;

  FOR v_item IN SELECT VALUE FROM JSONB_ARRAY_ELEMENTS(p_participants)
  LOOP
    v_full_name := NULLIF(BTRIM(v_item->>'fullName'), '');
    v_sex := v_item->>'sex';
    v_category := v_item->>'category';
    v_school := COALESCE(NULLIF(BTRIM(v_item->>'school'), ''), '');

    BEGIN
      v_age := (v_item->>'age')::INTEGER;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Each participant must have a whole-number age from 0 to 120.';
    END;

    IF v_full_name IS NULL
       OR v_age IS NULL
       OR v_age NOT BETWEEN 0 AND 120
       OR v_sex IS NULL
       OR v_sex NOT IN ('Male', 'Female')
       OR v_category IS NULL
       OR v_category NOT IN ('Kid Scouts', 'Kab Scouts', 'Kawan Leader', 'Langkay Leader') THEN
      RAISE EXCEPTION 'Each participant needs a valid name, age, gender, and section.';
    END IF;

    SELECT amount INTO v_fee
    FROM public.palaro_fee_rates
    WHERE category = v_category;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'No Palaro registration rate is configured for category %.', v_category;
    END IF;

    v_participant_count := v_participant_count + 1;
    v_participant_code := v_group_ref_no || '-' || LPAD(v_participant_count::TEXT, 4, '0');

    INSERT INTO public.palaro_registrations (
      group_id, participant_code, division, district, full_name, age, sex, category,
      school, fee_snapshot, payment_method, payment_reference, registered_by
    ) VALUES (
      v_group_id, v_participant_code, BTRIM(p_division), BTRIM(p_district),
      v_full_name, v_age, v_sex, v_category, v_school, v_fee,
      p_payment_method, NULLIF(BTRIM(p_payment_reference), ''), auth.uid()
    )
    RETURNING * INTO v_registration;

    INSERT INTO public.audit_logs (actor_id, action, table_name, record_id, details)
    VALUES (
      auth.uid(),
      'REGISTER_PALARO_PARTICIPANT',
      'palaro_registrations',
      v_registration.id::TEXT,
      JSONB_BUILD_OBJECT(
        'registration_ref_no', v_group_ref_no,
        'participant_code', v_registration.participant_code,
        'full_name', v_registration.full_name,
        'division', v_registration.division,
        'district', v_registration.district,
        'category', v_registration.category,
        'fee', v_registration.fee_snapshot,
        'payment_method', v_registration.payment_method
      )
    );

    v_total_collected := v_total_collected + v_fee;
  END LOOP;

  RETURN JSONB_BUILD_OBJECT(
    'registration_ref_no', v_group_ref_no,
    'participant_count', v_participant_count,
    'total_collected', v_total_collected
  );
END;
$$;

REVOKE ALL ON FUNCTION public.register_palaro_participants(TEXT, TEXT, JSONB, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_palaro_participants(TEXT, TEXT, JSONB, TEXT, TEXT) TO authenticated;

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
END;
$$;

REVOKE ALL ON FUNCTION public.reset_jamboree_records() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_jamboree_records() TO authenticated;

COMMIT;
