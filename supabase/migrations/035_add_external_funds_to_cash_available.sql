BEGIN;

ALTER TABLE public.cash_available_entries
  ADD COLUMN external_fund_id UUID
  REFERENCES public.external_funds(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX cash_available_entries_active_external_fund_idx
  ON public.cash_available_entries (external_fund_id)
  WHERE external_fund_id IS NOT NULL AND status = 'active';

CREATE OR REPLACE FUNCTION public.set_cash_available_entry_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('registration-collections-cash-advance'));
  IF NEW.is_opening_balance IS DISTINCT FROM OLD.is_opening_balance
     OR NEW.external_fund_id IS DISTINCT FROM OLD.external_fund_id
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

CREATE OR REPLACE FUNCTION public.prevent_external_fund_change_while_in_cash_available()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.cash_available_entries AS entry
    WHERE entry.external_fund_id = OLD.id
      AND entry.status = 'active'
  ) AND (
    NEW.fund_type IS DISTINCT FROM OLD.fund_type
    OR NEW.amount IS DISTINCT FROM OLD.amount
    OR NEW.source_reference IS DISTINCT FROM OLD.source_reference
    OR NEW.date_received IS DISTINCT FROM OLD.date_received
    OR NEW.notes IS DISTINCT FROM OLD.notes
    OR NEW.status IS DISTINCT FROM OLD.status
  ) THEN
    RAISE EXCEPTION 'Void the linked Cash Available entry before editing or voiding this external fund.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER external_funds_protect_cash_available_source
BEFORE UPDATE ON public.external_funds
FOR EACH ROW
EXECUTE FUNCTION public.prevent_external_fund_change_while_in_cash_available();

CREATE OR REPLACE FUNCTION public.add_external_fund_to_cash_available(
  p_external_fund_id UUID
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_fund public.external_funds%ROWTYPE;
  v_entry_id UUID;
BEGIN
  IF auth.uid() IS NULL
     OR public.current_user_role() NOT IN (
       'System Administrator', 'Finance Admin', 'Collection Personnel'
     ) THEN
    RAISE EXCEPTION 'Cash Available access denied.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.jamboree_settings WHERE id = 1 AND status = 'Archived'
  ) THEN
    RAISE EXCEPTION 'Jamboree is Archived; transactions are locked.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('registration-collections-cash-advance'));
  SELECT * INTO v_fund
  FROM public.external_funds
  WHERE id = p_external_fund_id AND status = 'active'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The external fund is not active or no longer exists.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.cash_available_entries
    WHERE external_fund_id = p_external_fund_id
      AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'This external fund has already been added to Cash Available.';
  END IF;

  INSERT INTO public.cash_available_entries (
    amount, source, received_date, notes, external_fund_id
  ) VALUES (
    v_fund.amount,
    'External Funds - ' || v_fund.fund_type,
    v_fund.date_received,
    CONCAT_WS(
      E'\n',
      'Source/reference: ' || v_fund.source_reference,
      NULLIF(BTRIM(v_fund.notes), '')
    ),
    v_fund.id
  )
  RETURNING id INTO v_entry_id;

  RETURN v_entry_id;
END;
$$;

REVOKE ALL ON FUNCTION public.add_external_fund_to_cash_available(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_external_fund_to_cash_available(UUID) TO authenticated;

COMMIT;
