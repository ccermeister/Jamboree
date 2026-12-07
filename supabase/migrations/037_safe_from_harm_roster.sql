BEGIN;

CREATE TABLE public.safe_from_harm_names (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL CHECK (LENGTH(BTRIM(full_name)) BETWEEN 1 AND 160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX safe_from_harm_names_normalized_name_idx
  ON public.safe_from_harm_names (LOWER(BTRIM(full_name)));

ALTER TABLE public.safe_from_harm_names ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Registration staff and admins read Safe From Harm roster"
  ON public.safe_from_harm_names FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('System Administrator', 'Registration Personnel'));

CREATE POLICY "Registration staff and admins add Safe From Harm roster"
  ON public.safe_from_harm_names FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('System Administrator', 'Registration Personnel'));

CREATE POLICY "Registration staff and admins delete Safe From Harm roster"
  ON public.safe_from_harm_names FOR DELETE TO authenticated
  USING (public.current_user_role() IN ('System Administrator', 'Registration Personnel'));

GRANT SELECT, INSERT, DELETE ON TABLE public.safe_from_harm_names TO authenticated;

COMMIT;
