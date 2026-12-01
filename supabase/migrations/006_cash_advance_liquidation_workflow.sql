BEGIN;

ALTER TABLE public.cash_advances ALTER COLUMN status DROP DEFAULT;

ALTER TABLE public.cash_advances
  ALTER COLUMN status TYPE TEXT USING status::TEXT,
  ADD COLUMN IF NOT EXISTS recipient_name TEXT,
  ADD COLUMN IF NOT EXISTS request_date DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS supporting_document_url TEXT,
  ADD COLUMN IF NOT EXISTS release_receipt_url TEXT,
  ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reviewed_by_name TEXT,
  ADD COLUMN IF NOT EXISTS released_by_name TEXT;

UPDATE public.cash_advances
SET recipient_name = COALESCE(NULLIF(recipient_name, ''), (
  SELECT full_name FROM public.user_profiles WHERE id = requester_id
))
WHERE recipient_name IS NULL OR recipient_name = '';

UPDATE public.cash_advances ca
SET reviewed_by_name = profile.full_name
FROM public.user_profiles profile
WHERE ca.reviewed_by = profile.id AND ca.reviewed_by_name IS NULL;

UPDATE public.cash_advances ca
SET released_by_name = profile.full_name
FROM public.user_profiles profile
WHERE ca.released_by = profile.id AND ca.released_by_name IS NULL;

UPDATE public.cash_advances
SET status = CASE status
  WHEN 'Draft' THEN 'Pending'
  WHEN 'Released' THEN 'Open'
  WHEN 'Partially Liquidated' THEN 'Ongoing'
  WHEN 'Fully Liquidated' THEN 'Liquidated'
  WHEN 'Overdue' THEN 'Ongoing'
  ELSE status
END;

ALTER TABLE public.cash_advances
  ALTER COLUMN status SET DEFAULT 'Pending',
  ALTER COLUMN recipient_name SET NOT NULL,
  DROP CONSTRAINT IF EXISTS cash_advances_status_check,
  ADD CONSTRAINT cash_advances_status_check
    CHECK (status IN ('Pending', 'Approved', 'Rejected', 'Open', 'Ongoing', 'Liquidated', 'Canceled'));

ALTER TABLE public.liquidations
  ADD COLUMN IF NOT EXISTS submitted_by UUID REFERENCES public.user_profiles(id),
  ADD COLUMN IF NOT EXISTS submitted_by_name TEXT,
  ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES public.user_profiles(id),
  ADD COLUMN IF NOT EXISTS reviewed_by_name TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS return_proof_url TEXT,
  ADD COLUMN IF NOT EXISTS return_received_by TEXT,
  ADD COLUMN IF NOT EXISTS difference_explanation TEXT,
  ADD COLUMN IF NOT EXISTS difference_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS excess_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS excess_settlement_method TEXT,
  ADD COLUMN IF NOT EXISTS reimbursement_status TEXT;

ALTER TABLE public.liquidation_items
  ADD COLUMN IF NOT EXISTS remarks TEXT,
  ADD COLUMN IF NOT EXISTS submitted_by UUID REFERENCES public.user_profiles(id),
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE public.liquidations li
SET submitted_by_name = profile.full_name
FROM public.user_profiles profile
WHERE li.submitted_by = profile.id AND li.submitted_by_name IS NULL;

UPDATE public.liquidations li
SET reviewed_by_name = profile.full_name
FROM public.user_profiles profile
WHERE li.reviewed_by = profile.id AND li.reviewed_by_name IS NULL;

