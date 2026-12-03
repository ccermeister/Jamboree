BEGIN;

ALTER TABLE public.palaro_registrations
  ADD COLUMN IF NOT EXISTS division TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS district TEXT NOT NULL DEFAULT '';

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

    INSERT INTO public.palaro_registrations (
      division, district, full_name, age, sex, category, school, fee_snapshot,
      payment_method, payment_reference, registered_by
    ) VALUES (
      BTRIM(p_division), BTRIM(p_district), v_full_name, v_age, v_sex, v_category, v_school, v_fee,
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
        'full_name', v_registration.full_name,
        'division', v_registration.division,
        'district', v_registration.district,
        'category', v_registration.category,
        'fee', v_registration.fee_snapshot,
        'payment_method', v_registration.payment_method
      )
    );

    v_participant_count := v_participant_count + 1;
    v_total_collected := v_total_collected + v_fee;
  END LOOP;

  RETURN JSONB_BUILD_OBJECT(
    'participant_count', v_participant_count,
    'total_collected', v_total_collected
  );
END;
$$;

REVOKE ALL ON FUNCTION public.register_palaro_participants(JSONB, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.register_palaro_participants(TEXT, TEXT, JSONB, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_palaro_participants(TEXT, TEXT, JSONB, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.register_palaro_participant(TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

COMMIT;
