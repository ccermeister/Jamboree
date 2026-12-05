BEGIN;

CREATE POLICY "Registration staff and admins delete staff roster"
  ON public.staff_members FOR DELETE TO authenticated
  USING (public.current_user_role() IN ('System Administrator', 'Registration Personnel'));

GRANT DELETE ON TABLE public.staff_members TO authenticated;

COMMIT;
