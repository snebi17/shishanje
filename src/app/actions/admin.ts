"use server";

import { revalidatePath } from "next/cache";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { z } from "zod";

import { authorizeAdmin, isAdminEmail } from "@/lib/admin-auth";
import type { AdminCustomer } from "@/lib/admin-types";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/app/actions/booking";

const uuidSchema = z.string().uuid();
const localDateTimeSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

type AdminClientResult =
  | { ok: false; error: string }
  | { ok: true; client: ReturnType<typeof createSupabaseServiceClient>; userId: string };

async function getAdminClient(): Promise<AdminClientResult> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "Supabase is not configured." };
  }

  const access = await authorizeAdmin();
  if (!access.ok) return { ok: false, error: access.error };

  return { ok: true, client: createSupabaseServiceClient(), userId: access.user.id };
}

export async function getAdminNavigationUserId(): Promise<
  { ok: true; userId: string | null } | { ok: false; error: string }
> {
  if (!isSupabaseConfigured()) return { ok: false, error: "Supabase is not configured." };
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error && !isAuthSessionMissingError(error)) {
    return { ok: false, error: "Could not verify the current user." };
  }
  return { ok: true, userId: user && isAdminEmail(user.email) ? user.id : null };
}

export async function searchAdminCustomers(query: string): Promise<
  | { ok: true; customers: AdminCustomer[]; hasMore: boolean }
  | { ok: false; error: string }
> {
  const parsed = z.string().trim().min(2).max(100).safeParse(query);
  if (!parsed.success) return { ok: false, error: "Enter between 2 and 100 characters." };
  const admin = await getAdminClient();
  if (!admin.ok) return admin;
  const { data, error } = await admin.client.rpc("admin_find_customers", { p_query: parsed.data });
  if (error) return { ok: false, error: error.message };
  return { ok: true, customers: data.slice(0, 20), hasMore: data.length > 20 };
}

export async function createAdminBooking(input: {
  customerId: string | null;
  walkInName: string | null;
  serviceId: string;
  startsAt: string;
}): Promise<ActionResult> {
  const parsed = z.object({
    customerId: uuidSchema.nullable(),
    walkInName: z.string().trim().min(1).max(100).nullable(),
    serviceId: z.string().min(1),
    startsAt: localDateTimeSchema,
  }).refine((value) => (value.customerId === null) !== (value.walkInName === null))
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose a customer, service and valid time." };
  const admin = await getAdminClient();
  if (!admin.ok) return admin;
  const { error } = await admin.client.rpc("admin_create_booking", {
    p_admin_user_id: admin.userId,
    p_customer_id: parsed.data.customerId,
    p_walk_in_name: parsed.data.walkInName,
    p_phone_number: null,
    p_service_id: parsed.data.serviceId,
    p_starts_at: parsed.data.startsAt,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/admin");
  revalidatePath("/");
  return { ok: true, message: "Booking created." };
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

