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

Customers can book and view their appointments on the same page. Their appointments load automatically after sign-in; signed-out visitors can sign in from the header.

The review step shows one active booking instead of the booking form and refreshes every 30 seconds while the page is visible. It prioritizes a pending request, then a confirmed appointment (including one created by the barber). It is hidden before sign-in and when only declined or cancelled bookings remain. Customers can request another booking after cancellation or once the ended booking is removed by the retention job. The barber can still create appointments manually, and existing multiple bookings are not deleted; only one is shown to the customer. Cancelling a pending request as admin records a decline; cancelling a confirmed appointment does not. After a successful replacement request, the old decline is hidden from the customer, not deleted. Existing cancellations cannot be classified retrospectively and remain labelled cancelled in the database.

Apply migrations through `202612280005_one_active_booking.sql` before deploying this summary. Test on an approved non-production project first. The existing retention job still deletes declined and other ended appointments.

Apply `202612240002_first_available_slots.sql` before deploying the updated picker; otherwise its initial search will report a database error.

The single-page admin dashboard combines the weekly calendar (day agenda on mobile) with pending booking and reschedule requests. Monday and Sunday are hidden by default; use the calendar toggle to show appointments on those days. Requests are stacked oldest first; successful acceptance removes the top note. The request count refreshes while the dashboard is open. Apply migrations through `202612280003_admin_request_queue.sql` before deploying the dashboard; otherwise the admin overview reports a migration error.

Customer booking and reschedule requests are limited to Tuesday through Saturday, 10:00–21:00 in Europe/Ljubljana, and must finish by 21:00. The customer date picker shows only Tuesday through Saturday. Apply migrations through `202612280002_regular_customer_hours_only.sql` before deploying this change. Previously saved one-off availability is retained but no longer opens customer slots; existing bookings and requests are not cancelled.

Customer requests require a phone number on the review step. The country selector defaults to Slovenia and accepts other international numbers. The number is stored on the appointment for the barber, not on the customer profile, and is deleted with the appointment under the existing retention policy. Customers enter it again for another booking. Google remains the only sign-in method; collecting the number does not enable SMS notifications.

Test migrations through `202612300001_require_booking_phone.sql` on an approved non-production project first. Coordinate applying it with deployment of this app version: it disables the older phone-free booking API, so old clients cannot create new requests afterward. The three-argument booking function and its one-active-booking protections must already exist from the earlier migrations. Existing bookings and stored phone numbers are unchanged.

Allowlisted admins are directed to the admin view after sign-in and can switch to the customer view and back. They can create confirmed bookings for a registered customer or a named walk-in, even outside availability or in the past. Starts use 15-minute increments; the existing retention job may immediately delete ended appointments. Nonexistent local times during the spring clock change are rejected. For the repeated autumn hour, a new or changed time uses PostgreSQL's standard-time interpretation; editing an appointment without changing its local start preserves its original instant.

Apply migrations through `202612280005_one_active_booking.sql` on an approved non-production project before testing the matching app. Run the booking-safety and email-queue integration tests below with the email worker disabled before deploying to production.

## Appointment retention

`202612240004_booking_retention.sql` enables Supabase Cron and schedules permanent deletion of ended appointments, regardless of status, approximately every minute. A past appointment is retained while it has a pending reschedule whose proposed time has not ended. Future appointments are retained, including in later months. The cleanup also deletes associated reschedule records and unreferenced released reservations; it does not delete customer accounts or profiles.

**Applying this migration starts deleting existing expired records on the next job run.** Test it on an approved non-production project first, and review backup and privacy requirements before production. After applying migrations through `202612240007_admin_manual_bookings.sql`, run `tests/booking-retention.integration.sql` as a whole in the Supabase SQL Editor to test cleanup in a rolled-back transaction, including walk-ins. Monitor the `delete-expired-bookings` job under Supabase Integrations > Cron; scheduling can be delayed by database downtime or job failures. Its run history is pruned after seven days. Database backups and provider logs have separate retention policies.

## Booking emails

The optional worker sends bilingual booking emails through Gmail or Resend. Customer-created booking, reschedule, and cancellation events go to the admin allowlist; admin-created registered-customer bookings, acceptance, cancellation, edits, and reschedule decisions go to the customer. Walk-ins do not receive email. Cancelling a pending request is the admin's rejection action. The database queues events transactionally; a failed delivery does not undo a booking.

Apply migrations through `202612240008_booking_without_phone.sql` in order. **Email is not active merely because the migration is applied.** First test the migrations and `tests/booking-email-queue.integration.sql` on an approved non-production project. The SQL test runs in a rolled-back transaction and does not send emails. The booking integration suite can generate notifications, so keep the email worker disabled when running it.

### Gmail setup

