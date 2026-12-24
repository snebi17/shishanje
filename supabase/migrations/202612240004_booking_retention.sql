begin;

create extension if not exists pg_cron with schema pg_catalog;

create function public.delete_expired_bookings()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cutoff timestamptz;
  v_booking_ids uuid[];
  v_reservation_ids uuid[];
begin
  perform pg_advisory_xact_lock(1481209935, 1);
  v_cutoff := clock_timestamp();

  select coalesce(array_agg(b.id), '{}'::uuid[])
  into v_booking_ids
  from public.bookings b
  join public.reservations r on r.id = b.reservation_id
  where r.ends_at <= v_cutoff
    and not exists (
      select 1
      from public.reschedule_requests rr
      join public.reservations proposed on proposed.id = rr.reservation_id
      where rr.booking_id = b.id
        and rr.status = 'pending'
        and proposed.ends_at > v_cutoff
    );

  select coalesce(array_agg(id), '{}'::uuid[])
  into v_reservation_ids
  from (
    select b.reservation_id as id
    from public.bookings b
    where b.id = any(v_booking_ids)
    union
    select rr.reservation_id
    from public.reschedule_requests rr
    where rr.booking_id = any(v_booking_ids)
  ) linked_reservations;

  delete from public.reschedule_requests where booking_id = any(v_booking_ids);
  delete from public.bookings where id = any(v_booking_ids);

  delete from public.reservations r
  where (
      r.id = any(v_reservation_ids)
      or (r.status = 'released' and r.ends_at <= v_cutoff)
    )
    and not exists (select 1 from public.bookings b where b.reservation_id = r.id)
    and not exists (select 1 from public.reschedule_requests rr where rr.reservation_id = r.id);
end;
$$;

revoke all on function public.delete_expired_bookings() from public, anon, authenticated, service_role;

select cron.schedule(
  'delete-expired-bookings',
  '* * * * *',
  $job$
    select public.delete_expired_bookings();
    delete from cron.job_run_details
    where jobid = (select jobid from cron.job where jobname = 'delete-expired-bookings')
      and end_time < now() - interval '7 days';
  $job$
);

commit;
