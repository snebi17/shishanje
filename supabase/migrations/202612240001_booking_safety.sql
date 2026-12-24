begin;

create unique index bookings_one_pending_per_customer
  on public.bookings (customer_id)
  where status = 'pending';

alter function public.request_booking(text, timestamptz) rename to request_booking_unlocked;
alter function public.request_reschedule(uuid, timestamptz) rename to request_reschedule_unlocked;
alter function public.cancel_my_booking(uuid) rename to cancel_my_booking_unlocked;
alter function public.admin_accept_booking(uuid) rename to admin_accept_booking_unlocked;
alter function public.admin_cancel_booking(uuid) rename to admin_cancel_booking_unlocked;
alter function public.admin_edit_booking(uuid, text, timestamp without time zone) rename to admin_edit_booking_unlocked;
alter function public.admin_accept_reschedule(uuid) rename to admin_accept_reschedule_unlocked;
alter function public.admin_reject_reschedule(uuid) rename to admin_reject_reschedule_unlocked;
alter function public.admin_create_availability(timestamp without time zone, timestamp without time zone) rename to admin_create_availability_unlocked;
alter function public.admin_delete_availability(uuid) rename to admin_delete_availability_unlocked;

revoke all on function
  public.request_booking_unlocked(text, timestamptz),
  public.request_reschedule_unlocked(uuid, timestamptz),
  public.cancel_my_booking_unlocked(uuid),
  public.admin_accept_booking_unlocked(uuid),
  public.admin_cancel_booking_unlocked(uuid),
  public.admin_edit_booking_unlocked(uuid, text, timestamp without time zone),
  public.admin_accept_reschedule_unlocked(uuid),
  public.admin_reject_reschedule_unlocked(uuid),
  public.admin_create_availability_unlocked(timestamp without time zone, timestamp without time zone),
  public.admin_delete_availability_unlocked(uuid)
from public, anon, authenticated, service_role;

-- Every scheduling mutation takes this transaction lock before acquiring row locks.
create function public.request_booking(p_service_id text, p_starts_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(1481209935, 1);
  if exists (
    select 1 from public.bookings
    where customer_id = auth.uid() and status = 'pending'
  ) then
    raise exception using
      errcode = 'P2001',
      message = 'Only one booking request can be pending at a time.';
  end if;
  return public.request_booking_unlocked(p_service_id, p_starts_at);
end;
$$;

create function public.request_reschedule(p_booking_id uuid, p_starts_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(1481209935, 1);
  return public.request_reschedule_unlocked(p_booking_id, p_starts_at);
end;
$$;

create function public.cancel_my_booking(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(1481209935, 1);
  return public.cancel_my_booking_unlocked(p_booking_id);
end;
$$;

create function public.admin_accept_booking(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(1481209935, 1);
  return public.admin_accept_booking_unlocked(p_booking_id);
end;
$$;

create function public.admin_cancel_booking(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(1481209935, 1);
  return public.admin_cancel_booking_unlocked(p_booking_id);
end;
$$;

create function public.admin_edit_booking(
  p_booking_id uuid,
  p_service_id text,
  p_starts_at timestamp without time zone
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(1481209935, 1);
  return public.admin_edit_booking_unlocked(p_booking_id, p_service_id, p_starts_at);
end;
$$;

create function public.admin_accept_reschedule(p_reschedule_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(1481209935, 1);
  return public.admin_accept_reschedule_unlocked(p_reschedule_id);
end;
$$;

create function public.admin_reject_reschedule(p_reschedule_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(1481209935, 1);
  return public.admin_reject_reschedule_unlocked(p_reschedule_id);
end;
$$;

create function public.admin_create_availability(
  p_starts_at timestamp without time zone,
  p_ends_at timestamp without time zone
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(1481209935, 1);
  return public.admin_create_availability_unlocked(p_starts_at, p_ends_at);
end;
$$;

create function public.admin_delete_availability(p_availability_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(1481209935, 1);
  return public.admin_delete_availability_unlocked(p_availability_id);
end;
$$;

revoke all on function
  public.request_booking(text, timestamptz),
  public.request_reschedule(uuid, timestamptz),
  public.cancel_my_booking(uuid),
  public.admin_accept_booking(uuid),
  public.admin_cancel_booking(uuid),
  public.admin_edit_booking(uuid, text, timestamp without time zone),
  public.admin_accept_reschedule(uuid),
  public.admin_reject_reschedule(uuid),
  public.admin_create_availability(timestamp without time zone, timestamp without time zone),
  public.admin_delete_availability(uuid)
from public, anon, authenticated, service_role;

grant execute on function
  public.request_booking(text, timestamptz),
  public.request_reschedule(uuid, timestamptz),
  public.cancel_my_booking(uuid)
to authenticated;

grant execute on function
  public.admin_accept_booking(uuid),
  public.admin_cancel_booking(uuid),
  public.admin_edit_booking(uuid, text, timestamp without time zone),
  public.admin_accept_reschedule(uuid),
  public.admin_reject_reschedule(uuid),
  public.admin_create_availability(timestamp without time zone, timestamp without time zone),
  public.admin_delete_availability(uuid)
to service_role;

notify pgrst, 'reload schema';

commit;
