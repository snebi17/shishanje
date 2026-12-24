begin;

alter table public.bookings
  add column phone_number text
  check (phone_number is null or phone_number ~ '^\+[1-9][0-9]{6,14}$');

revoke execute on function public.request_booking(text, timestamptz)
  from public, anon, authenticated, service_role;

create function public.request_booking(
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
  perform pg_advisory_xact_lock(1481209935, 1);
  if p_phone_number is null or p_phone_number !~ '^\+[1-9][0-9]{6,14}$' then
    raise exception 'Enter a valid international phone number.';
  end if;
  if exists (
    select 1 from public.bookings
    where customer_id = auth.uid() and status = 'pending'
  ) then
    raise exception using
      errcode = 'P2001',
      message = 'Only one booking request can be pending at a time.';
  end if;
  v_booking_id := public.request_booking_unlocked(p_service_id, p_starts_at);
  update public.bookings set phone_number = p_phone_number where id = v_booking_id;
  return v_booking_id;
end;
$$;

revoke all on function public.request_booking(text, timestamptz, text)
  from public, anon, authenticated, service_role;
grant execute on function public.request_booking(text, timestamptz, text) to authenticated;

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
    select id from public.bookings
    where status = 'cancelled'
    order by created_at desc, id desc
    limit 100
  ),
  selected_bookings as (
    select
      b.id, b.status, b.customer_id, b.service_id, b.created_at, b.phone_number,
      coalesce(nullif(p.display_name, ''), p.email, 'Customer') as customer_name,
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
    'bookings', coalesce(
      (select jsonb_agg(to_jsonb(b) order by b.created_at desc, b.id desc) from selected_bookings b),
      '[]'::jsonb
    ),
    'services', coalesce(
      (select jsonb_agg(to_jsonb(s) order by s.name) from public.services s where s.is_active),
      '[]'::jsonb
    ),
    'availability', coalesce(
      (select jsonb_agg(to_jsonb(a) order by a.starts_at) from public.availability_exceptions a),
      '[]'::jsonb
    )
  ) into v_result;
  return v_result;
end;
$$;

notify pgrst, 'reload schema';
commit;
