import assert from "node:assert/strict";
import test from "node:test";

import { normalizeBookingPhoneNumber, normalizePhoneNumber } from "../src/lib/phone.ts";

test("normalizes international numbers with common formatting", () => {
  assert.equal(normalizePhoneNumber(" +386 (40) 123-456 "), "+38640123456");
  assert.equal(normalizePhoneNumber("+12025550123"), "+12025550123");
});

test("rejects local, malformed, and excessively long numbers", () => {
  for (const phone of ["", "040123456", "+01234567", "+123", "+1234567890123456", "+38640x123456", "++38640123456"]) {
    assert.equal(normalizePhoneNumber(phone), null);
  }
});

test("booking numbers normalize local and international formats for the selected country", () => {
  assert.equal(normalizeBookingPhoneNumber("040 123 456"), "+38640123456");
  assert.equal(normalizeBookingPhoneNumber("40 123 456", "SI"), "+38640123456");
  assert.equal(normalizeBookingPhoneNumber("+386 (40) 123-456"), "+38640123456");
  assert.equal(normalizeBookingPhoneNumber("+12025550123"), "+12025550123");
  assert.equal(normalizeBookingPhoneNumber("020 7946 0018", "GB"), "+442079460018");
  assert.equal(normalizeBookingPhoneNumber("(202) 555-0123", "US"), "+12025550123");
  assert.equal(normalizeBookingPhoneNumber("02 1234 5678", "IT"), "+390212345678");
  for (const phone of ["", "0", "040abc123", "+123"]) {
    assert.equal(normalizeBookingPhoneNumber(phone), null);
  }
});
