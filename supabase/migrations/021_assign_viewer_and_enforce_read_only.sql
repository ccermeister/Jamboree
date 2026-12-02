BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM auth.users AS u
    WHERE u.id = '324c9388-f4f2-48f0-9fd3-f4c47e384b6c'::UUID
      AND LOWER(u.email) = LOWER('joyzar010@gmail.com')
  ) THEN
    RAISE EXCEPTION 'The requested Auth account must exist with the matching ID and email before assigning Viewer.';
  END IF;
END;
$$;

INSERT INTO public.user_profiles (id, full_name, email, role)
SELECT
  u.id,
  COALESCE(NULLIF(BTRIM(u.raw_user_meta_data->>'full_name'), ''), SPLIT_PART(u.email, '@', 1)),
  u.email,
  'Viewer'::public.user_role
FROM auth.users AS u
WHERE u.id = '324c9388-f4f2-48f0-9fd3-f4c47e384b6c'::UUID
  AND LOWER(u.email) = LOWER('joyzar010@gmail.com')
ON CONFLICT (id) DO UPDATE
SET email = EXCLUDED.email,
    role = EXCLUDED.role;

DROP POLICY IF EXISTS "Authorized staff submit cash advances" ON public.cash_advances;
CREATE POLICY "Authorized staff submit cash advances"
  ON public.cash_advances FOR INSERT TO authenticated
  WITH CHECK (
    requester_id = auth.uid()
    AND public.current_user_role() IS NOT NULL
    AND public.current_user_role() IS DISTINCT FROM 'Viewer'
    AND NOT EXISTS (
      SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived'
    )
  );

DROP POLICY IF EXISTS "Authenticated insert audit logs" ON public.audit_logs;
CREATE POLICY "Authenticated insert audit logs"
  ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() IS NOT NULL
    AND public.current_user_role() IS DISTINCT FROM 'Viewer'
  );

DROP POLICY IF EXISTS "Admin and Finance read audit logs" ON public.audit_logs;
CREATE POLICY "Admin and Finance read audit logs"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (
    public.current_user_role() IN ('System Administrator', 'Finance Admin', 'Viewer')
  );

DROP POLICY IF EXISTS "Authenticated upload receipts" ON storage.objects;
CREATE POLICY "Authenticated upload receipts"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'jamboree-receipts'
    AND public.current_user_role() IS NOT NULL
    AND public.current_user_role() IS DISTINCT FROM 'Viewer'
  );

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
  IF auth.uid() IS NULL
     OR public.current_user_role() IS NULL
     OR public.current_user_role() = 'Viewer' THEN
    RAISE EXCEPTION 'This account does not have permission to submit a liquidation.';
  END IF;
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
       OR COALESCE((v_item->>'amount')::NUMERIC, 0) <= 0 THEN
      RAISE EXCEPTION 'Each expense needs a date, description, and positive amount.';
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
      IF NULLIF(BTRIM(p_return_received_by), '') IS NULL THEN
        RAISE EXCEPTION 'Record who received and verified the returned cash.';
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
      NULLIF(BTRIM(v_item->>'receiptUrl'), ''), NULLIF(BTRIM(v_item->>'remarks'), ''), auth.uid()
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

COMMIT;
