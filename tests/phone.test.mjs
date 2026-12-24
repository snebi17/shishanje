import assert from "node:assert/strict";
import test from "node:test";

import { normalizePhoneNumber } from "../src/lib/phone.ts";

test("normalizes international numbers with common formatting", () => {
  assert.equal(normalizePhoneNumber(" +386 (40) 123-456 "), "+38640123456");
  assert.equal(normalizePhoneNumber("+12025550123"), "+12025550123");
});

test("rejects local, malformed, and excessively long numbers", () => {
  for (const phone of ["", "040123456", "+01234567", "+123", "+1234567890123456", "+38640x123456", "++38640123456"]) {
    assert.equal(normalizePhoneNumber(phone), null);
  }
});
