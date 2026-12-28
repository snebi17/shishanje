begin;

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
     and v_local_end::time <= time '21:00' then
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
           (p_date + time '21:00')::timestamp as window_end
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

notify pgrst, 'reload schema';

commit;
