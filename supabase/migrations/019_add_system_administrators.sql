BEGIN;

DO $$
BEGIN
  IF (
    SELECT COUNT(*)
    FROM auth.users AS u
    JOIN (
      VALUES
        ('37b2c001-4546-4f91-92da-0c32edfe73eb'::UUID, 'cagoroljacinto@gmail.com'::TEXT),
        ('fb641d2f-8f07-4c96-8323-7994791bda75'::UUID, 'brandixf@gmail.com'::TEXT)
    ) AS requested(id, email)
      ON u.id = requested.id
     AND LOWER(u.email) = LOWER(requested.email)
  ) <> 2 THEN
    RAISE EXCEPTION 'Both requested Auth accounts must exist with matching IDs and emails before assigning System Administrator.';
  END IF;
END;
$$;

INSERT INTO public.user_profiles (id, full_name, email, role)
SELECT
  u.id,
  COALESCE(NULLIF(BTRIM(u.raw_user_meta_data->>'full_name'), ''), SPLIT_PART(u.email, '@', 1)),
  u.email,
  'System Administrator'::public.user_role
FROM auth.users AS u
JOIN (
  VALUES
    ('37b2c001-4546-4f91-92da-0c32edfe73eb'::UUID, 'cagoroljacinto@gmail.com'::TEXT),
    ('fb641d2f-8f07-4c96-8323-7994791bda75'::UUID, 'brandixf@gmail.com'::TEXT)
) AS requested(id, email)
  ON u.id = requested.id
 AND LOWER(u.email) = LOWER(requested.email)
ON CONFLICT (id) DO UPDATE
SET email = EXCLUDED.email,
    role = EXCLUDED.role;

COMMIT;
