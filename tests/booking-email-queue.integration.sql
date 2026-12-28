-- Run the whole script in a non-production project's SQL Editor.
-- The transaction rolls back every fixture, queued event, and delivery state change.
begin;
select pg_advisory_xact_lock(1481209935, 1);

do $$
declare
  v_user_id uuid := gen_random_uuid();
  v_booking_id uuid;
  v_second_booking_id uuid;
  v_request_id uuid;
  v_manual_id uuid;
  v_walk_in_id uuid;
  v_date date := (now() at time zone 'Europe/Ljubljana')::date + 400;
  v_slots timestamptz[] := '{}'::timestamptz[];
  v_slot timestamptz;
  v_first record;
  v_second record;
  v_count integer;
begin
  if has_function_privilege('anon', 'public.claim_booking_emails(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.claim_booking_emails(integer)', 'execute')
     or has_function_privilege('anon', 'public.finish_booking_email(uuid,uuid,boolean,text,text,boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.finish_booking_email(uuid,uuid,boolean,text,text,boolean)', 'execute') then
    raise exception 'Customers must not be able to claim or finish emails.';
  end if;

  for day_offset in 0..59 loop
    v_slots := '{}'::timestamptz[];
    for v_slot in
      select starts_at from public.get_available_slots('fast-fade', v_date + day_offset)
      order by starts_at
    loop
      if cardinality(v_slots) = 0 or v_slot >= v_slots[cardinality(v_slots)] + interval '90 minutes' then
        v_slots := array_append(v_slots, v_slot);
      end if;
      exit when cardinality(v_slots) = 4;
    end loop;
    exit when cardinality(v_slots) = 4;
  end loop;
  if cardinality(v_slots) < 4 then
    raise exception 'Could not find four separate test slots.';
  end if;

  insert into auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (
    v_user_id, 'authenticated', 'authenticated',
    'email-test-' || v_user_id::text || '@example.com',
    '{}'::jsonb, '{"full_name":"Email test"}'::jsonb, now(), now()
  );
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_id, 'role', 'authenticated')::text, true);
  v_booking_id := public.request_booking('fast-fade', v_slots[1]);

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.admin_accept_booking(v_booking_id);

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_id, 'role', 'authenticated')::text, true);
  v_request_id := public.request_reschedule(v_booking_id, v_slots[2]);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.admin_reject_reschedule(v_request_id);

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_id, 'role', 'authenticated')::text, true);
  v_request_id := public.request_reschedule(v_booking_id, v_slots[3]);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.admin_accept_reschedule(v_request_id);
  perform public.admin_edit_booking(v_booking_id, 'fast-fade', v_slots[4] at time zone 'Europe/Ljubljana');

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_id, 'role', 'authenticated')::text, true);
  perform public.cancel_my_booking(v_booking_id);
  v_second_booking_id := public.request_booking('fast-fade', v_slots[1]);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.admin_cancel_booking(v_second_booking_id);

  select count(*) into v_count
  from salon_private.booking_email_queue
  where booking_id in (v_booking_id, v_second_booking_id);
  if v_count <> 10
     or (select count(*) from salon_private.booking_email_queue where booking_id = v_booking_id and event_type = 'booking_accepted' and audience = 'customer') <> 1
     or (select count(*) from salon_private.booking_email_queue where booking_id = v_booking_id and event_type = 'reschedule_requested' and audience = 'admin') <> 2
     or (select count(*) from salon_private.booking_email_queue where booking_id = v_booking_id and event_type = 'reschedule_accepted' and audience = 'customer') <> 1
     or (select count(*) from salon_private.booking_email_queue where booking_id = v_booking_id and event_type = 'reschedule_rejected' and audience = 'customer') <> 1
     or (select count(*) from salon_private.booking_email_queue where booking_id = v_booking_id and event_type = 'booking_changed' and audience = 'customer') <> 1
     or (select count(*) from salon_private.booking_email_queue where booking_id = v_booking_id and event_type = 'customer_cancelled' and audience = 'admin') <> 1
     or (select count(*) from salon_private.booking_email_queue where booking_id = v_second_booking_id and event_type = 'admin_cancelled' and audience = 'customer') <> 1 then
    raise exception 'Expected booking events were not queued exactly once.';
  end if;

  update salon_private.booking_email_queue
  set next_attempt_at = now() + interval '1 day'
  where booking_id not in (v_booking_id, v_second_booking_id)
    and status in ('pending', 'processing');
  select * into v_first from public.claim_booking_emails(1);
  select * into v_second from public.claim_booking_emails(1);
  if v_first.id is null or v_second.id is null or v_first.id = v_second.id then
    raise exception 'Email claims did not lease separate events.';
  end if;
  if public.finish_booking_email(v_first.id, gen_random_uuid(), true, null, 'admin@example.com', true) then
    raise exception 'An incorrect claim token was accepted.';
  end if;
  if not public.finish_booking_email(v_first.id, v_first.claim_token, false, 'Temporary test failure.', null, false)
     or not public.finish_booking_email(v_second.id, v_second.claim_token, true, null, 'admin@example.com', true) then
    raise exception 'Claimed emails could not be completed.';
  end if;
  if not exists (
    select 1 from salon_private.booking_email_queue
    where id = v_first.id and status = 'pending' and next_attempt_at > now()
  ) or not exists (
    select 1 from salon_private.booking_email_queue
    where id = v_second.id and status = 'sent' and 'admin@example.com' = any(delivered_recipients)
  ) then
    raise exception 'Email retry or completion state is incorrect.';
  end if;

  v_manual_id := public.admin_create_booking(
    v_user_id, v_user_id, null, null, 'fast-fade',
    v_slots[1] at time zone 'Europe/Ljubljana'
  );
  v_walk_in_id := public.admin_create_booking(
    v_user_id, null, 'Walk-in test', null, 'fast-fade',
    v_slots[2] at time zone 'Europe/Ljubljana'
  );
  perform public.admin_edit_booking(v_walk_in_id, 'fast-fade', v_slots[3] at time zone 'Europe/Ljubljana');
  perform public.admin_cancel_booking(v_walk_in_id);
  if (select count(*) from salon_private.booking_email_queue
      where booking_id = v_manual_id and event_type = 'booking_accepted' and audience = 'customer') <> 1
     or exists (select 1 from salon_private.booking_email_queue where booking_id = v_walk_in_id) then
    raise exception 'Manual booking email events are incorrect.';
  end if;
end;
$$;

rollback;
select 'Booking email queue checks passed; all changes were rolled back.' as result;
