# Salon Booking System Context

## Project

A booking system for Kod Klemze, a hair salon operated by one barber/admin and serving approximately 100 customers, with around 50 haircuts per week.

The workspace began empty and is now the app root. It has no Git metadata; do not assume an existing remote or branch.

## Confirmed requirements

- Customers and the barber use the system as separate user roles.
- The salon currently has one barber and does not take online payments; multi-barber scheduling and online payments are not needed for the current MVP.
- Keep booking and admin features modular so payments and analytics can be added later; do not introduce those features into the current MVP.
- Users authenticate with Google Single Sign-On (OAuth); ask Google to show the account chooser at each sign-in, including after sign-out.
- The barber/admin has full control over bookings and can accept, cancel, or edit them at any time.
- Customer booking requests wait for the barber/admin to accept them.
- Customers may edit/reschedule or cancel their bookings up to two hours before the booking.
- Services and maximum durations provided so far:
  - Fast fade: up to 30 minutes.
  - Šišanje: up to 1 hour.
  - Šišanje + brada: up to 1 hour 15 minutes.
- Customers can request appointments only Tuesday through Saturday, 10:00–21:00. The admin can create appointments outside these hours by arrangement.
- The salon timezone is Europe/Ljubljana.
- The product is a responsive web app.
- The interface supports Slovenian and English.
- Use compact mobile booking steps and single-page customer and admin dashboards; customer booking and booking history share the same page. Keep content accessible on smaller or zoomed screens.
- Use wider customer and admin layouts on desktop while retaining the compact mobile layout.
- Keep the customer service choices in a vertical column. On desktop, show the current booking selection and its continue action during booking, or the current booking status beside an active booking; do not show a generic booking information card.
- Use a consistent light design across customer and admin views with a solid warm-ivory background, softly rounded cards, panels and buttons, forest-green and terracotta accents, a desktop weekly calendar, and a mobile agenda. Do not show customer navigation tabs in the top header or mobile bottom navigation in either view.
- Keep language selection in the footer and offer admins a distinct floating control for switching between barber and customer views, outside the header.
- Keep the header brand and compact sign-in or sign-out button on one row, using matching button styles with distinct login and logout icons in both views. Align the main content width with the header.
- Show pending booking and reschedule requests as a first-in, first-out stack on the admin dashboard; animate successful acceptance with a reduced-motion alternative. Clearly label each request type and show both the current and proposed times for reschedules.
- The barber's admin role is granted through a server-side allowlist of Google accounts.
- After Google sign-in, allowlisted admins go directly to the admin view and can switch between admin and customer views.
- Admins can create immediately confirmed bookings for registered customers or named walk-ins, including outside availability or in the past. Admin starts use 15-minute increments.
- Registered customers receive an email confirmation for admin-created bookings when email delivery is configured; walk-ins have no email address.
- Each service reserves its listed maximum duration.
- Customer booking requests require a phone number on the review step, with an international calling-code selector defaulting to Slovenia. Store the number on the appointment for the barber; ask again for a new booking rather than saving it to the customer profile. Google remains the only sign-in method; do not imply SMS sign-in or reminders.
- Apply `202612300001_require_booking_phone.sql` before deploying the matching booking interface, after testing on an approved non-production project. The migration disables older phone-free booking clients, so coordinate the deployment.
- Customer booking starts are offered in 15-minute increments.
- Booking and rescheduling pickers initially find the earliest available day for the chosen service, provide a Tuesday–Saturday month calendar for manual date selection (in a date sheet on mobile), and offer a first-available action that selects both the earliest day and time. Hide Sunday and Monday in both the calendar and mobile date strip. Show up to 30 times per page on desktop and six per page on mobile, using up to six columns where space permits; do not display the timezone label above the times.
- Customer reschedule requests require admin approval.
- One-off customer availability is no longer offered; previously saved availability exceptions remain stored but do not open customer booking times after the corresponding migration.
- Apply `202612280002_regular_customer_hours_only.sql` before deploying the matching admin interface.
- Apply `202612280003_admin_request_queue.sql` before deploying the single-page admin dashboard.
- A pending booking request reserves the requested time to prevent competing requests.
- Customers cannot create a new booking request while they have a pending or confirmed booking, including one created by the barber. There is no hourly booking-request limit. Admins can still create appointments manually and existing multiple bookings are retained.
- While a customer has a pending or confirmed booking, show step 3 (review) with its service, duration, date, status, and available management actions instead of the booking form. Prioritize pending when both exist; return to booking when no active booking remains. Do not show the summary for declined or cancelled bookings or before sign-in. A new successful request hides earlier declined requests without deleting them. Existing cancellations remain cancelled because their cause is unknown.
- Apply `202612280005_one_active_booking.sql` before deploying the matching customer summary; test it on an approved non-production project first.
- The original confirmed booking remains confirmed while a reschedule request awaits approval.
- Permanently delete appointments of any status after their end time, with an approximately minute-based cleanup. Preserve a past appointment while a pending reschedule's proposed time has not ended; keep future appointments in all months.
- Show an in-app admin badge for pending bookings and reschedule requests while the admin panel is open; browser push remains out of scope.
- Send bilingual email notifications through Gmail or the existing Resend integration: customer booking/reschedule requests and cancellations to all allowlisted admins, and admin acceptance, cancellation, edits, and reschedule decisions to the customer. Cancelling a pending booking acts as rejection. Queue delivery and discard unsent notifications when the associated booking is deleted.
- The admin calendar shows pending and confirmed bookings in a compact weekly 15-minute grid without an inner vertical scrollbar, with a day view on mobile. Hide Monday and Sunday by default, with a toggle to show them for appointments by arrangement. Proposed reschedules are shown separately until resolved. When the dashboard is stacked, show the calendar before requests.

