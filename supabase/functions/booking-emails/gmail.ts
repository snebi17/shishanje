import { composeBookingEmail, type BookingEmail } from "./delivery.ts";

type GmailOptions = {
  host: "smtp.gmail.com";
  port: 465;
  secure: true;
  auth: { user: string; pass: string };
  connectionTimeout: number;
  greetingTimeout: number;
  socketTimeout: number;
  dnsTimeout: number;
};

type GmailMessage = {
  from: string;
  to: string;
  subject: string;
  text: string;
  signal: AbortSignal;
};

export type GmailTransportFactory = (options: GmailOptions) => {
  sendMail(message: GmailMessage): Promise<{ accepted: unknown[]; rejected: unknown[] }>;
  close(): void;
};

export async function sendGmailEmail(
  notification: BookingEmail,
  recipient: string,
  address: string,
  appPassword: string,
  createTransport: GmailTransportFactory,
): Promise<void> {
  const { subject, text } = composeBookingEmail(notification, recipient);
  const transport = createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: address, pass: appPassword },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    dnsTimeout: 5_000,
  });
  try {
    const result = await transport.sendMail({
      from: address, to: recipient, subject, text, signal: AbortSignal.timeout(35_000),
    });
    if (result.accepted.length !== 1 || result.rejected.length !== 0) {
      throw new Error("Gmail did not accept the recipient.");
    }
  } finally {
    transport.close();
  }
}
