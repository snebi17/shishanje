import { NextResponse } from "next/server";

import { isAdminEmail } from "@/lib/admin-auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  if (!isSupabaseConfigured() || !code) {
    return NextResponse.redirect(new URL("/?auth=failed", url.origin));
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    console.error("Google sign-in session exchange failed", {
      name: error.name,
      code: error.code,
      status: error.status,
    });
    return NextResponse.redirect(new URL("/?auth=failed", url.origin));
  }

  return NextResponse.redirect(new URL(isAdminEmail(data.user?.email) ? "/admin" : "/", url.origin));
}
