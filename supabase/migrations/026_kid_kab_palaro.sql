BEGIN;

CREATE TABLE public.palaro_fee_rates (
  category TEXT PRIMARY KEY CHECK (category IN ('Kid Scouts', 'Kab Scouts', 'Kawan Leader', 'Langkay Leader')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.palaro_fee_rates (category, amount)
VALUES
  ('Kid Scouts', 200),
  ('Kab Scouts', 200),
  ('Kawan Leader', 200),
  ('Langkay Leader', 200)
ON CONFLICT (category) DO NOTHING;

CREATE TABLE public.palaro_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL CHECK (NULLIF(BTRIM(full_name), '') IS NOT NULL),
  age INTEGER NOT NULL CHECK (age BETWEEN 0 AND 120),
  sex TEXT NOT NULL CHECK (sex IN ('Male', 'Female')),
  category TEXT NOT NULL CHECK (category IN ('Kid Scouts', 'Kab Scouts', 'Kawan Leader', 'Langkay Leader')),
  fee_snapshot NUMERIC(12,2) NOT NULL CHECK (fee_snapshot >= 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('Cash', 'Bank Transfer', 'GCash')),
  payment_reference TEXT,
  registration_date DATE NOT NULL DEFAULT CURRENT_DATE,
  registered_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_palaro_registrations_created_at
  ON public.palaro_registrations (created_at DESC);
CREATE INDEX idx_palaro_registrations_category
  ON public.palaro_registrations (category);

ALTER TABLE public.palaro_fee_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.palaro_registrations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users read Palaro fee rates"
  ON public.palaro_fee_rates FOR SELECT TO authenticated USING (true);
CREATE POLICY "System Administrators insert Palaro fee rates"
  ON public.palaro_fee_rates FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() = 'System Administrator');
CREATE POLICY "System Administrators update Palaro fee rates"
  ON public.palaro_fee_rates FOR UPDATE TO authenticated
  USING (public.current_user_role() = 'System Administrator')
  WITH CHECK (public.current_user_role() = 'System Administrator');
CREATE POLICY "Authenticated users read Palaro registrations"
  ON public.palaro_registrations FOR SELECT TO authenticated USING (true);

GRANT SELECT ON TABLE public.palaro_fee_rates, public.palaro_registrations TO authenticated;
GRANT INSERT, UPDATE ON TABLE public.palaro_fee_rates TO authenticated;

CREATE OR REPLACE FUNCTION public.register_palaro_participant(
  p_full_name TEXT,
  p_age INTEGER,
  p_sex TEXT,
  p_category TEXT,
  p_payment_method TEXT,
  p_payment_reference TEXT DEFAULT NULL
) RETURNS public.palaro_registrations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_fee NUMERIC(12,2);
  v_registration public.palaro_registrations%ROWTYPE;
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
  IF NULLIF(BTRIM(p_full_name), '') IS NULL
     OR p_age IS NULL
     OR p_age NOT BETWEEN 0 AND 120
     OR p_sex NOT IN ('Male', 'Female')
     OR p_category NOT IN ('Kid Scouts', 'Kab Scouts', 'Kawan Leader', 'Langkay Leader')
     OR p_payment_method NOT IN ('Cash', 'Bank Transfer', 'GCash') THEN
    RAISE EXCEPTION 'Enter valid Palaro participant and payment details.';
  END IF;

  SELECT amount INTO v_fee
  FROM public.palaro_fee_rates
  WHERE category = p_category;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No Palaro registration rate is configured for category %.', p_category;
  END IF;

  INSERT INTO public.palaro_registrations (
    full_name, age, sex, category, fee_snapshot,
    payment_method, payment_reference, registered_by
  ) VALUES (
    BTRIM(p_full_name), p_age, p_sex, p_category, v_fee,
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
      'category', v_registration.category,
      'fee', v_registration.fee_snapshot,
      'payment_method', v_registration.payment_method
    )
  );

  RETURN v_registration;
END;
$$;

REVOKE ALL ON FUNCTION public.register_palaro_participant(TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_palaro_participant(TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT) TO authenticated;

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
  DELETE FROM public.crv_vouchers WHERE TRUE;
  UPDATE public.cash_accounts SET current_balance = 0, updated_at = NOW() WHERE TRUE;

  PERFORM SETVAL('public.registration_group_ref_seq', 1, FALSE);
END;
$$;

REVOKE ALL ON FUNCTION public.reset_jamboree_records() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_jamboree_records() TO authenticated;

COMMIT;
