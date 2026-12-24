-- Run manually in the same non-production project after testing.
do $$
declare
  demo_ids uuid[];
begin
  perform pg_advisory_xact_lock(1481209935, 1);

  if exists (
    select 1 from auth.users
    where email in (
      'booking-sql-demo-1@example.com', 'booking-sql-demo-2@example.com',
      'booking-sql-demo-3@example.com', 'booking-sql-demo-4@example.com',
      'booking-sql-demo-5@example.com', 'booking-sql-demo-6@example.com'
    )
    and raw_user_meta_data ->> 'booking_sql_demo' is distinct from 'salon-calendar-v1'
  ) then
    raise exception 'A demo email belongs to an unmarked account. Cleanup was cancelled.';
  end if;

  select array_agg(id) into demo_ids
  from auth.users
  where email in (
    'booking-sql-demo-1@example.com', 'booking-sql-demo-2@example.com',
    'booking-sql-demo-3@example.com', 'booking-sql-demo-4@example.com',
    'booking-sql-demo-5@example.com', 'booking-sql-demo-6@example.com'
  )
    and raw_user_meta_data ->> 'booking_sql_demo' = 'salon-calendar-v1';

  if demo_ids is null then
    raise exception 'No marked SQL demo accounts found; nothing was deleted.';
  end if;

  delete from public.reschedule_requests where customer_id = any(demo_ids);
  delete from public.bookings where customer_id = any(demo_ids);
  delete from public.reservations where created_by = any(demo_ids);
  delete from auth.users where id = any(demo_ids);

  raise notice 'Removed % SQL demo account(s) and their booking data.', cardinality(demo_ids);
end;
$$;
