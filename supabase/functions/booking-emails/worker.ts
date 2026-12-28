import { timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";

import { adminRecipients, sendBookingEmail, type BookingEmail } from "./delivery.ts";
import { sendGmailEmail, type GmailTransportFactory } from "./gmail.ts";

export type WorkerConfig = {
  secret?: string;
  url?: string;
  serviceKey?: string;
  apiKey?: string;
  from?: string;
  provider?: string;
  gmailAddress?: string;
  gmailAppPassword?: string;
  adminEmails?: string;
};

export type EmailOutcome = {
  p_id: string;
  p_claim_token: string;
  p_sent: boolean;
  p_error: string | null;
  p_recipient: string | null;
  p_complete: boolean;
};

export type EmailStore = {
  claim(): Promise<BookingEmail | null>;
  finish(outcome: EmailOutcome): Promise<boolean>;
};

function sameSecret(actual: string, expected: string): boolean {
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function handleBookingEmails(
  request: Request,
  config: WorkerConfig,
  createStore: (url: string, serviceKey: string) => EmailStore,
  send: typeof fetch = fetch,
  createGmailTransport?: GmailTransportFactory,
): Promise<Response> {
  if (!config.secret || !/^[A-Za-z0-9_-]{32,128}$/.test(config.secret)) {
    return new Response("Worker is not configured.", { status: 503 });
  }
  const authorization = request.headers.get("authorization") ?? "";
  if (request.method !== "POST" || !sameSecret(authorization, `Bearer ${config.secret}`)) {
    return new Response("Unauthorized.", { status: 401 });
  }
  const provider = config.provider ?? "resend";
  const gmailPassword = config.gmailAppPassword?.replace(/\s/g, "");
  if (!config.url || !config.serviceKey
    || (provider !== "gmail" && provider !== "resend")
    || (provider === "resend" && (!config.apiKey || !config.from))
    || (provider === "gmail" && (!config.gmailAddress
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.gmailAddress)
      || !gmailPassword || !createGmailTransport))) {
    return new Response("Worker is not configured.", { status: 503 });
  }

  let store: EmailStore;
  let notification: BookingEmail | null;
  try {
    store = createStore(config.url, config.serviceKey);
    notification = await store.claim();
  } catch {
    console.error("Could not claim booking email.");
    return new Response("Could not claim email.", { status: 500 });
  }
  if (!notification) return new Response("No pending email.", { status: 200 });

  let recipients: string[] = [];
  let deliveryError: string | null = null;
  try {
    recipients = notification.audience === "admin"
      ? adminRecipients(config.adminEmails ?? "")
      : [notification.customer_email.trim().toLowerCase()];
  } catch {
    deliveryError = "Admin recipients are not configured.";
    console.error(deliveryError);
  }
  const outstanding = recipients.filter((recipient) => !notification.delivered_recipients.includes(recipient));
  const recipient = outstanding[0] ?? null;
  try {
    if (!deliveryError && recipient !== null) {
      if (provider === "gmail" && config.gmailAddress && gmailPassword && createGmailTransport) {
        await sendGmailEmail(notification, recipient, config.gmailAddress, gmailPassword, createGmailTransport);
      } else if (provider === "resend" && config.from && config.apiKey) {
        await sendBookingEmail(notification, recipient, config.from, config.apiKey, send);
      } else {
        throw new Error("Email provider is not configured.");
      }
    }
  } catch (error) {
    const errorCode = typeof error === "object" && error !== null && "code" in error
      ? error.code
      : null;
    deliveryError = provider === "gmail" && errorCode === "EAUTH"
      ? "Gmail authentication failed."
      : error instanceof Error && (
      /^Email provider returned HTTP \d{3}\.$/.test(error.message) ||
      error.message === "The recipient email address is missing or invalid." ||
      error.message === "Unknown booking notification type." ||
      error.message === "The appointment time is invalid." ||
      error.message === "Gmail did not accept the recipient." ||
      error.message === "Email provider is not configured."
      ) ? error.message : "Email delivery failed or timed out.";
    console.error(deliveryError);
  }

  try {
    const completed = await store.finish({
      p_id: notification.id,
      p_claim_token: notification.claim_token,
      p_sent: deliveryError === null,
      p_error: deliveryError,
      p_recipient: deliveryError === null ? recipient : null,
      p_complete: outstanding.length <= 1,
    });
    if (!completed) throw new Error("Email claim no longer exists.");
  } catch {
    console.error("Could not record booking email outcome.");
    return new Response("Could not record email outcome.", { status: 500 });
  }
  return new Response(deliveryError ? "Delivery will be retried." : "Email processed.", {
    status: deliveryError ? 502 : 200,
  });
}
