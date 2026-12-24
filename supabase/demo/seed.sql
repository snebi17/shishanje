-- Run manually in the Supabase SQL Editor on an approved non-production project.
-- These bookings reserve real slots. Remove them with cleanup.sql.
do $$
declare
  fixture record;
  demo_user_id uuid;
  reservation_id uuid;
  slot record;
  demo_date date := (now() at time zone 'Europe/Ljubljana')::date;
  days_searched integer := 0;
  bookings_on_date integer := 0;
begin
  perform pg_advisory_xact_lock(1481209935, 1);

  if exists (
    select 1 from auth.users
    where email in (
      'booking-sql-demo-1@example.com', 'booking-sql-demo-2@example.com',
      'booking-sql-demo-3@example.com', 'booking-sql-demo-4@example.com',
      'booking-sql-demo-5@example.com', 'booking-sql-demo-6@example.com'
    )
  ) then
    raise exception 'Demo email already exists. Run the demo cleanup first or inspect the existing account.';
  end if;

  for fixture in
    select * from (values
      (1, 'TEST: Alex',   'fast-fade',    'confirmed'),
      (2, 'TEST: Sam',    'sisanje',      'pending'),
      (3, 'TEST: Jamie',  'sisanje-brada','confirmed'),
      (4, 'TEST: Robin',  'fast-fade',    'pending'),
      (5, 'TEST: Taylor', 'sisanje',      'confirmed'),
      (6, 'TEST: Morgan', 'sisanje-brada','pending')
    ) as f(number, display_name, service_id, booking_status)
    order by number
  loop
    loop
      if days_searched >= 60 then
        raise exception 'Could not find enough available demo slots within 60 days.';
      end if;

      select * into slot
      from public.get_available_slots(fixture.service_id, demo_date)
      order by starts_at
      limit 1;
      exit when found;

      demo_date := demo_date + 1;
      days_searched := days_searched + 1;
      bookings_on_date := 0;
    end loop;

    demo_user_id := gen_random_uuid();
    insert into auth.users (
      id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) values (
      demo_user_id, 'authenticated', 'authenticated',
      'booking-sql-demo-' || fixture.number || '@example.com',
      '{}'::jsonb,
      jsonb_build_object('full_name', fixture.display_name, 'booking_sql_demo', 'salon-calendar-v1'),
      now(), now()
    );

    insert into public.reservations (starts_at, ends_at, status, created_by)
    values (slot.starts_at, slot.ends_at, fixture.booking_status, demo_user_id)
    returning id into reservation_id;

    insert into public.bookings (customer_id, service_id, reservation_id, status)
    values (demo_user_id, fixture.service_id, reservation_id, fixture.booking_status);

    bookings_on_date := bookings_on_date + 1;
    if bookings_on_date = 2 then
      demo_date := demo_date + 1;
      days_searched := days_searched + 1;
      bookings_on_date := 0;
    end if;
  end loop;
end;
$$;

select p.display_name, b.status, b.service_id, r.starts_at, r.ends_at
from public.bookings b
join public.profiles p on p.id = b.customer_id
join auth.users u on u.id = b.customer_id
join public.reservations r on r.id = b.reservation_id
where u.raw_user_meta_data ->> 'booking_sql_demo' = 'salon-calendar-v1'
  and u.email in (
    'booking-sql-demo-1@example.com', 'booking-sql-demo-2@example.com',
    'booking-sql-demo-3@example.com', 'booking-sql-demo-4@example.com',
    'booking-sql-demo-5@example.com', 'booking-sql-demo-6@example.com'
  )
order by r.starts_at;
