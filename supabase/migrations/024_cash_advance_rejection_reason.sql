BEGIN;

DROP FUNCTION IF EXISTS public.review_cash_advance(UUID, public.ca_status);

CREATE FUNCTION public.review_cash_advance(
  p_advance_id UUID,
  p_decision public.ca_status,
  p_rejection_reason TEXT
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
  IF p_decision = 'Rejected' AND NULLIF(BTRIM(p_rejection_reason), '') IS NULL THEN
    RAISE EXCEPTION 'A reason is required to reject a cash advance.';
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
      'self_approval_override', public.can_self_approve_cash_advance(),
      'rejection_reason', CASE WHEN p_decision = 'Rejected' THEN BTRIM(p_rejection_reason) ELSE NULL END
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

REVOKE ALL ON FUNCTION public.review_cash_advance(UUID, public.ca_status, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_cash_advance(UUID, public.ca_status, TEXT) TO authenticated;

COMMIT;
