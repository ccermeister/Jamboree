BEGIN;

ALTER TABLE public.cash_advances
  DROP CONSTRAINT IF EXISTS no_self_approval;

REVOKE UPDATE ON TABLE public.cash_advances FROM anon, authenticated;

COMMIT;
