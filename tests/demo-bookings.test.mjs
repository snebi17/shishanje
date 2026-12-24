import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/demo-bookings.mjs", import.meta.url));
const mock = new URL("./support/demo-bookings-fetch-mock.mjs", import.meta.url).href;
const emptyEnv = {
  ...process.env,
  BOOKING_TEST_SUPABASE_URL: "",
  BOOKING_TEST_PUBLIC_KEY: "",
  BOOKING_TEST_SECRET_KEY: "",
  BOOKING_TEST_CONFIRM_HOST: "",
};

function run(args, env = emptyEnv) {
  return spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env });
}

test("demo creation requires explicit project credentials", () => {
  const result = run(["create"]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /four BOOKING_TEST variables/);
});

test("demo cleanup rejects malformed identifiers before accessing a project", () => {
  const result = run(["cleanup", "*"]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Usage:/);
});

test("demo creation refuses a mismatched project confirmation", () => {
  const result = run(["create"], {
    ...emptyEnv,
    BOOKING_TEST_SUPABASE_URL: "https://example.supabase.co",
    BOOKING_TEST_PUBLIC_KEY: "placeholder",
    BOOKING_TEST_SECRET_KEY: "placeholder",
    BOOKING_TEST_CONFIRM_HOST: "different.supabase.co",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /exactly match/);
});

function runMocked(extraEnv = {}) {
  const result = spawnSync(process.execPath, ["--import", mock, script, "create"], {
    encoding: "utf8",
    env: {
      ...emptyEnv,
      BOOKING_TEST_SUPABASE_URL: "https://example.supabase.co",
      BOOKING_TEST_PUBLIC_KEY: "placeholder",
      BOOKING_TEST_SECRET_KEY: "placeholder",
      BOOKING_TEST_CONFIRM_HOST: "example.supabase.co",
      ...extraEnv,
    },
  });
  const summary = result.stdout.match(/MOCK_SUMMARY (.+)/);
  assert.ok(summary, `Mock summary missing: ${result.stderr}`);
  return { ...result, summary: JSON.parse(summary[1]) };
}

test("demo creation makes six non-overlapping mixed-status bookings", () => {
  const result = runMocked();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.summary, {
    users: 6, pending: 3, confirmed: 3, dates: 3, deletedTables: [],
  });
  assert.match(result.stdout, /cleanup [a-f0-9]{32}/);
});

test("a failed demo booking removes only the created demo data", () => {
  const result = runMocked({ DEMO_MOCK_FAIL_BOOKING: "3" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /created demo records were removed/i);
  assert.deepEqual(result.summary, {
    users: 0, pending: 0, confirmed: 0, dates: 0,
    deletedTables: ["reschedule_requests", "bookings", "reservations"],
  });
});
