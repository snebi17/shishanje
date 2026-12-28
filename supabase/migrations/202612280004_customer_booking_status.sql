begin;

alter table public.bookings
  add column declined_at timestamptz,
  add column decline_superseded_at timestamptz;

create or replace function public.admin_cancel_booking_unlocked(p_booking_id uuid)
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
  set status = 'cancelled',
      declined_at = case when status = 'pending' then clock_timestamp() else null end,
      updated_at = now()
  where id = p_booking_id and status in ('pending', 'confirmed');
  if not found then
    raise exception 'This booking is already cancelled or does not exist.';
  end if;

  return true;
end;
$$;

create or replace function public.request_booking(p_service_id text, p_starts_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking_id uuid;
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
  v_booking_id := public.request_booking_unlocked(p_service_id, p_starts_at);
  update public.bookings
  set decline_superseded_at = clock_timestamp()
  where customer_id = auth.uid()
    and declined_at is not null
    and decline_superseded_at is null;
  return v_booking_id;
end;
$$;

create or replace function public.request_booking(
  p_service_id text,
  p_starts_at timestamptz,
  p_phone_number text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_booking_id uuid;
begin
  if p_phone_number is null or p_phone_number !~ '^\+[1-9][0-9]{6,14}$' then
    raise exception 'Enter a valid international phone number.';
  end if;
  v_booking_id := public.request_booking(p_service_id, p_starts_at);
  update public.bookings set phone_number = p_phone_number where id = v_booking_id;
  return v_booking_id;
end;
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
         case when b.declined_at is not null then 'declined' else b.status end,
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
    where rr.booking_id = b.id and rr.status = 'pending'
    limit 1
  ) pr on true
  where b.customer_id = (select auth.uid())
    and b.decline_superseded_at is null
  order by case when b.status = 'pending' then 0
                when b.declined_at is not null then 1
                when b.status = 'confirmed' then 2
                else 3 end,
           r.starts_at, b.id;
$$;

notify pgrst, 'reload schema';
commit;
