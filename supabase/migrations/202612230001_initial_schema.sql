create extension if not exists btree_gist with schema extensions;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text not null default '',
  created_at timestamptz not null default now()
);

create table public.services (
  id text primary key,
  name text not null,
  duration_minutes integer not null check (duration_minutes > 1),
  is_active boolean not null default true
);

insert into public.services (id, name, duration_minutes)
values
  ('fast-fade', 'Fast fade', 30),
  ('sisanje', 'Šišanje', 60),
  ('sisanje-brada', 'Šišanje + brada', 75)
on conflict (id) do update
set name = excluded.name,
    duration_minutes = excluded.duration_minutes;

create table public.availability_exceptions (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  exclude using gist (
    tstzrange(starts_at, ends_at, '[)') with &&
  )
);

create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'released')),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  exclude using gist (
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status in ('pending', 'confirmed'))
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users (id),
  service_id text not null references public.services (id),
  reservation_id uuid not null unique references public.reservations (id),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.reschedule_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id),
  customer_id uuid not null references auth.users (id),
  reservation_id uuid not null unique references public.reservations (id),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected', 'cancelled')),
  created_at timestamptz not null default now()
);

create unique index reschedule_requests_one_pending_per_booking
  on public.reschedule_requests (booking_id)
  where status = 'pending';

create index bookings_customer_status_idx
  on public.bookings (customer_id, status);

create index reservations_active_starts_at_idx
  on public.reservations (starts_at)
  where status in ('pending', 'confirmed');

create or replace function public.sync_profile_from_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')
  )
  on conflict (id) do update
  set email = excluded.email,
      display_name = excluded.display_name;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert or update of email, raw_user_meta_data on auth.users
  for each row execute function public.sync_profile_from_auth_user();

alter table public.profiles enable row level security;
alter table public.services enable row level security;
alter table public.availability_exceptions enable row level security;
alter table public.reservations enable row level security;
alter table public.bookings enable row level security;
alter table public.reschedule_requests enable row level security;

create policy "Users can read their own profile"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));

create policy "Anyone can read active services"
  on public.services for select to anon, authenticated
  using (is_active);

create policy "Anyone can read one-off availability"
  on public.availability_exceptions for select to anon, authenticated
  using (true);

create policy "Customers can read their bookings"
  on public.bookings for select to authenticated
  using (customer_id = (select auth.uid()));

create policy "Customers can read their reschedule requests"
  on public.reschedule_requests for select to authenticated
  using (customer_id = (select auth.uid()));

grant select on public.services, public.availability_exceptions to anon, authenticated;
grant select on public.profiles, public.bookings, public.reschedule_requests to authenticated;
grant all on public.profiles, public.services, public.availability_exceptions,
  public.reservations, public.bookings, public.reschedule_requests to service_role;

create or replace function public.is_booking_window_available(
  p_starts_at timestamptz,
  p_ends_at timestamptz
)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_local_start timestamp without time zone := p_starts_at at time zone 'Europe/Ljubljana';
  v_local_end timestamp without time zone := p_ends_at at time zone 'Europe/Ljubljana';
begin
  if v_local_start::date = v_local_end::date
     and extract(isodow from v_local_start) between 2 and 6
     and v_local_start::time >= time '10:00'
     and v_local_end::time <= time '20:00' then
    return true;
  end if;

  return exists (
    select 1
    from public.availability_exceptions a
    where a.starts_at <= p_starts_at
      and a.ends_at >= p_ends_at
  );
end;
$$;

create or replace function public.get_available_slots(
  p_service_id text,
  p_date date
)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with selected_service as (
    select s.duration_minutes
    from public.services s
    where s.id = p_service_id
      and s.is_active
  ),
  windows as (
    select (p_date + time '10:00')::timestamp as window_start,
           (p_date + time '20:00')::timestamp as window_end
    where extract(isodow from p_date) between 2 and 6
    union all
    select a.starts_at at time zone 'Europe/Ljubljana',
           a.ends_at at time zone 'Europe/Ljubljana'
    from public.availability_exceptions a
    where (a.starts_at at time zone 'Europe/Ljubljana')::date <= p_date
      and (a.ends_at at time zone 'Europe/Ljubljana')::date >= p_date
  ),
  candidates as (
    select gs.local_start at time zone 'Europe/Ljubljana' as starts_at,
           (gs.local_start + make_interval(mins => s.duration_minutes))
             at time zone 'Europe/Ljubljana' as ends_at
    from windows w
    cross join selected_service s
    cross join lateral generate_series(
      w.window_start,
      w.window_end - make_interval(mins => s.duration_minutes),
      interval '15 minutes'
    ) as gs(local_start)
  )
  select distinct c.starts_at, c.ends_at
  from candidates c
  where c.starts_at > now()
    and (c.starts_at at time zone 'Europe/Ljubljana')::date = p_date
    and not exists (
      select 1
      from public.reservations r
      where r.status in ('pending', 'confirmed')
        and tstzrange(r.starts_at, r.ends_at, '[)')
            && tstzrange(c.starts_at, c.ends_at, '[)')
    )
  order by c.starts_at;
