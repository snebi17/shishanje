import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, test } from "node:test";
import { createClient } from "@supabase/supabase-js";

import { addCalendarDays } from "../src/lib/availability-search.ts";
import { localDateTimeInSalon } from "../src/lib/format.ts";

const url = process.env.BOOKING_TEST_SUPABASE_URL;
const publicKey = process.env.BOOKING_TEST_PUBLIC_KEY;
const secretKey = process.env.BOOKING_TEST_SECRET_KEY;
const confirmedHost = process.env.BOOKING_TEST_CONFIRM_HOST;

if (!url || !publicKey || !secretKey || !confirmedHost) {
  throw new Error("Set the four BOOKING_TEST variables described in the README before running integration tests.");
}
const projectUrl = new URL(url);
if (projectUrl.protocol !== "https:" || projectUrl.hostname !== confirmedHost || projectUrl.pathname !== "/") {
  throw new Error("BOOKING_TEST_CONFIRM_HOST must exactly match the HTTPS project URL hostname.");
}

const clientOptions = {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
};
const admin = createClient(url, secretKey, clientOptions);
const anonymous = createClient(url, publicKey, clientOptions);
const userIds = [];
const users = [];
const availabilityIds = new Set();
const walkInBookingIds = new Set();
let slots = [];
let testDate = "";

function assertSuccess(result, context) {
  assert.equal(result.error, null, `${context}: ${result.error?.message}`);
  return result.data;
}

function assertNoDeadlock(result) {
  assert.notEqual(result.error?.code, "40P01", "A database deadlock occurred");
  assert.doesNotMatch(result.error?.message ?? "", /deadlock detected/i);
}

function assertRejected(result, expectedMessage) {
  assert.ok(result.error, "Operation unexpectedly succeeded");
  assert.match(result.error.message, expectedMessage);
  assertNoDeadlock(result);
}

async function createUser() {
  const identifier = randomUUID().replaceAll("-", "");
  const email = `booking-test-${identifier}@example.com`;
  const password = `${randomUUID()}Aa1!`;
  const created = assertSuccess(
    await admin.auth.admin.createUser({ email, password, email_confirm: true }),
    "Create test user",
  );
  assert.ok(created.user?.id, "Test user ID is missing");
  userIds.push(created.user.id);
  const client = createClient(url, publicKey, clientOptions);
  assertSuccess(await client.auth.signInWithPassword({ email, password }), "Sign in test user");
  return client;
}

async function cleanupRecords() {
  if (walkInBookingIds.size) {
    assertSuccess(await admin.from("bookings").delete().in("id", [...walkInBookingIds]), "Remove walk-in bookings");
    walkInBookingIds.clear();
  }
  if (userIds.length) {
    assertSuccess(await admin.from("reschedule_requests").delete().in("customer_id", userIds), "Remove test reschedules");
    assertSuccess(await admin.from("bookings").delete().in("customer_id", userIds), "Remove test bookings");
    assertSuccess(await admin.from("reservations").delete().in("created_by", userIds), "Remove test reservations");
  }
  if (availabilityIds.size) {
    assertSuccess(
      await admin.from("availability_exceptions").delete().in("id", [...availabilityIds]),
      "Remove test availability",
    );
    availabilityIds.clear();
  }
}

function manualBookingArgs(overrides = {}) {
  return {
    p_admin_user_id: userIds[0],
    p_customer_id: null,
    p_walk_in_name: "Test walk-in",
    p_phone_number: null,
    p_service_id: "fast-fade",
    p_starts_at: `${addCalendarDays(testDate, -1)}T08:00`,
    ...overrides,
  };
}

async function createManualBooking(overrides = {}) {
  const input = manualBookingArgs(overrides);
  const id = assertSuccess(await admin.rpc("admin_create_booking", input), "Create manual booking");
  if (!input.p_customer_id) walkInBookingIds.add(id);
  return id;
}

async function makeBooking(user, slot) {
  return assertSuccess(await user.rpc("request_booking", {
    p_service_id: "fast-fade",
    p_starts_at: slot.starts_at,
    p_phone_number: "+38610000000",
  }), "Create booking");
}

async function confirmBooking(id) {
  assertSuccess(await admin.rpc("admin_accept_booking", { p_booking_id: id }), "Confirm booking");
}

async function bookingRecord(id) {
  return assertSuccess(
    await admin.from("bookings").select("id,status,reservation_id").eq("id", id).single(),
    "Load test booking",
  );
}

async function reservationRecord(id) {
  return assertSuccess(
    await admin.from("reservations").select("id,status").eq("id", id).single(),
    "Load test reservation",
  );
}

async function createConfirmedFixture(startsAt) {
  const reservation = assertSuccess(await admin.from("reservations").insert({
    starts_at: startsAt.toISOString(),
    ends_at: new Date(startsAt.getTime() + 30 * 60_000).toISOString(),
    status: "confirmed",
    created_by: userIds[0],
  }).select("id").single(), "Create confirmed test reservation");
  const booking = assertSuccess(await admin.from("bookings").insert({
    customer_id: userIds[0],
    service_id: "fast-fade",
    reservation_id: reservation.id,
    status: "confirmed",
  }).select("id").single(), "Create confirmed test booking");
  return { bookingId: booking.id, reservationId: reservation.id };
}