## Planning status

Core product requirements and the technical direction below are approved. The initial app implementation is in place; end-to-end testing and deployment setup remain.

Latest setup check: the expected public tables are present, the local OAuth callback URL is allowlisted, and Google sign-in succeeded. On 2026-12-28 the user reported applying all migrations through `202612280005_one_active_booking.sql` to the current project; this has not been independently verified. On 2026-12-30 the user reported all 27 current booking-safety integration tests passing against the current project, covering authorization, conflicts, cutoffs, calendar and request ordering, availability, and selected concurrent admin/customer operations. These tests use synthetic password accounts and do not replace end-to-end Google-authenticated customer and admin flow testing or prove the absence of all concurrency issues. The first-available-slots query also returned availability in an earlier browser check. On this Windows setup, Node needed the system certificate store to reach Supabase; see the README. Never include credentials in this document.

## Initial MVP plan

1. Establish Google OAuth sign-in and enforce customer/admin permissions.
2. Provide the service catalog and regular weekly customer availability.
3. Let customers request bookings, view their bookings, reschedule with admin approval, and cancel up to two hours before the appointment.
4. Give the barber an admin view to accept, edit, or cancel bookings without customer-side restrictions.
5. Prevent overlapping time reservations, including pending requests; preserve the original appointment until a reschedule is accepted.
6. Show pending-request counts in the admin panel and send booking emails; defer browser push notifications.

## Approved technical direction

- Build a responsive web app with Next.js and TypeScript.
- Use Supabase for managed PostgreSQL and Google OAuth authentication, and Vercel for app hosting.
- Select EU regions for application/data hosting where available, and store booking instants with timezone-aware timestamps using Europe/Ljubljana for salon rules and display.
- Enforce role checks on the server and in database policies; keep the admin Google-account allowlist out of client code.
- Create or reserve appointment slots transactionally in PostgreSQL so concurrent requests cannot double-book, including while requests are pending.
- This managed setup is approved to keep operations small for one salon; review provider plans, regional availability, and privacy needs before deployment.

### Cost estimate

Pricing checked 2026-12-23; verify again before deployment:

- Vercel Pro: $20/month, with included usage credit; additional usage may cost extra ([pricing](https://vercel.com/pricing)).
- Supabase Pro: from $25/month for one project, including compute credits for a Micro instance; usage beyond included quotas may cost extra ([pricing](https://supabase.com/pricing)).
- Estimated paid baseline: about $45/month before taxes, domain registration, or optional add-ons.
- Supabase Free is $0 but pauses projects after one week of inactivity; treat it as suitable for development/testing, not a reliability target for live bookings.

## Implementation sequence

1. [x] Initialize the Next.js/TypeScript application and environment-variable documentation without committing credentials.
2. [x] Implement Google OAuth integration and server-side admin allowlist checks; Google sign-in has succeeded locally.
3. [x] Create the PostgreSQL schema, access policies, and salon-service seed data; the initial schema is present in the tested project.
4. [x] Implement transactional booking/reschedule functions, overlap prevention, approval transitions, and the two-hour customer cutoff; exercise them against Supabase integration tests.
5. [x] Build bilingual customer flows for service/time selection, booking requests, booking history, reschedule requests, and cancellations.
6. [x] Build barber controls for accepting, editing, cancelling, and manually creating bookings.
7. [ ] Test Google-authenticated customer/admin flows and timezone transitions end to end; verify deployment configuration and billing.

## Remaining deployment detail

- The barber's Google account must be added to the server-side allowlist during setup; do not place its address or OAuth secrets in client code or this document.

## Agent guidance

- Treat the confirmed requirements above as the current source of truth.
- Ask before making consequential product or policy assumptions.
- Update this document when requirements or agreed design decisions change; keep confirmed decisions separate from unresolved questions.
- This project uses the installed Next.js App Router. Before relying on unfamiliar APIs, check the version-matched docs under `node_modules/next/dist/docs/`.
- Keep private credentials in ignored environment files and server-only modules; never expose the Supabase service-role key to browser code.
- The scaffold currently installs Next.js 16.5.3; its generated agent guidance warns of breaking API changes. Preserve any Next.js upgrade reminders added by the CLI and consult the installed docs before changing framework APIs.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
