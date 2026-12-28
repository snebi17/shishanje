import { NextResponse } from "next/server";

import { authorizeAdmin } from "@/lib/admin-auth";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const access = await authorizeAdmin();
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  const week = new URL(request.url).searchParams.get("week");
  const date = week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? new Date(`${week}T00:00:00Z`) : null;
  if (!week || !date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== week || date.getUTCDay() !== 1) {
    return NextResponse.json({ error: "Choose a valid week starting on Monday." }, { status: 400 });
  }

  const { data, error } = await createSupabaseServiceClient().rpc("admin_calendar_overview", {
    p_week_start: week,
  });
  if (error || !data) {
    return NextResponse.json(
      { error: `Could not load admin data: ${error?.message ?? "No data returned."}` },
      { status: 500 },
    );
  }

  if (typeof data !== "object" || !("requests_ordered" in data) || data.requests_ordered !== true) {
    return NextResponse.json(
      { error: "Apply the admin request queue migration before using this dashboard." },
      { status: 500 },
    );
  }

  return NextResponse.json(data);
}
