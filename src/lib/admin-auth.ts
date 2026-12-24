import "server-only";

import type { User } from "@supabase/supabase-js";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

type AdminAccessResult =
  | { ok: true; user: User }
  | { ok: false; error: string; status: 401 | 403 | 503 };

export function isAdminEmail(email: string | undefined) {
  if (!email) return false;
  const allowedEmails = process.env.ADMIN_GOOGLE_EMAILS
    ?.split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  return Boolean(allowedEmails?.includes(email.toLowerCase()));
}

export async function authorizeAdmin(): Promise<AdminAccessResult> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "Supabase is not configured.", status: 503 };
  }
  if (!process.env.ADMIN_GOOGLE_EMAILS?.trim()) {
    return { ok: false, error: "Admin access is not configured.", status: 503 };
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error) {
    return { ok: false, error: "Could not verify the current user.", status: 401 };
  }
  if (!user) {
    return { ok: false, error: "Sign in with the barber's Google account.", status: 401 };
  }
  if (!isAdminEmail(user.email)) {
    return { ok: false, error: "This account does not have admin access.", status: 403 };
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { ok: false, error: "Admin database access is not configured.", status: 503 };
  }

  return { ok: true, user };
}