Gmail does not require a custom domain. Use a dedicated Gmail account where possible. Enable [Google 2-Step Verification](https://support.google.com/accounts/answer/185839) and create an [app password](https://support.google.com/accounts/answer/185833) for the worker. Google does not offer app passwords for every account; they may be unavailable for organizational accounts, security-key-only 2-Step Verification, or Advanced Protection. An app password grants access to the account: keep it private, revoke it if exposed, and replace it if the Google account password changes. Never send it in chat or commit it to a file.

1. Generate a random URL-safe worker secret privately, for example with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Never share its output. In the Supabase Vault dashboard, create exactly one secret named `booking_email_worker_secret` with that value and one named `booking_email_worker_url` with `https://<project-ref>.supabase.co/functions/v1/booking-emails`.
2. In Supabase Edge Function secrets, privately set `BOOKING_EMAIL_PROVIDER` to `gmail`, `GMAIL_ADDRESS` to the sending Gmail address, `GMAIL_APP_PASSWORD` to its app password, `ADMIN_GOOGLE_EMAILS` to the same comma-separated admin allowlist used by the app, and `NOTIFICATION_WORKER_SECRET` to the worker secret from step 1. The sending Gmail account may be different from the admin's sign-in account. The Edge runtime provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Keep the admin allowlists in sync and never expose these secrets to browser code.
3. Authenticate the Supabase CLI privately and deploy this repository's `booking-emails` function to the intended project: `npx supabase functions deploy booking-emails --project-ref <project-ref> --no-verify-jwt`. JWT verification is disabled for this function because it checks the separate worker secret itself. Do not deploy a version without that check. The function uses Gmail SMTP over TLS on port 465.
4. Run `supabase/email/schedule.sql` in that project's SQL Editor if the worker has not already been scheduled. It checks the Vault entries and schedules the worker. Supabase `pg_net` temporarily stores the decrypted worker authorization header in its request queue; restrict direct database login access accordingly. If switching an active worker from Resend, pause the existing scheduled job while changing secrets and deploying, then resume it.
5. Test using controlled customer and admin accounts, then check Edge Function logs and the `booking-email-worker` Cron job. A successful Cron run only means the HTTP request was queued; inspect Edge Function results too. To check for delivery failures without exposing recipient details, run `select status, count(*) from salon_private.booking_email_queue group by status;` in the SQL Editor.

The worker processes one recipient per minute and retries failures. Gmail has [sending limits](https://support.google.com/mail/answer/22839) and may temporarily block automated mail; monitor failures rather than relying on email as the only way to see requests. SMTP does not provide Resend-style idempotency: if Gmail accepts a message but confirmation or queue-state recording fails, a retry can send a duplicate. Live Gmail delivery must be tested after configuration.

### Existing Resend setup

Resend remains supported for existing installations; leave `BOOKING_EMAIL_PROVIDER` unset or set it to `resend`. When a verified Resend sending domain is available:

1. In Supabase Edge Function secrets, privately set `RESEND_API_KEY`, `RESEND_FROM_EMAIL` (an address on the verified domain), `ADMIN_GOOGLE_EMAILS` (the same comma-separated allowlist used by the app), and a unique `NOTIFICATION_WORKER_SECRET`. The Edge runtime provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Keep the admin allowlists in sync and never expose these secrets to browser code.
2. Generate a random URL-safe worker secret privately, for example with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Never share its output. In Supabase Vault, create exactly one secret named `booking_email_worker_secret` with that value and one named `booking_email_worker_url` with `https://<project-ref>.supabase.co/functions/v1/booking-emails`.
3. Authenticate the Supabase CLI privately and deploy this repository's `booking-emails` function to the intended project: `npx supabase functions deploy booking-emails --project-ref <project-ref> --no-verify-jwt`. JWT verification is disabled for this function because it checks the separate worker secret itself. Do not deploy a version without that check.
4. Run `supabase/email/schedule.sql` in that project's SQL Editor. It checks the Vault entries and schedules the worker. Supabase `pg_net` temporarily stores the decrypted worker authorization header in its request queue; restrict direct database login access accordingly.
5. Test customer and admin events using controlled accounts, then check Edge Function logs and the `booking-email-worker` Cron job. A successful Cron run only means the HTTP request was queued; inspect Edge Function results too. To check for delivery failures without exposing recipient details, run `select status, count(*) from salon_private.booking_email_queue group by status;` in the SQL Editor.

Resend uses per-recipient idempotency keys. For both providers, events not delivered within 23 hours are marked failed; delivery is not guaranteed. Sent and failed queue entries are removed after seven days, or sooner with their appointment. If an appointment is deleted, its queued emails are discarded; an email already in flight may still be delivered. Provider-side email data, logs, and backups have separate retention policies; review those and provider pricing, quotas, regions, and privacy terms before production.

## Booking safety and integration tests

The booking safety migration limits each customer to one pending booking request and serializes scheduling mutations. Migration `202612280005_one_active_booking.sql` also prevents customer requests while a confirmed booking exists; it does not change existing records or restrict manual admin bookings. On 2026-12-30 the user reported all 27 current booking-safety integration tests passing against the current project. Test migrations on a separate project before applying them elsewhere. The safety migration fails without deleting data if any customer already has multiple pending requests; resolve those requests before applying it.

The integration suite creates temporary authenticated users, bookings, reservations, and legacy availability fixtures, then removes only its own fixtures. It includes concurrent operations and temporarily reserves test times, including around the two-hour cutoff. Run it only against a project you have explicitly approved for test writes; a separate empty project is recommended. An interrupted or failed cleanup may leave test fixtures behind. Password sign-in must be enabled for the temporary accounts.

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