async function findTestSlots() {
  const date = new Date();
  date.setUTCHours(12, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + 400);
  while (date.getUTCDay() !== 2) date.setUTCDate(date.getUTCDate() + 1);
  let day = date.toISOString().slice(0, 10);
  for (let week = 0; week < 12; week += 1) {
    const available = assertSuccess(await anonymous.rpc("get_available_slots", {
      p_service_id: "sisanje-brada",
      p_date: day,
    }), "Find test slots");
    const spaced = [];
    for (const slot of available) {
      if (!spaced.length || Date.parse(slot.starts_at) - Date.parse(spaced.at(-1).starts_at) >= 90 * 60_000) {
        spaced.push(slot);
      }
      if (spaced.length === 4) return { date: day, slots: spaced };
    }
    day = addCalendarDays(day, 7);
  }
  throw new Error("Could not find four separate test slots. Use an empty test project.");
}

before(async () => {
  users.push(await createUser());
  users.push(await createUser());
  ({ date: testDate, slots } = await findTestSlots());
});

afterEach(async () => {
  await cleanupRecords();
});

after(async () => {
  await cleanupRecords();
  for (const id of userIds) {
    assertSuccess(await admin.auth.admin.deleteUser(id), "Remove test user");
  }
});

test("customers cannot call admin or unlocked functions or write reservations directly", { timeout: 60_000 }, async () => {
  const id = randomUUID();
  const checks = await Promise.all([
    anonymous.rpc("request_booking", { p_service_id: "fast-fade", p_starts_at: slots[0].starts_at, p_phone_number: "+38610000000" }),
    users[0].rpc("admin_cancel_booking", { p_booking_id: id }),
    users[0].rpc("admin_calendar_overview", { p_week_start: addCalendarDays(testDate, -1) }),
    users[0].rpc("admin_find_customers", { p_query: "booking-test" }),
    anonymous.rpc("admin_find_customers", { p_query: "booking-test" }),
    users[0].rpc("admin_create_booking", manualBookingArgs()),
    anonymous.rpc("admin_create_booking", manualBookingArgs()),
    users[0].rpc("delete_expired_bookings"),
    users[0].rpc("request_booking_unlocked", { p_service_id: "fast-fade", p_starts_at: slots[0].starts_at }),
    users[0].from("reservations").insert({
      starts_at: slots[0].starts_at,
      ends_at: slots[0].ends_at,
      created_by: userIds[0],
    }),
  ]);
  for (const result of checks) assert.ok(result.error, "Unauthorized operation unexpectedly succeeded");
});

test("admin can search and create a confirmed booking for a registered customer", { timeout: 60_000 }, async () => {
  const profile = assertSuccess(await admin.from("profiles").select("email").eq("id", userIds[1]).single(), "Load test profile");
  const results = assertSuccess(await admin.rpc("admin_find_customers", { p_query: profile.email }), "Search customers");
  assert.ok(results.some((customer) => customer.id === userIds[1]));
  assertRejected(await admin.rpc("admin_find_customers", { p_query: "x" }), /at least two/i);
  const id = await createManualBooking({
    p_customer_id: userIds[1], p_walk_in_name: null,
  });
  const booking = await bookingRecord(id);
  assert.equal(booking.status, "confirmed");
  assert.equal((await reservationRecord(booking.reservation_id)).status, "confirmed");
  const details = assertSuccess(await admin.from("bookings").select("phone_number").eq("id", id).single(), "Load manual booking");
  assert.equal(details.phone_number, null);
  const own = assertSuccess(await users[1].rpc("get_my_bookings"), "Load customer bookings");
  assert.ok(own.some((entry) => entry.booking_id === id));
  const other = assertSuccess(await users[0].rpc("get_my_bookings"), "Load another customer's bookings");
  assert.ok(!other.some((entry) => entry.booking_id === id));
});

test("admin creates and edits walk-ins outside availability with safe validation", { timeout: 60_000 }, async () => {
  assertRejected(await admin.rpc("admin_create_booking", manualBookingArgs({ p_walk_in_name: " " })), /walk-in name/i);
  assertRejected(await admin.rpc("admin_create_booking", manualBookingArgs({ p_customer_id: userIds[1] })), /walk-in name/i);
  assertRejected(await admin.rpc("admin_create_booking", manualBookingArgs({ p_starts_at: `${testDate}T08:01` })), /15-minute/i);
  assertRejected(await admin.rpc("admin_create_booking", manualBookingArgs({ p_starts_at: "2030-03-31T02:30" })), /does not exist/i);
  const id = await createManualBooking();
  const overview = assertSuccess(await admin.rpc("admin_calendar_overview", {
    p_week_start: addCalendarDays(testDate, -1),
  }), "Load walk-in");
  const walkIn = overview.bookings.find((booking) => booking.id === id);
  assert.equal(walkIn?.customer_name, "Test walk-in");
  assert.equal(walkIn.customer_email, "");
  assert.equal(walkIn.phone_number, null);
  assertSuccess(await admin.rpc("admin_edit_booking", {
    p_booking_id: id, p_service_id: "sisanje", p_starts_at: `${addCalendarDays(testDate, -1)}T08:30`,
  }), "Edit outside availability");
  assertRejected(await admin.rpc("admin_edit_booking", {
    p_booking_id: id, p_service_id: "fast-fade", p_starts_at: "2030-03-31T02:30",
  }), /does not exist/i);
  assertSuccess(await admin.rpc("admin_cancel_booking", { p_booking_id: id }), "Cancel walk-in");
  const past = await createManualBooking({ p_starts_at: "2000-01-03T08:00" });
  assert.ok(past);
});

