-- Run the whole script in a non-production project's SQL Editor.
-- All changes, including cleanup of existing records, are rolled back.
begin;

select pg_advisory_xact_lock(1481209935, 1);

do $$
declare
  v_user_id uuid := gen_random_uuid();
  v_reservation_id uuid;
  v_booking_id uuid;
  v_bookings uuid[] := '{}'::uuid[];
  v_original_reservations uuid[] := '{}'::uuid[];
  v_protected_request uuid;
  v_protected_reservation uuid;
  v_expired_request uuid;
  v_expired_reservation uuid;
  v_rejected_reservation uuid;
  v_future_booking uuid;
  v_future_reservation uuid;
  v_ongoing_booking uuid;
  v_orphan uuid;
  v_future_orphan uuid;
  v_future_start timestamptz;
  fixture record;
begin
  if has_function_privilege('anon', 'public.delete_expired_bookings()', 'execute')
     or has_function_privilege('authenticated', 'public.delete_expired_bookings()', 'execute')
     or has_function_privilege('service_role', 'public.delete_expired_bookings()', 'execute') then
    raise exception 'Cleanup must not be callable by application roles.';
  end if;

  select candidate into v_future_start
  from generate_series(
    date_trunc('hour', now() + interval '400 days'),
    date_trunc('hour', now() + interval '500 days'),
    interval '6 hours'
  ) candidate
  where not exists (
    select 1 from public.reservations r
    where r.status in ('pending', 'confirmed')
      and tstzrange(r.starts_at, r.ends_at, '[)')
          && tstzrange(candidate, candidate + interval '4 hours', '[)')
  )
  order by candidate
  limit 1;
  if v_future_start is null then
    raise exception 'Could not find a free future fixture window.';
  end if;

  insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (
    v_user_id, 'authenticated', 'authenticated',
    'retention-test-' || v_user_id::text || '@example.com',
    '{}'::jsonb, '{"full_name":"Retention test"}'::jsonb, now(), now()
  );

  for fixture in
    select * from (values
      (1, 7, 'cancelled', 'released'),
      (2, 6, 'pending', 'pending'),
      (3, 5, 'confirmed', 'confirmed'),
      (4, 4, 'confirmed', 'confirmed'),
      (5, 3, 'confirmed', 'confirmed'),
      (6, 2, 'confirmed', 'confirmed')
    ) as f(number, days_ago, booking_status, reservation_status)
    order by number
  loop
    insert into public.reservations (starts_at, ends_at, status, created_by)
    values (
      now() - make_interval(days => fixture.days_ago) - interval '30 minutes',
      now() - make_interval(days => fixture.days_ago),
      fixture.reservation_status, v_user_id
    )
    returning id into v_reservation_id;
    insert into public.bookings (customer_id, walk_in_name, service_id, reservation_id, status)
    values (
      case when fixture.number = 3 then null else v_user_id end,
      case when fixture.number = 3 then 'Expired walk-in' else null end,
      'fast-fade', v_reservation_id, fixture.booking_status
    )
    returning id into v_booking_id;
    v_bookings := array_append(v_bookings, v_booking_id);
    v_original_reservations := array_append(v_original_reservations, v_reservation_id);
  end loop;

  insert into public.reservations (starts_at, ends_at, status, created_by)
  values (v_future_start + interval '1 hour', v_future_start + interval '90 minutes', 'pending', v_user_id)
  returning id into v_protected_reservation;
  insert into public.reschedule_requests (booking_id, customer_id, reservation_id, status)
  values (v_bookings[4], v_user_id, v_protected_reservation, 'pending')
  returning id into v_protected_request;

  insert into public.reservations (starts_at, ends_at, status, created_by)
  values (now() - interval '25 hours', now() - interval '24 hours', 'pending', v_user_id)
  returning id into v_expired_reservation;
  insert into public.reschedule_requests (booking_id, customer_id, reservation_id, status)
  values (v_bookings[5], v_user_id, v_expired_reservation, 'pending')
  returning id into v_expired_request;

  insert into public.reservations (starts_at, ends_at, status, created_by)
  values (v_future_start + interval '2 hours', v_future_start + interval '150 minutes', 'released', v_user_id)
  returning id into v_rejected_reservation;
  insert into public.reschedule_requests (booking_id, customer_id, reservation_id, status)
  values (v_bookings[6], v_user_id, v_rejected_reservation, 'rejected');

  insert into public.reservations (starts_at, ends_at, status, created_by)
  values (v_future_start, v_future_start + interval '30 minutes', 'confirmed', v_user_id)
  returning id into v_future_reservation;
  insert into public.bookings (customer_id, walk_in_name, service_id, reservation_id, status)
  values (null, 'Future walk-in', 'fast-fade', v_future_reservation, 'confirmed')
  returning id into v_future_booking;

  insert into public.reservations (starts_at, ends_at, status, created_by)
  values (now() - interval '5 minutes', now() + interval '25 minutes', 'released', v_user_id)
  returning id into v_reservation_id;
  insert into public.bookings (customer_id, service_id, reservation_id, status)
  values (v_user_id, 'fast-fade', v_reservation_id, 'cancelled')
  returning id into v_ongoing_booking;

  insert into public.reservations (starts_at, ends_at, status, created_by)
  values (now() - interval '2 days', now() - interval '1 day', 'released', v_user_id)
  returning id into v_orphan;
  insert into public.reservations (starts_at, ends_at, status, created_by)
  values (v_future_start + interval '3 hours', v_future_start + interval '210 minutes', 'released', v_user_id)
  returning id into v_future_orphan;

  perform public.delete_expired_bookings();

  if exists (
    select 1 from public.bookings
    where id = any(array[v_bookings[1], v_bookings[2], v_bookings[3], v_bookings[5], v_bookings[6]])
  ) or exists (
    select 1 from public.reservations
    where id = any(array[
      v_original_reservations[1], v_original_reservations[2], v_original_reservations[3],
      v_original_reservations[5], v_original_reservations[6],
      v_expired_reservation, v_rejected_reservation, v_orphan
    ])
  ) or exists (select 1 from public.reschedule_requests where id = v_expired_request) then
    raise exception 'Expired bookings or their associated records were not deleted.';
  end if;

  if not exists (select 1 from public.bookings where id = v_bookings[4])
     or not exists (select 1 from public.reschedule_requests where id = v_protected_request and status = 'pending')
     or not exists (select 1 from public.reservations where id = v_protected_reservation and status = 'pending')
     or not exists (select 1 from public.bookings where id = v_future_booking)
     or not exists (select 1 from public.reservations where id = v_future_reservation)
     or not exists (select 1 from public.bookings where id = v_ongoing_booking)
     or not exists (select 1 from public.reservations where id = v_future_orphan) then
    raise exception 'A future, ongoing, or protected fixture was deleted.';
  end if;

  update public.reschedule_requests set status = 'rejected' where id = v_protected_request;
  update public.reservations set status = 'released' where id = v_protected_reservation;
  perform public.delete_expired_bookings();
  perform public.delete_expired_bookings();

  if exists (select 1 from public.bookings where id = v_bookings[4])
     or exists (select 1 from public.reschedule_requests where id = v_protected_request)
     or exists (select 1 from public.reservations where id = v_protected_reservation)
     or not exists (select 1 from public.bookings where id = v_future_booking) then
    raise exception 'Cleanup after resolving a reschedule failed.';
  end if;
end;
$$;

rollback;

select 'Booking retention checks passed; all changes were rolled back.' as result;
