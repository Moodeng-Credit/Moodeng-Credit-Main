-- Team alert when a Stableyard peso payout fails, is refunded, or sits unpaid for 30 min
-- (_shared/payoutWatch.ts). The app's poll posts it right away; this 5-minute sweep catches borrowers
-- who closed the app. Runs inside the cron dispatcher (no extra pg_cron backend).

alter table public.stableyard_qr_quotes
   add column if not exists payout_state text,     -- last outcome read: succeeded|failed|refunded|expired|pending
   add column if not exists payout_alerted text;   -- last alert posted: failed|refunded|stuck

create or replace function private.stableyard_payout_watch()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
   -- Nothing open in the last 3 days → no call at all.
   if not exists (
      select 1 from public.stableyard_qr_quotes
       where payment_id is not null
         and created_at > now() - interval '3 days'
         and (payout_state is null or payout_state not in ('succeeded', 'refunded', 'expired'))
         and (sent_tx_hash is not null or created_at > now() - interval '2 hours')
   ) then
      return;
   end if;
   perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/stableyard-partner-check',
      headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'x-notification-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY')),
      body := jsonb_build_object('watchPayouts', true),
      timeout_milliseconds := 60000
   );
end;
$$;
revoke all on function private.stableyard_payout_watch() from public;

select cron.schedule('stableyard-payout-watch', '3-59/5 * * * *', $$select private.stableyard_payout_watch()$$);

insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
values ('stableyard-payout-watch', 5, 3, null, '3-59/5 * * * *', 30)
on conflict (jobname) do nothing;
select private.cron_fold('stableyard-payout-watch');
