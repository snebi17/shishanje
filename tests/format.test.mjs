import assert from "node:assert/strict";
import test from "node:test";

import { formatSalonDate, formatSalonDateTimeRange, formatSalonTimeRange } from "../src/lib/format.ts";

test("formats appointment ranges in the salon timezone, including across dates", () => {
  const sameDay = formatSalonDateTimeRange("2027-01-01T09:00:00Z", "2027-01-01T10:15:00Z", "en");
  assert.match(sameDay, /10:00/);
  assert.match(sameDay, /11:15/);
  const overnight = formatSalonDateTimeRange("2026-12-31T22:30:00Z", "2026-12-31T23:30:00Z", "en");
  assert.match(overnight, /31 Dec 2026/);
  assert.match(overnight, /1 Jan 2027/);
});

test("formats the review date and time in the salon timezone", () => {
  const start = "2027-01-01T09:00:00Z";
  const end = "2027-01-01T10:15:00Z";
  assert.match(formatSalonDate(start, "en"), /Friday, 1 January 2027/);
  assert.match(formatSalonTimeRange(start, end, "en"), /10:00.*11:15/);
});