test("simultaneous customer and manual bookings cannot overlap", { timeout: 60_000 }, async () => {
  const outcomes = await Promise.all([
    admin.rpc("admin_create_booking", manualBookingArgs({ p_starts_at: localDateTimeInSalon(slots[0].starts_at) })),
    users[0].rpc("request_booking", {
      p_service_id: "fast-fade", p_starts_at: slots[0].starts_at,
      p_phone_number: "+38610000000",
    }),
  ]);
  if (!outcomes[0].error) walkInBookingIds.add(outcomes[0].data);
  outcomes.forEach(assertNoDeadlock);
  assert.equal(outcomes.filter((result) => !result.error).length, 1);
  assertRejected(outcomes.find((result) => result.error), /overlap|just reserved/i);
});

test("manual autumn times use standard time and unchanged edits preserve the original occurrence", { timeout: 60_000 }, async () => {
  const year = Number(testDate.slice(0, 4)) + 1;
  const lastSunday = 31 - new Date(Date.UTC(year, 9, 31)).getUTCDay();
  const date = `${year}-10-${String(lastSunday).padStart(2, "0")}`;
  const laterId = await createManualBooking({ p_starts_at: `${date}T02:30` });
  const later = await bookingRecord(laterId);
  const laterTime = assertSuccess(await admin.from("reservations").select("starts_at").eq("id", later.reservation_id).single(), "Load repeated time");
  assert.equal(Date.parse(laterTime.starts_at), Date.parse(`${date}T01:30:00Z`));
  assertSuccess(await admin.rpc("admin_cancel_booking", { p_booking_id: laterId }), "Release later occurrence");

  const earlier = await createConfirmedFixture(new Date(`${date}T00:30:00Z`));
  assertSuccess(await admin.rpc("admin_edit_booking", {
    p_booking_id: earlier.bookingId, p_service_id: "sisanje", p_starts_at: `${date}T02:30`,
  }), "Edit repeated time without changing start");
  const preserved = assertSuccess(await admin.from("reservations").select("starts_at").eq("id", earlier.reservationId).single(), "Load preserved start");
  assert.equal(Date.parse(preserved.starts_at), Date.parse(`${date}T00:30:00Z`));
});

test("customer requests require a valid phone and store it with the booking", { timeout: 60_000 }, async () => {
  const args = { p_service_id: "fast-fade", p_starts_at: slots[0].starts_at };
  assert.ok((await users[0].rpc("request_booking", args)).error, "The phone-free overload must not be callable");
  for (const phone of ["", "040123456", "+123", "+38640x123456"]) {
    assertRejected(await users[0].rpc("request_booking", { ...args, p_phone_number: phone }), /valid international phone number/i);
  }
  const bookingId = await makeBooking(users[0], slots[0]);
  const booking = assertSuccess(await admin.from("bookings").select("phone_number").eq("id", bookingId).single(), "Load booking");
  assert.equal(booking.phone_number, "+38610000000");
  const overview = assertSuccess(await admin.rpc("admin_calendar_overview", {
    p_week_start: addCalendarDays(testDate, -1),
  }), "Load phone in admin overview");
  assert.equal(overview.bookings.find((item) => item.id === bookingId)?.phone_number, "+38610000000");
  assertSuccess(await users[1].rpc("request_booking", {
    p_service_id: "fast-fade",
    p_starts_at: slots[1].starts_at,
    p_phone_number: "+38610000000",
  }), "Create booking with a phone");
});

test("declined requests remain visible until a replacement succeeds", { timeout: 60_000 }, async () => {
  const declinedId = await makeBooking(users[0], slots[0]);
  assertSuccess(await admin.rpc("admin_cancel_booking", { p_booking_id: declinedId }), "Decline request");
  let bookings = assertSuccess(await users[0].rpc("get_my_bookings"), "Load declined request");
  assert.equal(bookings.find((booking) => booking.booking_id === declinedId)?.status, "declined");
  assert.equal((await reservationRecord((await bookingRecord(declinedId)).reservation_id)).status, "released");

  assertRejected(await users[0].rpc("request_booking", {
    p_service_id: "missing-service",
    p_starts_at: slots[1].starts_at,
    p_phone_number: "+38610000000",
  }), /service is unavailable/i);
  bookings = assertSuccess(await users[0].rpc("get_my_bookings"), "Load request after failed replacement");
  assert.ok(bookings.some((booking) => booking.booking_id === declinedId && booking.status === "declined"));

  const replacementId = await makeBooking(users[0], slots[1]);
  bookings = assertSuccess(await users[0].rpc("get_my_bookings"), "Load replacement");
  assert.equal(bookings[0].booking_id, replacementId);
  assert.equal(bookings[0].status, "pending");
  assert.ok(!bookings.some((booking) => booking.booking_id === declinedId));
  assert.equal((await bookingRecord(declinedId)).status, "cancelled");
  assertRejected(await users[0].rpc("request_booking", {
    p_service_id: "fast-fade",
    p_starts_at: slots[2].starts_at,
    p_phone_number: "+38610000000",
  }), /only one booking request/i);

  assertSuccess(await users[0].rpc("cancel_my_booking", { p_booking_id: replacementId }), "Cancel own request");
  bookings = assertSuccess(await users[0].rpc("get_my_bookings"), "Load cancelled request");
  assert.equal(bookings.find((booking) => booking.booking_id === replacementId)?.status, "cancelled");
  const confirmedId = await makeBooking(users[0], slots[2]);
  await confirmBooking(confirmedId);
  assertSuccess(await admin.rpc("admin_cancel_booking", { p_booking_id: confirmedId }), "Cancel confirmed appointment");
  bookings = assertSuccess(await users[0].rpc("get_my_bookings"), "Load cancelled appointment");
  assert.equal(bookings.find((booking) => booking.booking_id === confirmedId)?.status, "cancelled");
});

