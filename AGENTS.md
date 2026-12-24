# Salon Booking System Context

## Project

A booking system for a hair salon operated by one barber/admin and serving approximately 100 customers, with around 50 haircuts per week.

The workspace began empty and is now the app root. It has no Git metadata; do not assume an existing remote or branch.

## Confirmed requirements

- Customers and the barber use the system as separate user roles.
- Users authenticate with Google Single Sign-On (OAuth).
- The barber/admin has full control over bookings and can accept, cancel, or edit them at any time.
- Customer booking requests wait for the barber/admin to accept them.
- Customers may edit/reschedule or cancel their bookings up to two hours before the booking.
- Services and maximum durations provided so far:
  - Fast fade: up to 30 minutes.
  - Šišanje: up to 1 hour.
  - Šišanje + brada: up to 1 hour 15 minutes.
- Regular availability is Tuesday through Saturday, 10:00–20:00. Other dates are unavailable or available by arrangement.
- The salon timezone is Europe/Ljubljana.
- The product is a responsive web app.
- The interface supports Slovenian and English.
- Use compact mobile booking steps and admin tabs with pagination to minimize scrolling; keep content accessible on smaller or zoomed screens.
- Use an elegant black, gold, and white visual style with subtle patterns, while preserving the compact layout.
- The barber's admin role is granted through a server-side allowlist of Google accounts.
- Each service reserves its listed maximum duration.
- A customer must enter an international phone number for each new booking; it is stored with that booking and displayed to the admin. Older bookings may lack one.
- Customer booking starts are offered in 15-minute increments.
- Booking and rescheduling pickers initially find the earliest available day for the chosen service, while allowing manual date selection.
- Customer reschedule requests require admin approval.
- The barber/admin can manually create one-off availability outside regular hours/days.
- A pending booking request reserves the requested time to prevent competing requests.
- Each customer may have at most one pending new booking request. There is no hourly booking-request limit.
- The original confirmed booking remains confirmed while a reschedule request awaits approval.
- Permanently delete appointments of any status after their end time, with an approximately minute-based cleanup. Preserve a past appointment while a pending reschedule's proposed time has not ended; keep future appointments in all months.
- Show an in-app admin badge for pending bookings and reschedule requests while the admin panel is open; browser push remains out of scope.
- Send bilingual email notifications through Resend: customer booking/reschedule requests and cancellations to all allowlisted admins, and admin acceptance, cancellation, edits, and reschedule decisions to the customer. Cancelling a pending booking acts as rejection. Queue delivery and discard unsent notifications when the associated booking is deleted.
- The admin calendar shows pending and confirmed bookings in a weekly 15-minute grid, with a day view on mobile. Proposed reschedules are shown separately until resolved.

## Planning status

Core product requirements and the technical direction below are approved. The initial app implementation is in place; end-to-end testing and deployment setup remain.

Latest setup check: the expected public tables are present, the local OAuth callback URL is allowlisted, and Google sign-in succeeded. On 2026-12-24 the user reported all 14 booking-safety and availability-search integration tests passing against a Supabase project, covering database authorization, conflicts, cutoff behavior, selected concurrent admin/customer operations, and batched availability. The admin calendar migration was subsequently applied; its two additional integration tests still need to run. The first-available-slots query also returned availability in a browser check. These tests use synthetic password accounts and do not replace end-to-end Google-authenticated customer and admin flow testing or prove the absence of all concurrency issues. On this Windows setup, Node needed the system certificate store to reach Supabase; see the README. Never include credentials in this document.

## Initial MVP plan

1. Establish Google OAuth sign-in and enforce customer/admin permissions.
2. Provide the service catalog, regular weekly availability, and barber-managed one-off availability.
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
6. [x] Build barber controls for accepting, editing, and cancelling bookings and managing one-off availability.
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
