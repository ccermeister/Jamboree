BEGIN;

CREATE TABLE public.operations_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  description TEXT NOT NULL CHECK (LENGTH(BTRIM(description)) BETWEEN 1 AND 500),
  reference_number TEXT,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'voided')),
  created_by UUID NOT NULL DEFAULT auth.uid() REFERENCES public.user_profiles(id),
  voided_by UUID REFERENCES public.user_profiles(id),
  voided_at TIMESTAMPTZ,
  void_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT operations_expenses_void_state_check CHECK (
    (status = 'active' AND voided_at IS NULL AND voided_by IS NULL)
    OR (status = 'voided' AND voided_at IS NOT NULL AND voided_by IS NOT NULL)
  )
);

CREATE INDEX operations_expenses_status_date_idx
  ON public.operations_expenses (status, expense_date DESC);

ALTER TABLE public.operations_expenses ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.operations_expenses FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.operations_expenses TO authenticated;

CREATE POLICY "Authenticated users read operations expenses"
  ON public.operations_expenses FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Finance staff create operations expenses"
  ON public.operations_expenses FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND status = 'active'
    AND public.current_user_role() IN (
      'System Administrator', 'Finance Admin', 'Collection Personnel'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived'
    )
  );

CREATE OR REPLACE FUNCTION public.void_operations_expense(
  p_expense_id UUID,
  p_reason TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() NOT IN (
    'System Administrator', 'Finance Admin'
  ) THEN
    RAISE EXCEPTION 'Operations expense void access denied.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived'
  ) THEN
    RAISE EXCEPTION 'Jamboree is Archived; transactions are locked.';
  END IF;

  UPDATE public.operations_expenses
  SET status = 'voided',
      voided_at = NOW(),
      voided_by = auth.uid(),
      void_reason = NULLIF(BTRIM(p_reason), '')
  WHERE id = p_expense_id AND status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The operations expense is already voided or does not exist.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.void_operations_expense(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.void_operations_expense(UUID, TEXT) TO authenticated;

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
  DELETE FROM public.operations_expenses WHERE TRUE;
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
END;
$$;

COMMIT;
