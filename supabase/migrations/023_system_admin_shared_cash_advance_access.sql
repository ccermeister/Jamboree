BEGIN;

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS display_name TEXT;

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS can_self_approve_cash_advances BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.user_profiles
SET can_self_approve_cash_advances = TRUE
WHERE role = 'System Administrator';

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
      AND role IN ('Finance Admin', 'System Administrator')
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
GRANT EXECUTE ON FUNCTION public.can_manage_cash_advances() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_self_approve_cash_advance() TO authenticated;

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
      reviewed_by_name = (
        SELECT COALESCE(NULLIF(BTRIM(display_name), ''), NULLIF(BTRIM(full_name), ''), SPLIT_PART(email, '@', 1))
        FROM public.user_profiles
        WHERE id = auth.uid()
      )
  WHERE id = p_advance_id;

  INSERT INTO public.cash_advance_history (cash_advance_id, event, details, actor_id, actor_name)
  VALUES (
    p_advance_id,
    'Request ' || p_decision::TEXT,
    JSONB_BUILD_OBJECT(
      'self_approved', v_advance.requester_id = auth.uid(),
      'self_approval_override', public.can_self_approve_cash_advance()
    ),
    auth.uid(),
    (
      SELECT COALESCE(NULLIF(BTRIM(display_name), ''), NULLIF(BTRIM(full_name), ''), SPLIT_PART(email, '@', 1))
      FROM public.user_profiles
      WHERE id = auth.uid()
    )
  );
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.review_cash_advance(UUID, public.ca_status) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_cash_advance(UUID, public.ca_status) TO authenticated;

COMMIT;
