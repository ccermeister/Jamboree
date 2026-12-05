BEGIN;

DROP TRIGGER IF EXISTS external_funds_protect_cash_available_source ON public.external_funds;
DROP FUNCTION IF EXISTS public.prevent_external_fund_change_while_in_cash_available();
DROP FUNCTION IF EXISTS public.add_external_fund_to_cash_available(UUID);

CREATE OR REPLACE FUNCTION public.release_cash_advance(
  p_advance_id UUID,
  p_release_receipt_url TEXT
) RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_advance public.cash_advances%ROWTYPE;
  v_available NUMERIC(14,2);
  v_serial TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_cash_advances() THEN
    RAISE EXCEPTION 'Cash release access denied.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived') THEN
    RAISE EXCEPTION 'Jamboree is Archived; transactions are locked.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('registration-collections-cash-advance'));

  SELECT * INTO v_advance
  FROM public.cash_advances
  WHERE id = p_advance_id
  FOR UPDATE;
  IF NOT FOUND OR v_advance.status <> 'Approved' OR v_advance.crv_serial IS NOT NULL THEN
    RAISE EXCEPTION 'Only approved, unreleased requests can be released.';
  END IF;

  SELECT
    COALESCE((
      SELECT SUM(participant.fee_snapshot)
      FROM public.participants AS participant
    ), 0)
    + COALESCE((
      SELECT SUM(donation.amount)
      FROM public.donations AS donation
    ), 0)
    + COALESCE((
      SELECT SUM(fund.amount)
      FROM public.external_funds AS fund
      WHERE fund.status = 'active'
    ), 0)
    - COALESCE((
      SELECT SUM(advance_transaction.amount)
      FROM public.cash_advance_transactions AS advance_transaction
      WHERE advance_transaction.transaction_type = 'Cash Advance Release'
    ), 0)
    + COALESCE((
      SELECT SUM(advance_transaction.amount)
      FROM public.cash_advance_transactions AS advance_transaction
      WHERE advance_transaction.transaction_type = 'Returned Cash'
    ), 0)
  INTO v_available;

  IF v_available < v_advance.requested_amount THEN
    RAISE EXCEPTION 'Insufficient Total Funds Available for Jamboree Operations. Available: %', v_available;
  END IF;

  v_serial := public.generate_crv_voucher(
    'Cash Advance Release',
    COALESCE(v_advance.recipient_name, v_advance.requester_id::TEXT),
    v_advance.requested_amount,
    'Cash',
    v_advance.request_no,
    'Cash Advance Release: ' || v_advance.purpose
  );

  UPDATE public.cash_advances
  SET status = 'Open',
      released_by = auth.uid(),
      released_by_name = (SELECT full_name FROM public.user_profiles WHERE id = auth.uid()),
      released_at = NOW(),
      release_receipt_url = NULLIF(BTRIM(p_release_receipt_url), ''),
      crv_serial = v_serial
  WHERE id = p_advance_id;

  INSERT INTO public.cash_advance_transactions (
    cash_advance_id, transaction_type, amount, notes, actor_id, actor_name
  ) VALUES (
    p_advance_id, 'Cash Advance Release', v_advance.requested_amount,
    'Released for Jamboree Operations (' || v_serial || ')', auth.uid(),
    (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
  );
  INSERT INTO public.cash_advance_history (cash_advance_id, event, details, actor_id, actor_name)
  VALUES (
    p_advance_id, 'Funds released',
    JSONB_BUILD_OBJECT('amount', v_advance.requested_amount, 'crv', v_serial), auth.uid(),
    (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
  );
  RETURN v_serial;
END;
$$;

COMMIT;
