BEGIN;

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
  DELETE FROM public.token_issuances WHERE TRUE;
  DELETE FROM public.token_categories WHERE TRUE;
  DELETE FROM public.payments WHERE TRUE;
  DELETE FROM public.participants WHERE TRUE;
  DELETE FROM public.registration_groups WHERE TRUE;
  DELETE FROM public.crv_vouchers WHERE TRUE;
  UPDATE public.cash_accounts SET current_balance = 0, updated_at = NOW() WHERE TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.reset_jamboree_records() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_jamboree_records() TO authenticated;

COMMIT;
