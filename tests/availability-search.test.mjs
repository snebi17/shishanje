import assert from "node:assert/strict";
import test from "node:test";

import {
  addCalendarDays,
  calendarDateInTimeZone,
  calendarMonthDays,
  customerBookingDays,
  customerBookingMonthDays,
  findFirstAvailableDay,
  isCustomerBookingDay,
  shiftCalendarMonth,
} from "../src/lib/availability-search.ts";

test("uses the salon date across midnight and daylight saving", () => {
  assert.equal(calendarDateInTimeZone(new Date("2026-03-28T23:30:00Z"), "Europe/Ljubljana"), "2026-03-29");
  assert.equal(addCalendarDays("2026-03-29", 1), "2026-03-30");
  assert.equal(addCalendarDays("2026-12-31", 1), "2027-01-01");
});

test("builds Monday-first months across leap years and year boundaries", () => {
  const february = calendarMonthDays("2024-02");
  assert.equal(february.leadingDays, 3);
  assert.equal(february.days.length, 29);
  assert.equal(february.days.at(-1), "2024-02-29");
  assert.equal(calendarMonthDays("2026-03").leadingDays, 6);
  assert.equal(shiftCalendarMonth("2026-12", 1), "2027-01");
  assert.equal(shiftCalendarMonth("2027-01", -1), "2026-12");
});

test("customer month calendars omit closed days and align Tuesday through Saturday", () => {
  const january = customerBookingMonthDays("2027-01");
  assert.equal(january.leadingDays, 3);
  assert.deepEqual(january.days.slice(0, 4), ["2027-01-01", "2027-01-02", "2027-01-05", "2027-01-06"]);
  assert.equal(january.days.at(-1), "2027-01-30");
  assert.ok(january.days.every(isCustomerBookingDay));
  assert.equal(customerBookingMonthDays("2026-03").leadingDays, 0);
});

test("customer date strips skip Sunday and Monday across year boundaries", () => {
  assert.deepEqual(customerBookingDays("2027-01-02", 4), ["2027-01-02", "2027-01-05", "2027-01-06", "2027-01-07"]);
  assert.deepEqual(customerBookingDays("2026-12-27", 3), ["2026-12-29", "2026-12-30", "2026-12-31"]);
  assert.deepEqual(customerBookingDays("2026-12-31", 3), ["2026-12-31", "2027-01-01", "2027-01-02"]);
});

test("chooses the first available day returned by one batch", async () => {
  const checked = [];
  const result = await findFirstAvailableDay("2026-12-24", async (date, days) => {
    checked.push([date, days]);
    return { date: "2027-01-02", slots: ["12:00"] };
  }, new AbortController().signal);
  assert.deepEqual(result, { date: "2027-01-02", slots: ["12:00"] });
  assert.deepEqual(checked, [["2026-12-24", 14]]);
});

test("continues with the next batch without skipping dates", async () => {
  const checked = [];
  const result = await findFirstAvailableDay("2026-12-24", async (date, days) => {
    checked.push([date, days]);
    return date === "2027-01-07" ? { date, slots: ["12:00"] } : null;
  }, new AbortController().signal);
  assert.equal(result.date, "2027-01-07");
  assert.deepEqual(checked, [["2026-12-24", 14], ["2027-01-07", 14]]);
});

test("propagates errors and stops a cancelled search", async () => {
  await assert.rejects(findFirstAvailableDay("2026-12-24", async () => {
    throw new Error("unavailable");
  }, new AbortController().signal), /unavailable/);
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(findFirstAvailableDay("2026-12-24", async () => {
    calls += 1;
    controller.abort();
    return null;
  }, controller.signal));
  assert.equal(calls, 1);
});
