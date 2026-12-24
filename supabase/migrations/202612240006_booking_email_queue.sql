begin;

create schema if not exists salon_private;
revoke all on schema salon_private from public, anon, authenticated;

create table salon_private.booking_email_queue (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  event_type text not null check (event_type in (
    'booking_requested', 'reschedule_requested', 'customer_cancelled',
    'booking_accepted', 'admin_cancelled', 'booking_changed',
    'reschedule_accepted', 'reschedule_rejected'
  )),
  audience text not null check (audience in ('admin', 'customer')),
  service_name text not null,
  starts_at timestamptz not null,
  customer_name text not null,
  customer_email text not null,
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'failed')),
  attempts integer not null default 0,
  delivered_recipients text[] not null default '{}',
  next_attempt_at timestamptz not null default now(),
  claim_token uuid,
  lease_until timestamptz,
  last_error text,
  created_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz
);
revoke all on salon_private.booking_email_queue from public, anon, authenticated, service_role;

create index booking_email_queue_ready_idx
  on salon_private.booking_email_queue (next_attempt_at, created_at)
  where status in ('pending', 'processing');

create function salon_private.queue_booking_email()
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
    v_event := 'booking_requested';
    v_audience := 'admin';
  elsif tg_op = 'UPDATE' then
    if new.status = 'cancelled' and old.status <> 'cancelled' then
      if auth.uid() = new.customer_id then
        v_event := 'customer_cancelled';
        v_audience := 'admin';
      elsif v_role = 'service_role' then
        v_event := 'admin_cancelled';
        v_audience := 'customer';
      end if;
    elsif old.status = 'pending' and new.status = 'confirmed' and v_role = 'service_role' then
      v_event := 'booking_accepted';
      v_audience := 'customer';
    elsif new.status = old.status
      and new.reservation_id = old.reservation_id
      and v_role = 'service_role' then
      v_event := 'booking_changed';
      v_audience := 'customer';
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

create trigger booking_email_event
after insert or update on public.bookings
for each row execute function salon_private.queue_booking_email();

create function salon_private.queue_reschedule_email()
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
    v_event := 'reschedule_requested';
    v_audience := 'admin';
  elsif tg_op = 'UPDATE' and old.status = 'pending' and v_role = 'service_role' then
    if new.status = 'accepted' then
      v_event := 'reschedule_accepted';
      v_audience := 'customer';
    elsif new.status = 'rejected' then
      v_event := 'reschedule_rejected';
      v_audience := 'customer';
    end if;
  end if;

  if v_event is not null then
    insert into salon_private.booking_email_queue (
      booking_id, event_type, audience, service_name, starts_at, customer_name, customer_email
    )
    select b.id, v_event, v_audience, s.name, r.starts_at,
           coalesce(nullif(p.display_name, ''), 'Customer'), coalesce(p.email, '')
    from public.bookings b
    join public.services s on s.id = b.service_id
    join public.reservations r on r.id = new.reservation_id
    left join public.profiles p on p.id = b.customer_id
    where b.id = new.booking_id;
  end if;
  return new;
end;
$$;

create trigger reschedule_email_event
after insert or update on public.reschedule_requests
for each row execute function salon_private.queue_reschedule_email();

create function public.claim_booking_emails(p_limit integer default 10)
returns table (
  id uuid, claim_token uuid, event_type text, audience text, service_name text,
  starts_at timestamptz, customer_name text, customer_email text, delivered_recipients text[]
)
language plpgsql
security definer
set search_path = public, salon_private, pg_temp
as $$
begin
  perform public.assert_service_role();
  if p_limit is null or p_limit < 1 or p_limit > 20 then
    raise exception 'Choose a batch size between 1 and 20.';
  end if;

  update salon_private.booking_email_queue q
  set status = 'failed', finished_at = now(), last_error = 'Delivery retry window expired.',
      claim_token = null, lease_until = null
  where q.status in ('pending', 'processing')
    and q.created_at <= now() - interval '23 hours'
    and (q.status = 'pending' or q.lease_until < now());

  delete from salon_private.booking_email_queue q
  where q.status in ('sent', 'failed') and q.finished_at < now() - interval '7 days';

  return query
  with candidates as (
    select q.id
    from salon_private.booking_email_queue q
    where q.created_at > now() - interval '23 hours'
      and q.next_attempt_at <= now()
      and (q.status = 'pending' or (q.status = 'processing' and q.lease_until < now()))
      and not exists (
        select 1 from salon_private.booking_email_queue earlier
        where earlier.booking_id = q.booking_id
          and earlier.audience = q.audience
          and earlier.status in ('pending', 'processing')
          and (earlier.created_at, earlier.id) < (q.created_at, q.id)
      )
    order by q.next_attempt_at, q.created_at, q.id
    for update skip locked
    limit p_limit
  ),
  claimed as (
    update salon_private.booking_email_queue q
    set status = 'processing', attempts = q.attempts + 1,
        claim_token = gen_random_uuid(), lease_until = now() + interval '5 minutes'
    from candidates c
    where q.id = c.id
    returning q.*
  )
  select c.id, c.claim_token, c.event_type, c.audience, c.service_name, c.starts_at,
         c.customer_name, c.customer_email, c.delivered_recipients
  from claimed c;
end;
$$;

create function public.finish_booking_email(
  p_id uuid, p_claim_token uuid, p_sent boolean, p_error text,
  p_recipient text, p_complete boolean
)
returns boolean
language plpgsql
security definer
set search_path = public, salon_private, pg_temp
as $$
begin
  perform public.assert_service_role();
  if p_sent is null or p_complete is null
     or (not p_sent and (p_error is null or length(p_error) > 160))
     or (p_sent and not p_complete and (p_recipient is null or p_recipient = '')) then
    raise exception 'A valid delivery result is required.';
  end if;

  update salon_private.booking_email_queue q
  set status = case when p_sent and p_complete then 'sent' else 'pending' end,
      finished_at = case when p_sent and p_complete then now() else null end,
      last_error = case when p_sent then null else p_error end,
      delivered_recipients = case
        when p_sent and p_recipient is not null and not (p_recipient = any(q.delivered_recipients))
        then array_append(q.delivered_recipients, p_recipient)
        else q.delivered_recipients
      end,
      attempts = case when p_sent then 0 else q.attempts end,
      next_attempt_at = case when p_sent then now()
        else now() + make_interval(secs => least(3600, 60 * power(2, least(q.attempts - 1, 6))::integer)) end,
      claim_token = null,
      lease_until = null
  where q.id = p_id and q.status = 'processing' and q.claim_token = p_claim_token;
  return found;
end;
$$;

revoke all on function salon_private.queue_booking_email() from public, anon, authenticated, service_role;
revoke all on function salon_private.queue_reschedule_email() from public, anon, authenticated, service_role;
revoke all on function public.claim_booking_emails(integer) from public, anon, authenticated, service_role;
revoke all on function public.finish_booking_email(uuid, uuid, boolean, text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.claim_booking_emails(integer) to service_role;
grant execute on function public.finish_booking_email(uuid, uuid, boolean, text, text, boolean) to service_role;

notify pgrst, 'reload schema';
commit;