test("requests with a phone also replace a declined request", { timeout: 60_000 }, async () => {
  const declinedId = await makeBooking(users[0], slots[0]);
  assertSuccess(await admin.rpc("admin_cancel_booking", { p_booking_id: declinedId }), "Decline request");
  const replacementId = assertSuccess(await users[0].rpc("request_booking", {
    p_service_id: "fast-fade",
    p_starts_at: slots[1].starts_at,
    p_phone_number: "+38610000000",
  }), "Create replacement with a phone");
  const bookings = assertSuccess(await users[0].rpc("get_my_bookings"), "Load replacement");
  assert.ok(bookings.some((booking) => booking.booking_id === replacementId && booking.status === "pending"));
  assert.ok(!bookings.some((booking) => booking.booking_id === declinedId));
});

test("a confirmed booking blocks another request until cancellation", { timeout: 60_000 }, async () => {
  const bookingId = await makeBooking(users[0], slots[0]);
  await confirmBooking(bookingId);
  const result = await users[0].rpc("request_booking", {
    p_service_id: "fast-fade",
    p_starts_at: slots[1].starts_at,
    p_phone_number: "+38610000000",
  });
  assert.equal(result.error?.code, "P2003");
  assertRejected(result, /already have a confirmed booking/i);
  assertSuccess(await users[0].rpc("request_reschedule", {
    p_booking_id: bookingId,
    p_starts_at: slots[2].starts_at,
  }), "Request a reschedule");
  assertRejected(await users[0].rpc("request_booking", {
    p_service_id: "fast-fade", p_starts_at: slots[1].starts_at,
    p_phone_number: "+38610000000",
  }), /already have a confirmed booking/i);
  assertSuccess(await users[0].rpc("cancel_my_booking", { p_booking_id: bookingId }), "Cancel confirmed booking");
  const cancelled = assertSuccess(await users[0].rpc("get_my_bookings"), "Load cancelled booking");
  assert.equal(cancelled[0].booking_id, bookingId);
  assert.equal(cancelled[0].status, "cancelled");
  const replacementId = await makeBooking(users[0], slots[1]);
  const bookings = assertSuccess(await users[0].rpc("get_my_bookings"), "Load new request");
  assert.equal(bookings[0].booking_id, replacementId);
  assert.equal(bookings[0].status, "pending");
});

test("barber-created bookings block new requests while pending requests stay first", { timeout: 60_000 }, async () => {
  const pendingId = await makeBooking(users[0], slots[0]);
  const manualId = await createManualBooking({
    p_customer_id: userIds[0], p_walk_in_name: null,
  });
  let bookings = assertSuccess(await users[0].rpc("get_my_bookings"), "Load pending and manual bookings");
  assert.equal(bookings[0].booking_id, pendingId);
  assert.equal(bookings[0].status, "pending");
  assertSuccess(await users[0].rpc("cancel_my_booking", { p_booking_id: pendingId }), "Cancel pending request");
  bookings = assertSuccess(await users[0].rpc("get_my_bookings"), "Load manual booking");
  assert.equal(bookings[0].booking_id, manualId);
  assert.equal(bookings[0].status, "confirmed");
  const result = await users[0].rpc("request_booking", {
    p_service_id: "fast-fade", p_starts_at: slots[1].starts_at,
    p_phone_number: "+38610000000",
  });
  assert.equal(result.error?.code, "P2003");
  assertRejected(result, /already have a confirmed booking/i);
});

test("admin overview includes pending bookings and reschedule requests across weeks", { timeout: 60_000 }, async () => {
  const pendingId = await makeBooking(users[0], slots[0]);
  const confirmedId = await makeBooking(users[1], slots[1]);
  await confirmBooking(confirmedId);
  const requestId = assertSuccess(await users[1].rpc("request_reschedule", {
    p_booking_id: confirmedId,
    p_starts_at: slots[2].starts_at,
  }), "Request reschedule");
  const week = addCalendarDays(testDate, -1);
  const overview = assertSuccess(await admin.rpc("admin_calendar_overview", {
    p_week_start: addCalendarDays(week, 14),
  }), "Load admin requests");
  assert.ok(overview.bookings.some((booking) => booking.id === pendingId && booking.status === "pending"));
  assert.equal(overview.bookings.find((booking) => booking.id === confirmedId)?.pending_reschedule?.id, requestId);
  assertSuccess(await admin.rpc("admin_reject_reschedule", { p_reschedule_id: requestId }), "Reject reschedule");
  const refreshed = assertSuccess(await admin.rpc("admin_calendar_overview", {
    p_week_start: addCalendarDays(week, 14),
  }), "Reload admin requests");
  assert.ok(!refreshed.bookings.some((booking) => booking.id === confirmedId));
  assertRejected(await admin.rpc("admin_calendar_overview", { p_week_start: testDate }), /start of the week/i);
});

