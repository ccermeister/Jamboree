# BSP Agusan Council – Jamboree Management System

A full-stack Scouting Jamboree management platform for the **Boy Scouts of the Philippines – Agusan Council**, featuring participant registration, duplicate detection, Excel import validation, partial payments, global atomic Cash Receipt Vouchers (`CRV-0001+`), donations, token inventory, auditable cash advance releases, receipt-backed line-item liquidations, reimbursements, and audit logging.

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure Supabase:**
   - Create a new project in [Supabase](https://supabase.com).
   - Open the **SQL Editor** and execute `supabase/migrations/001_initial_schema.sql` through `006_cash_advance_liquidation_workflow.sql` in numeric order.
   - The finance migrations set all registration section defaults to ₱500 and add the cash advance approval, release, liquidation, receipt-storage, and reimbursement workflow. Approval does not deduct collections; confirmed release does.
   - Set `VITE_SUPABASE_URL` and the project's public/anon key as `VITE_SUPABASE_ANON_KEY` in `.env`. Never put a `service_role` key in this frontend project.
   - Migration 004 grants `authenticated` users the table privileges required by the app; the RLS policies still restrict which rows and actions each role can access.
   - Create staff accounts in **Authentication → Users**. For each account, add a matching `public.user_profiles` row using its Auth user ID, full name, email, and role. The app requires an active profile to sign in.

   For an initial administrator profile, replace the example values and run this in the SQL Editor after creating that Auth user:
   ```sql
   INSERT INTO public.user_profiles (id, full_name, email, role)
   SELECT id, 'Admin Name', email, 'System Administrator'::public.user_role
   FROM auth.users
   WHERE email = 'admin@example.com';
   ```

3. **Run the development server:**
   ```bash
   npm run dev
   ```

   Sign in with an account created in Supabase Auth. The app loads its workspace and role from Supabase; the former in-app role switcher is not used for access control.

4. **Build for production:**
   ```bash
   npm run build
   ```
# Jamboree
# Jamboree
# Jamboree