$$;

create or replace function public.get_my_bookings()
returns table (
  booking_id uuid,
  service_id text,
  service_name text,
  duration_minutes integer,
  status text,
  starts_at timestamptz,
  ends_at timestamptz,
  pending_reschedule_starts_at timestamptz,
  pending_reschedule_ends_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select b.id,
         b.service_id,
         s.name,
         s.duration_minutes,
         b.status,
         r.starts_at,
         r.ends_at,
         pr.starts_at,
         pr.ends_at
  from public.bookings b
  join public.services s on s.id = b.service_id
  join public.reservations r on r.id = b.reservation_id
  left join lateral (
    select proposed.starts_at, proposed.ends_at
    from public.reschedule_requests rr
    join public.reservations proposed on proposed.id = rr.reservation_id
    where rr.booking_id = b.id
      and rr.status = 'pending'
    limit 1
  ) pr on true
  where b.customer_id = (select auth.uid())
  order by r.starts_at;
$$;

create or replace function public.request_booking(
  p_service_id text,
  p_starts_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_customer_id uuid := auth.uid();
  v_duration integer;
  v_ends_at timestamptz;
  v_reservation_id uuid;
  v_booking_id uuid;
  v_local_start timestamp without time zone;
begin
  if v_customer_id is null then
    raise exception 'Sign in is required.';
  end if;

  select s.duration_minutes into v_duration
  from public.services s
  where s.id = p_service_id and s.is_active;
  if not found then
    raise exception 'The selected service is unavailable.';
  end if;

  v_ends_at := p_starts_at + make_interval(mins => v_duration);
  v_local_start := p_starts_at at time zone 'Europe/Ljubljana';
  if p_starts_at <= clock_timestamp()
     or mod(extract(minute from v_local_start)::integer, 15) <> 0
     or extract(second from v_local_start) <> 0
     or not public.is_booking_window_available(p_starts_at, v_ends_at) then
    raise exception 'The selected time is not available.';
  end if;

  insert into public.reservations (starts_at, ends_at, status, created_by)
  values (p_starts_at, v_ends_at, 'pending', v_customer_id)
  returning id into v_reservation_id;

  insert into public.bookings (customer_id, service_id, reservation_id, status)
  values (v_customer_id, p_service_id, v_reservation_id, 'pending')
  returning id into v_booking_id;

  return v_booking_id;
exception
  when exclusion_violation then
    raise exception 'That time was just reserved. Please choose another slot.';
end;
$$;

create or replace function public.request_reschedule(
  p_booking_id uuid,
  p_starts_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_customer_id uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_current_start timestamptz;
  v_duration integer;
  v_ends_at timestamptz;
  v_reservation_id uuid;
  v_request_id uuid;
  v_local_start timestamp without time zone;
begin
  if v_customer_id is null then
    raise exception 'Sign in is required.';
  end if;

  select b.* into v_booking
  from public.bookings b
  where b.id = p_booking_id
    and b.customer_id = v_customer_id
    and b.status = 'confirmed'
  for update;
  if not found then
    raise exception 'This confirmed booking cannot be rescheduled.';
  end if;

  select r.starts_at into v_current_start
  from public.reservations r
  where r.id = v_booking.reservation_id;
  if v_current_start < clock_timestamp() + interval '2 hours' then
    raise exception 'Rescheduling is available until two hours before the booking.';
  end if;

  if exists (
    select 1 from public.reschedule_requests rr
    where rr.booking_id = p_booking_id and rr.status = 'pending'
  ) then
    raise exception 'A reschedule request is already awaiting review.';
  end if;

  select s.duration_minutes into v_duration
  from public.services s
  where s.id = v_booking.service_id and s.is_active;
  v_ends_at := p_starts_at + make_interval(mins => v_duration);
  v_local_start := p_starts_at at time zone 'Europe/Ljubljana';
  if p_starts_at <= clock_timestamp()
     or mod(extract(minute from v_local_start)::integer, 15) <> 0
     or extract(second from v_local_start) <> 0
     or not public.is_booking_window_available(p_starts_at, v_ends_at) then
    raise exception 'The selected time is not available.';
  end if;

  insert into public.reservations (starts_at, ends_at, status, created_by)
  values (p_starts_at, v_ends_at, 'pending', v_customer_id)
  returning id into v_reservation_id;

  insert into public.reschedule_requests (booking_id, customer_id, reservation_id)
  values (p_booking_id, v_customer_id, v_reservation_id)
  returning id into v_request_id;

  return v_request_id;
exception
  when exclusion_violation then
    raise exception 'That time was just reserved. Please choose another slot.';
end;
$$;

create or replace function public.cancel_my_booking(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking public.bookings%rowtype;
  v_starts_at timestamptz;
begin
  select b.* into v_booking
  from public.bookings b
  where b.id = p_booking_id
    and b.customer_id = (select auth.uid())
    and b.status in ('pending', 'confirmed')
  for update;
  if not found then
    raise exception 'This booking cannot be cancelled.';
  end if;

  select r.starts_at into v_starts_at
  from public.reservations r
  where r.id = v_booking.reservation_id
  for update;
  if v_starts_at < clock_timestamp() + interval '2 hours' then
    raise exception 'Cancellation is available until two hours before the booking.';
  end if;

  update public.reservations
  set status = 'released'
  where id = v_booking.reservation_id;

  update public.reservations r
  set status = 'released'
  from public.reschedule_requests rr
  where rr.booking_id = p_booking_id
    and rr.status = 'pending'
    and r.id = rr.reservation_id;

  update public.reschedule_requests
  set status = 'cancelled'
  where booking_id = p_booking_id and status = 'pending';

  update public.bookings
  set status = 'cancelled', updated_at = now()
  where id = p_booking_id;

  return true;
end;
$$;

create or replace function public.assert_service_role()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Admin server access is required.';
  end if;
end;
$$;

create or replace function public.admin_accept_booking(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.assert_service_role();

  update public.bookings
  set status = 'confirmed', updated_at = now()
  where id = p_booking_id and status = 'pending';
  if not found then
    raise exception 'This booking is no longer awaiting acceptance.';
  end if;

  update public.reservations r
  set status = 'confirmed'
  from public.bookings b
  where b.id = p_booking_id and r.id = b.reservation_id;

  return true;
end;
$$;

create or replace function public.admin_cancel_booking(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.assert_service_role();

  update public.reservations r
  set status = 'released'
  from public.bookings b
  where b.id = p_booking_id
    and (
      r.id = b.reservation_id
      or r.id in (
        select rr.reservation_id
        from public.reschedule_requests rr
        where rr.booking_id = p_booking_id and rr.status = 'pending'
      )
    );

  update public.reschedule_requests
  set status = 'cancelled'
  where booking_id = p_booking_id and status = 'pending';

  update public.bookings
  set status = 'cancelled', updated_at = now()
  where id = p_booking_id and status in ('pending', 'confirmed');
  if not found then
    raise exception 'This booking is already cancelled or does not exist.';
  end if;

  return true;
end;
$$;

create or replace function public.admin_edit_booking(
  p_booking_id uuid,
  p_service_id text,
  p_starts_at timestamp without time zone
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking public.bookings%rowtype;
  v_starts_at timestamptz := p_starts_at at time zone 'Europe/Ljubljana';
  v_ends_at timestamptz;
  v_duration integer;
begin
  perform public.assert_service_role();

  select b.* into v_booking
  from public.bookings b
  where b.id = p_booking_id and b.status in ('pending', 'confirmed')
  for update;
  if not found then
    raise exception 'This booking cannot be edited.';
  end if;

  select s.duration_minutes into v_duration
  from public.services s
  where s.id = p_service_id and s.is_active;
  if not found then
    raise exception 'The selected service is unavailable.';
  end if;

  v_ends_at := v_starts_at + make_interval(mins => v_duration);
  if mod(extract(minute from p_starts_at)::integer, 15) <> 0
     or extract(second from p_starts_at) <> 0
     or not public.is_booking_window_available(v_starts_at, v_ends_at) then
    raise exception 'The selected time is outside salon availability.';
  end if;

  update public.reservations r
  set status = 'released'
  from public.reschedule_requests rr
  where rr.booking_id = p_booking_id
    and rr.status = 'pending'
    and r.id = rr.reservation_id;

  update public.reschedule_requests
  set status = 'cancelled'
  where booking_id = p_booking_id and status = 'pending';

  update public.reservations
  set starts_at = v_starts_at, ends_at = v_ends_at
  where id = v_booking.reservation_id;

  update public.bookings
  set service_id = p_service_id, updated_at = now()
  where id = p_booking_id;

  return true;
exception
  when exclusion_violation then
    raise exception 'The edited time overlaps another booking.';
end;
$$;

create or replace function public.admin_accept_reschedule(p_reschedule_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.reschedule_requests%rowtype;
  v_booking public.bookings%rowtype;
begin
  perform public.assert_service_role();

  select rr.* into v_request
  from public.reschedule_requests rr
  where rr.id = p_reschedule_id and rr.status = 'pending'
  for update;
  if not found then
    raise exception 'This reschedule request is no longer pending.';
  end if;

  select b.* into v_booking
  from public.bookings b
  where b.id = v_request.booking_id and b.status = 'confirmed'
  for update;
  if not found then
    raise exception 'The original booking is no longer active.';
  end if;

  update public.reservations
  set status = 'released'
  where id = v_booking.reservation_id;

  update public.reservations
  set status = 'confirmed'
  where id = v_request.reservation_id and status = 'pending';

  update public.bookings
  set reservation_id = v_request.reservation_id, updated_at = now()
  where id = v_booking.id;

  update public.reschedule_requests
  set status = 'accepted'
  where id = p_reschedule_id;

  return true;
end;
$$;

create or replace function public.admin_reject_reschedule(p_reschedule_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.assert_service_role();

  update public.reservations r
  set status = 'released'
  from public.reschedule_requests rr
  where rr.id = p_reschedule_id
    and rr.status = 'pending'
    and r.id = rr.reservation_id;
  if not found then
    raise exception 'This reschedule request is no longer pending.';
  end if;

  update public.reschedule_requests
  set status = 'rejected'
  where id = p_reschedule_id;
  return true;
end;
$$;

create or replace function public.admin_create_availability(
  p_starts_at timestamp without time zone,
  p_ends_at timestamp without time zone
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_starts_at timestamptz := p_starts_at at time zone 'Europe/Ljubljana';
  v_ends_at timestamptz := p_ends_at at time zone 'Europe/Ljubljana';
  v_id uuid;
begin
  perform public.assert_service_role();

  if v_ends_at <= v_starts_at
     or mod(extract(minute from p_starts_at)::integer, 15) <> 0
     or mod(extract(minute from p_ends_at)::integer, 15) <> 0
     or extract(second from p_starts_at) <> 0
     or extract(second from p_ends_at) <> 0 then
    raise exception 'Availability must use a valid 15-minute time range.';
  end if;

  insert into public.availability_exceptions (starts_at, ends_at)
  values (v_starts_at, v_ends_at)
  returning id into v_id;
  return v_id;
exception
  when exclusion_violation then
    raise exception 'This availability overlaps an existing exception.';
end;
$$;

create or replace function public.admin_delete_availability(p_availability_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.assert_service_role();

  if exists (
    select 1
    from public.availability_exceptions a
    join public.reservations r
      on r.status in ('pending', 'confirmed')
     and tstzrange(r.starts_at, r.ends_at, '[)')
         && tstzrange(a.starts_at, a.ends_at, '[)')
    where a.id = p_availability_id
  ) then
    raise exception 'Availability cannot be removed while it contains active bookings.';
  end if;

  delete from public.availability_exceptions where id = p_availability_id;
  if not found then
    raise exception 'This availability exception no longer exists.';
  end if;
  return true;
end;
$$;

revoke all on function public.is_booking_window_available(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.assert_service_role() from public, anon, authenticated;
revoke all on function public.get_available_slots(text, date) from public;
revoke all on function public.get_my_bookings() from public, anon;
revoke all on function public.request_booking(text, timestamptz) from public, anon;
revoke all on function public.request_reschedule(uuid, timestamptz) from public, anon;
revoke all on function public.cancel_my_booking(uuid) from public, anon;
revoke all on function public.admin_accept_booking(uuid) from public, anon, authenticated;
revoke all on function public.admin_cancel_booking(uuid) from public, anon, authenticated;
revoke all on function public.admin_edit_booking(uuid, text, timestamp without time zone) from public, anon, authenticated;
revoke all on function public.admin_accept_reschedule(uuid) from public, anon, authenticated;
revoke all on function public.admin_reject_reschedule(uuid) from public, anon, authenticated;
revoke all on function public.admin_create_availability(timestamp without time zone, timestamp without time zone) from public, anon, authenticated;
revoke all on function public.admin_delete_availability(uuid) from public, anon, authenticated;

grant execute on function public.get_available_slots(text, date) to anon, authenticated;
grant execute on function public.get_my_bookings() to authenticated;
grant execute on function public.request_booking(text, timestamptz) to authenticated;
grant execute on function public.request_reschedule(uuid, timestamptz) to authenticated;
grant execute on function public.cancel_my_booking(uuid) to authenticated;
grant execute on function public.admin_accept_booking(uuid) to service_role;
grant execute on function public.admin_cancel_booking(uuid) to service_role;
grant execute on function public.admin_edit_booking(uuid, text, timestamp without time zone) to service_role;
grant execute on function public.admin_accept_reschedule(uuid) to service_role;
grant execute on function public.admin_reject_reschedule(uuid) to service_role;
grant execute on function public.admin_create_availability(timestamp without time zone, timestamp without time zone) to service_role;
grant execute on function public.admin_delete_availability(uuid) to service_role;