test("admin calendar does not hide a week booking behind 100 newer records", { timeout: 120_000 }, async () => {
  const bookingId = await makeBooking(users[0], slots[0]);
  await confirmBooking(bookingId);
  assertSuccess(await admin.from("bookings").update({ created_at: "1800-01-01T00:00:00Z" }).eq("id", bookingId), "Age calendar booking");
  const historyStart = new Date(Date.now() + 4000 * 24 * 60 * 60_000);
  const historyEnd = new Date(historyStart.getTime() + 30 * 60_000);
  const reservations = assertSuccess(await admin.from("reservations").insert(
    Array.from({ length: 101 }, () => ({
      starts_at: historyStart.toISOString(),
      ends_at: historyEnd.toISOString(),
      status: "released",
      created_by: userIds[0],
    })),
  ).select("id"), "Create cancelled history reservations");
  assertSuccess(await admin.from("bookings").insert(reservations.map((reservation) => ({
    customer_id: userIds[0],
    service_id: "fast-fade",
    reservation_id: reservation.id,
    status: "cancelled",
  }))), "Create cancelled history bookings");
  const overview = assertSuccess(await admin.rpc("admin_calendar_overview", {
    p_week_start: addCalendarDays(testDate, -1),
  }), "Load calendar with history");
  assert.ok(overview.bookings.some((booking) => booking.id === bookingId && booking.status === "confirmed"));
  assert.equal(overview.bookings.filter((booking) => booking.status === "cancelled").length, 100);
});

test("admin queue orders new bookings and reschedules by request time", { timeout: 60_000 }, async () => {
  const confirmedId = await makeBooking(users[0], slots[0]);
  await confirmBooking(confirmedId);
  const rescheduleId = assertSuccess(await users[0].rpc("request_reschedule", {
    p_booking_id: confirmedId,
    p_starts_at: slots[1].starts_at,
  }), "Request reschedule");
  const pendingId = await makeBooking(users[1], slots[2]);
  assertSuccess(await admin.from("bookings").update({ created_at: "2020-01-01T00:00:00Z" }).eq("id", confirmedId), "Set original booking time");
  assertSuccess(await admin.from("bookings").update({ created_at: "2021-01-01T00:00:00Z" }).eq("id", pendingId), "Set pending request time");
  assertSuccess(await admin.from("reschedule_requests").update({ created_at: "2022-01-01T00:00:00Z" }).eq("id", rescheduleId), "Set reschedule request time");
  const overview = assertSuccess(await admin.rpc("admin_calendar_overview", {
    p_week_start: addCalendarDays(testDate, -1),
  }), "Load ordered requests");
  assert.equal(overview.requests_ordered, true);
  const pendingIndex = overview.bookings.findIndex((booking) => booking.id === pendingId);
  const rescheduleIndex = overview.bookings.findIndex((booking) => booking.id === confirmedId);
  assert.ok(pendingIndex >= 0 && rescheduleIndex >= 0 && pendingIndex < rescheduleIndex);
});

test("regular evening slots end by 21:00 and can be requested or rescheduled", { timeout: 60_000 }, async () => {
  let finalFastFade;
  for (const [serviceId, lastStart] of [
    ["fast-fade", "20:30"],
    ["sisanje", "20:00"],
    ["sisanje-brada", "19:45"],
  ]) {
    const available = assertSuccess(await anonymous.rpc("get_available_slots", {
      p_service_id: serviceId,
      p_date: testDate,
    }), "Load evening availability");
    const last = available.at(-1);
    assert.ok(last, "The isolated test day must have available slots");
    assert.equal(localDateTimeInSalon(last.starts_at), `${testDate}T${lastStart}`);
    assert.equal(localDateTimeInSalon(last.ends_at), `${testDate}T21:00`);
    const first = assertSuccess(await anonymous.rpc("get_first_available_slots", {
      p_service_id: serviceId,
      p_from_date: testDate,
      p_days: 1,
    }), "Load batched evening availability");
    assert.equal(first.at(-1)?.starts_at, last.starts_at);
    if (serviceId === "fast-fade") finalFastFade = last;
  }

  assert.ok(finalFastFade);
  const beyondClosing = new Date(Date.parse(finalFastFade.starts_at) + 15 * 60_000).toISOString();
  assertRejected(await users[1].rpc("request_booking", {
    p_service_id: "fast-fade",
    p_starts_at: beyondClosing,
    p_phone_number: "+38610000000",
  }), /selected time is not available/i);

  const eveningBooking = await makeBooking(users[1], finalFastFade);
  assertSuccess(await users[1].rpc("cancel_my_booking", { p_booking_id: eveningBooking }), "Cancel evening test booking");
  const bookingId = await makeBooking(users[0], slots[0]);
  await confirmBooking(bookingId);
  assertRejected(await users[0].rpc("request_reschedule", {
    p_booking_id: bookingId,
    p_starts_at: beyondClosing,
  }), /selected time is not available/i);
  assertSuccess(await users[0].rpc("request_reschedule", {
    p_booking_id: bookingId,
    p_starts_at: finalFastFade.starts_at,
  }), "Request an evening reschedule");
});

