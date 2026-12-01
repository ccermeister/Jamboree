BEGIN;

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS can_self_approve_cash_advances BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  UPDATE public.user_profiles
  SET can_self_approve_cash_advances = TRUE
  WHERE LOWER(email) = LOWER('ccermeister13@gmail.com')
    AND role = 'System Administrator';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expected System Administrator profile ccermeister13@gmail.com was not found.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.can_manage_cash_advances()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE id = auth.uid()
      AND (
        role = 'Finance Admin'
        OR (role = 'System Administrator' AND can_self_approve_cash_advances)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_self_approve_cash_advance()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE id = auth.uid()
      AND role = 'System Administrator'
      AND can_self_approve_cash_advances
  );
$$;

REVOKE ALL ON FUNCTION public.can_manage_cash_advances() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_self_approve_cash_advance() FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.review_cash_advance(
  p_advance_id UUID,
  p_decision public.ca_status
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_advance public.cash_advances%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_cash_advances() THEN
    RAISE EXCEPTION 'Cash advance review access denied.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived') THEN
    RAISE EXCEPTION 'Jamboree is Archived; transactions are locked.';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('Approved', 'Rejected') THEN
    RAISE EXCEPTION 'Invalid cash advance decision.';
  END IF;

  SELECT * INTO v_advance
  FROM public.cash_advances
  WHERE id = p_advance_id
  FOR UPDATE;
  IF NOT FOUND OR v_advance.status <> 'Pending' THEN
    RAISE EXCEPTION 'Only pending cash advances can be reviewed.';
  END IF;
  IF v_advance.requester_id = auth.uid()
     AND NOT public.can_self_approve_cash_advance() THEN
    RAISE EXCEPTION 'A requester cannot approve their own cash advance.';
  END IF;

  UPDATE public.cash_advances
  SET status = p_decision::TEXT,
      reviewed_by = auth.uid(),
      reviewed_at = NOW(),
      reviewed_by_name = (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
  WHERE id = p_advance_id;

  INSERT INTO public.cash_advance_history (cash_advance_id, event, details, actor_id, actor_name)
  VALUES (
    p_advance_id, 'Request ' || p_decision::TEXT,
    JSONB_BUILD_OBJECT(
      'self_approved', v_advance.requester_id = auth.uid(),
      'self_approval_override', public.can_self_approve_cash_advance()
    ), auth.uid(),
    (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
  );
  RETURN NULL;
END;
$$;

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
  IF NULLIF(BTRIM(p_release_receipt_url), '') IS NULL THEN
    RAISE EXCEPTION 'Upload the release receipt or acknowledgment before recording the release.';
  END IF;

  SELECT COALESCE(SUM(p.amount), 0)
    - COALESCE((
      SELECT SUM(t.amount) FROM public.cash_advance_transactions t
      WHERE t.transaction_type = 'Cash Advance Release'
    ), 0)
    + COALESCE((
      SELECT SUM(t.amount) FROM public.cash_advance_transactions t
      WHERE t.transaction_type = 'Returned Cash'
    ), 0)
  INTO v_available
  FROM public.payments p;

  IF v_available < v_advance.requested_amount THEN
    RAISE EXCEPTION 'Insufficient Scout Registration Collections. Available: %', v_available;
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
      release_receipt_url = NULLIF(p_release_receipt_url, ''),
      crv_serial = v_serial
  WHERE id = p_advance_id;

  INSERT INTO public.cash_advance_transactions (
    cash_advance_id, transaction_type, amount, notes, actor_id, actor_name
  ) VALUES (
    p_advance_id, 'Cash Advance Release', v_advance.requested_amount,
    'Released from Scout Registration Collections (' || v_serial || ')', auth.uid(),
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

CREATE OR REPLACE FUNCTION public.submit_cash_advance_liquidation(
  p_advance_id UUID,
  p_items JSONB,
  p_cash_returned NUMERIC,
  p_return_proof_url TEXT,
  p_return_received_by TEXT,
  p_difference_explanation TEXT,
  p_excess_settlement_method TEXT,
  p_reimbursement_requested BOOLEAN
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_advance public.cash_advances%ROWTYPE;
  v_liquidation_id UUID;
  v_item JSONB;
  v_total NUMERIC(12,2) := 0;
  v_expected_return NUMERIC(12,2);
  v_excess NUMERIC(12,2);
  v_difference BOOLEAN := FALSE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to submit a liquidation.'; END IF;
  IF EXISTS (SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived') THEN
    RAISE EXCEPTION 'Jamboree is Archived; transactions are locked.';
  END IF;
  IF JSONB_TYPEOF(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Expense items must be submitted as a list.';
  END IF;
  IF JSONB_ARRAY_LENGTH(p_items) = 0 THEN
    RAISE EXCEPTION 'Add at least one expense item.';
  END IF;
  IF p_cash_returned IS NOT NULL AND p_cash_returned < 0 THEN
    RAISE EXCEPTION 'Returned cash cannot be negative.';
  END IF;

  SELECT * INTO v_advance
  FROM public.cash_advances
  WHERE id = p_advance_id
  FOR UPDATE;
  IF NOT FOUND OR v_advance.status NOT IN ('Open', 'Ongoing') THEN
    RAISE EXCEPTION 'Only open or ongoing cash advances can be liquidated.';
  END IF;
  IF v_advance.requester_id <> auth.uid()
     AND NOT public.can_manage_cash_advances() THEN
    RAISE EXCEPTION 'Only the recipient or an authorized cash advance manager can submit this liquidation.';
  END IF;

  FOR v_item IN SELECT VALUE FROM JSONB_ARRAY_ELEMENTS(p_items)
  LOOP
    IF NULLIF(BTRIM(v_item->>'description'), '') IS NULL
       OR NULLIF(BTRIM(v_item->>'expenseDate'), '') IS NULL
       OR COALESCE((v_item->>'amount')::NUMERIC, 0) <= 0
       OR NULLIF(BTRIM(v_item->>'receiptUrl'), '') IS NULL THEN
      RAISE EXCEPTION 'Each expense needs a date, description, positive amount, and receipt or supporting document.';
    END IF;
    v_total := v_total + (v_item->>'amount')::NUMERIC;
  END LOOP;

  v_expected_return := GREATEST(v_advance.requested_amount - v_total, 0);
  v_excess := GREATEST(v_total - v_advance.requested_amount, 0);
  IF v_excess > 0 AND (
    p_excess_settlement_method IS NULL OR p_excess_settlement_method NOT IN (
      'Personally Shouldered', 'Council Payable', 'Settled'
    )
  ) THEN
    RAISE EXCEPTION 'Select how excess expenses were covered.';
  END IF;
  IF v_excess = 0 AND p_excess_settlement_method IS NOT NULL THEN
    RAISE EXCEPTION 'An excess settlement method is only valid when expenses exceed the advance.';
  END IF;

  IF v_expected_return > 0 THEN
    IF COALESCE(p_cash_returned, 0) > 0 THEN
      IF p_cash_returned <> v_expected_return THEN
        RAISE EXCEPTION 'Returned cash must match the unused balance of %.', v_expected_return;
      END IF;
      IF NULLIF(BTRIM(p_return_proof_url), '') IS NULL
         OR NULLIF(BTRIM(p_return_received_by), '') IS NULL THEN
        RAISE EXCEPTION 'Upload proof of return and record who received the cash.';
      END IF;
    ELSE
      IF NULLIF(BTRIM(p_difference_explanation), '') IS NULL THEN
        RAISE EXCEPTION 'Explain why the unused cash balance was not returned.';
      END IF;
      v_difference := TRUE;
    END IF;
  ELSIF COALESCE(p_cash_returned, 0) > 0 THEN
    RAISE EXCEPTION 'There is no unused balance to return.';
  END IF;

  INSERT INTO public.liquidations (
    cash_advance_id, crv_serial, liquidation_date, status, cash_returned,
    submitted_by, submitted_by_name, submitted_at, return_proof_url, return_received_by,
    difference_explanation, difference_flagged, excess_amount,
    excess_settlement_method, reimbursement_status, remarks
  ) VALUES (
    p_advance_id, v_advance.crv_serial, CURRENT_DATE, 'Submitted', COALESCE(p_cash_returned, 0),
    auth.uid(), (SELECT full_name FROM public.user_profiles WHERE id = auth.uid()),
    NOW(), NULLIF(p_return_proof_url, ''), NULLIF(BTRIM(p_return_received_by), ''),
    NULLIF(BTRIM(p_difference_explanation), ''), v_difference, v_excess,
    p_excess_settlement_method,
    CASE WHEN v_excess > 0 AND p_excess_settlement_method = 'Personally Shouldered'
      AND p_reimbursement_requested THEN 'Pending' ELSE NULL END,
    NULLIF(BTRIM(v_advance.remarks), '')
  ) RETURNING id INTO v_liquidation_id;

  FOR v_item IN SELECT VALUE FROM JSONB_ARRAY_ELEMENTS(p_items)
  LOOP
    INSERT INTO public.liquidation_items (
      liquidation_id, expense_date, expense_category, description,
      amount, receipt_url, remarks, submitted_by
    ) VALUES (
      v_liquidation_id, (v_item->>'expenseDate')::DATE,
      COALESCE(NULLIF(BTRIM(v_item->>'category'), ''), v_advance.expense_category),
      BTRIM(v_item->>'description'), (v_item->>'amount')::NUMERIC,
      BTRIM(v_item->>'receiptUrl'), NULLIF(BTRIM(v_item->>'remarks'), ''), auth.uid()
    );
  END LOOP;

  UPDATE public.cash_advances SET status = 'Ongoing' WHERE id = p_advance_id;
  IF COALESCE(p_cash_returned, 0) > 0 THEN
    INSERT INTO public.cash_advance_transactions (
      cash_advance_id, liquidation_id, transaction_type, amount, notes, actor_id, actor_name
    ) VALUES (
      p_advance_id, v_liquidation_id, 'Returned Cash', p_cash_returned,
      'Returned to Scout Registration Collections; received by ' || BTRIM(p_return_received_by), auth.uid(),
      (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
    );
  END IF;
  IF v_excess > 0 THEN
    INSERT INTO public.cash_advance_transactions (
      cash_advance_id, liquidation_id, transaction_type, amount, notes, actor_id, actor_name
    ) VALUES (
      p_advance_id, v_liquidation_id,
      CASE p_excess_settlement_method
        WHEN 'Personally Shouldered' THEN 'Personally Shouldered Excess'
        WHEN 'Council Payable' THEN 'Council Payable'
        ELSE 'Settled Excess'
      END,
      v_excess, p_excess_settlement_method, auth.uid(),
      (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
    );
    IF p_excess_settlement_method = 'Personally Shouldered' AND p_reimbursement_requested THEN
      INSERT INTO public.cash_advance_reimbursements (
        cash_advance_id, liquidation_id, amount, requested_by
      ) VALUES (p_advance_id, v_liquidation_id, v_excess, auth.uid());
    END IF;
  END IF;

  INSERT INTO public.cash_advance_history (cash_advance_id, event, details, actor_id, actor_name)
  VALUES (
    p_advance_id, 'Liquidation submitted',
    JSONB_BUILD_OBJECT(
      'liquidation_id', v_liquidation_id, 'expenses', v_total,
      'cash_returned', COALESCE(p_cash_returned, 0), 'excess', v_excess,
      'difference_flagged', v_difference
    ), auth.uid(),
    (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
  );
  RETURN v_liquidation_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_cash_advance_liquidation(
  p_liquidation_id UUID,
  p_remarks TEXT DEFAULT ''
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_liquidation public.liquidations%ROWTYPE;
  v_advance public.cash_advances%ROWTYPE;
  v_total NUMERIC(12,2);
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_cash_advances() THEN
    RAISE EXCEPTION 'Cash liquidation access denied.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived') THEN
    RAISE EXCEPTION 'Jamboree is Archived; transactions are locked.';
  END IF;

  SELECT * INTO v_liquidation FROM public.liquidations
  WHERE id = p_liquidation_id FOR UPDATE;
  IF NOT FOUND OR v_liquidation.status <> 'Submitted' THEN
    RAISE EXCEPTION 'Only submitted liquidations can be finalized.';
  END IF;
  SELECT * INTO v_advance FROM public.cash_advances
  WHERE id = v_liquidation.cash_advance_id FOR UPDATE;
  IF v_advance.status <> 'Ongoing' THEN
    RAISE EXCEPTION 'The cash advance is not awaiting liquidation review.';
  END IF;
  IF v_liquidation.difference_flagged
     AND NULLIF(BTRIM(v_liquidation.difference_explanation), '') IS NULL THEN
    RAISE EXCEPTION 'An explanation is required for the unreturned balance.';
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_total
  FROM public.liquidation_items WHERE liquidation_id = p_liquidation_id;
  IF v_total <= 0 THEN RAISE EXCEPTION 'No liquidation expenses were found.'; END IF;

  UPDATE public.liquidation_items
  SET review_status = 'Accepted', reviewed_by = auth.uid(), review_remarks = NULLIF(BTRIM(p_remarks), '')
  WHERE liquidation_id = p_liquidation_id;
  UPDATE public.liquidations
  SET status = 'Liquidated', reviewed_by = auth.uid(),
      reviewed_by_name = (SELECT full_name FROM public.user_profiles WHERE id = auth.uid()),
      reviewed_at = NOW(), remarks = NULLIF(BTRIM(p_remarks), '')
  WHERE id = p_liquidation_id;
  UPDATE public.cash_advances
  SET status = 'Liquidated', cash_returned = v_liquidation.cash_returned, liquidated_on = CURRENT_DATE
  WHERE id = v_advance.id;

  INSERT INTO public.cash_advance_transactions (
    cash_advance_id, liquidation_id, transaction_type, amount, notes, actor_id, actor_name
  )
  SELECT v_advance.id, p_liquidation_id, 'Verified Expense', amount,
         description, auth.uid(),
         (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
  FROM public.liquidation_items
  WHERE liquidation_id = p_liquidation_id;
  INSERT INTO public.cash_advance_history (cash_advance_id, event, details, actor_id, actor_name)
  VALUES (
    v_advance.id, 'Liquidation finalized',
    JSONB_BUILD_OBJECT('liquidation_id', p_liquidation_id, 'verified_expenses', v_total), auth.uid(),
    (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_cash_advance_reimbursement(
  p_reimbursement_id UUID,
  p_status TEXT,
  p_remarks TEXT DEFAULT ''
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reimbursement public.cash_advance_reimbursements%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_cash_advances() THEN
    RAISE EXCEPTION 'Reimbursement access denied.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived') THEN
    RAISE EXCEPTION 'Jamboree is Archived; transactions are locked.';
  END IF;
  IF p_status NOT IN ('Approved', 'Paid', 'Rejected') THEN
    RAISE EXCEPTION 'Invalid reimbursement status.';
  END IF;

  SELECT * INTO v_reimbursement FROM public.cash_advance_reimbursements
  WHERE id = p_reimbursement_id FOR UPDATE;
  IF NOT FOUND OR v_reimbursement.status NOT IN ('Pending', 'Approved') THEN
    RAISE EXCEPTION 'This reimbursement cannot be updated.';
  END IF;
  IF v_reimbursement.status = 'Pending' AND p_status = 'Paid' THEN
    RAISE EXCEPTION 'Approve a reimbursement before marking it paid.';
  END IF;
  IF v_reimbursement.status = 'Rejected' THEN
    RAISE EXCEPTION 'Rejected reimbursements cannot be changed.';
  END IF;

  UPDATE public.cash_advance_reimbursements
  SET status = p_status, reviewed_by = auth.uid(),
      reviewed_by_name = (SELECT full_name FROM public.user_profiles WHERE id = auth.uid()),
      reviewed_at = NOW(), remarks = NULLIF(BTRIM(p_remarks), '')
  WHERE id = p_reimbursement_id;
  IF p_status = 'Paid' THEN
    INSERT INTO public.cash_advance_transactions (
      cash_advance_id, liquidation_id, transaction_type, amount, notes, actor_id, actor_name
    ) VALUES (
      v_reimbursement.cash_advance_id, v_reimbursement.liquidation_id,
      'Reimbursement Paid', v_reimbursement.amount,
      'Reimbursement paid: ' || COALESCE(NULLIF(BTRIM(p_remarks), ''), 'No remarks'), auth.uid(),
      (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
    );
  END IF;
  INSERT INTO public.cash_advance_history (cash_advance_id, event, details, actor_id, actor_name)
  VALUES (
    v_reimbursement.cash_advance_id, 'Reimbursement ' || p_status,
    JSONB_BUILD_OBJECT('amount', v_reimbursement.amount, 'remarks', p_remarks), auth.uid(),
    (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
  );
END;
$$;

COMMIT;
