import { createClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";

import { handleBookingEmails } from "./worker.ts";

Deno.serve((request: Request): Promise<Response> => handleBookingEmails(
  request,
  {
    secret: Deno.env.get("NOTIFICATION_WORKER_SECRET"),
    url: Deno.env.get("SUPABASE_URL"),
    serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    apiKey: Deno.env.get("RESEND_API_KEY"),
    from: Deno.env.get("RESEND_FROM_EMAIL"),
    provider: Deno.env.get("BOOKING_EMAIL_PROVIDER"),
    gmailAddress: Deno.env.get("GMAIL_ADDRESS")?.trim(),
    gmailAppPassword: Deno.env.get("GMAIL_APP_PASSWORD"),
    adminEmails: Deno.env.get("ADMIN_GOOGLE_EMAILS"),
  },
  (url, serviceKey) => {
    const client = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    return {
      async claim() {
        const { data, error } = await client.rpc("claim_booking_emails", { p_limit: 1 });
        if (error || !Array.isArray(data)) throw new Error("Could not claim email.");
        return data[0] ?? null;
      },
      async finish(outcome) {
        const { data, error } = await client.rpc("finish_booking_email", outcome);
        if (error) throw new Error("Could not finish email.");
        return data === true;
      },
    };
  },
  fetch,
  (options) => nodemailer.createTransport(options),
));
