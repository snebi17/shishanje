begin;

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
      else null end as pending_reschedule,
      case when b.status = 'pending' then b.created_at
           when rr.id is not null then rr.created_at
           else b.created_at end as queue_order_at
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
    'bookings', coalesce((select jsonb_agg(
      to_jsonb(b) - 'queue_order_at'
      order by case when b.status = 'pending' or b.pending_reschedule is not null then 0 else 1 end,
        case when b.status = 'pending' or b.pending_reschedule is not null then b.queue_order_at end,
        case when b.status <> 'pending' and b.pending_reschedule is null then b.created_at end desc,
        b.id desc
    ) from selected_bookings b), '[]'::jsonb),
    'services', coalesce((select jsonb_agg(to_jsonb(s) order by s.name) from public.services s where s.is_active), '[]'::jsonb),
    'availability', coalesce((select jsonb_agg(to_jsonb(a) order by a.starts_at) from public.availability_exceptions a), '[]'::jsonb),
    'requests_ordered', true
  ) into v_result;
  return v_result;
end;
$$;

notify pgrst, 'reload schema';
commit;