test("batched availability matches daily results for each service", { timeout: 60_000 }, async () => {
  await makeBooking(users[0], slots[0]);
  const firstDate = addCalendarDays(testDate, -1);
  for (const serviceId of ["fast-fade", "sisanje", "sisanje-brada"]) {
    const days = [firstDate, testDate];
    const daily = await Promise.all(days.map((date) => anonymous.rpc("get_available_slots", {
      p_service_id: serviceId,
      p_date: date,
    })));
    const expected = daily.map((result) => assertSuccess(result, "Load daily availability"));
    const firstIndex = expected.findIndex((daySlots) => daySlots.length > 0);
    assert.notEqual(firstIndex, -1, "The fixture must have an available day");
    const actual = assertSuccess(await anonymous.rpc("get_first_available_slots", {
      p_service_id: serviceId,
      p_from_date: firstDate,
      p_days: 2,
    }), "Load batched availability");
    assert.deepEqual(actual.map(({ available_date }) => available_date), expected[firstIndex].map(() => days[firstIndex]));
    assert.deepEqual(actual.map(({ starts_at, ends_at }) => ({ starts_at, ends_at })), expected[firstIndex]);
    if (firstIndex === 1) {
      assert.ok(actual.every(({ starts_at }) => starts_at !== slots[0].starts_at));
    }
  }
});

test("batched availability rejects invalid ranges and inactive services", { timeout: 60_000 }, async () => {
  const empty = await anonymous.rpc("get_first_available_slots", {
    p_service_id: "fast-fade",
    p_from_date: "1800-01-01",
    p_days: 14,
  });
  assert.deepEqual(assertSuccess(empty, "Load empty availability range"), []);
  for (const days of [0, 15]) {
    assertRejected(await anonymous.rpc("get_first_available_slots", {
      p_service_id: "fast-fade",
      p_from_date: testDate,
      p_days: days,
    }), /between 1 and 14 days/i);
  }
  const unavailable = await anonymous.rpc("get_first_available_slots", {
    p_service_id: "missing-service",
    p_from_date: testDate,
    p_days: 14,
  });
  assert.equal(unavailable.error?.code, "P2002");
  assertRejected(unavailable, /service is unavailable/i);
});

test("simultaneous requests cannot reserve the same appointment twice", { timeout: 60_000 }, async () => {
  const attempts = await Promise.all(Array.from({ length: 10 }, (_, index) =>
    users[index % users.length].rpc("request_booking", {
      p_service_id: "fast-fade",
      p_starts_at: slots[0].starts_at,
      p_phone_number: "+38610000000",
    }),
  ));
  attempts.forEach(assertNoDeadlock);
  assert.equal(attempts.filter((result) => !result.error).length, 1);
  for (const result of attempts.filter((attempt) => attempt.error)) {
    assertRejected(result, /one booking request|just reserved/i);
  }
  const reservations = assertSuccess(
    await admin.from("reservations").select("id,status").in("created_by", userIds),
    "Load test reservations",
  );
  assert.equal(reservations.length, 1);
  assert.equal(reservations[0].status, "pending");
});

test("one customer cannot create concurrent pending requests at different times", { timeout: 60_000 }, async () => {
  const attempts = await Promise.all(slots.map((slot) => users[0].rpc("request_booking", {
    p_service_id: "fast-fade",
    p_starts_at: slot.starts_at,
    p_phone_number: "+38610000000",
  })));
  attempts.forEach(assertNoDeadlock);
  assert.equal(attempts.filter((result) => !result.error).length, 1);
  for (const result of attempts.filter((attempt) => attempt.error)) {
    assert.equal(result.error.code, "P2001");
    assertRejected(result, /one booking request/i);
  }
  const bookings = assertSuccess(
    await admin.from("bookings").select("id,status").eq("customer_id", userIds[0]),
    "Load test bookings",
  );
  const reservations = assertSuccess(
    await admin.from("reservations").select("id").eq("created_by", userIds[0]),
    "Load test reservations",
  );
  assert.equal(bookings.length, 1);
  assert.equal(bookings[0].status, "pending");
  assert.equal(reservations.length, 1);
});

test("another customer cannot cancel a booking", { timeout: 60_000 }, async () => {
  const id = await makeBooking(users[0], slots[0]);
  const result = await users[1].rpc("cancel_my_booking", { p_booking_id: id });
  assertRejected(result, /cannot be cancelled/i);
  const booking = await bookingRecord(id);
  assert.equal(booking.status, "pending");
  assert.equal((await reservationRecord(booking.reservation_id)).status, "pending");
});

test("customer cutoff is enforced while an admin can cancel a past booking", { timeout: 60_000 }, async () => {
  const startsAt = new Date(Date.now() - 60_000);
  const { bookingId, reservationId } = await createConfirmedFixture(startsAt);
  assertRejected(
    await users[0].rpc("cancel_my_booking", { p_booking_id: bookingId }),
    /until two hours before/i,
  );
  assertRejected(await users[0].rpc("request_reschedule", {
    p_booking_id: bookingId,
    p_starts_at: slots[0].starts_at,
  }), /until two hours before/i);
  assertSuccess(await admin.rpc("admin_cancel_booking", { p_booking_id: bookingId }), "Admin cancellation");
  assert.equal((await reservationRecord(reservationId)).status, "released");
});

