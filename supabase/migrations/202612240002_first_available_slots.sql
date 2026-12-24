begin;

create function public.get_first_available_slots(
  p_service_id text,
  p_from_date date,
  p_days integer
)
returns table (available_date date, starts_at timestamptz, ends_at timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_date date;
begin
  if p_from_date is null or p_days is null or p_days < 1 or p_days > 14 then
    raise exception 'Searches must cover between 1 and 14 days.';
  end if;

  if not exists (
    select 1 from public.services
    where id = p_service_id and is_active
  ) then
    raise exception using
      errcode = 'P2002',
      message = 'The selected service is unavailable.';
  end if;

  for v_date in
    select p_from_date + days.day_offset
    from generate_series(0, p_days - 1) as days(day_offset)
  loop
    return query
      select v_date, slot.starts_at, slot.ends_at
      from public.get_available_slots(p_service_id, v_date) as slot
      order by slot.starts_at;
    if found then
      return;
    end if;
  end loop;
end;
$$;

revoke all on function public.get_first_available_slots(text, date, integer)
  from public, anon, authenticated;
grant execute on function public.get_first_available_slots(text, date, integer)
  to anon, authenticated;

notify pgrst, 'reload schema';

commit;
