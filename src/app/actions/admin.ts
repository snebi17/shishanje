"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAdmin } from "@/lib/admin-auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/app/actions/booking";

const uuidSchema = z.string().uuid();
const localDateTimeSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

type AdminClientResult =
  | { ok: false; error: string }
  | { ok: true; client: ReturnType<typeof createSupabaseServiceClient> };

async function getAdminClient(): Promise<AdminClientResult> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "Supabase is not configured." };
  }

  const access = await authorizeAdmin();
  if (!access.ok) return { ok: false, error: access.error };

  return { ok: true, client: createSupabaseServiceClient() };
}

async function runAdminMutation(
  name:
    | "admin_accept_booking"
    | "admin_cancel_booking"
    | "admin_accept_reschedule"
    | "admin_reject_reschedule",
  id: string,
): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "The selected item is invalid." };

  const admin = await getAdminClient();
  if (admin.ok === false) return { ok: false, error: admin.error };

  const parameter =
    name === "admin_accept_reschedule" || name === "admin_reject_reschedule"
      ? { p_reschedule_id: parsed.data }
      : { p_booking_id: parsed.data };
  const { error } = await admin.client.rpc(name, parameter);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/admin");
  return { ok: true, message: "Booking updated." };
}

export async function acceptBooking(id: string) {
  return runAdminMutation("admin_accept_booking", id);
}

export async function cancelBookingAsAdmin(id: string) {
  return runAdminMutation("admin_cancel_booking", id);
}

export async function acceptReschedule(id: string) {
  return runAdminMutation("admin_accept_reschedule", id);
}

export async function rejectReschedule(id: string) {
  return runAdminMutation("admin_reject_reschedule", id);
}

export async function editBooking(input: {
  bookingId: string;
  serviceId: string;
  startsAt: string;
}): Promise<ActionResult> {
  const parsed = z
    .object({
      bookingId: uuidSchema,
      serviceId: z.string().min(1),
      startsAt: localDateTimeSchema,
    })
    .safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Choose a service and a valid salon-local time." };
  }

  const admin = await getAdminClient();
  if (admin.ok === false) return { ok: false, error: admin.error };

  const { error } = await admin.client.rpc("admin_edit_booking", {
    p_booking_id: parsed.data.bookingId,
    p_service_id: parsed.data.serviceId,
    p_starts_at: parsed.data.startsAt,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/admin");
  return { ok: true, message: "Booking updated." };
}

export async function createAvailability(input: {
  startsAt: string;
  endsAt: string;
}): Promise<ActionResult> {
  const parsed = z
    .object({
      startsAt: localDateTimeSchema,
      endsAt: localDateTimeSchema,
    })
    .safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Enter a valid start and end time." };
  }

  const admin = await getAdminClient();
  if (admin.ok === false) return { ok: false, error: admin.error };

  const { error } = await admin.client.rpc("admin_create_availability", {
    p_starts_at: parsed.data.startsAt,
    p_ends_at: parsed.data.endsAt,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/admin");
  return { ok: true, message: "Availability added." };
}

export async function deleteAvailability(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "The selected availability is invalid." };

  const admin = await getAdminClient();
  if (admin.ok === false) return { ok: false, error: admin.error };

  const { error } = await admin.client.rpc("admin_delete_availability", {
    p_availability_id: parsed.data,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/admin");
  return { ok: true, message: "Availability removed." };
}