test("customer actions respect both sides of the two-hour cutoff", { timeout: 60_000 }, async () => {
  const inside = await createConfirmedFixture(new Date(Date.now() + 118 * 60_000));
  assertRejected(
    await users[0].rpc("cancel_my_booking", { p_booking_id: inside.bookingId }),
    /until two hours before/i,
  );
  assertRejected(await users[0].rpc("request_reschedule", {
    p_booking_id: inside.bookingId,
    p_starts_at: slots[0].starts_at,
  }), /until two hours before/i);
  assertSuccess(await admin.rpc("admin_cancel_booking", { p_booking_id: inside.bookingId }), "Admin cancellation");

  const outside = await createConfirmedFixture(new Date(Date.now() + 122 * 60_000));
  const requestId = assertSuccess(await users[0].rpc("request_reschedule", {
    p_booking_id: outside.bookingId,
    p_starts_at: slots[0].starts_at,
  }), "Reschedule outside cutoff");
  const request = assertSuccess(
    await admin.from("reschedule_requests").select("reservation_id").eq("id", requestId).single(),
    "Load cutoff test reschedule",
  );
  assertSuccess(await users[0].rpc("cancel_my_booking", { p_booking_id: outside.bookingId }), "Cancel outside cutoff");
  assert.equal((await reservationRecord(outside.reservationId)).status, "released");
  assert.equal((await reservationRecord(request.reservation_id)).status, "released");
});

test("admin and customer cancellations serialize without deadlocks or partial state", { timeout: 120_000 }, async () => {
  for (let iteration = 0; iteration < 8; iteration += 1) {
    const id = await makeBooking(users[0], slots[0]);
    await confirmBooking(id);
    const outcomes = await Promise.all([
      admin.rpc("admin_cancel_booking", { p_booking_id: id }),
      users[0].rpc("cancel_my_booking", { p_booking_id: id }),
    ]);
    outcomes.forEach(assertNoDeadlock);
    assert.equal(outcomes.filter((result) => !result.error).length, 1);
    assertRejected(outcomes.find((result) => result.error), /already cancelled|cannot be cancelled/i);
    const booking = await bookingRecord(id);
    assert.equal(booking.status, "cancelled");
    assert.equal((await reservationRecord(booking.reservation_id)).status, "released");
  }
});

test("only one concurrent reschedule request can be pending", { timeout: 60_000 }, async () => {
  const id = await makeBooking(users[0], slots[0]);
  await confirmBooking(id);
  const before = await bookingRecord(id);
  const outcomes = await Promise.all([slots[1], slots[2]].map((slot) =>
    users[0].rpc("request_reschedule", { p_booking_id: id, p_starts_at: slot.starts_at }),
  ));
  outcomes.forEach(assertNoDeadlock);
  assert.equal(outcomes.filter((result) => !result.error).length, 1);
  assertRejected(outcomes.find((result) => result.error), /already awaiting review/i);
  const requests = assertSuccess(
    await admin.from("reschedule_requests").select("id,status,reservation_id").eq("booking_id", id),
    "Load reschedule requests",
  );
  assert.equal(requests.length, 1);
  assert.equal(requests[0].status, "pending");
  assert.equal((await reservationRecord(before.reservation_id)).status, "confirmed");
  assert.equal((await reservationRecord(requests[0].reservation_id)).status, "pending");
});

test("admin accept and reject races preserve a consistent reschedule", { timeout: 120_000 }, async () => {
  for (let iteration = 0; iteration < 6; iteration += 1) {
    const id = await makeBooking(users[0], slots[0]);
    await confirmBooking(id);
    const original = await bookingRecord(id);
    const requestId = assertSuccess(await users[0].rpc("request_reschedule", {
      p_booking_id: id,
      p_starts_at: slots[1].starts_at,
    }), "Request reschedule");
    const request = assertSuccess(
      await admin.from("reschedule_requests").select("reservation_id").eq("id", requestId).single(),
      "Load reschedule",
    );
    const outcomes = await Promise.all([
      admin.rpc("admin_accept_reschedule", { p_reschedule_id: requestId }),
      admin.rpc("admin_reject_reschedule", { p_reschedule_id: requestId }),
    ]);
    outcomes.forEach(assertNoDeadlock);
    assert.equal(outcomes.filter((result) => !result.error).length, 1);
    assertRejected(outcomes.find((result) => result.error), /no longer pending/i);
    const booking = await bookingRecord(id);
    const oldReservation = await reservationRecord(original.reservation_id);
    const newReservation = await reservationRecord(request.reservation_id);
    if (!outcomes[0].error) {
      assert.equal(booking.reservation_id, newReservation.id);
      assert.equal(oldReservation.status, "released");
      assert.equal(newReservation.status, "confirmed");
    } else {
      assert.equal(booking.reservation_id, oldReservation.id);
      assert.equal(oldReservation.status, "confirmed");
      assert.equal(newReservation.status, "released");
    }
    assertSuccess(await admin.rpc("admin_cancel_booking", { p_booking_id: id }), "Cancel test booking");
  }
});

