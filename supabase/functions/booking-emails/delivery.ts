export type BookingEmail = {
  id: string;
  claim_token: string;
  event_type: string;
  audience: "admin" | "customer";
  service_name: string;
  starts_at: string;
  customer_name: string;
  customer_email: string;
  delivered_recipients: string[];
};

const messages: Record<string, { sl: string; en: string }> = {
  booking_requested: { sl: "Nova zahteva za rezervacijo", en: "New booking request" },
  reschedule_requested: { sl: "Nova zahteva za spremembo termina", en: "New reschedule request" },
  customer_cancelled: { sl: "Stranka je odpovedala termin", en: "The customer cancelled an appointment" },
  booking_accepted: { sl: "Vaš termin je potrjen", en: "Your appointment is confirmed" },
  admin_cancelled: { sl: "Vaš termin je odpovedan", en: "Your appointment was cancelled" },
  booking_changed: { sl: "Vaš termin je spremenjen", en: "Your appointment was changed" },
  reschedule_accepted: { sl: "Sprememba termina je potrjena", en: "Your reschedule was accepted" },
  reschedule_rejected: { sl: "Sprememba termina je zavrnjena", en: "Your reschedule was declined" },
};

export function adminRecipients(value: string): string[] {
  const recipients = [...new Set(value.split(",").map((email) => email.trim().toLowerCase()).filter(Boolean))].sort();
  if (!recipients.length || recipients.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    throw new Error("Configure valid admin email addresses.");
  }
  return recipients;
}

async function idempotencyKey(id: string, recipient: string): Promise<string> {
  const bytes = new TextEncoder().encode(recipient.toLowerCase());
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `booking/${id}/${hex}`;
}

export function composeBookingEmail(
  notification: BookingEmail,
  recipient: string,
): { subject: string; text: string } {
  const message = messages[notification.event_type];
  if (!message) throw new Error("Unknown booking notification type.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw new Error("The recipient email address is missing or invalid.");
  }
  const start = new Date(notification.starts_at);
  if (Number.isNaN(start.getTime())) throw new Error("The appointment time is invalid.");
  const format = (locale: string) => new Intl.DateTimeFormat(locale, {
    timeZone: "Europe/Ljubljana", dateStyle: "long", timeStyle: "short",
  }).format(start);
  const customer = notification.audience === "admin" ? `${notification.customer_name}\n` : "";
  const proposal = notification.event_type === "reschedule_requested" || notification.event_type === "reschedule_rejected";
  const slDetail = notification.event_type === "reschedule_rejected" ? "\nPrvotni termin ostaja potrjen." : "";
  const enDetail = notification.event_type === "reschedule_rejected" ? "\nYour original appointment remains confirmed." : "";
  const text = `${message.sl}\n${customer}${notification.service_name} — ${proposal ? "Predlagani termin: " : ""}${format("sl-SI")}${slDetail}\n\n${message.en}\n${customer}${notification.service_name} — ${proposal ? "Proposed time: " : ""}${format("en-GB")}${enDetail}\n\nEurope/Ljubljana`;
  return { subject: `${message.sl} / ${message.en}`, text };
}

export async function sendBookingEmail(
  notification: BookingEmail,
  recipient: string,
  from: string,
  apiKey: string,
  send: typeof fetch = fetch,
): Promise<void> {
  const { subject, text } = composeBookingEmail(notification, recipient);
  const response = await send("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": await idempotencyKey(notification.id, recipient),
    },
    body: JSON.stringify({ from, to: [recipient], subject, text }),
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new Error(`Email provider returned HTTP ${response.status}.`);
}
