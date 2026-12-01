BEGIN;

CREATE TABLE public.external_funds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fund_type TEXT NOT NULL CHECK (fund_type IN ('Council Funds', 'Donation Funds')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  source_reference TEXT NOT NULL CHECK (LENGTH(BTRIM(source_reference)) > 0),
  date_received DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'voided')),
  created_by UUID NOT NULL DEFAULT auth.uid() REFERENCES public.user_profiles(id),
  updated_by UUID REFERENCES public.user_profiles(id),
  voided_by UUID REFERENCES public.user_profiles(id),
  voided_at TIMESTAMPTZ,
  void_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT external_funds_void_state_check CHECK (
    (status = 'active' AND voided_at IS NULL AND voided_by IS NULL)
    OR (status = 'voided' AND voided_at IS NOT NULL AND voided_by IS NOT NULL)
  )
);

CREATE INDEX external_funds_status_type_date_idx
  ON public.external_funds (status, fund_type, date_received DESC);

ALTER TABLE public.external_funds ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.external_funds FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.external_funds TO authenticated;

CREATE POLICY "Authenticated users read external funds"
  ON public.external_funds FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Finance staff create external funds"
  ON public.external_funds FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND status = 'active'
    AND public.current_user_role() IN (
      'System Administrator', 'Finance Admin', 'Collection Personnel'
    )
  );

CREATE POLICY "Finance admins update active external funds"
  ON public.external_funds FOR UPDATE TO authenticated
  USING (
    status = 'active'
    AND public.current_user_role() IN ('System Administrator', 'Finance Admin')
  )
  WITH CHECK (
    public.current_user_role() IN ('System Administrator', 'Finance Admin')
  );

CREATE OR REPLACE FUNCTION public.set_external_fund_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := NOW();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END;
$$;

CREATE TRIGGER external_funds_set_updated_at
BEFORE UPDATE ON public.external_funds
FOR EACH ROW
EXECUTE FUNCTION public.set_external_fund_updated_at();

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
  DELETE FROM public.crv_vouchers WHERE TRUE;
  UPDATE public.cash_accounts SET current_balance = 0, updated_at = NOW() WHERE TRUE;

  PERFORM SETVAL('public.registration_group_ref_seq', 1, FALSE);
END;
$$;

REVOKE ALL ON FUNCTION public.reset_jamboree_records() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_jamboree_records() TO authenticated;

COMMIT;
