-- Stableyard was removed on 2026-12-11 (owner: "just remove stableyard ... that thing never works").
-- Stop the 5-minute payout watcher: take it off the cron dispatcher, drop its (already inactive) cron
-- job and its function. The stableyard_* tables stay: they hold the history of past cash-outs and the
-- ID-sharing consent records.
delete from private.cron_tasks where jobname = 'stableyard-payout-watch';

do $$
begin
   if exists (select 1 from cron.job where jobname = 'stableyard-payout-watch') then
      perform cron.unschedule('stableyard-payout-watch');
   end if;
end;
$$;

drop function if exists private.stableyard_payout_watch();
