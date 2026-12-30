import type { AdminCustomer, AdminOverview } from "./admin-types";

type Table<Row, Insert, Update = Partial<Insert>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type BookingStatus = "pending" | "confirmed" | "cancelled";
export type ReservationStatus = "pending" | "confirmed" | "released";

export type BookingRow = {
  id: string;
  customer_id: string | null;
  walk_in_name: string | null;
  phone_number: string | null;
  service_id: string;
  reservation_id: string;
  status: BookingStatus;
  created_at: string;
  updated_at: string;
  declined_at: string | null;
  decline_superseded_at: string | null;
};

export type BookingView = {
  booking_id: string;
  service_id: string;
  service_name: string;
  duration_minutes: number;
  status: BookingStatus | "declined";
  starts_at: string;
  ends_at: string;
  pending_reschedule_starts_at: string | null;
  pending_reschedule_ends_at: string | null;
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<
        { id: string; email: string; display_name: string; created_at: string },
        { id: string; email: string; display_name?: string }
      >;
      services: Table<
        { id: string; name: string; duration_minutes: number; is_active: boolean },
        { id: string; name: string; duration_minutes: number; is_active?: boolean }
      >;
      availability_exceptions: Table<
        { id: string; starts_at: string; ends_at: string; created_at: string },
        { starts_at: string; ends_at: string }
      >;
      reservations: Table<
        {
          id: string;
          starts_at: string;
          ends_at: string;
          status: ReservationStatus;
          created_by: string;
          created_at: string;
        },
        {
          starts_at: string;
          ends_at: string;
          status?: ReservationStatus;
          created_by: string;
        }
      >;
      bookings: Table<BookingRow, Omit<BookingRow, "id" | "created_at" | "updated_at" | "declined_at" | "decline_superseded_at">>;
      reschedule_requests: Table<
        {
          id: string;
          booking_id: string;
          customer_id: string;
          reservation_id: string;
          status: "pending" | "accepted" | "rejected" | "cancelled";
          created_at: string;
        },
        {
          booking_id: string;
          customer_id: string;
          reservation_id: string;
          status?: "pending" | "accepted" | "rejected" | "cancelled";
        }
      >;
    };
    Views: Record<string, never>;
    Functions: {
      get_available_slots: {
        Args: { p_service_id: string; p_date: string };
        Returns: { starts_at: string; ends_at: string }[];
      };
      get_first_available_slots: {
        Args: { p_service_id: string; p_from_date: string; p_days: number };
        Returns: { available_date: string; starts_at: string; ends_at: string }[];
      };
      get_my_bookings: {
        Args: Record<string, never>;
        Returns: BookingView[];
      };
      request_booking: {
        Args: { p_service_id: string; p_starts_at: string; p_phone_number: string };
        Returns: string;
      };
      request_reschedule: {
        Args: { p_booking_id: string; p_starts_at: string };
        Returns: string;
      };
      cancel_my_booking: {
        Args: { p_booking_id: string };
        Returns: boolean;
      };
      admin_accept_booking: {
        Args: { p_booking_id: string };
        Returns: boolean;
      };
      admin_calendar_overview: {
        Args: { p_week_start: string };
        Returns: AdminOverview;
      };
      admin_find_customers: {
        Args: { p_query: string };
        Returns: AdminCustomer[];
      };
      admin_create_booking: {
        Args: {
          p_admin_user_id: string;
          p_customer_id: string | null;
          p_walk_in_name: string | null;
          p_phone_number: string | null;
          p_service_id: string;
          p_starts_at: string;
        };
        Returns: string;
      };
      admin_cancel_booking: {
        Args: { p_booking_id: string };
        Returns: boolean;
      };
      admin_edit_booking: {
        Args: { p_booking_id: string; p_service_id: string; p_starts_at: string };
        Returns: boolean;
      };
      admin_accept_reschedule: {
        Args: { p_reschedule_id: string };
        Returns: boolean;
      };
      admin_reject_reschedule: {
        Args: { p_reschedule_id: string };
        Returns: boolean;
      };
      admin_create_availability: {
        Args: { p_starts_at: string; p_ends_at: string };
        Returns: string;
      };
      admin_delete_availability: {
        Args: { p_availability_id: string };
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
