# BSP Agusan Council – Jamboree Management System

A full-stack Scouting Jamboree management platform for the **Boy Scouts of the Philippines – Agusan Council**, featuring participant registration, duplicate detection, Excel import validation, partial payments, global atomic cash receipt vouchers (`CRV-0001+`), daily registration, external-fund, and cash-advance expense reporting, donations, token inventory, auditable cash advance releases, line-item liquidations with optional supporting documents, reimbursements, and audit logging.

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure Supabase:**
   - Create a new project in [Supabase](https://supabase.com).
   - Open the **SQL Editor** and execute every file in `supabase/migrations/` in numeric order, through `035_add_external_funds_to_cash_available.sql`.
   - The finance migrations set all registration section defaults to ₱500 and add the cash advance approval, release, liquidation, optional document storage, and reimbursement workflow. Approval does not deduct funds; confirmed releases reduce total available funds. Migration 007 grants the self-approval override only to `ccermeister13@gmail.com`; migration 008 removes the conflicting legacy constraint while keeping direct authenticated table updates revoked. Migration 009 makes release, expense, and returned-cash documents optional. Migration 010 updates the Jamboree name, venue, and dates. Migration 011 adds System Administrator-only contingent editing and archiving. Migration 012 voids linked payments from registration and available-cash totals when a participant or contingent is cancelled, while recording the cancellation in the audit trail. Migration 013 adjusts the System Reset RPC for databases that require a WHERE clause on DELETE statements. Migration 014 resets contingent numbering with a system reset and assigns roster numbers such as `AGU-001-0001`. Migration 015 fixes execution permissions for the contingent participant-code trigger. Migration 016 renumbers existing contingents contiguously and prevents failed registrations from consuming a number. Migration 017 adds the audited External Funds ledger and includes it in dashboard totals and System Reset. Migration 018 allows cash advances to be released from combined registration collections and active external funds, accounting for prior releases and returned cash.
   - Migration 019 verifies the supplied Auth IDs and email addresses, then assigns those profiles the System Administrator role.
   - Migration 020 adds the Viewer role. Run it separately and let it finish before migration 021, which assigns `joyzar010@gmail.com` that role, permits viewing audit logs, and blocks viewer writes, uploads, and cash-advance liquidation submissions.
   - Migration 030 adds the role-protected staff roster and the public exact-ID lookup used on the sign-in page. Staff imports are stored separately from participants.
   - Migration 031 allows Registration Personnel and System Administrators to delete staff records; existing staff update permissions support editing.
   - Migration 032 adds the participant's district to sign-in ID lookup results.
   - Migration 033 adds the separate Service Team Registration roster and includes service team IDs in sign-in ID lookup.
   - Migration 034 adds the Cash Available source ledger. Its first entry is the current cash-on-hand opening balance; earlier cash-advance releases are ignored, and releases/returns after the opening entry adjust the balance. Later source entries add funds. Registration collections, Palaro collections, and External Funds are excluded unless explicitly added from the External Funds page. It also updates the cash-release balance check and System Reset.
   - Migration 035 adds an “Add to Cash Available” action for individual active External Funds records, prevents duplicate additions, and protects linked records from edits until the cash-source entry is voided.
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
