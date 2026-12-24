import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

import { addCalendarDays, calendarDateInTimeZone } from "../src/lib/availability-search.ts";

const fixtures = [
  { name: "TEST: Alex", service: "fast-fade", confirmed: true },
  { name: "TEST: Sam", service: "sisanje", confirmed: false },
  { name: "TEST: Jamie", service: "sisanje-brada", confirmed: true },
  { name: "TEST: Robin", service: "fast-fade", confirmed: false },
  { name: "TEST: Taylor", service: "sisanje", confirmed: true },
  { name: "TEST: Morgan", service: "sisanje-brada", confirmed: false },
];

const mode = process.argv[2];
const requestedId = process.argv[3];
if ((mode !== "create" && mode !== "cleanup") || (mode === "cleanup" && !/^[a-f0-9]{32}$/.test(requestedId ?? ""))) {
  throw new Error("Usage: node scripts\\demo-bookings.mjs create | cleanup <demo-id>");
}

const url = process.env.BOOKING_TEST_SUPABASE_URL;
const publicKey = process.env.BOOKING_TEST_PUBLIC_KEY;
const secretKey = process.env.BOOKING_TEST_SECRET_KEY;
const confirmedHost = process.env.BOOKING_TEST_CONFIRM_HOST;
if (!url || !publicKey || !secretKey || !confirmedHost) {
  throw new Error("Set the four BOOKING_TEST variables described in the README.");
}
const project = new URL(url);
if (project.protocol !== "https:" || project.hostname !== confirmedHost || project.pathname !== "/" ||
    project.username || project.password || project.search || project.hash) {
  throw new Error("BOOKING_TEST_CONFIRM_HOST must exactly match the HTTPS project URL hostname.");
}

const options = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };
const admin = createClient(url, secretKey, options);
const anonymous = createClient(url, publicKey, options);
const emailFor = (runId, index) => `booking-demo-${runId}-${index}@example.com`;

function checked(result, operation) {
  if (result.error) throw new Error(`${operation}: ${result.error.message}`);
  return result.data;
}

async function cleanupIds(runId, ids) {
  for (const id of ids) {
    const result = checked(await admin.auth.admin.getUserById(id), "Verify demo user");
    const user = result?.user;
    if (!user || user.user_metadata?.booking_demo_run_id !== runId ||
        !fixtures.some((_, index) => user.email === emailFor(runId, index))) {
      throw new Error("Refusing to delete an account that is not marked for this demo.");
    }
  }
  if (!ids.length) return;
  checked(await admin.from("reschedule_requests").delete().in("customer_id", ids), "Delete demo reschedules");
  checked(await admin.from("bookings").delete().in("customer_id", ids), "Delete demo bookings");
  checked(await admin.from("reservations").delete().in("created_by", ids), "Delete demo reservations");
  for (const id of ids) checked(await admin.auth.admin.deleteUser(id), "Delete demo user");
}

async function cleanup(runId) {
  const emails = fixtures.map((_, index) => emailFor(runId, index));
  const profiles = checked(await admin.from("profiles").select("id,email").in("email", emails), "Find demo accounts");
  if (!profiles) throw new Error("Could not retrieve demo profiles.");
  await cleanupIds(runId, profiles.map((profile) => profile.id));
  console.log(`Removed ${profiles.length} demo account(s) and their bookings.`);
}

async function create() {
  const runId = randomUUID().replaceAll("-", "");
  const ids = [];
  let date = calendarDateInTimeZone(new Date(), "Europe/Ljubljana");
  let offset = 0;
  let onDay = 0;
  console.log(`Demo ID: ${runId}`);

  try {
    for (let index = 0; index < fixtures.length; index += 1) {
      const fixture = fixtures[index];
      let slot;
      while (offset < 60) {
        const available = checked(await anonymous.rpc("get_available_slots", {
          p_service_id: fixture.service,
          p_date: date,
        }), "Find a demo appointment");
        if (!available) throw new Error("Availability search returned no data.");
        if (available.length) {
          slot = available[0];
          break;
        }
        date = addCalendarDays(date, 1);
        offset += 1;
        onDay = 0;
      }
      if (!slot) throw new Error("Could not find enough available times within 60 days.");

      const email = emailFor(runId, index);
      const password = `${randomUUID()}Aa1!`;
      const created = checked(await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fixture.name, booking_demo_run_id: runId },
      }), "Create demo account");
      if (!created?.user?.id) throw new Error("Demo account ID is missing.");
      ids.push(created.user.id);
      const customer = createClient(url, publicKey, options);
      checked(await customer.auth.signInWithPassword({ email, password }), "Sign in demo account");
      const bookingId = checked(await customer.rpc("request_booking", {
        p_service_id: fixture.service,
        p_starts_at: slot.starts_at,
        p_phone_number: "+38610000000",
      }), "Create demo booking");
      if (!bookingId) throw new Error("Demo booking ID is missing.");
      if (fixture.confirmed) {
        checked(await admin.rpc("admin_accept_booking", { p_booking_id: bookingId }), "Confirm demo booking");
      }
      console.log(`${fixture.name}: ${date} ${fixture.confirmed ? "confirmed" : "pending"}`);
      onDay += 1;
      if (onDay === 2) {
        date = addCalendarDays(date, 1);
        offset += 1;
        onDay = 0;
      }
    }
    console.log(`To remove these demo records: node scripts\\demo-bookings.mjs cleanup ${runId}`);
  } catch (error) {
    try {
      await cleanupIds(runId, ids);
      console.error("Demo creation failed; created demo records were removed.");
    } catch (cleanupError) {
      console.error(`Demo cleanup failed: ${cleanupError instanceof Error ? cleanupError.message : cleanupError}`);
      console.error(`Retry cleanup with demo ID ${runId}.`);
    }
    throw error;
  }
}

try {
  if (mode === "create") await create();
  else await cleanup(requestedId);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
