-- Tests for 20261227234500_jobs_share_a_connection.sql. Run: supabase/tests/jobs_share_a_connection.sh
-- Stand-in for pg_cron: the job list of 27 December 2026 (names and times), with commands that only write down that they ran.
\if :{?run_tests}
\else
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema private; create schema app_private; create schema cron;
create table cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text, active boolean not null default true);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$
   insert into cron.job (jobname, schedule, command) values (n, s, c)
   on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
create function cron.alter_job(job_id bigint, schedule text default null, command text default null, database text default null,
   username text default null, active boolean default null) returns void language sql as $$
   update cron.job j set schedule = coalesce($2, j.schedule), command = coalesce($3, j.command), active = coalesce($6, j.active) where j.jobid = $1 $$;
create table public.ran (id bigserial, jobname text, at timestamptz default clock_timestamp());
insert into cron.job (jobname, schedule, active, command)
select n, s, a, format('insert into public.ran (jobname) values (%L)', n) from (values
-- In the dispatcher since 1 December.
   ('deepseek-balance-watch-hourly', '30 * * * *', true),
   ('messenger-stuck-alerts-5min', '2-59/5 * * * *', true),
   ('auth-send-volume-alarm', '6-59/10 * * * *', true),
   ('sms-otp-reconcile-2min', '3-59/5 * * * *', true),
   ('sms-semaphore-balance-hourly', '41 * * * *', true),
   ('phone-signup-watch', '8-59/10 * * * *', true),
   ('viber-watchdog', '4-59/5 * * * *', true),
   ('wrong-network-scan', '4-59/15 * * * *', true),
-- Their own pg_cron job until this migration.
   ('loan-due-notifications-hourly', '0 * * * *', true),
   ('loan-overdue-notifications-hourly', '15 * * * *', true),
   ('loan-request-expired-notifications-hourly', '20 * * * *', true),
   ('loan-weekly-digest-weekly', '0 0 * * 1', true),
   ('admin-daily-integrity-check-daily', '30 0 * * *', true),
   ('risk-score-recompute-daily', '15 1 * * *', true),
   ('wallet-fraud-signal-scan-daily', '45 0 * * *', true),
   ('security-heartbeat-daily', '0 9 * * *', true),
   ('standup-daily', '0 15 * * *', true),
   ('loans-outstanding-digest-12h', '0 1,13 * * *', false),
   ('standup-github-pull-daily', '55 14 * * *', true),
   ('trace-loan-fund-flow-2h', '0 */2 * * *', true),
   ('scan-payout-convergence-2h', '30 */2 * * *', true),
   ('nudge-away-replies-1m', '*/5 * * * *', true),
   ('video-call-reminders-15min', '1-59/5 * * * *', true),
   ('kyc-cross-check-daily', '0 1 * * *', true),
   ('loan-access-expire-hourly', '7 * * * *', true),
   ('loan-access-gate-digest-daily', '0 1-4 * * *', true),
   ('campaign-automations-daily', '0 2 * * *', true),
   ('state-events-time-based-hourly', '20 * * * *', true),
   ('fx-daily-snapshot', '15 1-4 * * *', true),
   ('social-weekly-recap', '0 1-4 * * 1', true),
   ('reminders-health-daily', '0 2 * * *', true),
   ('clarity-digest', '0 0 */3 * *', true),
   ('emma-calendly-hours-sync', '5 17 * * *', false),
   ('team-loans-due-weekly', '0 2 * * *', true),
   ('vault-watch-5min', '2-59/5 * * * *', true),
   ('loan-access-retry-hourly', '12 * * * *', true),
   ('old-wallet-watch-hourly', '25 * * * *', true),
   ('unsent-loan-requests-15min', '11-59/15 * * * *', true),
   ('cron-run-log-trim-hourly', '50 * * * *', true),
   ('prescreen-weekly-agreement', '0 2 * * 1', true),
   ('prescreen-sweep', '5,35 * * * *', true),
   ('linked-accounts-sweep', '15,45 * * * *', true),
   ('messenger-reminder-watchdog', '0 4 * * *', true),
   ('loan-access-book-nudge-hourly', '20 * * * *', true),
   ('loan-access-start-nudge-hourly', '40 * * * *', true),
   ('meta-messenger-reminders', '7,37 * * * *', true),
   ('affiliate-payday', '0 2 * * *', true),
   ('unlock-limit-spins', '*/10 * * * *', true),
   ('prescreen-daily', '30 20 * * *', true),
   ('cashout-checkin', '3,13,23,33,43,53 * * * *', true),
   ('weekly-bills-ping', '0 11 * * 0', true),
   ('wallet-arrival', '1-59/5 * * * *', true),
   ('alchemy-webhook-sync', '*/5 * * * *', true),
   ('ai-review-batch', '*/15 19-22 * * *', true),
   ('auto-repay', '*/2 * * * *', true),
   ('ai-brain-learn', '30 2 * * 1', true),
   ('upload-lessons-learn', '35 1 * * *', true),
   ('proof-guard-15min', '9-59/15 * * * *', true),
   ('messenger-reminder-night-check', '15 13 * * *', true),
   ('request-decline-sweep', '4-59/15 * * * *', true),
   ('auto-repay-key-warn', '0 2 * * *', true),
   ('email-papers-retry', '3-59/5 * * * *', true),
   ('new-applicants-daily', '0 2 * * *', true),
   ('telegram-outbox-5min', '3-59/5 * * * *', true),
   ('stuck-people-daily', '10 2 * * *', true),
   ('reenable-emma-calendly-sync', '0 17 4 1 *', true),
   ('chat-answers-5min', '4-59/5 * * * *', true),
   ('unfinished-signup-10min', '6-59/10 * * * *', true),
   ('betting-goal-5min', '1-59/5 * * * *', true),
   ('bet-whose-5min', '2-59/5 * * * *', true),
   ('service-watch-15min', '13-59/15 * * * *', true),
   ('stuck-chats-10min', '3-59/10 * * * *', true),
   ('quiet-check-30min', '22,52 1-12 * * *', true),
   ('close-people-6h', '0 5,11,17,23 * * *', true),
   ('close-people-follow', '4-59/15 * * * *', true)
) v(n, s, a);
create table public.before as select * from cron.job;
\endif
\if :{?run_tests}
\set QUIET on
\pset tuples_only on
\pset format unaligned
create temp table t_out (ok boolean, name text);
create function pg_temp.ok(p_name text, p_ok boolean) returns void language sql as $$ insert into t_out values (coalesce(p_ok, false), p_name) $$;

