begin;

-- Keep the three-argument function available for older deployed clients.
grant execute on function public.request_booking(text, timestamptz) to authenticated;

create or replace function public.admin_create_booking(
  p_admin_user_id uuid,
  p_customer_id uuid,
  p_walk_in_name text,
  p_phone_number text,
  p_service_id text,
  p_starts_at timestamp without time zone
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_duration integer;
  v_starts_at timestamptz;
  v_reservation_id uuid;
  v_booking_id uuid;
  v_name text := nullif(trim(p_walk_in_name), '');
begin
  perform public.assert_service_role();
  perform pg_advisory_xact_lock(1481209935, 1);
  if p_admin_user_id is null or not exists (select 1 from auth.users where id = p_admin_user_id) then
    raise exception 'The admin account could not be identified.';
  end if;
  if (p_customer_id is null) = (v_name is null) or length(v_name) > 100 then
    raise exception 'Choose a registered customer or enter a walk-in name.';
  end if;
  if p_customer_id is not null and not exists (select 1 from public.profiles where id = p_customer_id) then
    raise exception 'The selected customer does not exist.';
  end if;
  if p_phone_number is not null and p_phone_number !~ '^\+[1-9][0-9]{6,14}$' then
    raise exception 'Enter a valid international phone number.';
  end if;
  if p_starts_at is null or mod(extract(minute from p_starts_at)::integer, 15) <> 0
     or extract(second from p_starts_at) <> 0 then
    raise exception 'Choose a valid time in 15-minute increments.';
  end if;
  v_starts_at := p_starts_at at time zone 'Europe/Ljubljana';
  if v_starts_at at time zone 'Europe/Ljubljana' <> p_starts_at then
    raise exception 'This local time does not exist because the clocks change.';
  end if;
  select s.duration_minutes into v_duration
  from public.services s where s.id = p_service_id and s.is_active;
  if not found then
    raise exception 'The selected service is unavailable.';
  end if;

  insert into public.reservations (starts_at, ends_at, status, created_by)
  values (v_starts_at, v_starts_at + make_interval(mins => v_duration),
          'confirmed', coalesce(p_customer_id, p_admin_user_id))
  returning id into v_reservation_id;
  insert into public.bookings (customer_id, walk_in_name, phone_number, service_id, reservation_id, status)
  values (p_customer_id, v_name, p_phone_number, p_service_id, v_reservation_id, 'confirmed')
  returning id into v_booking_id;
  return v_booking_id;
exception
  when exclusion_violation then
    raise exception 'The selected time overlaps another booking.';
end;
$$;

notify pgrst, 'reload schema';
commit;
