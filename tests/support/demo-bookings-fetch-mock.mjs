import { randomUUID } from "node:crypto";

const users = new Map();
const bookings = [];
const deletedTables = [];
let attempts = 0;

function response(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.hostname !== "example.supabase.co") throw new Error("Unexpected network host in demo test.");
  const body = request.method === "POST" ? await request.json() : null;

  if (url.pathname === "/auth/v1/admin/users" && request.method === "POST") {
    const user = { id: randomUUID(), email: body.email, user_metadata: body.user_metadata };
    users.set(user.id, user);
    return response(user);
  }
  if (url.pathname === "/auth/v1/token" && request.method === "POST") {
    const user = [...users.values()].find((item) => item.email === body.email);
    return response({ access_token: `token-${user.id}`, refresh_token: "mock", expires_in: 3600, token_type: "bearer", user });
  }
  if (url.pathname.startsWith("/auth/v1/admin/users/")) {
    const id = url.pathname.split("/").at(-1);
    const user = users.get(id);
    if (request.method === "DELETE") users.delete(id);
    return response(user);
  }
  if (url.pathname === "/rest/v1/rpc/get_available_slots") {
    const duration = { "fast-fade": 30, sisanje: 60, "sisanje-brada": 75 }[body.p_service_id];
    const starts = ["09:00:00", "10:30:00", "12:00:00"].map((time) => `${body.p_date}T${time}Z`);
    return response(starts.map((startsAt) => ({
      starts_at: startsAt,
      ends_at: new Date(Date.parse(startsAt) + duration * 60_000).toISOString(),
    })).filter((slot) => !bookings.some((booking) =>
      Date.parse(booking.starts_at) < Date.parse(slot.ends_at) &&
      Date.parse(booking.ends_at) > Date.parse(slot.starts_at),
    )));
  }
  if (url.pathname === "/rest/v1/rpc/request_booking") {
    if (body.p_phone_number !== "+38610000000") throw new Error("Missing synthetic phone number.");
    attempts += 1;
    if (process.env.DEMO_MOCK_FAIL_BOOKING === String(attempts)) {
      return response({ message: "Synthetic booking failure", code: "P0001" }, 400);
    }
    const duration = { "fast-fade": 30, sisanje: 60, "sisanje-brada": 75 }[body.p_service_id];
    const id = randomUUID();
    bookings.push({
      id,
      starts_at: body.p_starts_at,
      ends_at: new Date(Date.parse(body.p_starts_at) + duration * 60_000).toISOString(),
      status: "pending",
    });
    return response(id);
  }
  if (url.pathname === "/rest/v1/rpc/admin_accept_booking") {
    const booking = bookings.find((item) => item.id === body.p_booking_id);
    booking.status = "confirmed";
    return response(true);
  }
  if (url.pathname.startsWith("/rest/v1/") && request.method === "DELETE") {
    const table = url.pathname.split("/").at(-1);
    deletedTables.push(table);
    if (table === "bookings") bookings.length = 0;
    return new Response(null, { status: 204 });
  }
  throw new Error(`Unexpected demo test request: ${request.method} ${url.pathname}`);
};

process.on("exit", () => {
  console.log(`MOCK_SUMMARY ${JSON.stringify({
    users: users.size,
    pending: bookings.filter((booking) => booking.status === "pending").length,
    confirmed: bookings.filter((booking) => booking.status === "confirmed").length,
    dates: [...new Set(bookings.map((booking) => booking.starts_at.slice(0, 10)))].length,
    deletedTables,
  })}`);
});
