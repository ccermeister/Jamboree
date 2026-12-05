BEGIN;

CREATE TABLE public.cash_available_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  source TEXT NOT NULL CHECK (LENGTH(BTRIM(source)) BETWEEN 1 AND 200),
  received_date DATE NOT NULL DEFAULT CURRENT_DATE,
  is_opening_balance BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'voided')),
  created_by UUID NOT NULL DEFAULT auth.uid() REFERENCES public.user_profiles(id),
  updated_by UUID REFERENCES public.user_profiles(id),
  voided_by UUID REFERENCES public.user_profiles(id),
  voided_at TIMESTAMPTZ,
  void_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT cash_available_entries_void_state_check CHECK (
    (status = 'active' AND voided_at IS NULL AND voided_by IS NULL)
    OR (status = 'voided' AND voided_at IS NOT NULL AND voided_by IS NOT NULL)
  )
);

CREATE INDEX cash_available_entries_status_date_idx
  ON public.cash_available_entries (status, received_date DESC);
CREATE UNIQUE INDEX cash_available_entries_single_opening_balance_idx
  ON public.cash_available_entries (is_opening_balance)
  WHERE is_opening_balance;

ALTER TABLE public.cash_available_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cash_available_entries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.cash_available_entries TO authenticated;

CREATE POLICY "Authenticated users read cash available entries"
  ON public.cash_available_entries FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Finance staff create cash available entries"
  ON public.cash_available_entries FOR INSERT TO authenticated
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

CREATE POLICY "Finance admins update active cash available entries"
  ON public.cash_available_entries FOR UPDATE TO authenticated
  USING (
    status = 'active'
    AND public.current_user_role() IN ('System Administrator', 'Finance Admin')
    AND NOT EXISTS (
      SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived'
    )
  )
  WITH CHECK (
    public.current_user_role() IN ('System Administrator', 'Finance Admin')
    AND NOT EXISTS (
      SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived'
    )
  );

CREATE OR REPLACE FUNCTION public.prepare_cash_available_entry()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('registration-collections-cash-advance'));
  NEW.is_opening_balance := NOT EXISTS (
    SELECT 1
    FROM public.cash_available_entries AS existing_entry
    WHERE existing_entry.is_opening_balance
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER cash_available_entries_prepare_insert
BEFORE INSERT ON public.cash_available_entries
FOR EACH ROW
EXECUTE FUNCTION public.prepare_cash_available_entry();

CREATE OR REPLACE FUNCTION public.set_cash_available_entry_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('registration-collections-cash-advance'));
  IF NEW.is_opening_balance IS DISTINCT FROM OLD.is_opening_balance
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Cash source opening and creation details cannot be changed.';
  END IF;
  IF OLD.status = 'voided' THEN
    RAISE EXCEPTION 'Voided cash sources cannot be changed.';
  END IF;
  IF OLD.is_opening_balance AND NEW.status = 'voided' THEN
    RAISE EXCEPTION 'The opening cash balance cannot be voided. Edit the amount to correct it.';
  END IF;
  NEW.updated_at := NOW();
  NEW.updated_by := auth.uid();
  IF NEW.status = 'voided' THEN
    NEW.voided_at := NOW();
    NEW.voided_by := auth.uid();
  ELSE
    NEW.voided_at := NULL;
    NEW.voided_by := NULL;
    NEW.void_reason := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER cash_available_entries_set_updated_at
BEFORE UPDATE ON public.cash_available_entries
FOR EACH ROW
EXECUTE FUNCTION public.set_cash_available_entry_updated_at();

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
  v_opening_balance_at TIMESTAMPTZ;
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

  SELECT entry.created_at INTO v_opening_balance_at
  FROM public.cash_available_entries AS entry
  WHERE entry.is_opening_balance;

  SELECT
    COALESCE((
      SELECT SUM(entry.amount)
      FROM public.cash_available_entries AS entry
      WHERE entry.status = 'active'
    ), 0)
    - COALESCE((
      SELECT SUM(advance_transaction.amount)
      FROM public.cash_advance_transactions AS advance_transaction
      WHERE advance_transaction.transaction_type = 'Cash Advance Release'
        AND advance_transaction.created_at >= v_opening_balance_at
    ), 0)
    + COALESCE((
      SELECT SUM(advance_transaction.amount)
      FROM public.cash_advance_transactions AS advance_transaction
      WHERE advance_transaction.transaction_type = 'Returned Cash'
        AND advance_transaction.created_at >= v_opening_balance_at
    ), 0)
  INTO v_available;

  IF v_available < v_advance.requested_amount THEN
    RAISE EXCEPTION 'Insufficient Cash Available. Available: %', v_available;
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
    'Released from Cash Available (' || v_serial || ')', auth.uid(),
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

REVOKE ALL ON FUNCTION public.reset_jamboree_records() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_jamboree_records() TO authenticated;

COMMIT;
