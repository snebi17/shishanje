-- Configure the two Vault secrets documented in the README before running this.
begin;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

do $$
declare
  v_url text;
  v_secret text;
begin
  if (select count(*) from vault.decrypted_secrets where name = 'booking_email_worker_url') <> 1
     or (select count(*) from vault.decrypted_secrets where name = 'booking_email_worker_secret') <> 1 then
    raise exception 'Configure exactly one Vault secret for the worker URL and one for the worker secret.';
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'booking_email_worker_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'booking_email_worker_secret';
  if v_url is null or v_url !~ '^https://[a-z0-9-]+\.supabase\.co/functions/v1/booking-emails$'
     or v_secret is null or v_secret !~ '^[A-Za-z0-9_-]{32,128}$' then
    raise exception 'The worker URL or secret has an invalid format.';
  end if;
end;
$$;

select cron.schedule(
  'booking-email-worker',
  '* * * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'booking_email_worker_url'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'booking_email_worker_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 55000
    );
    delete from cron.job_run_details
    where jobid = (select jobid from cron.job where jobname = 'booking-email-worker')
      and end_time < now() - interval '7 days';
  $job$
);

commit;
