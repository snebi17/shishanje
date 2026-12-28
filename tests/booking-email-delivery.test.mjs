import assert from "node:assert/strict";
import test from "node:test";

import { adminRecipients, sendBookingEmail } from "../supabase/functions/booking-emails/delivery.ts";
import { sendGmailEmail } from "../supabase/functions/booking-emails/gmail.ts";
import { handleBookingEmails } from "../supabase/functions/booking-emails/worker.ts";

const event = {
  id: "00000000-0000-4000-8000-000000000001",
  claim_token: "00000000-0000-4000-8000-000000000002",
  event_type: "booking_requested",
  audience: "admin",
  service_name: "Fast fade",
  starts_at: "2026-12-24T15:15:00Z",
  customer_name: "Test Customer",
  customer_email: "customer@example.com",
  delivered_recipients: [],
};

test("admin addresses are normalized, deduplicated and validated", () => {
  assert.deepEqual(adminRecipients(" B@example.com, a@example.com, B@example.com "), ["a@example.com", "b@example.com"]);
  assert.equal(adminRecipients(Array.from({ length: 11 }, (_, i) => `a${i}@example.com`).join(",")).length, 11);
  for (const value of ["", "not-an-address"]) {
    assert.throws(() => adminRecipients(value));
  }
});

test("email includes bilingual booking information and per-recipient retry keys", async () => {
  const requests = [];
  const send = async (url, options) => {
    requests.push({ url, ...options, body: JSON.parse(options.body) });
    return new Response(null, { status: 200 });
  };
  await sendBookingEmail(event, "a@example.com", "Salon <salon@example.com>", "test-key", send);
  await sendBookingEmail(event, "a@example.com", "Salon <salon@example.com>", "test-key", send);
  await sendBookingEmail(event, "b@example.com", "Salon <salon@example.com>", "test-key", send);
  assert.equal(requests[0].url, "https://api.resend.com/emails");
  assert.deepEqual(requests[0].body.to, ["a@example.com"]);
  assert.match(requests[0].body.text, /Nova zahteva za rezervacijo/);
  assert.match(requests[0].body.text, /New booking request/);
  assert.match(requests[0].body.text, /Test Customer/);
  assert.match(requests[0].body.text, /16:15/);
  assert.equal(requests[0].headers["Idempotency-Key"], requests[1].headers["Idempotency-Key"]);
  assert.notEqual(requests[0].headers["Idempotency-Key"], requests[2].headers["Idempotency-Key"]);
});

test("delivery failures and invalid events are surfaced for retry", async () => {
  await assert.rejects(
    sendBookingEmail(event, "a@example.com", "salon@example.com", "test-key", async () => new Response(null, { status: 429 })),
    /HTTP 429/,
  );
  await assert.rejects(sendBookingEmail({ ...event, event_type: "unknown" }, "a@example.com", "salon@example.com", "test-key"), /Unknown/);
  await assert.rejects(sendBookingEmail(event, "", "salon@example.com", "test-key"), /recipient/);
});

test("a rejected reschedule email explains that the original booking remains confirmed", async () => {
  let text;
  await sendBookingEmail(
    { ...event, event_type: "reschedule_rejected", audience: "customer" },
    "customer@example.com", "salon@example.com", "test-key",
    async (_url, options) => {
      text = JSON.parse(options.body).text;
      return new Response(null, { status: 200 });
    },
  );
  assert.match(text, /Proposed time:/);
  assert.match(text, /original appointment remains confirmed/);
});

test("Gmail delivery uses encrypted SMTP and preserves the bilingual email", async () => {
  let options;
  let message;
  let closed = false;
  await sendGmailEmail(event, "a@example.com", "salon@gmail.com", "test-app-password", (input) => {
    options = input;
    return {
      sendMail: async (mail) => {
        message = mail;
        return { accepted: ["a@example.com"], rejected: [] };
      },
      close: () => { closed = true; },
    };
  });
  assert.equal(options.host, "smtp.gmail.com");
  assert.equal(options.port, 465);
  assert.equal(options.secure, true);
  assert.deepEqual(options.auth, { user: "salon@gmail.com", pass: "test-app-password" });
  assert.equal(message.from, "salon@gmail.com");
  assert.equal(message.to, "a@example.com");
  assert.ok(message.signal instanceof AbortSignal);
  assert.match(message.text, /Nova zahteva za rezervacijo/);
  assert.match(message.text, /New booking request/);
  assert.match(message.text, /16:15/);
  assert.ok(closed);
});

test("Gmail rejects incomplete delivery and closes the transport on failure", async () => {
  let closed = false;
  await assert.rejects(sendGmailEmail(event, "a@example.com", "salon@gmail.com", "test-password", () => ({
    sendMail: async () => ({ accepted: [], rejected: ["a@example.com"] }),
    close: () => { closed = true; },
  })), /did not accept/);
  assert.ok(closed);
});

