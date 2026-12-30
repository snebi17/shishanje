import assert from "node:assert/strict";
import test from "node:test";

import { parseBookingDraft } from "../src/lib/booking-draft.ts";

test("restores only a recent draft with a future slot", () => {
  const now = Date.parse("2027-01-01T09:00:00Z");
  const draft = {
    serviceId: "fast-fade",
    savedAt: now - 60_000,
    slot: { starts_at: "2027-01-01T10:00:00Z", ends_at: "2027-01-01T10:30:00Z" },
  };
  assert.deepEqual(parseBookingDraft(JSON.stringify(draft), now), draft);
  assert.equal(parseBookingDraft(JSON.stringify({ ...draft, savedAt: now - 31 * 60_000 }), now), null);
  assert.equal(parseBookingDraft(JSON.stringify({ ...draft, savedAt: now + 1 }), now), null);
  assert.equal(parseBookingDraft(JSON.stringify({ ...draft, slot: { ...draft.slot, starts_at: "2027-01-01T08:00:00Z" } }), now), null);
  assert.equal(parseBookingDraft(JSON.stringify({ ...draft, slot: { ...draft.slot, ends_at: "invalid" } }), now), null);
  assert.equal(parseBookingDraft("{", now), null);
});
