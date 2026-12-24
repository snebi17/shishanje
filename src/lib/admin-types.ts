import type { BookingStatus } from "./database.types";

export type AdminBooking = {
  id: string;
  status: BookingStatus;
  customer_email: string;
  customer_name: string;
  phone_number: string | null;
  service_id: string;
  service_name: string;
  duration_minutes: number;
  starts_at: string;
  ends_at: string;
  created_at: string;
  pending_reschedule: { id: string; starts_at: string; ends_at: string } | null;
};

export type AdminService = { id: string; name: string; duration_minutes: number };
export type AdminAvailability = { id: string; starts_at: string; ends_at: string };
export type AdminOverview = {
  bookings: AdminBooking[];
  services: AdminService[];
  availability: AdminAvailability[];
};