const config = {
  secret: "test-worker-secret-with-at-least-32-characters",
  url: "https://example.supabase.co",
  serviceKey: "test-service-key",
  apiKey: "test-api-key",
  from: "salon@example.com",
  adminEmails: "a@example.com,b@example.com",
};
const request = (secret = config.secret) => new Request("https://example.com/worker", {
  method: "POST",
  headers: { authorization: `Bearer ${secret}` },
});

test("worker rejects unauthorized requests before accessing the queue", async () => {
  const response = await handleBookingEmails(request("wrong"), config, () => {
    assert.fail("Queue must not be accessed");
  });
  assert.equal(response.status, 401);
  const weak = await handleBookingEmails(request(), { ...config, secret: "weak" }, () => {
    assert.fail("Queue must not be accessed");
  });
  assert.equal(weak.status, 503);
});

test("worker delivers one admin recipient at a time and completes after the last", async () => {
  const outcomes = [];
  const sent = [];
  let current = event;
  const store = () => ({
    claim: async () => current,
    finish: async (outcome) => { outcomes.push(outcome); return true; },
  });
  const send = async (_url, options) => {
    sent.push(JSON.parse(options.body).to[0]);
    return new Response(null, { status: 200 });
  };
  assert.equal((await handleBookingEmails(request(), config, store, send)).status, 200);
  assert.equal(outcomes[0].p_recipient, "a@example.com");
  assert.equal(outcomes[0].p_complete, false);
  current = { ...event, delivered_recipients: ["a@example.com"] };
  assert.equal((await handleBookingEmails(request(), config, store, send)).status, 200);
  assert.equal(outcomes[1].p_recipient, "b@example.com");
  assert.equal(outcomes[1].p_complete, true);
  assert.deepEqual(sent, ["a@example.com", "b@example.com"]);
});

test("worker records provider errors for retry and surfaces queue failures", async () => {
  let outcome;
  const store = () => ({
    claim: async () => event,
    finish: async (result) => { outcome = result; return true; },
  });
  const response = await handleBookingEmails(request(), config, store, async () => new Response(null, { status: 429 }));
  assert.equal(response.status, 502);
  assert.equal(outcome.p_sent, false);
  assert.match(outcome.p_error, /429/);
  const failed = await handleBookingEmails(request(), config, () => ({
    claim: async () => event,
    finish: async () => false,
  }), async () => new Response(null, { status: 200 }));
  assert.equal(failed.status, 500);
});

test("customer mail does not depend on configured admin addresses", async () => {
  let outcome;
  const response = await handleBookingEmails(request(), { ...config, adminEmails: "" }, () => ({
    claim: async () => ({ ...event, audience: "customer", event_type: "booking_accepted" }),
    finish: async (result) => { outcome = result; return true; },
  }), async () => new Response(null, { status: 200 }));
  assert.equal(response.status, 200);
  assert.equal(outcome.p_recipient, "customer@example.com");
});

test("Gmail worker delivers without Resend credentials and records the recipient", async () => {
  let options;
  let message;
  let outcome;
  const gmailConfig = {
    ...config, provider: "gmail", gmailAddress: "salon@gmail.com",
    gmailAppPassword: "abcd efgh ijkl mnop", apiKey: undefined, from: undefined,
  };
  const response = await handleBookingEmails(request(), gmailConfig, () => ({
    claim: async () => ({ ...event, audience: "customer", event_type: "booking_accepted" }),
    finish: async (result) => { outcome = result; return true; },
  }), () => assert.fail("Gmail must not call Resend"), (input) => {
    options = input;
    return {
      sendMail: async (mail) => { message = mail; return { accepted: [mail.to], rejected: [] }; },
      close: () => {},
    };
  });
  assert.equal(response.status, 200);
  assert.equal(options.auth.pass, "abcdefghijklmnop");
  assert.equal(message.to, "customer@example.com");
  assert.equal(outcome.p_recipient, "customer@example.com");
  assert.equal(outcome.p_sent, true);
});

test("Gmail authentication errors are sanitized and retried", async () => {
  let outcome;
  const response = await handleBookingEmails(request(), {
    ...config, provider: "gmail", gmailAddress: "salon@gmail.com", gmailAppPassword: "test-password",
  }, () => ({
    claim: async () => event,
    finish: async (result) => { outcome = result; return true; },
  }), fetch, () => ({
    sendMail: async () => { throw Object.assign(new Error("secret test-password"), { code: "EAUTH" }); },
    close: () => {},
  }));
  assert.equal(response.status, 502);
  assert.equal(outcome.p_sent, false);
  assert.equal(outcome.p_error, "Gmail authentication failed.");
  assert.equal(outcome.p_recipient, null);
});

test("Gmail configuration and provider choice fail before claiming mail", async () => {
  const failStore = () => assert.fail("Queue must not be accessed");
  for (const overrides of [
    { provider: "gmail", gmailAddress: "salon@gmail.com" },
    { provider: "gmail", gmailAddress: "invalid", gmailAppPassword: "test-password" },
    { provider: "unknown" },
  ]) {
    const response = await handleBookingEmails(request(), { ...config, ...overrides }, failStore);
    assert.equal(response.status, 503);
  }
});