-- Does a pg_cron time fall on this minute? Minutes, hours, days of the month and the week, as our jobs use them.
create function pg_temp.field(p text, v integer, lo integer, hi integer) returns boolean language sql immutable as $$
   select bool_or(v between a and b and (v - a) % st = 0) from (
      select st, case when r = '*' then lo else split_part(r, '-', 1)::integer end a,
             case when r = '*' then hi when r like '%-%' then split_part(r, '-', 2)::integer when st > 1 then hi else r::integer end b
        from (select split_part(x, '/', 1) r, coalesce(nullif(split_part(x, '/', 2), ''), '1')::integer st from unnest(string_to_array(p, ',')) x) y) z $$;
create temp table times as select schedule,
   array(select v from generate_series(0, 59) v where pg_temp.field(split_part(schedule, ' ', 1), v, 0, 59)) mi,
   array(select v from generate_series(0, 23) v where pg_temp.field(split_part(schedule, ' ', 2), v, 0, 23)) ho,
   array(select v from generate_series(1, 31) v where pg_temp.field(split_part(schedule, ' ', 3), v, 1, 31)) dm,
   array(select v from generate_series(0, 6) v where pg_temp.field(split_part(schedule, ' ', 5), v, 0, 6)) dw
  from (select schedule from cron.job union select schedule from public.before) x;
-- One week, minute by minute: Monday 28 December to Sunday.
create temp table wk as select m, extract(minute from m at time zone 'UTC')::integer mi, extract(hour from m at time zone 'UTC')::integer ho,
   extract(day from m at time zone 'UTC')::integer dm, extract(dow from m at time zone 'UTC')::integer dw
  from generate_series('2026-12-28 00:00+00'::timestamptz, '2027-01-03 23:59+00', '1 minute') m;
create temp table due as select t.schedule, w.m, w.ho from times t join wk w on w.mi = any (t.mi) and w.ho = any (t.ho) and w.dm = any (t.dm) and w.dw = any (t.dw);
create index on due (schedule); analyze due; analyze wk;

-- ── What moved ──
select pg_temp.ok('jobs that were off stay off', not exists (
   select 1 from public.before b join cron.job j using (jobname) left join private.cron_tasks t using (jobname) where not b.active and (j.active or t.folded_at is not null)));
select pg_temp.ok('no job is lost: each runs by itself or in the dispatcher', not exists (
   select 1 from public.before b join cron.job j using (jobname) left join private.cron_tasks t using (jobname) where b.active and not j.active and t.folded_at is null));
select pg_temp.ok('no job runs in both', not exists (select 1 from cron.job j join private.cron_tasks t using (jobname) where j.active and t.folded_at is not null));
select pg_temp.ok('auto-repay stays its own job, same time', (select active and schedule = '*/2 * * * *' from cron.job where jobname = 'auto-repay')
   and not exists (select 1 from private.cron_tasks where jobname = 'auto-repay'));
