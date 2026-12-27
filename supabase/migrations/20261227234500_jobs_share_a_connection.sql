-- The scheduled jobs share one connection, so they stop failing with "connection failed".
--
-- Why: the database allows 60 connections and the website and file storage hold about 50 of them.
-- Every pg_cron job opens its own, and 4 to 5 jobs start in an average minute (16 at the worst one), so
-- in a busy moment some found "remaining connection slots are reserved" and did not run at all.
--
-- 1. Every job that runs more than once a day goes into private.cron_dispatch() (20261202130000), which
--    runs them one after another on one connection. If the dispatcher itself can't start, the next
--    minute runs what was missed. auto-repay moves money and stays its own job, as before.
-- 2. The daily and weekly jobs that started in the same minute each get their own.
-- 3. A guard stops the dispatcher when one job hangs, so the others go on a few minutes later.
--
-- Only jobs that are switched on are moved: a job somebody switched off stays off.
-- Undo one: select private.cron_unfold('<jobname>');   More: docs/SCHEDULED_JOBS.md

insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
select v.jobname, v.every_min, v.offset_min, v.utc_hours, v.expected_schedule, v.priority
from (values
   ('telegram-outbox-5min',            5,   3, null::integer[],                     '3-59/5 * * * *',   30),
   ('request-decline-sweep',          15,   4, null,                                '4-59/15 * * * *',  40),
   ('chat-answers-5min',               5,   4, null,                                '4-59/5 * * * *',   50),
   ('email-papers-retry',              5,   3, null,                                '3-59/5 * * * *',   50),
   ('proof-guard-15min',              15,   9, null,                                '9-59/15 * * * *',  50),
   ('unfinished-signup-10min',        10,   6, null,                                '6-59/10 * * * *',  50),
   ('fx-daily-snapshot',              60,  15, array[1,2,3,4],                      '15 1-4 * * *',     60),
   ('loan-access-gate-digest-daily',  60,   0, array[1,2,3,4],                      '0 1-4 * * *',      60),
   ('quiet-check-30min',              30,  22, array[1,2,3,4,5,6,7,8,9,10,11,12],   '22,52 1-12 * * *', 60),
   ('close-people-6h',               360, 300, null,                                '0 5,11,17,23 * * *', 70),
   ('close-people-follow',            15,   4, null,                                '4-59/15 * * * *',  70),
   ('service-watch-15min',            15,  13, null,                                '13-59/15 * * * *', 70),
   ('betting-goal-5min',               5,   1, null,                                '1-59/5 * * * *',   80),
   ('bet-whose-5min',                  5,   2, null,                                '2-59/5 * * * *',   80),
   ('stuck-chats-10min',              10,   3, null,                                '3-59/10 * * * *',  90)
) as v(jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
on conflict (jobname) do nothing;

do $$
declare
   r record;
begin
   for r in
      select t.jobname
        from private.cron_tasks t
        join cron.job j on j.jobname = t.jobname and j.active and j.schedule = t.expected_schedule
       where t.folded_at is null and t.jobname <> 'auto-repay'
       order by t.priority, t.jobname
   loop
      raise notice '%', private.cron_fold(r.jobname);
   end loop;

   -- Once a day or once a week: a minute of their own, a few minutes after the old one.
   -- new-applicants-daily keeps 09:00 sharp in Bangkok.
   for r in
      select j.jobid, v.new_schedule
        from (values
           ('loan-weekly-digest-weekly',   '0 0 * * 1',   '3 0 * * 1'),
           ('clarity-digest',              '0 0 */3 * *', '7 0 */3 * *'),
           ('kyc-cross-check-daily',       '0 1 * * *',   '3 1 * * *'),
           ('social-weekly-recap',         '0 1-4 * * 1', '7 1-4 * * 1'),
           ('reminders-health-daily',      '0 2 * * *',   '3 2 * * *'),
           ('campaign-automations-daily',  '0 2 * * *',   '7 2 * * *'),
           ('team-loans-due-weekly',       '0 2 * * *',   '11 2 * * *'),
           ('affiliate-payday',            '0 2 * * *',   '15 2 * * *'),
           ('auto-repay-key-warn',         '0 2 * * *',   '19 2 * * *'),
           ('prescreen-weekly-agreement',  '0 2 * * 1',   '23 2 * * 1'),
           ('messenger-reminder-watchdog', '0 4 * * *',   '3 4 * * *'),
           ('weekly-bills-ping',           '0 11 * * 0',  '3 11 * * 0')
        ) as v(jobname, old_schedule, new_schedule)
        join cron.job j on j.jobname = v.jobname and j.schedule = v.old_schedule
   loop
      perform cron.alter_job(r.jobid, schedule := r.new_schedule);
   end loop;
end $$;

-- One hanging job would hold up all the others, because they run one after another. The longest run we
-- have seen is 7 seconds. Stopping the dispatcher is safe: each job's turn is already written down, so the
-- one that hung waits for its next turn and the next minute's dispatcher does the rest.
create or replace function private.cron_dispatch_guard(p_after interval default interval '4 minutes')
returns integer
language plpgsql
set search_path = ''
as $$
declare
   r record;
   v_stopped integer := 0;
begin
   for r in
      select a.pid from pg_catalog.pg_stat_activity a
       where a.query ilike 'call private.cron_dispatch()%' and a.state <> 'idle'
         and a.pid <> pg_catalog.pg_backend_pid() and a.query_start < pg_catalog.clock_timestamp() - p_after
   loop
      if pg_catalog.pg_cancel_backend(r.pid) then
         v_stopped := v_stopped + 1;
      end if;
   end loop;
   if v_stopped > 0 then
      update private.cron_tasks t
         set last_error = 'ran too long: stopped by cron_dispatch_guard', last_error_at = pg_catalog.clock_timestamp(), errors = t.errors + 1
       where t.jobname = (select x.jobname from private.cron_tasks x
                           where x.folded_at is not null and x.last_started_at > coalesce(x.last_ok_at, '-infinity')
                             and x.last_started_at > coalesce(x.last_error_at, '-infinity')
                           order by x.last_started_at desc limit 1);
      raise warning 'cron_dispatch_guard: stopped % dispatcher run(s)', v_stopped;
   end if;
   return v_stopped;
end;
$$;
revoke all on function private.cron_dispatch_guard(interval) from public;

-- Odd minutes only: auto-repay takes the even ones.
select cron.schedule('cron-dispatch-guard', '1-59/4 * * * *', 'select private.cron_dispatch_guard()');
