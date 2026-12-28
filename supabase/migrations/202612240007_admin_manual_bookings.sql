begin;

alter table public.bookings alter column customer_id drop not null;
alter table public.bookings add column walk_in_name text;
alter table public.bookings add constraint bookings_customer_or_walk_in_check check (
  (customer_id is not null and walk_in_name is null)
  or (customer_id is null and walk_in_name is not null
      and length(trim(walk_in_name)) between 1 and 100)
);

create function public.admin_find_customers(p_query text)
returns table (id uuid, display_name text, email text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.assert_service_role();
  if p_query is null or length(trim(p_query)) not between 2 and 100 then
    raise exception 'Enter at least two characters to search for a customer.';
  end if;
  return query
  select p.id, p.display_name, p.email
  from public.profiles p
  where position(lower(trim(p_query)) in lower(p.display_name)) > 0
     or position(lower(trim(p_query)) in lower(p.email)) > 0
  order by p.display_name, p.email, p.id
  limit 21;
end;
$$;

create function public.admin_create_booking(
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
  if (p_customer_id is not null and p_phone_number is null)
     or (p_phone_number is not null and p_phone_number !~ '^\+[1-9][0-9]{6,14}$') then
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

create or replace function public.admin_edit_booking_unlocked(
  p_booking_id uuid, p_service_id text, p_starts_at timestamp without time zone
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking public.bookings%rowtype;
  v_starts_at timestamptz;
  v_current_starts_at timestamptz;
  v_duration integer;
begin
  perform public.assert_service_role();
  select b.* into v_booking from public.bookings b
  where b.id = p_booking_id and b.status in ('pending', 'confirmed') for update;
  if not found then raise exception 'This booking cannot be edited.'; end if;
  select s.duration_minutes into v_duration from public.services s
  where s.id = p_service_id and s.is_active;
  if not found then raise exception 'The selected service is unavailable.'; end if;
  if p_starts_at is null or mod(extract(minute from p_starts_at)::integer, 15) <> 0
     or extract(second from p_starts_at) <> 0 then
    raise exception 'Choose a valid time in 15-minute increments.';
  end if;
  select r.starts_at into v_current_starts_at
  from public.reservations r where r.id = v_booking.reservation_id;
  v_starts_at := case
    when v_current_starts_at at time zone 'Europe/Ljubljana' = p_starts_at then v_current_starts_at
    else p_starts_at at time zone 'Europe/Ljubljana'
  end;
  if v_starts_at at time zone 'Europe/Ljubljana' <> p_starts_at then
    raise exception 'This local time does not exist because the clocks change.';
  end if;
  update public.reservations r set status = 'released'
  from public.reschedule_requests rr
  where rr.booking_id = p_booking_id and rr.status = 'pending' and r.id = rr.reservation_id;
  update public.reschedule_requests set status = 'cancelled'
  where booking_id = p_booking_id and status = 'pending';
  update public.reservations
  set starts_at = v_starts_at, ends_at = v_starts_at + make_interval(mins => v_duration)
  where id = v_booking.reservation_id;
  update public.bookings set service_id = p_service_id, updated_at = now()
  where id = p_booking_id;
  return true;
exception
  when exclusion_violation then raise exception 'The edited time overlaps another booking.';
end;
$$;

create or replace function public.admin_calendar_overview(p_week_start date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_start timestamptz;
  v_end timestamptz;
  v_result jsonb;
begin
  perform public.assert_service_role();
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'Choose a Monday as the start of the week.';
  end if;
  v_start := p_week_start::timestamp at time zone 'Europe/Ljubljana';
  v_end := (p_week_start + 7)::timestamp at time zone 'Europe/Ljubljana';
  with recent_cancelled as (
    select id from public.bookings where status = 'cancelled'
    order by created_at desc, id desc limit 100
  ),
  selected_bookings as (
    select b.id, b.status, b.customer_id, b.service_id, b.created_at, b.phone_number,
      coalesce(b.walk_in_name, nullif(p.display_name, ''), p.email, 'Customer') as customer_name,
      coalesce(p.email, '') as customer_email,
      coalesce(s.name, b.service_id) as service_name,
      coalesce(s.duration_minutes, 0) as duration_minutes,
      r.starts_at, r.ends_at,
      case when rr.id is not null then
        jsonb_build_object('id', rr.id, 'starts_at', proposed.starts_at, 'ends_at', proposed.ends_at)
      else null end as pending_reschedule
    from public.bookings b
    join public.reservations r on r.id = b.reservation_id
    left join public.profiles p on p.id = b.customer_id
    left join public.services s on s.id = b.service_id
    left join public.reschedule_requests rr on rr.booking_id = b.id and rr.status = 'pending'
    left join public.reservations proposed on proposed.id = rr.reservation_id
    where b.status = 'pending'
       or (b.status = 'confirmed' and rr.id is not null)
       or (b.status in ('pending', 'confirmed') and r.starts_at < v_end and r.ends_at > v_start)
       or b.id in (select id from recent_cancelled)
  )
  select jsonb_build_object(
    'bookings', coalesce((select jsonb_agg(to_jsonb(b) order by b.created_at desc, b.id desc) from selected_bookings b), '[]'::jsonb),
    'services', coalesce((select jsonb_agg(to_jsonb(s) order by s.name) from public.services s where s.is_active), '[]'::jsonb),
    'availability', coalesce((select jsonb_agg(to_jsonb(a) order by a.starts_at) from public.availability_exceptions a), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function salon_private.queue_booking_email()
returns trigger
language plpgsql
security definer
set search_path = public, salon_private, pg_temp
as $$
declare
  v_event text;
  v_audience text;
  v_role text := coalesce(auth.jwt() ->> 'role', '');
begin
  if tg_op = 'INSERT' and new.status = 'pending' and v_role = 'authenticated' then
    v_event := 'booking_requested'; v_audience := 'admin';
  elsif tg_op = 'INSERT' and new.status = 'confirmed' and v_role = 'service_role'
        and new.customer_id is not null then
    v_event := 'booking_accepted'; v_audience := 'customer';
  elsif tg_op = 'UPDATE' then
    if new.status = 'cancelled' and old.status <> 'cancelled' then
      if auth.uid() = new.customer_id then
        v_event := 'customer_cancelled'; v_audience := 'admin';
      elsif v_role = 'service_role' and new.customer_id is not null then
        v_event := 'admin_cancelled'; v_audience := 'customer';
      end if;
    elsif old.status = 'pending' and new.status = 'confirmed' and v_role = 'service_role'
          and new.customer_id is not null then
      v_event := 'booking_accepted'; v_audience := 'customer';
    elsif new.status = old.status and new.reservation_id = old.reservation_id
          and v_role = 'service_role' and new.customer_id is not null then
      v_event := 'booking_changed'; v_audience := 'customer';
    end if;
  end if;
  if v_event is not null then
    insert into salon_private.booking_email_queue (
      booking_id, event_type, audience, service_name, starts_at, customer_name, customer_email
    )
    select new.id, v_event, v_audience, s.name, r.starts_at,
           coalesce(nullif(p.display_name, ''), 'Customer'), coalesce(p.email, '')
    from public.services s
    join public.reservations r on r.id = new.reservation_id
    left join public.profiles p on p.id = new.customer_id
    where s.id = new.service_id;
  end if;
  return new;
end;
$$;

revoke all on function public.admin_find_customers(text) from public, anon, authenticated, service_role;
revoke all on function public.admin_create_booking(uuid, uuid, text, text, text, timestamp without time zone) from public, anon, authenticated, service_role;
grant execute on function public.admin_find_customers(text) to service_role;
grant execute on function public.admin_create_booking(uuid, uuid, text, text, text, timestamp without time zone) to service_role;
notify pgrst, 'reload schema';
commit;