select pg_temp.ok('all that run more than once a day are in the dispatcher', not exists (
   select 1 from cron.job j where j.active and j.jobname not in ('auto-repay', 'cron-dispatch', 'cron-dispatch-guard')
      and (select count(*) from due d where d.schedule = j.schedule and d.m::date = date '2026-12-29') > 1));
select pg_temp.ok('no command changed', not exists (select 1 from public.before b join cron.job j using (jobname) where b.command <> j.command));
select pg_temp.ok('the ranked list stays at 9:00 in Bangkok', (select schedule = '0 2 * * *' and active from cron.job where jobname = 'new-applicants-daily'));

-- ── The times ──
create temp table turns as select t.jobname, w.m from private.cron_tasks t cross join wk w
 where t.folded_at is not null and private.cron_task_slot(t.every_min, t.offset_min, w.m) = w.m and (t.utc_hours is null or w.ho = any (t.utc_hours));
create temp table old_turns as select b.jobname, d.m from private.cron_tasks t join public.before b using (jobname) join due d on d.schedule = b.schedule where t.folded_at is not null;
select pg_temp.ok('in the dispatcher each job has exactly the minutes it had', (select count(*) > 10000 from turns)
   and not exists (select * from turns except select * from old_turns) and not exists (select * from old_turns except select * from turns));
select pg_temp.ok('daily and weekly jobs: same day and hour, under half an hour later', not exists (
   select 1 from public.before b join cron.job j using (jobname) where b.schedule <> j.schedule
      and (split_part(b.schedule, ' ', 2) <> split_part(j.schedule, ' ', 2) or split_part(b.schedule, ' ', 5) <> split_part(j.schedule, ' ', 5)
           or split_part(b.schedule, ' ', 3) <> split_part(j.schedule, ' ', 3)
           or split_part(j.schedule, ' ', 1)::integer - split_part(b.schedule, ' ', 1)::integer not between 1 and 29)));
create temp table load as select w.m, coalesce(n.n, 0) n, coalesce(o.n, 0) + 1 old from wk w -- + 1: the dispatcher itself
   left join (select d.m, count(*) n from cron.job j join due d using (schedule) where j.active group by 1) n using (m)
   left join (select d.m, count(*) n from public.before b join due d using (schedule) left join private.cron_tasks t on t.jobname = b.jobname and t.folded_at < now() - interval '1 day'
               where b.active and t.jobname is null group by 1) o using (m);
select pg_temp.ok('never more than 3 connections in a minute', (select max(n) <= 3 from load));
select 'connections a minute: before ' || round(avg(old), 1) || ' on average, ' || max(old) || ' at most; now ' || round(avg(n), 1) || ' on average, ' || max(n) || ' at most' from load;

-- ── The dispatcher really runs them ──
truncate public.ran;
update private.cron_tasks set last_slot = private.cron_task_slot(every_min, offset_min);
call private.cron_dispatch();
select pg_temp.ok('nothing twice in the same turn', (select count(*) = 0 from public.ran)
   or (select count(*) <= 12 and count(*) = count(distinct jobname) from public.ran)); -- a new minute may just have begun
truncate public.ran;
update private.cron_tasks set last_slot = private.cron_task_slot(every_min, offset_min) - make_interval(mins => 3 * every_min) where utc_hours is null;
call private.cron_dispatch();
select pg_temp.ok('after missed minutes each job runs once, not three times',
   (select count(*) = count(distinct jobname) and count(distinct jobname) = (select count(*) from private.cron_tasks where folded_at is not null and utc_hours is null) from public.ran
     where jobname in (select jobname from private.cron_tasks where utc_hours is null)));
update cron.job set command = 'select 1/0' where jobname = 'telegram-outbox-5min';
truncate public.ran;
update private.cron_tasks set last_slot = last_slot - make_interval(mins => every_min) where utc_hours is null;
\set VERBOSITY terse
set client_min_messages = error;
call private.cron_dispatch();
select pg_temp.ok('a failing job does not stop the others', (select count(*) >= 30 from public.ran) and not exists (select 1 from public.ran where jobname = 'telegram-outbox-5min'));
select pg_temp.ok('and its error is kept', (select last_error like '%division by zero%' and errors = 1 from private.cron_tasks where jobname = 'telegram-outbox-5min'));
select pg_temp.ok('the guard leaves everything alone when nothing hangs', private.cron_dispatch_guard() = 0);
select pg_temp.ok('people who sign in cannot call the guard', not has_function_privilege('anon', 'private.cron_dispatch_guard(interval)', 'execute')
   and not has_function_privilege('authenticated', 'private.cron_dispatch_guard(interval)', 'execute'));
select case when ok then 'ok   ' else 'FAIL ' end || name from t_out;
select count(*) filter (where ok) || ' of ' || count(*) || ' passed' from t_out;
\endif
