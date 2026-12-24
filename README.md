# Salon booking system

Responsive salon booking app built with Next.js, TypeScript, Supabase, and Vercel. Requirements and agent context are maintained in [AGENTS.md](./AGENTS.md).

## Local development

1. Create a Supabase project and run the SQL migrations in `supabase/migrations` in order.
2. Configure Google as an OAuth provider in Supabase Auth. Register the Supabase callback URI shown in its dashboard with Google, then allow the app callback (`http://localhost:3000/auth/callback` and the production equivalent) in Supabase Auth's redirect URL settings.
3. Add the values below to an ignored `.env.local` file. Never commit real credentials.
4. Install dependencies with `npm install` and run `npm run dev`.

```text
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
ADMIN_GOOGLE_EMAILS=
```

The public booking interface displays a clear setup notice until the public Supabase URL and anon key are set. Booking writes and admin functions also require the migration and server-only service-role key.

If Node cannot verify Supabase's certificate but Windows trusts the connection, and you trust the certificates configured on that computer, start the app in PowerShell with the system certificate store enabled:

```powershell
$env:NODE_USE_SYSTEM_CA='1'
npm run dev
```

This setting applies to that terminal and its child processes. Do not disable certificate verification.

The booking and rescheduling date pickers search from the current salon date for the first day with an available time. The booking search starts when a service is selected, and each database request checks up to 14 days. A prefetched result older than 30 seconds is refreshed when the picker opens. If the search times out, the customer can retry or choose a date manually.

Apply `202612240002_first_available_slots.sql` before deploying the updated picker; otherwise its initial search will report a database error.

The admin calendar displays pending and confirmed appointments and proposed reschedules in a weekly grid, with a day view on mobile. The in-app request badge refreshes while the admin panel is open; it does not send push or email notifications. Apply `202612240003_admin_calendar.sql` before using the updated admin panel.

## Booking safety and integration tests

The booking safety migration limits each customer to one pending booking request and serializes scheduling mutations. All 14 booking-safety and availability-search integration tests passed against a Supabase project on 2026-12-24. Test migrations on a separate project before applying them elsewhere. The safety migration fails without deleting data if any customer already has multiple pending requests; resolve those requests before applying it.

The integration suite creates temporary authenticated users, bookings, reservations, and one-off availability, then removes only its own fixtures. It includes concurrent operations and temporarily reserves test times, including around the two-hour cutoff. Run it only against a project you have explicitly approved for test writes; a separate empty project is recommended. An interrupted or failed cleanup may leave test fixtures behind. Password sign-in must be enabled for the temporary accounts.

Set these variables privately in the PowerShell window that runs the tests; do not share their values:

```powershell
$env:BOOKING_TEST_SUPABASE_URL = '<project URL>'
$env:BOOKING_TEST_PUBLIC_KEY = '<project publishable or anon key>'
$env:BOOKING_TEST_SECRET_KEY = '<project secret or service-role key>'
$env:BOOKING_TEST_CONFIRM_HOST = '<hostname from the project URL>'
```

Replace the placeholders with values from the Supabase project settings. Apply the migrations in order using the project's SQL Editor, then run `node --test tests\booking-safety.integration.test.mjs` with Node.js 24 in that same PowerShell window. The exact hostname confirmation helps avoid accidentally targeting the wrong project. If Windows certificate trust is needed, set `NODE_USE_SYSTEM_CA` as described above. Close the window afterwards to clear its environment variables.

The suite does not establish a general request-rate limit or guarantee that all possible concurrency failures are absent.

## Sample calendar bookings

For an approved non-production project, you can run `supabase/demo/seed.sql` in the Supabase SQL Editor after applying the migrations. It creates six marked synthetic accounts and bookings, three confirmed and three pending, using available times. These bookings **reserve real slots**. The seed refuses to run again while its demo accounts exist. To remove them and their booking data after testing, run `supabase/demo/cleanup.sql` in the same project's SQL Editor. These optional scripts are not migrations and must not be used in production.

Alternatively, use the script below, which creates separate demo records:

On an explicitly approved non-production project, set the same four `BOOKING_TEST_*` variables described above and run:

```powershell
node scripts\demo-bookings.mjs create
```

This creates six clearly marked synthetic users and bookings: three confirmed and three pending. It uses available times over the next 60 days, so these bookings **reserve real slots** until removed. The command prints a demo ID and the exact cleanup command; keep that ID. Cleanup only targets users with matching demo emails and metadata, plus their associated records:

```powershell
node scripts\demo-bookings.mjs cleanup <demo-id>
```

If creation is interrupted or cleanup fails, use the printed ID to retry cleanup. Do not share keys or run this against a production project.

## Commands

- `npm run dev` — start local development
- `npm run lint` — run ESLint
- `npm run typecheck` — run TypeScript checks
- `npm run build` — create a production build
- `node --test tests\availability-search.test.mjs` — test the available-date search on Node.js 24
- `node --test tests\admin-calendar.test.mjs` — test calendar placement and clock changes on Node.js 24