test("a conflicting admin edit rolls back the pending reschedule", { timeout: 60_000 }, async () => {
  const id = await makeBooking(users[0], slots[0]);
  await confirmBooking(id);
  const original = await bookingRecord(id);
  const requestId = assertSuccess(await users[0].rpc("request_reschedule", {
    p_booking_id: id,
    p_starts_at: slots[1].starts_at,
  }), "Request reschedule");
  await makeBooking(users[1], slots[2]);
  const result = await admin.rpc("admin_edit_booking", {
    p_booking_id: id,
    p_service_id: "fast-fade",
    p_starts_at: localDateTimeInSalon(slots[2].starts_at),
  });
  assertRejected(result, /overlaps another booking/i);
  const booking = await bookingRecord(id);
  const request = assertSuccess(
    await admin.from("reschedule_requests").select("status,reservation_id").eq("id", requestId).single(),
    "Load reschedule after failed edit",
  );
  assert.equal(booking.reservation_id, original.reservation_id);
  assert.equal(booking.status, "confirmed");
  assert.equal((await reservationRecord(original.reservation_id)).status, "confirmed");
  assert.equal(request.status, "pending");
  assert.equal((await reservationRecord(request.reservation_id)).status, "pending");
});

test("a successful admin edit changes the booking and releases its proposed reschedule", { timeout: 60_000 }, async () => {
  const id = await makeBooking(users[0], slots[0]);
  await confirmBooking(id);
  const original = await bookingRecord(id);
  const requestId = assertSuccess(await users[0].rpc("request_reschedule", {
    p_booking_id: id,
    p_starts_at: slots[1].starts_at,
  }), "Request reschedule");
  const request = assertSuccess(
    await admin.from("reschedule_requests").select("reservation_id").eq("id", requestId).single(),
    "Load reschedule",
  );
  assertSuccess(await admin.rpc("admin_edit_booking", {
    p_booking_id: id,
    p_service_id: "sisanje",
    p_starts_at: localDateTimeInSalon(slots[2].starts_at),
  }), "Edit booking");
  const booking = assertSuccess(
    await admin.from("bookings").select("status,service_id,reservation_id").eq("id", id).single(),
    "Load edited booking",
  );
  const reservation = assertSuccess(
    await admin.from("reservations").select("starts_at,ends_at,status").eq("id", booking.reservation_id).single(),
    "Load edited reservation",
  );
  const updatedRequest = assertSuccess(
    await admin.from("reschedule_requests").select("status").eq("id", requestId).single(),
    "Load cancelled reschedule",
  );
  assert.equal(booking.status, "confirmed");
  assert.equal(booking.service_id, "sisanje");
  assert.equal(booking.reservation_id, original.reservation_id);
  assert.equal(Date.parse(reservation.starts_at), Date.parse(slots[2].starts_at));
  assert.equal(Date.parse(reservation.ends_at) - Date.parse(reservation.starts_at), 60 * 60_000);
  assert.equal(reservation.status, "confirmed");
  assert.equal(updatedRequest.status, "cancelled");
  assert.equal((await reservationRecord(request.reservation_id)).status, "released");
});

test("legacy extra availability does not open customer booking or rescheduling", { timeout: 60_000 }, async () => {
  const exceptions = [];
  for (const [firstDate, start, end] of [
    [addCalendarDays(testDate, 5), "12:00", "13:00"],
    [testDate, "21:00", "22:00"],
  ]) {
    let date = firstDate;
    let id;
    for (let week = 0; week < 12; week += 1) {
      const result = await admin.rpc("admin_create_availability", {
        p_starts_at: `${date}T${start}`,
        p_ends_at: `${date}T${end}`,
      });
      if (!result.error) {
        id = result.data;
        availabilityIds.add(id);
        break;
      }
      if (!/overlap/i.test(result.error.message)) assert.fail(result.error.message);
      date = addCalendarDays(date, 7);
    }
    assert.ok(id, "Could not create isolated legacy availability");
    const record = assertSuccess(
      await admin.from("availability_exceptions").select("starts_at").eq("id", id).single(),
      "Load legacy availability",
    );
    exceptions.push({ date, startsAt: record.starts_at });

    const available = assertSuccess(await anonymous.rpc("get_available_slots", {
      p_service_id: "fast-fade",
      p_date: date,
    }), "Load daily availability");
    assert.ok(!available.some((slot) => Date.parse(slot.starts_at) === Date.parse(record.starts_at)));
    if (start === "12:00") {
      assert.deepEqual(available, []);
      assert.deepEqual(assertSuccess(await anonymous.rpc("get_first_available_slots", {
        p_service_id: "fast-fade", p_from_date: date, p_days: 1,
      }), "Load closed-day availability"), []);
    }
    assertRejected(await users[1].rpc("request_booking", {
      p_service_id: "fast-fade",
      p_starts_at: record.starts_at,
      p_phone_number: "+38610000000",
    }), /selected time is not available/i);
  }

  const bookingId = await makeBooking(users[0], slots[0]);
  await confirmBooking(bookingId);
  for (const { startsAt } of exceptions) {
    assertRejected(await users[0].rpc("request_reschedule", {
      p_booking_id: bookingId,
      p_starts_at: startsAt,
    }), /selected time is not available/i);
  }
  assert.equal((await bookingRecord(bookingId)).status, "confirmed");
});
