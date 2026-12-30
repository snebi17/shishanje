"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { normalizeBookingPhoneNumber } from "@/lib/phone";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ActionResult =
  | { ok: true; message: string }
  | { ok: false; error: string; code?: "pending_booking_exists" | "confirmed_booking_exists" };

const bookingSchema = z.object({
  serviceId: z.string().min(1),
  startsAt: z.string().min(1),
  phoneNumber: z.string().min(1),
});

const bookingIdSchema = z.string().uuid();

async function getCustomerClient(): Promise<
  | { client: Awaited<ReturnType<typeof createSupabaseServerClient>> }
  | { error: string }
> {
  if (!isSupabaseConfigured()) {
    return { error: "Booking is not ready yet. Please try again later." };
  }

  const client = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await client.auth.getUser();

  if (error) return { error: "Could not verify your Google account." };
  if (!user) return { error: "Sign in with Google before managing bookings." };
  return { client };
}

export async function requestBooking(input: {
  serviceId: string;
  startsAt: string;
  phoneNumber: string;
}): Promise<ActionResult & ({ ok: false } | { ok: true; bookingId: string })> {
  const parsed = bookingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose a service and available time, and enter a phone number." };
  const phoneNumber = normalizeBookingPhoneNumber(parsed.data.phoneNumber);
  if (!phoneNumber) return { ok: false, error: "Enter a valid phone number, including the country code." };
  const auth = await getCustomerClient();
  if ("error" in auth) return { ok: false, error: auth.error };

  const { data, error } = await auth.client.rpc("request_booking", {
    p_service_id: parsed.data.serviceId,
    p_starts_at: parsed.data.startsAt,
    p_phone_number: phoneNumber,
  });
  if (error) {
    if (error.code === "P2001") {
      return { ok: false, error: error.message, code: "pending_booking_exists" };
    }
    if (error.code === "P2003") {
      return { ok: false, error: error.message, code: "confirmed_booking_exists" };
    }
    return { ok: false, error: error.message };
  }
  if (!data) return { ok: false, error: "The booking request could not be identified." };

  revalidatePath("/");
  return { ok: true, message: "Your booking request is waiting for admin approval.", bookingId: data };
}

export async function requestReschedule(input: {
  bookingId: string;
  startsAt: string;
}): Promise<ActionResult> {
  const parsed = z
    .object({ bookingId: bookingIdSchema, startsAt: z.string().min(1) })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose an available time." };

  const auth = await getCustomerClient();
  if ("error" in auth) return { ok: false, error: auth.error };

  const { error } = await auth.client.rpc("request_reschedule", {
    p_booking_id: parsed.data.bookingId,
    p_starts_at: parsed.data.startsAt,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  return { ok: true, message: "Your reschedule request is waiting for admin approval." };
}

export async function cancelBooking(bookingId: string): Promise<ActionResult> {
  const parsed = bookingIdSchema.safeParse(bookingId);
  if (!parsed.success) return { ok: false, error: "This booking could not be identified." };

  const auth = await getCustomerClient();
  if ("error" in auth) return { ok: false, error: auth.error };

  const { error } = await auth.client.rpc("cancel_my_booking", {
    p_booking_id: parsed.data,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  return { ok: true, message: "Your booking has been cancelled." };
}
