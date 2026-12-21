-- One scheduled-job dispatcher instead of ~30 separate frequent pg_cron jobs.
--
-- Why: the Free/Nano database runs out of memory every day (outages 2026-11-30 and 2026-12-01).
-- cron.use_background_workers is off, so every pg_cron run opens a brand-new database connection and
-- writes + updates a cron.job_run_details row. ~165 runs an hour = ~165 new backends an hour on a box
-- that is already swapping ("job startup timeout" is the first thing that breaks), and that
-- bookkeeping was ~19% of all database time. One dispatcher run a minute does the same work with one
-- connection.
--
-- How it stays safe:
--   * cron.job stays the source of truth. A folded job keeps its cron.job row, only switched to
--     active = false. The dispatcher runs that row's CURRENT command, so `cron.schedule('name', ...)`
--     in a later migration still changes what runs.
--   * `cron.unschedule('name')` removes the row → the dispatcher stops running it (nothing to run).
--   * If a later migration changes a folded job's SCHEDULE, the dispatcher can't know the new
--     cadence, so it hands the job back to pg_cron (active = true) and records why.
--   * Due-ness is decided by time slot, not "is it minute X right now": each task remembers the last
--     slot it ran, so a late or skipped dispatcher run still runs the latest missed slot once,
--     never twice.
--   * Each task runs in its own transaction (commit after each); one failing task doesn't stop the
--     others. Errors are kept in private.cron_tasks.
--   * auto-repay (moves money, new, had multi-minute runs) is NOT folded and stays its own pg_cron job.
--
-- Rollout: this migration folds only a few watchdog jobs. Fold more with
--   select private.cron_fold('<jobname>');
-- and undo one with
--   select private.cron_unfold('<jobname>');
-- Undo everything: select private.cron_unfold(jobname) from private.cron_tasks where folded_at is not null;
--                  select cron.unschedule('cron-dispatch');

create table if not exists private.cron_tasks (
   jobname text primary key,
   every_min integer not null check (every_min between 1 and 1440 and 1440 % every_min = 0),
   offset_min integer not null default 0 check (offset_min >= 0 and offset_min < every_min),
   utc_hours integer[],               -- only run slots in these UTC hours (null = all)
   expected_schedule text not null,   -- the pg_cron schedule this cadence was mapped from
   priority integer not null default 100,
   folded_at timestamptz,             -- null = still run by pg_cron itself
   last_slot timestamptz,
   last_started_at timestamptz,
   last_ok_at timestamptz,
   last_ms integer,
   last_error text,
   last_error_at timestamptz,
   runs bigint not null default 0,
   errors bigint not null default 0
);
revoke all on private.cron_tasks from public;
do $$ begin
   if exists (select 1 from pg_roles where rolname = 'anon') then
      execute 'revoke all on private.cron_tasks from anon, authenticated';
   end if;
end $$;

-- Latest slot at or before now for a cadence (every_min divides a day, so slots line up with UTC days).
create or replace function private.cron_task_slot(p_every integer, p_offset integer, p_at timestamptz default now())
returns timestamptz
language sql
immutable
as $$
   select to_timestamp(
      (m - ((((m - p_offset) % p_every) + p_every) % p_every)) * 60
   )
   from (select floor(extract(epoch from p_at) / 60)::bigint as m) x
$$;

create or replace procedure private.cron_dispatch()
language plpgsql
as $$
declare
   t record;
   j record;
   v_slot timestamptz;
   v_t0 timestamptz;
begin
   for t in
      select * from private.cron_tasks where folded_at is not null order by priority, jobname
   loop
      select jobid, schedule, command, active into j from cron.job where jobname = t.jobname;
      if not found then
         continue;  -- unscheduled by name: nothing to run
      end if;
      if j.active then
         continue;  -- pg_cron runs it again (handed back or re-activated)
      end if;
      if j.schedule is distinct from t.expected_schedule then
         perform cron.alter_job(j.jobid, active := true);
         update private.cron_tasks
            set folded_at = null,
                last_error = 'schedule changed to ' || j.schedule || ': handed back to pg_cron',
                last_error_at = now()
          where jobname = t.jobname;
         commit;
         continue;
      end if;

      v_slot := private.cron_task_slot(t.every_min, t.offset_min);
      if t.last_slot is not null and v_slot <= t.last_slot then
         continue;
      end if;
      if t.utc_hours is not null and not (extract(hour from v_slot at time zone 'UTC')::integer = any (t.utc_hours)) then
         continue;
      end if;

      -- Claim the slot first, so a crash mid-task never runs the same slot twice.
      update private.cron_tasks set last_slot = v_slot, last_started_at = clock_timestamp() where jobname = t.jobname;
      commit;

      v_t0 := clock_timestamp();
      begin
         execute j.command;
         update private.cron_tasks
            set last_ok_at = v_t0,
                last_ms = (extract(epoch from clock_timestamp() - v_t0) * 1000)::integer,
                runs = runs + 1
          where jobname = t.jobname;
      exception when others then
         update private.cron_tasks
            set last_error = left(sqlerrm, 500),
                last_error_at = v_t0,
                last_ms = (extract(epoch from clock_timestamp() - v_t0) * 1000)::integer,
                errors = errors + 1
          where jobname = t.jobname;
         raise warning 'cron_dispatch: % failed: %', t.jobname, sqlerrm;
      end;
      commit;
   end loop;
end;
$$;

-- Move a mapped job from pg_cron into the dispatcher.
create or replace function private.cron_fold(p_jobname text)
returns text
language plpgsql
as $$
declare
   t private.cron_tasks;
   j record;
