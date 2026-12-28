import assert from "node:assert/strict";
import test from "node:test";

import {
  calendarEvents,
  calendarHours,
  segmentsForDay,
  weekDays,
  weekStart,
} from "../src/lib/admin-calendar.ts";

function event(key, startsAt, endsAt) {
  return { key, bookingId: key, title: "Test", service: "Haircut", startsAt, endsAt, kind: "confirmed" };
}

test("weeks begin on Monday, including across years", () => {
  assert.equal(weekStart("2027-01-03"), "2026-12-28");
  assert.deepEqual(weekDays("2026-12-28").slice(-2), ["2027-01-02", "2027-01-03"]);
});

test("calendar includes active bookings and proposed reschedules but not cancelled bookings", () => {
  const booking = {
    id: "a", status: "confirmed", customer_name: "Test", service_name: "Haircut",
    starts_at: "2027-01-07T09:00:00Z", ends_at: "2027-01-07T10:00:00Z",
    pending_reschedule: { id: "r", starts_at: "2027-01-08T09:00:00Z", ends_at: "2027-01-08T10:00:00Z" },
  };
  const events = calendarEvents([booking, { ...booking, id: "cancelled", status: "cancelled" }]);
  assert.deepEqual(events.map(({ kind }) => kind), ["confirmed", "reschedule"]);
  assert.deepEqual(events.map(({ bookingId }) => bookingId), ["a", "a"]);
});

test("positions bookings on quarter-hours and uses their actual durations", () => {
  const segments = segmentsForDay([
    event("half", "2027-01-07T08:15:00Z", "2027-01-07T08:45:00Z"),
    event("hour", "2027-01-07T09:00:00Z", "2027-01-07T10:00:00Z"),
    event("long", "2027-01-07T10:15:00Z", "2027-01-07T11:30:00Z"),
  ], "2027-01-07");
  assert.deepEqual(segments.map(({ topMinutes, durationMinutes }) => [topMinutes, durationMinutes]), [
    [555, 30], [600, 60], [675, 75],
  ]);
  assert.deepEqual(calendarHours(segments), { start: 9, end: 21 });
});

test("calendar shows regular hours through 21:00 and extends for later bookings", () => {
  assert.deepEqual(calendarHours([]), { start: 10, end: 21 });
  const segments = segmentsForDay([
    event("late", "2027-01-07T20:30:00Z", "2027-01-07T21:15:00Z"),
  ], "2027-01-07");
  assert.deepEqual(calendarHours(segments), { start: 10, end: 23 });
});

test("splits bookings at salon midnight without losing duration", () => {
  const events = [event("overnight", "2027-01-07T22:45:00Z", "2027-01-07T23:45:00Z")];
  const first = segmentsForDay(events, "2027-01-07")[0];
  const second = segmentsForDay(events, "2027-01-08")[0];
  assert.deepEqual([first.topMinutes, first.durationMinutes], [1425, 15]);
  assert.deepEqual([second.topMinutes, second.durationMinutes], [0, 45]);
});

test("preserves actual duration at the spring clock change", () => {
  const segments = segmentsForDay([
    event("spring", "2027-03-28T00:45:00Z", "2027-03-28T01:45:00Z"),
  ], "2027-03-28");
  assert.deepEqual(segments.map(({ topMinutes, durationMinutes, clockChange }) =>
    [topMinutes, durationMinutes, clockChange]), [[105, 15, true], [180, 45, true]]);
});

test("keeps repeated autumn clock times visible in separate lanes", () => {
  const segments = segmentsForDay([
    event("first", "2027-10-31T00:15:00Z", "2027-10-31T00:30:00Z"),
    event("second", "2027-10-31T01:15:00Z", "2027-10-31T01:30:00Z"),
  ], "2027-10-31");
  assert.deepEqual(segments.map(({ topMinutes, lane, lanes, clockChange }) =>
    [topMinutes, lane, lanes, clockChange]), [[135, 0, 2, true], [135, 1, 2, true]]);
});

test("surfaces invalid appointment times", () => {
  assert.throws(() => segmentsForDay([event("invalid", "invalid", "invalid")], "2027-01-07"), /invalid times/);
});