CREATE TABLE IF NOT EXISTS public.cash_advance_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cash_advance_id UUID NOT NULL REFERENCES public.cash_advances(id),
  liquidation_id UUID REFERENCES public.liquidations(id),
  transaction_type TEXT NOT NULL CHECK (transaction_type IN (
    'Cash Advance Release', 'Returned Cash', 'Verified Expense',
    'Personally Shouldered Excess', 'Council Payable', 'Settled Excess', 'Reimbursement Paid'
  )),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  notes TEXT NOT NULL DEFAULT '',
  actor_id UUID REFERENCES public.user_profiles(id),
  actor_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cash_advance_reimbursements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cash_advance_id UUID NOT NULL REFERENCES public.cash_advances(id),
  liquidation_id UUID NOT NULL REFERENCES public.liquidations(id),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'Approved', 'Paid', 'Rejected')),
  requested_by UUID REFERENCES public.user_profiles(id),
  reviewed_by UUID REFERENCES public.user_profiles(id),
  reviewed_by_name TEXT,
  reviewed_at TIMESTAMPTZ,
  remarks TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cash_advance_history (
  id BIGSERIAL PRIMARY KEY,
  cash_advance_id UUID NOT NULL REFERENCES public.cash_advances(id),
  event TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::JSONB,
  actor_id UUID REFERENCES public.user_profiles(id),
  actor_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

UPDATE public.cash_advance_history history
SET actor_name = profile.full_name
FROM public.user_profiles profile
WHERE history.actor_id = profile.id AND history.actor_name IS NULL;

ALTER TABLE public.cash_advance_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_advance_reimbursements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_advance_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated read cash advance transactions" ON public.cash_advance_transactions;
CREATE POLICY "Authenticated read cash advance transactions"
  ON public.cash_advance_transactions FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Authenticated read cash advance reimbursements" ON public.cash_advance_reimbursements;
CREATE POLICY "Authenticated read cash advance reimbursements"
  ON public.cash_advance_reimbursements FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Authenticated read cash advance history" ON public.cash_advance_history;
CREATE POLICY "Authenticated read cash advance history"
  ON public.cash_advance_history FOR SELECT TO authenticated USING (true);

CREATE OR REPLACE FUNCTION public.record_cash_advance_request_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.cash_advance_history (cash_advance_id, event, details, actor_id, actor_name)
  VALUES (
    NEW.id, 'Request submitted',
    JSONB_BUILD_OBJECT(
      'request_no', NEW.request_no,
      'recipient', NEW.recipient_name,
      'amount', NEW.requested_amount,
      'purpose', NEW.purpose
    ), auth.uid(),
    (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cash_advance_request_history ON public.cash_advances;
CREATE TRIGGER cash_advance_request_history
  AFTER INSERT ON public.cash_advances
  FOR EACH ROW EXECUTE FUNCTION public.record_cash_advance_request_history();

GRANT SELECT ON TABLE
  public.cash_advance_transactions,
  public.cash_advance_reimbursements,
  public.cash_advance_history
TO authenticated;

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
  IF auth.uid() IS NULL OR public.current_user_role() <> 'Finance Admin' THEN
    RAISE EXCEPTION 'Only Finance Admin can review cash advance requests.';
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
  IF v_advance.requester_id = auth.uid() THEN
    RAISE EXCEPTION 'A requester cannot approve their own cash advance.';
  END IF;

  UPDATE public.cash_advances
  SET status = p_decision::TEXT, reviewed_by = auth.uid(), reviewed_at = NOW(),
      reviewed_by_name = (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
  WHERE id = p_advance_id;

  INSERT INTO public.cash_advance_history (cash_advance_id, event, details, actor_id, actor_name)
  VALUES (
    p_advance_id, 'Request ' || p_decision::TEXT, '{}'::JSONB, auth.uid(),
    (SELECT full_name FROM public.user_profiles WHERE id = auth.uid())
  );
  RETURN NULL;
END;
$$;

DROP FUNCTION IF EXISTS public.release_cash_advance(UUID);
DROP FUNCTION IF EXISTS public.liquidate_cash_advance(UUID, NUMERIC);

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
  IF auth.uid() IS NULL OR public.current_user_role() <> 'Finance Admin' THEN
    RAISE EXCEPTION 'Only Finance Admin can release cash advances.';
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
     AND public.current_user_role() <> 'Finance Admin' THEN
    RAISE EXCEPTION 'Only the recipient or Finance Admin can submit this liquidation.';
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
  IF auth.uid() IS NULL OR public.current_user_role() <> 'Finance Admin' THEN
    RAISE EXCEPTION 'Only Finance Admin can finalize liquidations.';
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
      reviewed_at = NOW(),
      remarks = NULLIF(BTRIM(p_remarks), '')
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
  IF auth.uid() IS NULL OR public.current_user_role() <> 'Finance Admin' THEN
    RAISE EXCEPTION 'Only Finance Admin can update reimbursement status.';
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
  SET status = p_status, reviewed_by = auth.uid(), reviewed_at = NOW(),
      reviewed_by_name = (SELECT full_name FROM public.user_profiles WHERE id = auth.uid()),
      remarks = NULLIF(BTRIM(p_remarks), '')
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

CREATE OR REPLACE FUNCTION public.reset_jamboree_records()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.current_user_role() <> 'System Administrator' THEN
    RAISE EXCEPTION 'Only System Administrator can reset jamboree records.';
  END IF;

  DELETE FROM public.cash_advance_transactions;
  DELETE FROM public.cash_advance_reimbursements;
  DELETE FROM public.cash_advance_history;
  DELETE FROM public.liquidation_items;
  DELETE FROM public.liquidations;
  UPDATE public.cash_advances SET crv_serial = NULL;
  DELETE FROM public.cash_advances;
  UPDATE public.donations SET crv_serial = NULL;
  DELETE FROM public.donations;
  DELETE FROM public.token_issuances;
  DELETE FROM public.token_categories;
  DELETE FROM public.payments;
  DELETE FROM public.participants;
  DELETE FROM public.registration_groups;
  DELETE FROM public.crv_vouchers;
  UPDATE public.cash_accounts SET current_balance = 0, updated_at = NOW();
END;
$$;

INSERT INTO public.cash_advance_transactions (
  cash_advance_id, transaction_type, amount, notes, actor_id, actor_name, created_at
)
SELECT ca.id, 'Cash Advance Release', ca.requested_amount, 'Migrated previously released cash advance',
       ca.released_by, profile.full_name, COALESCE(ca.released_at, ca.created_at)
FROM public.cash_advances ca
LEFT JOIN public.user_profiles profile ON profile.id = ca.released_by
WHERE ca.crv_serial IS NOT NULL
  AND ca.status IN ('Open', 'Ongoing', 'Liquidated')
  AND NOT EXISTS (
    SELECT 1 FROM public.cash_advance_transactions t
    WHERE t.cash_advance_id = ca.id
      AND t.transaction_type = 'Cash Advance Release'
  );

INSERT INTO public.cash_advance_transactions (
  cash_advance_id, liquidation_id, transaction_type, amount, notes,
  actor_id, actor_name, created_at
)
SELECT li.cash_advance_id, li.id, 'Returned Cash', li.cash_returned,
       'Migrated previously recorded returned cash', li.reviewed_by,
       profile.full_name, COALESCE(li.reviewed_at, li.created_at)
FROM public.liquidations li
LEFT JOIN public.user_profiles profile ON profile.id = li.reviewed_by
WHERE li.cash_returned > 0
  AND NOT EXISTS (
    SELECT 1 FROM public.cash_advance_transactions t
    WHERE t.liquidation_id = li.id AND t.transaction_type = 'Returned Cash'
  );

INSERT INTO public.cash_advance_transactions (
  cash_advance_id, liquidation_id, transaction_type, amount, notes,
  actor_id, actor_name, created_at
)
SELECT li.cash_advance_id, li.id, 'Verified Expense', item.amount, item.description,
       item.reviewed_by, profile.full_name, COALESCE(li.reviewed_at, li.created_at)
FROM public.liquidation_items item
JOIN public.liquidations li ON li.id = item.liquidation_id
LEFT JOIN public.user_profiles profile ON profile.id = item.reviewed_by
WHERE item.review_status = 'Accepted'
  AND NOT EXISTS (
    SELECT 1 FROM public.cash_advance_transactions t
    WHERE t.liquidation_id = li.id
      AND t.transaction_type = 'Verified Expense'
      AND t.notes = item.description
      AND t.amount = item.amount
  );

INSERT INTO public.cash_advance_history (cash_advance_id, event, details, actor_id, actor_name, created_at)
SELECT ca.id, 'Cash advance migrated', JSONB_BUILD_OBJECT('status', ca.status),
       ca.requester_id, profile.full_name, ca.created_at
FROM public.cash_advances ca
LEFT JOIN public.user_profiles profile ON profile.id = ca.requester_id
WHERE NOT EXISTS (
  SELECT 1 FROM public.cash_advance_history h WHERE h.cash_advance_id = ca.id
);

REVOKE ALL ON FUNCTION public.review_cash_advance(UUID, public.ca_status) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.release_cash_advance(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_cash_advance_liquidation(UUID, JSONB, NUMERIC, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finalize_cash_advance_liquidation(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_cash_advance_reimbursement(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reset_jamboree_records() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.review_cash_advance(UUID, public.ca_status) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_cash_advance(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_cash_advance_liquidation(UUID, JSONB, NUMERIC, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_cash_advance_liquidation(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_cash_advance_reimbursement(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reset_jamboree_records() TO authenticated;

COMMIT;