begin
   select * into t from private.cron_tasks where jobname = p_jobname;
   if not found then
      return p_jobname || ': not mapped';
   end if;
   select jobid, schedule, active into j from cron.job where jobname = p_jobname;
   if not found then
      return p_jobname || ': no such pg_cron job';
   end if;
   if j.schedule is distinct from t.expected_schedule then
      return p_jobname || ': schedule is ' || j.schedule || ', mapped from ' || t.expected_schedule || ' (not folded)';
   end if;
   perform cron.alter_job(j.jobid, active := false);
   -- This slot was already pg_cron's: start with the next one.
   update private.cron_tasks
      set folded_at = now(),
          last_slot = private.cron_task_slot(t.every_min, t.offset_min)
    where jobname = p_jobname;
   return p_jobname || ': folded';
end;
$$;

-- Give a job back to pg_cron.
create or replace function private.cron_unfold(p_jobname text)
returns text
language plpgsql
as $$
declare
   v_jobid bigint;
begin
   update private.cron_tasks set folded_at = null where jobname = p_jobname;
   select jobid into v_jobid from cron.job where jobname = p_jobname;
   if v_jobid is null then
      return p_jobname || ': no pg_cron job (nothing to re-activate)';
   end if;
   perform cron.alter_job(v_jobid, active := true);
   return p_jobname || ': back on pg_cron';
end;
$$;

revoke all on function private.cron_task_slot(integer, integer, timestamptz) from public;
revoke all on procedure private.cron_dispatch() from public;
revoke all on function private.cron_fold(text) from public;
revoke all on function private.cron_unfold(text) from public;

-- Cadence map for every frequent job (not auto-repay). Only rows whose live schedule still matches
-- are kept, so a job someone re-timed since isn't folded at the wrong cadence.
insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
select v.jobname, v.every_min, v.offset_min, v.utc_hours, v.expected_schedule, v.priority
from (values
   ('alchemy-webhook-sync',                     5,  0, null::integer[],      '*/5 * * * *',              20),
   ('wallet-arrival',                           5,  1, null,                 '1-59/5 * * * *',           20),
   ('vault-watch-5min',                         5,  2, null,                 '2-59/5 * * * *',           30),
   ('video-call-reminders-15min',               5,  1, null,                 '1-59/5 * * * *',           30),
   ('nudge-away-replies-1m',                    5,  0, null,                 '*/5 * * * *',              50),
   ('messenger-stuck-alerts-5min',              5,  2, null,                 '2-59/5 * * * *',           50),
   ('sms-otp-reconcile-2min',                   5,  3, null,                 '3-59/5 * * * *',           50),
   ('viber-watchdog',                           5,  4, null,                 '4-59/5 * * * *',           50),
   ('unlock-limit-spins',                      10,  0, null,                 '*/10 * * * *',             50),
   ('cashout-checkin',                         10,  3, null,                 '3,13,23,33,43,53 * * * *', 50),
   ('auth-send-volume-alarm',                  10,  6, null,                 '6-59/10 * * * *',          50),
   ('phone-signup-watch',                      10,  8, null,                 '8-59/10 * * * *',          50),
   ('unsent-loan-requests-15min',              15, 11, null,                 '11-59/15 * * * *',         50),
   ('ai-review-batch',                         15,  0, array[19,20,21,22],   '*/15 19-22 * * *',         90),
   ('prescreen-sweep',                         30,  5, null,                 '5,35 * * * *',             50),
   ('meta-messenger-reminders',                30,  7, null,                 '7,37 * * * *',             50),
   ('linked-accounts-sweep',                   30, 15, null,                 '15,45 * * * *',            50),
   ('loan-due-notifications-hourly',           60,  0, null,                 '0 * * * *',                40),
   ('loan-access-expire-hourly',               60,  7, null,                 '7 * * * *',                50),
   ('loan-access-retry-hourly',                60, 12, null,                 '12 * * * *',               50),
   ('loan-overdue-notifications-hourly',       60, 15, null,                 '15 * * * *',               40),
   ('loan-request-expired-notifications-hourly',60, 20, null,                '20 * * * *',               50),
   ('state-events-time-based-hourly',          60, 20, null,                 '20 * * * *',               50),
   ('loan-access-book-nudge-hourly',           60, 20, null,                 '20 * * * *',               50),
   ('old-wallet-watch-hourly',                 60, 25, null,                 '25 * * * *',               50),
   ('deepseek-balance-watch-hourly',           60, 30, null,                 '30 * * * *',               60),
   ('loan-access-start-nudge-hourly',          60, 40, null,                 '40 * * * *',               50),
   ('sms-semaphore-balance-hourly',            60, 41, null,                 '41 * * * *',               60),
   ('cron-run-log-trim-hourly',                60, 50, null,                 '50 * * * *',               90),
   ('trace-loan-fund-flow-2h',                120,  0, null,                 '0 */2 * * *',              60),
   ('scan-payout-convergence-2h',             120, 30, null,                 '30 */2 * * *',             60)
) as v(jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
join cron.job j on j.jobname = v.jobname and j.schedule = v.expected_schedule
on conflict (jobname) do update
   set every_min = excluded.every_min,
       offset_min = excluded.offset_min,
       utc_hours = excluded.utc_hours,
       expected_schedule = excluded.expected_schedule,
       priority = excluded.priority;

select cron.schedule('cron-dispatch', '* * * * *', 'call private.cron_dispatch()');

-- Phase 1: watchdogs only (no borrower messages, no money). Fold the rest after an hour of clean runs.
select private.cron_fold(n)
from unnest(array[
   'messenger-stuck-alerts-5min',
   'sms-otp-reconcile-2min',
   'viber-watchdog',
   'auth-send-volume-alarm',
   'phone-signup-watch',
   'deepseek-balance-watch-hourly',
   'sms-semaphore-balance-hourly'
]) as n;
