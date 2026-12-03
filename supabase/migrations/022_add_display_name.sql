BEGIN;

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS display_name TEXT;

UPDATE public.user_profiles
SET display_name = NULLIF(BTRIM(full_name), '')
WHERE display_name IS NULL;

CREATE OR REPLACE FUNCTION public.update_my_display_name(p_display_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_display_name TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  v_display_name := NULLIF(BTRIM(p_display_name), '');
  IF v_display_name IS NULL THEN
    RAISE EXCEPTION 'Display name is required.';
  END IF;
  IF LENGTH(v_display_name) > 80 THEN
    RAISE EXCEPTION 'Display name must be 80 characters or fewer.';
  END IF;

  UPDATE public.user_profiles
  SET display_name = v_display_name,
      full_name = v_display_name
  WHERE id = auth.uid();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Your user profile was not found.';
  END IF;

  RETURN v_display_name;
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_display_name(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_display_name(TEXT) TO authenticated;

COMMIT;
