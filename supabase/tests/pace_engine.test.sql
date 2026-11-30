-- Behaviour tests for migration 20261129150000_pace_engine.sql (spec section 6f).
--
-- Run against a THROWAWAY Postgres database only (never production):
--
--   createdb pacetest
--   psql -d pacetest -f supabase/tests/ladder5.test.sql                 -- part 1: the ladder's stand-ins
--   psql -d pacetest -f supabase/tests/game_lucky_try.test.sql          -- part 1: the game's stand-ins
--   psql -d pacetest -f supabase/migrations/20261128190100_limit_spin_hardening.sql
--   psql -d pacetest -f supabase/migrations/20261129100000_ladder_five_groups.sql
--   psql -d pacetest -f supabase/migrations/20261129110000_game_lucky_try.sql
--   psql -d pacetest -f supabase/migrations/20261129150000_pace_engine.sql
--   (the four migrations again, to prove that is safe)
--   psql -d pacetest -v run_tests=1 -f supabase/tests/pace_engine.test.sql
--
-- Expected final line: "N/N passed". All people here are made up (numbered). Sections A-F pass the clock
-- in; G and H go through the real request trigger and the borrower's own calls, which use now(), so their
-- loans are dated relative to now().
-- "Switch off = zero behaviour change" is proved twice: section A here, and by running ladder5.test.sql
-- and game_lucky_try.test.sql unchanged with this migration applied (both must still pass in full).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$
  select ('11111111-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- A made-up borrower. Someone who says 20-25k also gets the proof tier 4 needs (a clean payslip of 22,000):
-- with no proof nobody is above tier 2 (the five tiers of 2026-11-30). '10_15k' = tier 2 (cap 25, 3 a month).
create or replace function pg_temp.mk(n int, p_income text, p_cs int default 15, p_status text default 'approved', p_joined timestamptz default '2026-11-10+07')
returns void language plpgsql as $$
begin
  insert into public.users (id, cs, monthly_income, income_type, created_at, loan_access_status, credit_progression_paused)
  values (pg_temp.u(n), p_cs, p_income, 'full-time', p_joined, p_status, false);
  if p_income = '20_25k' then
    insert into public.pre_screenings (user_id, grade, graded_at, verdict)
    values (pg_temp.u(n), jsonb_build_object('income', jsonb_build_object('score', 9, 'read', jsonb_build_object('doc_type', 'payslip',
      'currency', 'PHP', 'readable', true, 'problem', null, 'warnings', '[]'::jsonb, 'net_pay', 22000))), now() - interval '2 days', 'good');
  end if;
end $$;
-- Sections A to L check the engine with claimed raises OFF (a raise goes straight onto the stored limit);
-- section M switches them on.
insert into public.telegram_bot_settings (key, value) values ('limit_claims', 'off') on conflict (key) do update set value = excluded.value;
create or replace function pg_temp.cs(n int) returns numeric language sql as $$ select cs::numeric from public.users where id = pg_temp.u(n) $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
-- A repaid loan: funded at p_funded, due 30 days later (second half starts 15 days in), repaid p_days after
-- funding, requested (row created) at p_created. Inserted as the owner: the request gate does not apply.
create or replace function pg_temp.paid(n int, p int, p_amount numeric, p_funded timestamptz, p_days numeric, p_created timestamptz default null) returns void language sql as $$
  insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, repayment_status, repaid_at, created_at)
  values (pg_temp.l(n), pg_temp.u(p), p_amount, 'Lent', p_funded, p_funded + interval '30 days', 'Paid', p_funded + p_days * interval '1 day',
          coalesce(p_created, p_funded - interval '1 hour')) $$;
create or replace function pg_temp.lvl(n int, p_now timestamptz, p_req boolean default false) returns int language sql as $$
  select app_private.pace_level_at(pg_temp.u(n), p_now, p_req) $$;
create or replace function pg_temp.lim(n int, p_now timestamptz, p_req boolean default true) returns numeric language sql as $$
  select app_private.paced_limit_at(pg_temp.u(n), p_now, p_req) $$;
create or replace function pg_temp.state_rows(n int) returns bigint language sql security definer as $$
  select (select count(*) from public.pace_state where user_id = pg_temp.u(n)) + (select count(*) from public.pace_level_history where user_id = pg_temp.u(n)) $$;
create or replace function pg_temp.form(n int, p_at timestamptz) returns int language sql as $$
  select app_private.pace_refresh_at(pg_temp.u(n), p_at, true, 'request_form') $$;
create or replace function pg_temp.done(n int, p_quest text, p_now timestamptz) returns jsonb language sql as $$
  select app_private.pace_complete_at(pg_temp.u(n), p_quest, gen_random_uuid(), p_now) $$;
-- The answers to a started quiz, read from the table (so this file passes with the three placeholder
-- questions and with the real ones of 20261129160000_pace_quiz_questions.sql). p_wrong: the first answer is
-- a wrong option. SECURITY DEFINER: the borrower's role cannot read the questions table.
create or replace function pg_temp.answers(p_start jsonb, p_wrong boolean default false) returns integer[]
language sql security definer as $$
  select array_agg(case when p_wrong and e.ord = 1 then (q.correct + 1) % jsonb_array_length(q.options) else q.correct end order by e.ord)
  from jsonb_array_elements(p_start->'questions') with ordinality e(v, ord)
  join public.pace_quiz_questions q on q.id = (e.v->>'id')::integer $$;
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07', backfill_done_at = timestamptz '2026-10-01 00:05:00+07';
create temp table t as select timestamptz '2026-12-20 12:00:00+08' as n;

-- ════ A. the switch is off (as the migration leaves it): nothing changes ═════════════════════════════════
select pg_temp.mk(101, '20_25k', 35);
select pg_temp.paid(1011, 101, 25, '2026-12-10 10:00+08', 1); select pg_temp.paid(1012, 101, 25, '2026-12-12 10:00+08', 1);
select pg_temp.paid(1013, 101, 25, '2026-12-14 10:00+08', 1);
select pg_temp.check('the migration leaves the switch off, with the rules in one row',
  (select mode = 'off' and (rules->'cooldown_hours'->>'1')::int = 48 and (rules->'cooldown_hours'->>'2')::int = 72 and (rules->'cooldown_hours'->>'3')::int = 72
          and (rules->'bump_usd'->>'1')::int = 2 and (rules->'bump_usd'->>'2')::int = 1 and (rules->'bump_usd'->>'3')::int = 0
          and (rules->>'window_days')::int = 30 and (rules->>'rerequest_hours')::int = 24 from public.pace_settings));
select pg_temp.check('off: three early repayments are level 0, the limit is the stored one, no quest, a quest cannot be completed',
  pg_temp.lvl(101, (select n from t), true) = 0 and pg_temp.lim(101, (select n from t)) = 35
  and app_private.pace_quest_at(pg_temp.u(101), (select n from t), true) is null
  and pg_temp.done(101, 'chomp3', (select n from t))->>'reason' = 'not_available'
  and not exists (select 1 from public.pace_state) and not exists (select 1 from public.pace_quest_completions));
grant select, insert on public.loans to authenticated;
create temp table asks (name text, failed boolean, msg text);
grant all on asks to authenticated;
create or replace function pg_temp.ask(p_name text, p int, p_amount numeric) returns void language plpgsql as $$
begin
  insert into public.loans (borrower_user_id, loan_amount) values (pg_temp.u(p), p_amount);
  insert into asks values (p_name, false, null);
exception when others then
  insert into asks values (p_name, true, sqlerrm);
end $$;
select set_config('request.jwt.claims', '{"role":"authenticated"}', false);
set role authenticated;
select pg_temp.ask('off: asks 35', 101, 35);
reset role;
select set_config('request.jwt.claims', '', false);
select pg_temp.check('off: the borrower can ask for the whole stored limit, and no state or history is written by the request or a repayment',
  (select not failed from asks where name = 'off: asks 35') and not exists (select 1 from public.pace_state) and not exists (select 1 from public.pace_level_history),
  (select msg from asks where name = 'off: asks 35'));
delete from public.loans where borrower_user_id = pg_temp.u(101) and loan_status = 'Requested';

update public.pace_settings set mode = 'all';

-- ════ B. the level ═══════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check('on: the same three early repayments are level 3', pg_temp.lvl(101, (select n from t)) = 3);
select pg_temp.mk(201, '20_25k', 35);                                           -- one early repayment, repaid 2026-12-11 10:00
select pg_temp.paid(2011, 201, 25, '2026-12-10 10:00+08', 1);
select pg_temp.check('one early repayment: level 1 while they ask (or look) within 24 hours, level 0 otherwise and afterwards',
  pg_temp.lvl(201, '2026-12-11 12:00+08', true) = 1 and pg_temp.lvl(201, '2026-12-11 12:00+08', false) = 0
  and pg_temp.lvl(201, '2026-12-12 10:00+08', true) = 1 and pg_temp.lvl(201, '2026-12-12 10:00:01+08', true) = 0);
select pg_temp.mk(202, '20_25k', 35);
select pg_temp.paid(2021, 202, 25, '2026-12-10 10:00+08', 1);
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, created_at) values (pg_temp.l(2022), pg_temp.u(202), 25, 'Requested', '2026-12-11 20:00+08');
select pg_temp.check('one early repayment + a request 10 hours later: level 1 stays (also days later, also when not asking)',
  pg_temp.lvl(202, '2026-12-18 12:00+08', false) = 1);
select pg_temp.mk(203, '20_25k', 35);
select pg_temp.paid(2031, 203, 25, '2026-12-10 10:00+08', 1);
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, created_at) values (pg_temp.l(2032), pg_temp.u(203), 25, 'Requested', '2026-12-12 11:00+08');
select pg_temp.check('one early repayment + a request 25 hours later: level 0', pg_temp.lvl(203, '2026-12-18 12:00+08', true) = 0);
select pg_temp.mk(204, '20_25k', 35);
select pg_temp.paid(2041, 204, 25, '2026-12-01 10:00+08', 2); select pg_temp.paid(2042, 204, 25, '2026-12-05 10:00+08', 14.9);
select pg_temp.check('two early repayments in 30 days: level 2 (no request needed); repaid just before the second half still counts as early',
  pg_temp.lvl(204, (select n from t)) = 2);
select pg_temp.mk(205, '20_25k', 35);
select pg_temp.paid(2051, 205, 25, '2026-11-01 10:00+08', 1);                   -- repaid 11-02
select pg_temp.paid(2052, 205, 25, '2026-11-18 10:00+08', 1);                   -- repaid 11-19
select pg_temp.paid(2053, 205, 25, '2026-11-20 10:00+08', 1);                   -- repaid 11-21
select pg_temp.paid(2054, 205, 25, '2026-11-22 10:00+08', 1);                   -- repaid 11-23
select pg_temp.check('four early repayments: level 3; the level falls as they leave the 30-day window (3, then 2, then 0)',
  pg_temp.lvl(205, '2026-11-30 12:00+08') = 3 and pg_temp.lvl(205, '2026-12-19 09:00+08') = 3 and pg_temp.lvl(205, '2026-12-20 12:00+08') = 2
  and pg_temp.lvl(205, '2026-12-22 12:00+08') = 0);
-- held into the second half: one level down each
select pg_temp.mk(206, '20_25k', 35);
select pg_temp.paid(2061, 206, 25, '2026-11-25 10:00+08', 1); select pg_temp.paid(2062, 206, 25, '2026-11-27 10:00+08', 1);
select pg_temp.paid(2063, 206, 25, '2026-11-29 10:00+08', 1);                   -- three early: level 3 by 11-30
select pg_temp.paid(2064, 206, 25, '2026-11-30 12:00+08', 15);                  -- held: repaid 12-15, exactly at the second half
select pg_temp.paid(2065, 206, 25, '2026-11-30 13:00+08', 18);                  -- held: repaid 12-18
select pg_temp.check('level 3, then one loan held into its second half: 2; a second one: 1 (they had asked again within a day of their last early repayment)',
  pg_temp.lvl(206, '2026-12-10 12:00+08') = 3 and pg_temp.lvl(206, '2026-12-16 12:00+08') = 2 and pg_temp.lvl(206, '2026-12-19 12:00+08') = 1);
select pg_temp.mk(207, '20_25k', 35);
select pg_temp.paid(2071, 207, 25, '2026-11-20 10:00+08', 20);                  -- held first (repaid 12-10)
select pg_temp.paid(2072, 207, 25, '2026-12-11 10:00+08', 1); select pg_temp.paid(2073, 207, 25, '2026-12-13 10:00+08', 1);
select pg_temp.check('a held loan BEFORE any early repayment has nothing to take off: two early ones after it are level 2', pg_temp.lvl(207, (select n from t)) = 2);
select pg_temp.mk(208, '20_25k', 35);
select pg_temp.paid(2081, 208, 25, '2026-12-01 10:00+08', 1); select pg_temp.paid(2082, 208, 25, '2026-12-03 10:00+08', 1);
update public.loans set refunded_at = '2026-12-05 10:00+08' where id = pg_temp.l(2081);
select pg_temp.paid(2083, 208, 25, '2026-12-07 10:00+08', 1); update public.loans set is_test = true where id = pg_temp.l(2083);
select pg_temp.check('refunded and test loans never count (one real early repayment left, no request: level 0)', pg_temp.lvl(208, (select n from t)) = 0);
create temp table b9 as select app_private.pace_refresh_at(pg_temp.u(204), '2026-12-20 12:00+08', false, 'test') as a,
  app_private.pace_refresh_at(pg_temp.u(204), '2026-12-20 13:00+08', false, 'test') as b;
select pg_temp.check('the level is stored with one history row per change (not per look), and the first time at level 2 is remembered',
  (select a = 2 and b = 2 from b9) and (select level = 2 and first_level2_at = '2026-12-20 12:00+08' from public.pace_state where user_id = pg_temp.u(204))
  and (select count(*) = 1 and min(to_level) = 2 and min(from_level) = 0 from public.pace_level_history where user_id = pg_temp.u(204)));

-- ════ C. the worked example: stored $35, last loan $25 ═══════════════════════════════════════════════════
select pg_temp.mk(301, '20_25k', 35);                                           -- g4: no monthly budget, top 60
select pg_temp.paid(3011, 301, 25, '2026-12-10 10:00+08', 1);                   -- repaid early on 12-11 10:00
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, created_at) values (pg_temp.l(3012), pg_temp.u(301), 5, 'Cancelled', '2026-12-11 11:00+08');  -- asked again within the day
create temp table c1 as select 0 as step, timestamptz '2026-12-11 12:00+08' as at, pg_temp.lim(301, '2026-12-11 12:00+08') as lim,
  app_private.pace_quest_at(pg_temp.u(301), '2026-12-11 11:30+08', true) as r;
insert into c1 select 1, at, null, pg_temp.done(301, 'chomp3', at) from (select timestamptz '2026-12-11 12:00+08' as at) x;
insert into c1 select 2, at, null, pg_temp.done(301, 'quiz', at) from (select timestamptz '2026-12-12 12:00+08' as at) x;            -- 24 hours later: too soon
insert into c1 select 3, at, null, pg_temp.done(301, 'chomp3', at) from (select timestamptz '2026-12-13 12:00+08' as at) x;          -- 48 hours: open, but not the same quest again
insert into c1 select 4, at, null, pg_temp.done(301, 'quiz', at) from (select timestamptz '2026-12-13 12:00+08' as at) x;
insert into c1 select 5, at, null, pg_temp.done(301, 'chomp3', at) from (select timestamptz '2026-12-15 12:00+08' as at) x;
insert into c1 select 6, at, null, pg_temp.done(301, 'quiz', at) from (select timestamptz '2026-12-17 12:00+08' as at) x;
insert into c1 select 7, at, null, pg_temp.done(301, 'chomp3', at) from (select timestamptz '2026-12-19 12:00+08' as at) x;
insert into c1 select 8, at, null, pg_temp.done(301, 'quiz', at) from (select timestamptz '2026-12-21 12:00+08' as at) x;
insert into c1 select 9, at, null, pg_temp.done(301, 'chomp3', at) from (select timestamptz '2026-12-23 12:00+08' as at) x;
select pg_temp.check('worked example: stored 35, last loan 25: she may ask for 25, and a quest is on offer',
  (select lim = 25 and r = '{"id": "chomp3", "kind": "chomp", "available": true, "opens_at": null}'::jsonb from c1 where step = 0), (select r::text from c1 where step = 0));
select pg_temp.check('worked example: quest done -> "earned 2, limit 27"; the next one opens 48 hours later',
  (select r->>'ok' = 'true' and (r->>'earned')::numeric = 2 and (r->>'limit')::numeric = 27 and (r->>'next_opens_at')::timestamptz = '2026-12-13 12:00+08' from c1 where step = 1),
  (select r::text from c1 where step = 1));
select pg_temp.check('worked example: 24 hours later no quest can be done (cooldown); at 48 hours the same quest is refused (rotation), the other one gives 29',
  (select r->>'reason' = 'not_available' from c1 where step = 2) and (select r->>'reason' = 'wrong_quest' from c1 where step = 3)
  and (select (r->>'limit')::numeric = 29 from c1 where step = 4), (select jsonb_agg(r order by step)::text from c1 where step in (2, 3, 4)));
select pg_temp.check('worked example: 31, 33, 35, then +0 and +0: never above the stored 35 (stored limit untouched)',
  (select array_agg((r->>'limit')::numeric order by step) from c1 where step >= 5) = array[31, 33, 35, 35, 35]::numeric[]
  and (select array_agg((r->>'earned')::numeric order by step) from c1 where step >= 5) = array[2, 2, 2, 0, 0]::numeric[]
  and pg_temp.cs(301) = 35 and pg_temp.lim(301, '2026-12-24 12:00+08', false) = 35, (select jsonb_agg(r order by step)::text from c1 where step >= 5));
select pg_temp.check('worked example (fix round 2026-11-30, spec 6f): quest bumps ARE charged to the tier''s 30-day number (one limit_budget_extras row of kind quest per bump above 0: five, $10 = tier 4''s month), though they never raise the stored limit; 7 completions recorded',
  (select count(*) = 5 and sum(amount) = 10 and bool_and(kind = 'quest') from public.limit_budget_extras where user_id = pg_temp.u(301))
  and (select count(*) = 7 and sum(bump) = 10 from public.pace_quest_completions where user_id = pg_temp.u(301)));
-- after her next loan the base is that loan
select pg_temp.paid(3013, 301, 29, '2026-12-24 10:00+08', 1);                   -- borrowed 29, repaid early 12-25: two early in 30 days
select pg_temp.check('after the next early repayment (a $29 loan): the paced limit is 29 again (bumps start over), level 2',
  pg_temp.lim(301, '2026-12-25 12:00+08') = 29 and pg_temp.lvl(301, '2026-12-25 12:00+08') = 2);
create temp table c2a as select pg_temp.done(301, 'quiz', '2026-12-26 11:00+08') as r;      -- 71 hours after the last quest (12-23 12:00)
create temp table c2 as select pg_temp.done(301, 'quiz', '2026-12-26 12:30+08') as r;       -- 72.5 hours
select pg_temp.check('level 2: cooldown 72 hours (refused at 71 hours, done at 72.5); the +$1 is cut to +$0 because the five bumps above used tier 4''s $10 for these 30 days (spec 6f: bumps never exceed the month)',
  (select r->>'reason' = 'not_available' and (r->>'opens_at')::timestamptz = '2026-12-26 12:00+08' from c2a)
  and (select r->>'ok' = 'true' and (r->>'earned')::numeric = 0 and (r->>'limit')::numeric = 29 from c2)
  and (select note = 'month' from public.pace_quest_completions where user_id = pg_temp.u(301) and created_at = '2026-12-26 12:30+08'),
  (select r::text from c2a) || (select r::text from c2));

-- no saved request at all: the quest itself keeps level 1, so what she earned does not vanish after the first day
select pg_temp.mk(302, '20_25k', 35);
select pg_temp.paid(3021, 302, 25, '2026-12-10 10:00+08', 1);                   -- repaid early 12-11 10:00, never asked again
create temp table c3pre as select pg_temp.done(302, 'chomp3', '2026-12-11 11:00+08') as r;      -- before the form was ever opened: nothing on offer
select pg_temp.form(302, '2026-12-11 11:30+08');
create temp table c3 as select pg_temp.done(302, 'chomp3', '2026-12-11 12:00+08') as r;
select pg_temp.check('a quest is on offer only once level 1 is established (form opened): refused before, done after; 48 hours later the limit is still 27 and the next quest is on offer',
  (select r->>'reason' = 'not_available' from c3pre) and (select (r->>'limit')::numeric = 27 from c3)
  and pg_temp.lim(302, '2026-12-13 12:00+08', false) = 27
  and app_private.pace_quest_at(pg_temp.u(302), '2026-12-13 12:00+08', false)->>'id' = 'quiz'
  and (app_private.pace_quest_at(pg_temp.u(302), '2026-12-13 12:00+08', false)->>'available')::boolean,
  (select r::text from c3pre) || app_private.pace_quest_at(pg_temp.u(302), '2026-12-13 12:00+08', false)::text);
select pg_temp.mk(303, '20_25k', 35);
select pg_temp.paid(3031, 303, 25, '2026-12-10 10:00+08', 1);
select pg_temp.check('accepted: one early repayment, and they never opened the app or asked within the 24 hours: at +25 hours they are at level 0 (stored 35)',
  pg_temp.lim(303, '2026-12-12 11:00+08') = 35 and pg_temp.lvl(303, '2026-12-12 11:00+08', true) = 0
  and app_private.pace_refresh_at(pg_temp.u(303), '2026-12-12 11:00+08', true, 'view') = 0 and not exists (select 1 from public.pace_state where user_id = pg_temp.u(303)));
-- the escape: repaid early, looked at +10 minutes ($25), did no quest, waits a day to take $35
select pg_temp.mk(304, '20_25k', 35);
select pg_temp.paid(3041, 304, 25, '2026-12-10 10:00+08', 1);                   -- repaid early 12-11 10:00
create temp table c5 as select app_private.pace_refresh_at(pg_temp.u(304), '2026-12-11 10:10+08', true, 'view') as lvl;
select pg_temp.check('escape closed: a look at +10 minutes establishes level 1 (state row, history "view")',
  (select lvl = 1 from c5) and (select level = 1 and established_early_at = '2026-12-11 10:00+08' from public.pace_state where user_id = pg_temp.u(304))
  and exists (select 1 from public.pace_level_history where user_id = pg_temp.u(304) and reason = 'view' and to_level = 1));
select pg_temp.check('escape closed: at +25 hours, +3 days and +29 days the limit is still 25 (asking or not), with no request saved and no quest done',
  pg_temp.lim(304, '2026-12-12 11:00+08') = 25 and pg_temp.lim(304, '2026-12-12 11:00+08', false) = 25 and pg_temp.lvl(304, '2026-12-14 10:00+08') = 1
  and pg_temp.lim(304, '2027-01-09 10:00+08') = 25);
create temp table c6 as select pg_temp.done(304, 'chomp3', '2026-12-12 11:30+08') as r;
select pg_temp.check('escape closed: the quest at +25.5 hours still works: earned 2, limit 27', (select (r->>'earned')::numeric = 2 and (r->>'limit')::numeric = 27 from c6), (select r::text from c6));
select pg_temp.mk(305, '20_25k', 35);
select pg_temp.paid(3051, 305, 25, '2026-12-10 10:00+08', 1);
create temp table c7 as select app_private.pace_refresh_at(pg_temp.u(305), '2026-12-11 10:10+08', true, 'view') as lvl;
select pg_temp.check('established level 1 ends when its early repayment leaves the 30-day window: exactly 30 days later still 25, a second later the stored 35',
  pg_temp.lim(305, '2027-01-10 10:00:00+08') = 25 and pg_temp.lim(305, '2027-01-10 10:00:01+08') = 35 and pg_temp.lvl(305, '2027-01-10 10:00:01+08', true) = 0);
select pg_temp.paid(3052, 305, 25, '2026-12-12 10:00+08', 16);                  -- next loan held into its second half (repaid 12-28)
select pg_temp.check('established level 1 ends when a loan is held into its second half: level 0, the stored 35, from that repayment on',
  pg_temp.lvl(305, '2026-12-27 10:00+08') = 1 and pg_temp.lvl(305, '2026-12-28 11:00+08', true) = 0 and pg_temp.lim(305, '2026-12-28 11:00+08') = 35);
select pg_temp.mk(306, '20_25k', 35);
select pg_temp.paid(3061, 306, 25, '2026-12-10 10:00+08', 1);
create temp table c8 as select app_private.pace_refresh_at(pg_temp.u(306), '2026-12-11 10:10+08', true, 'view') as a;
select pg_temp.paid(3062, 306, 25, '2026-12-12 10:00+08', 1);                   -- a second early repayment 12-13: level 2
create temp table c9 as select app_private.pace_refresh_at(pg_temp.u(306), '2026-12-13 11:00+08', true, 'view') as b;
select pg_temp.check('a newer early repayment moves the established mark to it; when the first leaves the window, level 1 rests on the second (still paced)',
  (select b = 2 from c9) and (select established_early_at = '2026-12-13 10:00+08' from public.pace_state where user_id = pg_temp.u(306))
  and pg_temp.lvl(306, '2027-01-11 10:00+08') = 1 and pg_temp.lvl(306, '2027-01-12 10:00:01+08') = 0);
-- ════ D. the caps ════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.mk(401, '20_25k', 26);                                           -- stored 26, last loan 25: only $1 of room
select pg_temp.paid(4011, 401, 25, '2026-12-10 10:00+08', 1);
select pg_temp.form(401, '2026-12-11 11:00+08');
create temp table d1 as select pg_temp.done(401, 'chomp3', '2026-12-11 12:00+08') as r;
select pg_temp.check('cap: never past the stored limit (+2 becomes +1, 25 -> 26)', (select (r->>'earned')::numeric = 1 and (r->>'limit')::numeric = 26 from d1), (select r::text from d1));
select pg_temp.mk(402, 'under_200', 50);                                        -- frozen above the g2 top (ceiling = 50 = stored)
select pg_temp.paid(4021, 402, 40, '2026-11-20 10:00+08', 1); select pg_temp.paid(4022, 402, 40, '2026-12-10 10:00+08', 1);
create temp table d2 as select pg_temp.done(402, 'chomp3', '2026-12-11 12:00+08') as r;
select pg_temp.check('a quest bump is charged to the 30-day number (g2, level 2: +1, 40 -> 41, "used" 0 -> 1)',
  (select (r->>'earned')::numeric = 1 from d2) and app_private.spin_budget_used(pg_temp.u(402), '2026-12-11 13:00+08', null, true) = 1, (select r::text from d2));
select pg_temp.mk(403, '20_25k', 30);                                           -- tier 4: 10 a month
select pg_temp.paid(4031, 403, 20, '2026-12-10 10:00+08', 1);
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, created_at) values (pg_temp.l(4032), pg_temp.u(403), 5, 'Cancelled', '2026-12-11 11:00+08');
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(403), null, 4, 0, 26, 30, '2026-12-05 10:00+08', '2026-12-05 10:00+08', false, 'full');   -- $4 of the month used
create temp table d3 as select pg_temp.done(403, 'chomp3', '2026-12-11 12:00+08') as r;
create temp table d4 as select pg_temp.done(403, 'quiz', '2026-12-13 12:00+08') as r;
select pg_temp.check('tier 4 with $4 of the month already used by a spin: quests earn their +2 while the month has room (20 -> 22 -> 24); "used" 4 -> 8',
  (select (r->>'earned')::numeric = 2 and (r->>'limit')::numeric = 22 from d3) and (select (r->>'earned')::numeric = 2 and (r->>'limit')::numeric = 24 from d4)
  and app_private.spin_budget_used(pg_temp.u(403), '2026-12-13 13:00+08', null, true) = 8, (select r::text from d3) || (select r::text from d4));
-- with the game lucky try: both count as used; only the game win may go $2 over
-- (D3, 2026-11-30: a win is only earned with a COUNTED repayment in the last 30 days, so they get one: a
-- loan at their full $30, held into its second half and paid on time on 2026-12-08, before the early one.
-- It is first in time and not early, so the pace level and the paced limit are what they were.)
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, repayment_status, repaid_at, created_at)
values (pg_temp.l(4039), pg_temp.u(403), 30, 'Lent', '2026-11-20 10:00+08', '2026-12-10 10:00+08', 'Paid', '2026-12-08 10:00+08', '2026-11-20 09:00+08');
insert into public.chomp_sessions (user_id, started_at, last_level) values (pg_temp.u(403), '2026-12-14 11:00+08', 3);
create temp table d5 as select d, app_private.game_lucky_try_at(pg_temp.u(403), null, d, 0) as r from (values
  (timestamptz '2026-12-14 12:00+08'), ('2026-12-15 12:00+08')) v(d);
create temp table d6 as select pg_temp.done(403, 'chomp3', '2026-12-16 12:00+08') as r;
select pg_temp.check('quests + game wins: game wins raise the STORED limit and count as used (30 -> 32); with the spin 4 and the quests 4 the month is full (used 10)',
  pg_temp.cs(403) = 32 and app_private.spin_budget_used(pg_temp.u(403), '2026-12-15 13:00+08', null, true) = 10, (select jsonb_agg(r)::text from d5));
select pg_temp.check('quests + game wins: the next quest earns +0 (the month is used up: spec 6f); the paced limit did not move with the game wins (24)',
  (select r->>'ok' = 'true' and (r->>'earned')::numeric = 0 and (r->>'limit')::numeric = 24 from d6) and pg_temp.lim(403, '2026-12-16 13:00+08') = 24, (select r::text from d6));
select pg_temp.mk(404, '20_25k', 30);
select pg_temp.paid(4041, 404, 20, '2026-12-10 10:00+08', 1);
select pg_temp.form(404, '2026-12-11 11:00+08');
create temp table d7 as select pg_temp.done(404, 'chomp3', '2026-12-11 12:00+08') as r;                       -- quest +2: used 2
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, repayment_status, repaid_at, created_at)
  values (pg_temp.l(4042), pg_temp.u(404), 30, 'Lent', '2026-12-11 13:00+08', '2026-12-21 13:00+08', 'Paid', '2026-12-18 13:00+08', '2026-12-11 12:30+08');
create temp table d8 as select app_private.apply_loan_progression_at(pg_temp.l(4042), 'full', 30, null, null, '2026-12-18 13:00+08') as r;
select pg_temp.check('a quest bump IS "used" (spec 6f): a held loan afterwards gets what is left of tier 4''s $10 month, +8 (30 -> 38)',
  (select (r->>'earned')::numeric = 2 from d7) and (select (r->>'to_limit')::numeric = 38 from d8) and pg_temp.cs(404) = 38, (select r::text from d8));
select pg_temp.mk(405, '20_25k', 35);
select pg_temp.paid(4051, 405, 25, '2026-12-01 10:00+08', 1); select pg_temp.paid(4052, 405, 25, '2026-12-03 10:00+08', 1); select pg_temp.paid(4053, 405, 25, '2026-12-05 10:00+08', 1);
create temp table d9 as select pg_temp.done(405, 'chomp3', '2026-12-11 12:00+08') as r;
select pg_temp.check('level 3: the quest can be done but the limit does not move (+0); the next one opens 72 hours later',
  (select r->>'ok' = 'true' and (r->>'earned')::numeric = 0 and (r->>'limit')::numeric = 25 and (r->>'next_opens_at')::timestamptz = '2026-12-14 12:00+08' from d9), (select r::text from d9));
select pg_temp.check('level 3 reward: the quest counts as a game day for the luck meter (one checked session that day); no Moo-Spin ticket here (that system is not in this test database)',
  (select (r->>'luck_day')::boolean and not (r->>'spin_ticket')::boolean from d9)
  and (app_private.game_luck(pg_temp.u(405), '2026-12-11 13:00+08')->>'days')::int = 1
  and not ((select r from d1) ? 'luck_day'), (select r::text from d9));

-- ════ E. who is left alone ═══════════════════════════════════════════════════════════════════════════════
select pg_temp.mk(501, '20_25k', 35, 'approved', '2026-08-15+07');              -- joined before 2026-09-01
select pg_temp.mk(502, '20_25k', 35); insert into public.borrower_limit_ceilings (user_id, ceiling_usd) values (pg_temp.u(502), 60);   -- team-set top
select pg_temp.mk(503, '20_25k', 35);                                           -- nobody special: paced
select pg_temp.paid(5000 + i, 501, 25, timestamptz '2026-12-01 10:00+08' + i * interval '2 days', 1) from generate_series(1, 3) i;
select pg_temp.paid(5010 + i, 502, 25, timestamptz '2026-12-01 10:00+08' + i * interval '2 days', 1) from generate_series(1, 3) i;
select pg_temp.paid(5020 + i, 503, 25, timestamptz '2026-12-01 10:00+08' + i * interval '2 days', 1) from generate_series(1, 3) i;
select pg_temp.check('legacy joiners and team-set tops are untouched: level 0, limit 35, no quest; the same history for anyone else is level 3, limit 25',
  pg_temp.lvl(501, (select n from t), true) = 0 and pg_temp.lim(501, (select n from t)) = 35 and app_private.pace_quest_at(pg_temp.u(501), (select n from t), true) is null
  and pg_temp.lvl(502, (select n from t), true) = 0 and pg_temp.lim(502, (select n from t)) = 35
  and pg_temp.lvl(503, (select n from t), true) = 3 and pg_temp.lim(503, (select n from t)) = 25);
update public.pace_settings set mode = 'test', test_users = array[pg_temp.u(503)];
select pg_temp.check('mode test: only the listed users are paced', pg_temp.lvl(503, (select n from t)) = 3 and pg_temp.lvl(101, (select n from t)) = 0 and pg_temp.lim(101, (select n from t)) = 35);
update public.pace_settings set mode = 'off';
select pg_temp.check('switched off again: at once back to the stored limit for everyone, earned bumps and history kept',
  pg_temp.lim(503, (select n from t)) = 35 and pg_temp.lim(301, (select n from t)) = 35 and exists (select 1 from public.pace_quest_completions));
update public.pace_settings set mode = 'all', test_users = '{}';
select pg_temp.mk(504, '20_25k', 35);
select pg_temp.check('no loan repaid yet: level 0, the stored limit', pg_temp.lvl(504, (select n from t), true) = 0 and pg_temp.lim(504, (select n from t)) = 35);

-- ════ F. the borrower's own calls: proof is checked on the server ════════════════════════════════════════
-- Dated relative to now(): these functions read the real clock.
select pg_temp.mk(601, '20_25k', 35);
update public.users set account_status = 'active' where id = pg_temp.u(601);
select pg_temp.paid(6011, 601, 25, now() - interval '30 hours', 1);                              -- repaid early 6 hours ago
insert into public.chomp_sessions (id, user_id, started_at, last_level, last_level_at) values
  (pg_temp.l(6001), pg_temp.u(601), now() - interval '20 minutes', 2, now() - interval '10 minutes'),   -- only level 2
  (pg_temp.l(6002), pg_temp.u(601), now() - interval '5 hours', 3, now() - interval '4 hours'),         -- level 3, but 4 hours ago
  (pg_temp.l(6003), pg_temp.u(601), now() - interval '20 minutes', 3, now() - interval '5 minutes'),    -- good
  (pg_temp.l(6004), pg_temp.u(503), now() - interval '20 minutes', 3, now() - interval '5 minutes');    -- someone else's
create temp table f1 (step text, r jsonb);
grant all on f1 to authenticated;
set role authenticated;
select pg_temp.as_user(pg_temp.u(601));
insert into f1 select 'look', public.my_pace();
insert into f1 select 'look_state', to_jsonb(pg_temp.state_rows(601));
insert into f1 select 'chomp_before_form', public.pace_complete_chomp(pg_temp.l(6003));
insert into f1 select 'pace', public.my_pace(true);
insert into f1 select 'quiz_first', public.pace_quiz_start();
insert into f1 select 'chomp_level2', public.pace_complete_chomp(pg_temp.l(6001));
insert into f1 select 'chomp_old', public.pace_complete_chomp(pg_temp.l(6002));
insert into f1 select 'chomp_other', public.pace_complete_chomp(pg_temp.l(6004));
insert into f1 select 'chomp_good', public.pace_complete_chomp(pg_temp.l(6003));
insert into f1 select 'chomp_again', public.pace_complete_chomp(pg_temp.l(6003));
insert into f1 select 'pace_after', public.my_pace();
reset role;
select pg_temp.check('M1: nothing my_pace or the quest functions answer carries a tier (no tier / group key, no tier id, no tier name), ' || count(*) || ' answers',
  count(*) >= 10 and not exists (select 1 from f1 x where x.r::text ~* '"[^"]*(tier|group)[^"]*"\s*:' or x.r::text ~ '"name"\s*:' or x.r::text ~ '"(g[1-5]|NO LOAN|STARTER|CORE|GROWTH|PRIME)"'),
  (select string_agg(x.step || ': ' || left(x.r::text, 160), ' | ') from f1 x where x.r::text ~* 'tier|group')) from f1;
select pg_temp.check('M-A: LOOKING (my_pace() plain, 6 hours after an early repayment) writes nothing and establishes nothing: the stored limit, no quest, no state, no quest can be done',
  (select r = jsonb_build_object('limit', 35, 'quest', null) from f1 where step = 'look') and (select r = to_jsonb(0) from f1 where step = 'look_state')
  and (select r->>'reason' = 'not_available' from f1 where step = 'chomp_before_form'), (select jsonb_agg(r)::text from f1 where step in ('look', 'look_state', 'chomp_before_form')));
select pg_temp.check('M-A: OPENING THE REQUEST FORM (my_pace(true)) inside the 24 hours: the paced limit and the quest on offer, and nothing else (no level, no stored limit)',
  (select r = jsonb_build_object('limit', 25, 'quest', jsonb_build_object('id', 'chomp3', 'kind', 'chomp', 'available', true, 'opens_at', null)) from f1 where step = 'pace'),
  (select r::text from f1 where step = 'pace'));
select pg_temp.check('my_pace(true) itself saves it: level 1 established for their early repayment (so it holds after the 24 hours)',
  (select level = 1 and established_early_at = (select repaid_at from public.loans where id = pg_temp.l(6011)) from public.pace_state where user_id = pg_temp.u(601)));
select pg_temp.check('the quiz cannot be started while the quest on offer is Shark Chomp', (select r->>'reason' = 'not_available' from f1 where step = 'quiz_first'));
select pg_temp.check('chomp quest: a session at level 2, a level 3 from 4 hours ago and someone else''s session prove nothing',
  (select bool_and(r->>'reason' = 'not_proven') from f1 where step in ('chomp_level2', 'chomp_old', 'chomp_other')), (select jsonb_agg(r)::text from f1));
select pg_temp.check('chomp quest: their own fresh level-3 session: earned 2, limit 27; the same session a second time earns nothing',
  (select r->>'ok' = 'true' and (r->>'earned')::numeric = 2 and (r->>'limit')::numeric = 27 and r ? 'next_opens_at' from f1 where step = 'chomp_good')
  and (select r->>'ok' = 'false' from f1 where step = 'chomp_again')
  and (select (r->>'limit')::numeric = 27 and r->'quest'->>'id' = 'quiz' and not (r->'quest'->>'available')::boolean and r->'quest'->>'opens_at' is not null from f1 where step = 'pace_after'),
  (select jsonb_agg(r)::text from f1 where step in ('chomp_good', 'chomp_again', 'pace_after')));
select pg_temp.check('the answers to the app never carry the level or the rules',
  (select bool_and(r::text !~* 'level|pace|slow|cooldown|bump') from f1));
-- the quiz, 48 hours later (the cooldown is moved back by hand)
update public.pace_state set last_quest_at = now() - interval '49 hours' where user_id = pg_temp.u(601);
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, created_at) values (pg_temp.l(6012), pg_temp.u(601), 5, 'Cancelled', now() - interval '5 hours');   -- so level 1 stays
create temp table f2 (step text, r jsonb);
grant all on f2 to authenticated;
set role authenticated;
insert into f2 select 'start1', public.pace_quiz_start();
insert into f2 select 'reload', public.pace_quiz_start();                       -- the page is loaded again before answering
insert into f2 select 'wrong', public.pace_quiz_answer(((select r from f2 where step = 'start1')->>'attempt')::uuid, pg_temp.answers((select r from f2 where step = 'start1'), true));
insert into f2 select 'wrong_again', public.pace_quiz_answer(((select r from f2 where step = 'start1')->>'attempt')::uuid, pg_temp.answers((select r from f2 where step = 'start1')));
insert into f2 select 'start2', public.pace_quiz_start();
insert into f2 select 'short', public.pace_quiz_answer(((select r from f2 where step = 'start2')->>'attempt')::uuid, (pg_temp.answers((select r from f2 where step = 'start2')))[1:2]);
insert into f2 select 'right', public.pace_quiz_answer(((select r from f2 where step = 'start2')->>'attempt')::uuid, pg_temp.answers((select r from f2 where step = 'start2')));
insert into f2 select 'start3', public.pace_quiz_start();
reset role;
select pg_temp.check('quiz: three questions with their options, and never which option is right',
  (select r->>'ok' = 'true' and jsonb_array_length(r->'questions') = 3
          and (select bool_and((select bool_and(k in ('id', 'question', 'options')) from jsonb_object_keys(q) k)) from jsonb_array_elements(r->'questions') q)
          and r::text !~* 'correct' from f2 where step = 'start1'), (select r::text from f2 where step = 'start1'));
select pg_temp.check('quiz: a reload before answering returns the SAME attempt and questions and burns no try (one attempt row so far counted)',
  (select a.r->>'attempt' = b.r->>'attempt' and a.r->'questions' = b.r->'questions' from f2 a, f2 b where a.step = 'start1' and b.step = 'reload')
  and (select r->>'attempt' <> (select r->>'attempt' from f2 where step = 'start1') from f2 where step = 'start2')
  and (select count(*) = 2 from public.pace_quiz_attempts where user_id = pg_temp.u(601)),
  (select count(*)::text from public.pace_quiz_attempts where user_id = pg_temp.u(601)));
select pg_temp.check('quiz: one wrong answer fails the attempt, and an attempt is answered only once',
  (select r->>'reason' = 'wrong' and not (r ? 'right') from f2 where step = 'wrong') and (select r->>'reason' = 'not_proven' from f2 where step = 'wrong_again'), (select jsonb_agg(r)::text from f2 where step like 'wrong%'));
select pg_temp.check('quiz: a second try the same day; too few answers prove nothing; all three right: earned 2, limit 29',
  (select r->>'reason' = 'not_proven' from f2 where step = 'short')
  and (select r->>'ok' = 'true' and (r->>'earned')::numeric = 2 and (r->>'limit')::numeric = 29 from f2 where step = 'right'), (select jsonb_agg(r)::text from f2 where step in ('short', 'right')));
select pg_temp.check('quiz: after it is done the quiz is not on offer again (cooldown, then the other quest)', (select r->>'reason' = 'not_available' from f2 where step = 'start3'));
select pg_temp.mk(602, '20_25k', 35);
select pg_temp.paid(6021, 602, 25, now() - interval '30 hours', 1);
update public.pace_quests set active = false where id = 'chomp3';
create temp table f3 (step int, r jsonb);
grant all on f3 to authenticated;
set role authenticated;
select pg_temp.as_user(pg_temp.u(602));
do $$
declare i int; r jsonb;
begin
  perform public.my_pace(true);          -- they open the request form: level 1 is established
  for i in 1..4 loop
    r := public.pace_quiz_start();
    insert into f3 values (i, r);
    if r->>'ok' = 'true' then perform public.pace_quiz_answer((r->>'attempt')::uuid, pg_temp.answers(r, true)); end if;   -- a wrong answer each time
  end loop;
end $$;
reset role;
update public.pace_quests set active = true where id = 'chomp3';
select pg_temp.check('quiz: at most 3 answered tries in any 24 hours (and the answer to a wrong try never says how many were right)', (select count(*) filter (where r->>'ok' = 'true') = 3 from f3) and (select r->>'reason' = 'tries_used' from f3 where step = 4)
  and (select count(distinct r->>'attempt') = 3 from f3 where r->>'ok' = 'true'));
select pg_temp.check('with only one active quest it is offered again (rotation needs two)',
  (select bool_and(r->>'ok' = 'true') from f3 where step <= 3));
select pg_temp.check('grants: the app can call my_pace and the three quest calls; it cannot reach the tables, the level, or the internal completion',
  has_function_privilege('authenticated', 'public.my_pace(boolean)', 'execute') and has_function_privilege('authenticated', 'public.pace_complete_chomp(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.pace_quiz_start()', 'execute') and has_function_privilege('authenticated', 'public.pace_quiz_answer(uuid, integer[])', 'execute')
  and not has_function_privilege('authenticated', 'app_private.pace_complete_at(uuid, text, uuid, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.pace_level_at(uuid, timestamptz, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.my_pace(boolean)', 'execute')
  and not has_table_privilege('authenticated', 'public.pace_quiz_questions', 'select') and not has_table_privilege('authenticated', 'public.pace_state', 'select')
  and not has_table_privilege('authenticated', 'public.pace_settings', 'select'));
insert into public.test_admins values (pg_temp.u(98)) on conflict do nothing;
insert into public.users (id, created_at) values (pg_temp.u(98), '2026-01-01+07') on conflict do nothing;
create temp table f4 (step text, r jsonb, failed boolean);
grant all on f4 to authenticated;
set role authenticated;
do $$ begin perform public.admin_pace(pg_temp.u(601)); insert into f4 values ('borrower', null, false);
exception when insufficient_privilege then insert into f4 values ('borrower', null, true); end $$;
select pg_temp.as_user(pg_temp.u(98));
insert into f4 select 'admin', public.admin_pace(pg_temp.u(601)), false;
reset role;
select pg_temp.check('admin_pace: for admins only; shows mode, level, stored and paced limit, quests done and the level history',
  (select failed from f4 where step = 'borrower')
  and (select r->>'mode' = 'all' and (r->>'level')::int = 1 and (r->>'stored_limit')::numeric = 35 and (r->>'paced_limit')::numeric = 29
          and jsonb_array_length(r->'quests_done') = 2 and jsonb_array_length(r->'history') >= 1 and r->>'last_quest' = 'quiz' from f4 where step = 'admin'),
  (select r::text from f4 where step = 'admin'));

-- ════ G. the request gate (the borrower's own insert) ════════════════════════════════════════════════════
select pg_temp.mk(701, '20_25k', 35);
select pg_temp.paid(7011, 701, 25, now() - interval '30 hours', 1);                               -- repaid early 6 hours ago
select pg_temp.mk(702, '20_25k', 35);
select pg_temp.paid(7021, 702, 25, now() - interval '20 days', 16);                               -- held into the second half: level 0
select pg_temp.mk(703, '20_25k', 35, 'approved', '2026-08-15+07');                                -- legacy, repays early
select pg_temp.paid(7031, 703, 25, now() - interval '30 hours', 1);
select set_config('request.jwt.claims', '{"role":"authenticated"}', false);
set role authenticated;
select pg_temp.ask('paced 25 asks 35', 701, 35);
select pg_temp.ask('paced 25 asks 25.01', 701, 25.01);
select pg_temp.ask('paced 25 asks 20', 701, 20);
select pg_temp.ask('paced 25, 20 in use, asks 6', 701, 6);
select pg_temp.ask('paced 25, 20 in use, asks 5', 701, 5);
select pg_temp.ask('held loan asks 35', 702, 35);
select pg_temp.ask('legacy asks 35', 703, 35);
reset role;
select set_config('request.jwt.claims', '', false);
select pg_temp.check('request gate: stored 35, paced 25: 35 and 25.01 are refused, 20 is accepted, then 6 more is refused and 5 more accepted',
  (select failed from asks where name = 'paced 25 asks 35') and (select failed from asks where name = 'paced 25 asks 25.01')
  and (select not failed from asks where name = 'paced 25 asks 20') and (select failed from asks where name = 'paced 25, 20 in use, asks 6')
  and (select not failed from asks where name = 'paced 25, 20 in use, asks 5'),
  (select string_agg(name || ':' || coalesce(msg, 'ok'), ' | ' order by name) from asks where name like 'paced 25%'));
select pg_temp.check('request gate: the refusal reads like the ordinary limit message (their paced limit as "limit"), with no word about pace',
  (select msg like 'loans: request exceeds available credit ($35 requested, $0 already in use, $25 limit)' and msg !~* 'pace|slow|level' from asks where name = 'paced 25 asks 35'),
  (select msg from asks where name = 'paced 25 asks 35'));
select pg_temp.check('request gate: a borrower who held their loan, and a legacy borrower, ask for the whole stored limit',
  (select not failed from asks where name = 'held loan asks 35') and (select not failed from asks where name = 'legacy asks 35'),
  (select string_agg(name || ':' || coalesce(msg, 'ok'), ' | ') from asks where name in ('held loan asks 35', 'legacy asks 35')));
select pg_temp.check('request gate: asking stores the level (state + history "request") for the paced borrower only',
  (select level = 1 from public.pace_state where user_id = pg_temp.u(701))
  and exists (select 1 from public.pace_level_history where user_id = pg_temp.u(701) and reason = 'request' and to_level = 1)
  and not exists (select 1 from public.pace_state where user_id in (pg_temp.u(702), pg_temp.u(703))));
-- the escape through the real gate: early repayment 25 hours ago, the app was opened 10 minutes after it
select pg_temp.mk(706, '20_25k', 35);
select pg_temp.paid(7061, 706, 25, now() - interval '49 hours', 1);
select app_private.pace_refresh_at(pg_temp.u(706), now() - interval '25 hours' + interval '10 minutes', true, 'view');
select pg_temp.mk(707, '20_25k', 35);                                                              -- the same, but never opened the app
select pg_temp.paid(7071, 707, 25, now() - interval '49 hours', 1);
select set_config('request.jwt.claims', '{"role":"authenticated"}', false);
set role authenticated;
select pg_temp.ask('escape: asks 35 at +25h', 706, 35);
select pg_temp.as_user(pg_temp.u(706));
create temp table g7 as select public.my_pace() as r;
select pg_temp.ask('escape: asks 25 at +25h', 706, 25);
select pg_temp.ask('never looked: asks 35 at +25h', 707, 35);
reset role;
select set_config('request.jwt.claims', '', false);
select pg_temp.check('escape closed at the gate: looked at +10 minutes, asks $35 at +25 hours: refused; the app shows 25 and a quest; $25 is accepted',
  (select failed and msg like '%$25 limit%' from asks where name = 'escape: asks 35 at +25h') and (select (r->>'limit')::numeric = 25 and (r->'quest'->>'available')::boolean from g7)
  and (select not failed from asks where name = 'escape: asks 25 at +25h'), (select msg from asks where name = 'escape: asks 35 at +25h') || (select r::text from g7));
select pg_temp.check('accepted: never opened the app or asked within the 24 hours: $35 at +25 hours goes through (level 0)',
  (select not failed from asks where name = 'never looked: asks 35 at +25h'), (select msg from asks where name = 'never looked: asks 35 at +25h'));
select pg_temp.mk(704, '20_25k', 35);
select pg_temp.check('server-side writers (no borrower claim) are not gated, as in the existing gate',
  (select count(*) = 1 from (select pg_temp.paid(7041, 704, 25, now() - interval '30 hours', 1)) x));
insert into public.loans (id, borrower_user_id, loan_amount, loan_status) values (pg_temp.l(7042), pg_temp.u(704), 35, 'Requested');
select pg_temp.check('... a service insert of 35 for a paced borrower goes through', exists (select 1 from public.loans where id = pg_temp.l(7042)));
-- repaying saves the level too (the after-repaid trigger)
select pg_temp.mk(705, '20_25k', 35);
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, created_at) values
  (pg_temp.l(7051), pg_temp.u(705), 25, 'Lent', now() - interval '3 days', now() + interval '27 days', now() - interval '3 days'),
  (pg_temp.l(7052), pg_temp.u(705), 25, 'Lent', now() - interval '2 days', now() + interval '28 days', now() - interval '2 days');
update public.loans set repayment_status = 'Paid', repaid_at = now() - interval '1 day' where id = pg_temp.l(7051);
update public.loans set repayment_status = 'Paid', repaid_at = now() - interval '1 hour' where id = pg_temp.l(7052);
select pg_temp.check('a repayment saves the new level: two early repayments -> level 2 in state, history reason "repaid", first_level2_at set',
  (select level = 2 and first_level2_at is not null from public.pace_state where user_id = pg_temp.u(705))
  and exists (select 1 from public.pace_level_history where user_id = pg_temp.u(705) and reason = 'repaid' and to_level = 2));

-- ════ I. growth while paced (review 5, S-A): the real insert trigger, so loans are dated relative to now() ══
-- A loan asked for now (the trigger saves the paced limit on it), then "aged": funded p_funded_ago ago, due
-- 30 days after funding, repaid p_repaid_ago ago, requested 2 hours after p_after (their last early repayment).
create or replace function pg_temp.aged(n int, p int, p_amount numeric, p_funded_ago interval, p_repaid_ago interval, p_after timestamptz) returns void language plpgsql as $$
begin
  insert into public.loans (id, borrower_user_id, loan_amount) values (pg_temp.l(n), pg_temp.u(p), p_amount);
  update public.loans set loan_status = 'Lent', funded_at = now() - p_funded_ago, due_date = now() - p_funded_ago + interval '30 days',
    repayment_status = 'Paid', repaid_at = now() - p_repaid_ago, created_at = p_after + interval '2 hours' where id = pg_temp.l(n);
end $$;
-- The growth step for that loan, with whichever kind the database's rule for it is (the dates move with now()).
create or replace function pg_temp.grow(n int, p int, p_at timestamptz) returns jsonb language plpgsql as $$
declare r jsonb; v_cs numeric := pg_temp.cs(p);
begin
  r := app_private.apply_loan_progression_at(pg_temp.l(n), 'step', v_cs, v_cs + 10, null, p_at);
  if r->>'status' = 'changed' and r->>'reason' = 'rule' then
    r := app_private.apply_loan_progression_at(pg_temp.l(n), case when r->>'rule' = 'spin' then 'spin' else 'full' end, v_cs, null, 2, p_at);
  end if;
  return r;
end $$;
-- G-flow: g4, stored 25, two early repayments (level 2), then a +1 on the stored limit (26): a gap of $1.
select pg_temp.mk(801, '20_25k', 25);
select pg_temp.paid(8011, 801, 25, now() - interval '21 days', 1); select pg_temp.paid(8012, 801, 25, now() - interval '19 days', 1);
update public.users set cs = 26 where id = pg_temp.u(801);
create temp table i1 as select pg_temp.lvl(801, now()) as lvl, pg_temp.lim(801, now()) as lim;
select pg_temp.aged(8013, 801, 25, interval '16 days', interval '10 minutes', (select repaid_at from public.loans where id = pg_temp.l(8012)));
create temp table i2 as select limit_when_requested as lwr, (select r.paced_limit from public.loan_pace_requests r where r.loan_id = loans.id) as paced, pg_temp.grow(8013, 801, now()) as r from public.loans where id = pg_temp.l(8013);
select pg_temp.check('S-A G-flow: paced 25 under a stored 26: the request trigger saves the PACED limit on the loan (limit at request 25; the team-only loan_pace_requests row 25)',
  (select lvl = 2 and lim = 25 from i1) and (select lwr = 25 and paced = 25 from i2), (select lwr::text || '/' || coalesce(paced::text, 'null') from i2));
select pg_temp.check('S-A G-flow: that loan, held into its second half, is a full-limit loan; with a gap the STORED limit is not raised (26 stays 26): a catch-up of +1 closes the gap on the paced limit, level 2 -> 1',
  (select r->>'status' = 'none' and r->>'reason' = 'pace' and r->>'pace' = 'catch_up' and (r->>'earned')::numeric = 1 and (r->>'limit')::numeric = 26 from i2)
  and pg_temp.cs(801) = 26 and pg_temp.lim(801, now()) = 26 and pg_temp.lvl(801, now()) = 1
  and (select quest = 'held' and bump = 1 and proof = pg_temp.l(8013) from public.pace_quest_completions where user_id = pg_temp.u(801))
  and not exists (select 1 from public.limit_budget_extras where user_id = pg_temp.u(801)), (select r::text from i2));
select pg_temp.aged(8014, 801, 26, interval '16 days', interval '-1 minutes', (select repaid_at from public.loans where id = pg_temp.l(8012)));
create temp table i3 as select limit_when_requested as lwr, (select r.paced_limit from public.loan_pace_requests r where r.loan_id = loans.id) as paced, pg_temp.grow(8014, 801, now() + interval '2 minutes') as r from public.loans where id = pg_temp.l(8014);
select pg_temp.check('S-A G-flow: the next loan at 26 has NO gap (paced = stored): held into its second half, the stored limit grows exactly as for anyone (+$10, 26 -> 36)',
  (select lwr = 26 and paced is null and r->>'status' = 'applied' and (r->>'to_limit')::numeric = 36 from i3) and pg_temp.cs(801) = 36, (select r::text from i3));
-- B-flow: a budget-group borrower (g2), stored 20, paced 15.
select pg_temp.mk(802, '10_15k', 20);
select pg_temp.paid(8021, 802, 15, now() - interval '21 days', 1); select pg_temp.paid(8022, 802, 15, now() - interval '19 days', 1);
select pg_temp.aged(8023, 802, 15, interval '3 days', interval '1 hour', (select repaid_at from public.loans where id = pg_temp.l(8022)));
create temp table i4 as select pg_temp.grow(8023, 802, now()) as r;
select pg_temp.check('S-A B-flow: g2, stored 20, paced 15: a loan at 15 repaid EARLY (3 days after funding) earns nothing on either limit: the tier rule''s too_early answer comes before the pace engine (fix round 2026-11-30), no stored raise, no catch-up, no spin; level 3',
  (select r->>'status' = 'none' and r->>'reason' = 'too_early' and not (r ? 'pace') from i4)
  and not exists (select 1 from public.pace_quest_completions where proof = pg_temp.l(8023)) and pg_temp.cs(802) = 20 and pg_temp.lim(802, now()) = 15 and pg_temp.lvl(802, now()) = 3
  and not exists (select 1 from public.limit_boost_spins where user_id = pg_temp.u(802)), (select r::text from i4));
select pg_temp.aged(8024, 802, 15, interval '16 days', interval '-1 minutes', (select repaid_at from public.loans where id = pg_temp.l(8022)));
create temp table i5 as select pg_temp.grow(8024, 802, now() + interval '2 minutes') as r;
select pg_temp.check('S-A B-flow: the next loan at 15 HELD into its second half: catch-up capped at the stored limit (+5, paced 15 -> 20), stored unchanged, level 3 -> 2',
  (select r->>'pace' = 'catch_up' and (r->>'earned')::numeric = 5 and (r->>'limit')::numeric = 20 from i5) and pg_temp.cs(802) = 20
  and pg_temp.lim(802, now() + interval '3 minutes') = 20 and pg_temp.lvl(802, now() + interval '3 minutes') = 2, (select r::text from i5));
-- Fix round 2026-11-30 (review, spec 6f): a paced loan held into its second half but repaid AFTER its due day
-- gets no catch-up (the late rule is checked before the pace engine).
select pg_temp.mk(804, '10_15k', 20);
select pg_temp.paid(8041, 804, 15, now() - interval '21 days', 1); select pg_temp.paid(8042, 804, 15, now() - interval '19 days', 1);
select pg_temp.aged(8043, 804, 15, interval '35 days', interval '1 minute', (select repaid_at from public.loans where id = pg_temp.l(8042)));
create temp table i5late as select (select r.paced_limit from public.loan_pace_requests r where r.loan_id = pg_temp.l(8043)) as paced, pg_temp.grow(8043, 804, now()) as r;
select pg_temp.check('review fix: a PACED loan (15 under a stored 20) held into its second half but repaid late: none / late, no catch-up (no held completion), the paced and stored limits stay',
  (select paced = 15 and r->>'status' = 'none' and r->>'reason' = 'late' and not (r ? 'pace') from i5late)
  and not exists (select 1 from public.pace_quest_completions where proof = pg_temp.l(8043)) and pg_temp.cs(804) = 20,
  (select coalesce(paced::text, 'null') || ' ' || r::text from i5late));
select pg_temp.check('review fix (privacy): the paced limit is not a column of public.loans (anyone may read loans); its table is closed to borrowers and anon',
  not exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'loans' and c.column_name like '%pace%')
  and not has_table_privilege('authenticated', 'public.loan_pace_requests', 'select') and not has_table_privilege('anon', 'public.loan_pace_requests', 'select')
  and (select c.relrowsecurity from pg_class c where c.oid = 'public.loan_pace_requests'::regclass));
-- pB4 E2: the path back from level 3. Stored 35, three early loans of 15.
select pg_temp.mk(803, '20_25k', 35);
select pg_temp.paid(8031, 803, 15, now() - interval '25 days', 1); select pg_temp.paid(8032, 803, 15, now() - interval '23 days', 1);
select pg_temp.paid(8033, 803, 15, now() - interval '21 days', 1);
create temp table i6 as select 0 as step, pg_temp.lvl(803, now()) as lvl, pg_temp.lim(803, now()) as lim, null::jsonb as r;
select pg_temp.aged(8034, 803, 15, interval '18 days', interval '2 days', (select repaid_at from public.loans where id = pg_temp.l(8033)));
insert into i6 select 1, null, null, pg_temp.grow(8034, 803, now() - interval '2 days' + interval '1 minute');
update i6 set lvl = pg_temp.lvl(803, now()), lim = pg_temp.lim(803, now()) where step = 1;
select pg_temp.aged(8035, 803, 25, interval '16 days', interval '10 minutes', (select repaid_at from public.loans where id = pg_temp.l(8033)));
insert into i6 select 2, null, null, pg_temp.grow(8035, 803, now());
update i6 set lvl = pg_temp.lvl(803, now()), lim = pg_temp.lim(803, now()) where step = 2;
select pg_temp.check('pB4 E2, the path back: level 3 at 15 -> one held loan: catch-up +10 (25), level 2 -> a second held loan: catch-up +10 (35 = stored), level 1; the stored 35 never moved',
  (select array_agg(lvl order by step) = array[3, 2, 1] and array_agg(lim order by step) = array[15, 25, 35]::numeric[] from i6) and pg_temp.cs(803) = 35,
  (select jsonb_agg(jsonb_build_object('lvl', lvl, 'lim', lim, 'r', r) order by step)::text from i6));
select pg_temp.check('S-A: a catch-up after a held loan (quest held) is not charged to the month (owner question); quest bumps are',
  not exists (select 1 from public.limit_budget_extras e join public.pace_quest_completions c on c.id = e.ref where c.quest = 'held')
  and exists (select 1 from public.limit_budget_extras where kind = 'quest'));

-- ════ J. spec 6j: from pace level 2, tier 2's step, spin and monthly cap, until back at level 0 ════ ════════════════════════════════
select pg_temp.mk(811, '20_25k', 25);                                            -- g4, two early repayments now: level 2
select pg_temp.paid(8111, 811, 25, now() - interval '5 days', 1); select pg_temp.paid(8112, 811, 25, now() - interval '3 days', 1);
create temp table j1 as select 'level2' as step, pg_temp.lvl(811, now()) as lvl, app_private.limit_ceiling(pg_temp.u(811)) as c, app_private.borrower_ceiling_view(pg_temp.u(811)) as v;
select pg_temp.check('6j: a tier 4 fast repayer at level 2: still tier 4, cap 60, limit 25, but treated with tier 2''s numbers (rule_override budget; their app: 3 a month, step 1, the wheel shows +1 only)',
  (select lvl = 2 and c->>'group' = 'g4' and (c->>'ceiling')::numeric = 60 and c->>'rule_override' = 'budget'
          and v->>'mode' = 'budget' and (v->>'budget')::numeric = 3 and (v->>'step')::numeric = 1 and v->'prizes' = '[1]'::jsonb and (v->>'ceiling')::numeric = 60 from j1) and pg_temp.cs(811) = 25, (select c::text || v::text from j1));
select pg_temp.paid(8113, 811, 25, now() - interval '20 days', 19.9); select pg_temp.paid(8114, 811, 25, now() - interval '19 days', 18.9);   -- two loans held into their second half, repaid just now
insert into j1 select 'back', pg_temp.lvl(811, now()), app_private.limit_ceiling(pg_temp.u(811)), app_private.borrower_ceiling_view(pg_temp.u(811));
select pg_temp.check('6j: after two loans held into their second half (level 0): back to tier 4''s own numbers (10 a month, step 10, +3 / +5)',
  (select lvl = 0 and not (c ? 'rule_override') and (v->>'budget')::numeric = 10 and (v->>'step')::numeric = 10 and v->'prizes' = '[3, 5]'::jsonb from j1 where step = 'back'), (select c::text || v::text from j1 where step = 'back'));
select pg_temp.mk(812, '20_25k', 25, 'approved', '2026-08-15+07');               -- legacy, the same two early repayments
select pg_temp.paid(8121, 812, 25, now() - interval '5 days', 1); select pg_temp.paid(8122, 812, 25, now() - interval '3 days', 1);
select pg_temp.check('6j: a legacy borrower with the same history is untouched (no group, no override, the old ceiling)',
  not (app_private.limit_ceiling(pg_temp.u(812)) ? 'rule_override') and app_private.limit_ceiling(pg_temp.u(812))->'group' = 'null'::jsonb
  and app_private.limit_ceiling(pg_temp.u(812)) = app_private.limit_ceiling_legacy(pg_temp.u(812)) || '{"group": null}'::jsonb);
-- the team pin, and what budget mode does to a +$10 borrower's repayments (clock passed in, so pinned)
select pg_temp.mk(813, '20_25k', 25); select pg_temp.mk(814, '20_25k', 25);
select pg_temp.paid(8141, 814, 25, now() - interval '5 days', 1); select pg_temp.paid(8142, 814, 25, now() - interval '3 days', 1);
insert into public.test_admins values (pg_temp.u(98)) on conflict do nothing;
insert into public.users (id, created_at) values (pg_temp.u(98), '2026-01-01+07') on conflict do nothing;
create temp table j2 (step text, r jsonb, failed boolean);
grant all on j2 to authenticated;
set role authenticated;
select pg_temp.as_user(pg_temp.u(813));
do $$ begin perform public.admin_set_pace_rule_pin(pg_temp.u(813), 'budget'); insert into j2 values ('borrower', null, false);
exception when insufficient_privilege then insert into j2 values ('borrower', null, true); end $$;
select pg_temp.as_user(pg_temp.u(98));
insert into j2 select 'pin_budget', public.admin_set_pace_rule_pin(pg_temp.u(813), 'budget', 'watch'), false;
insert into j2 select 'pin_own', public.admin_set_pace_rule_pin(pg_temp.u(814), 'own'), false;
reset role;
select pg_temp.check('6j team pin: admins only; "budget" forces tier 2''s numbers at level 0; "own" keeps a level-2 borrower on their own rule; audit-logged',
  (select failed from j2 where step = 'borrower') and app_private.limit_ceiling(pg_temp.u(813))->>'rule_override' = 'budget' and pg_temp.lvl(813, now()) = 0
  and pg_temp.lvl(814, now()) = 2 and not (app_private.limit_ceiling(pg_temp.u(814)) ? 'rule_override')
  and (select count(*) = 2 from public.admin_audit_logs where action = 'pace_rule_pin_set'));
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, repayment_status, repaid_at, created_at) values
  (pg_temp.l(8131), pg_temp.u(813), 25, 'Lent', '2026-12-10 10:00+08', '2027-01-09 10:00+08', 'Paid', '2026-12-18 10:00+08', '2026-12-10 09:00+08'),
  (pg_temp.l(8132), pg_temp.u(813), 25, 'Lent', '2026-12-15 10:00+08', '2027-01-14 10:00+08', 'Paid', '2027-01-02 10:00+08', '2026-12-15 09:00+08');
create temp table j3 as select 1 as n, app_private.apply_loan_progression_roll_at(pg_temp.l(8131), 'step', 25, 35, null, '2026-12-18 10:00+08', 0.29) as r;
-- roll 0.29 is tier 4's +5; on tier 2's chances it loses. roll 0.10 wins tier 2's +1.
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, repayment_status, repaid_at, created_at) values
  (pg_temp.l(8133), pg_temp.u(813), 25, 'Lent', '2026-12-10 11:00+08', '2027-01-09 11:00+08', 'Paid', '2026-12-18 11:00+08', '2026-12-10 09:30+08');
insert into j3 select 2, app_private.apply_loan_progression_roll_at(pg_temp.l(8131), 'early', 25, null, 2, '2026-12-18 10:00+08', 0.29);
insert into j3 select 4, app_private.apply_loan_progression_roll_at(pg_temp.l(8133), 'early', 25, null, 2, '2026-12-18 11:00+08', 0.10);
insert into j3 select 3, app_private.apply_loan_progression_roll_at(pg_temp.l(8132), 'full', 26, null, 1, '2027-01-02 10:00+08', 0.999);
select pg_temp.check('6j in the growth step: a tier 4 borrower treated as tier 2: a roll that is +5 on tier 4''s wheel loses on tier 2''s; a winning roll gives +1 only (25 -> 26); a held loan gives tier 2''s +1 (26 -> 27), never +$10; "step" is refused (rule = tier)',
  (select r->>'status' = 'changed' and r->>'rule' = 'tier' from j3 where n = 1) and (select r->>'status' = 'none' and r->>'reason' = 'spin_lost' from j3 where n = 2)
  and (select r->>'status' = 'applied' and r->>'kind' = 'early' and (r->>'to_limit')::numeric = 26 from j3 where n = 4)
  and (select r->>'kind' = 'full' and (r->>'to_limit')::numeric = 27 from j3 where n = 3) and pg_temp.cs(813) = 27
  and app_private.limit_ceiling(pg_temp.u(813))->>'group' = 'g4', (select jsonb_agg(r order by n)::text from j3));
-- 6j is sticky: level 2 -> 1 keeps tier 2's numbers; only level 0 gives their own back
select pg_temp.mk(815, '20_25k', 25);
select pg_temp.paid(8151, 815, 25, now() - interval '25 days', 1); select pg_temp.paid(8152, 815, 25, now() - interval '23 days', 1);
create temp table j4 (step text, lvl int, c jsonb, switched boolean);
select app_private.pace_refresh_at(pg_temp.u(815), now() - interval '21 days', false, 'repaid');
insert into j4 select 'level 2', pg_temp.lvl(815, now()), app_private.limit_ceiling(pg_temp.u(815)), (select rule_switched from public.pace_state where user_id = pg_temp.u(815));
select pg_temp.paid(8153, 815, 25, now() - interval '20 days', 19.5, now() - interval '22 days' + interval '2 hours');   -- asked again 2 hours after the second early repayment, then held into its second half: level 2 -> 1
select app_private.pace_refresh_at(pg_temp.u(815), now() - interval '10 hours', false, 'repaid');
insert into j4 select 'level 1', pg_temp.lvl(815, now()), app_private.limit_ceiling(pg_temp.u(815)), (select rule_switched from public.pace_state where user_id = pg_temp.u(815));
select pg_temp.paid(8154, 815, 25, now() - interval '19 days', 18.8);                    -- a second one: level 0
select app_private.pace_refresh_at(pg_temp.u(815), now() - interval '1 hour', false, 'repaid');
insert into j4 select 'level 0', pg_temp.lvl(815, now()), app_private.limit_ceiling(pg_temp.u(815)), (select rule_switched from public.pace_state where user_id = pg_temp.u(815));
select pg_temp.check('6j is kept until level 0: at level 2 switched; down at level 1 STILL on tier 2''s numbers; at level 0 back on their own (and the flag is cleared)',
  (select lvl = 2 and c->>'rule_override' = 'budget' and switched from j4 where step = 'level 2')
  and (select lvl = 1 and c->>'rule_override' = 'budget' and switched from j4 where step = 'level 1')
  and (select lvl = 0 and not (c ? 'rule_override') and not switched from j4 where step = 'level 0'), (select jsonb_agg(to_jsonb(j4))::text from j4));
select pg_temp.mk(816, '20_25k', 25);
select pg_temp.paid(8161, 816, 25, now() - interval '3 days', 1);
select pg_temp.form(816, now() - interval '47 hours');
select pg_temp.check('6j: someone who only ever reached level 1 (never 2) keeps their own numbers',
  pg_temp.lvl(816, now()) = 1 and not (app_private.limit_ceiling(pg_temp.u(816)) ? 'rule_override'), app_private.limit_ceiling(pg_temp.u(816))::text);
select pg_temp.mk(817, 'under_10k', 25);
select pg_temp.paid(8171, 817, 25, now() - interval '5 days', 1); select pg_temp.paid(8172, 817, 25, now() - interval '3 days', 1);
select pg_temp.check('6j never makes anyone grow who could not: a tier 1 borrower at level 2 stays tier 1, frozen, no override, and the growth numbers are tier 1''s explicit zeros (M2)',
  pg_temp.lvl(817, now()) = 2 and app_private.limit_ceiling(pg_temp.u(817))->>'group' = 'g1' and not (app_private.limit_ceiling(pg_temp.u(817)) ? 'rule_override')
  and not app_private.grows_on_tier(app_private.limit_ceiling(pg_temp.u(817)))
  and (select count(*) = 1 and bool_and(b.budget_usd = 0 and b.step_usd = 0 and b.early_max = 0) from app_private.growth_budget(app_private.limit_ceiling(pg_temp.u(817))) b),
  app_private.limit_ceiling(pg_temp.u(817))::text);

-- ════ M. claimed raises (spec 6p) and the pace engine: what they may ask for is the STORED limit only ════
update public.telegram_bot_settings set value = 'on' where key = 'limit_claims';
select pg_temp.mk(901, '20_25k', 35);
select pg_temp.paid(9011, 901, 25, now() - interval '30 hours', 1);                       -- one early repayment
select pg_temp.form(901, now() - interval '5 hours');                                     -- level 1: paced at 25
insert into public.limit_claims (user_id, amount, source, earned_at) values (pg_temp.u(901), 5, 'step', now() - interval '1 hour');   -- +5 earned, not claimed
create temp table m1 as select pg_temp.lim(901, now()) as paced, app_private.pending_claims(pg_temp.u(901)) as waiting,
  pg_temp.done(901, 'chomp3', now()) as quest;
select pg_temp.check('pace + claims: with +5 earned but not claimed the paced limit is still 25 (last loan), the quest bump works as before (+2 -> 27), and the stored limit is 35',
  (select paced = 25 and waiting = 5 and (quest->>'earned')::numeric = 2 and (quest->>'limit')::numeric = 27 from m1) and pg_temp.cs(901) = 35, (select to_jsonb(m1)::text from m1));
set role authenticated;
select pg_temp.as_user(pg_temp.u(901));
create temp table m2 as select public.claim_limit_increase() as r, public.my_pace() as pace;
reset role;
select pg_temp.check('pace + claims: claiming raises the STORED limit (35 -> 40); the paced limit stays where the quests put it (27), never above the stored limit',
  (select (r->>'new_limit')::numeric = 40 and (pace->>'limit')::numeric = 27 from m2) and pg_temp.cs(901) = 40, (select to_jsonb(m2)::text from m2));
select pg_temp.mk(902, '20_25k', 26);                                                    -- stored 26, last loan 25
select pg_temp.paid(9021, 902, 25, now() - interval '30 hours', 1);
select pg_temp.form(902, now() - interval '5 hours');
insert into public.limit_claims (user_id, amount, source, earned_at) values (pg_temp.u(902), 10, 'step', now() - interval '1 hour');
create temp table m3 as select pg_temp.done(902, 'chomp3', now()) as quest;
select pg_temp.check('pace + claims: a quest bump is capped by the STORED limit (26), not by stored + waiting: +2 becomes +1',
  (select (quest->>'earned')::numeric = 1 and (quest->>'limit')::numeric = 26 from m3), (select quest::text from m3));
update public.telegram_bot_settings set value = 'off' where key = 'limit_claims';


-- the level-2 team alert claim (20261129170000_pace_team_alert_claim.sql; skipped when it is not applied)
create temp table claim (step text, r jsonb);
do $$
begin
  if to_regprocedure('public.pace_claim_level2_alerts(integer)') is null then
    insert into results values ('team alert claim (skipped: 20261129170000 is not applied)', true, null);
    return;
  end if;
  execute 'update public.pace_state set told_at = now() where first_level2_at is not null and user_id <> ' || quote_literal(pg_temp.u(705));
  insert into claim select 'first', public.pace_claim_level2_alerts();
  insert into claim select 'second', public.pace_claim_level2_alerts();
  execute 'update public.pace_state set told_claimed_at = now() - interval ''11 minutes'' where user_id = ' || quote_literal(pg_temp.u(705));
  insert into claim select 'after_10_min', public.pace_claim_level2_alerts();
  execute 'update public.pace_state set told_at = now(), told_claimed_at = now() - interval ''11 minutes'' where user_id = ' || quote_literal(pg_temp.u(705));
  insert into claim select 'told', public.pace_claim_level2_alerts();
  insert into results values ('team alert claim: the first run gets the row, an overlapping second run gets nothing; a claim runs out after 10 minutes; once told it is never handed out again',
    (select jsonb_array_length(r) = 1 and r->0->>'user_id' = pg_temp.u(705)::text and r->0 ? 'first_level2_at' from claim where step = 'first')
    and (select r = '[]'::jsonb from claim where step = 'second')
    and (select jsonb_array_length(r) = 1 from claim where step = 'after_10_min')
    and (select r = '[]'::jsonb from claim where step = 'told')
    and has_function_privilege('service_role', 'public.pace_claim_level2_alerts(integer)', 'execute')
    and not has_function_privilege('authenticated', 'public.pace_claim_level2_alerts(integer)', 'execute'),
    (select jsonb_agg(r)::text from claim));
  -- the switch-on summary: due once per switch-on; "done" stamps everyone it was sent for
  execute 'update public.pace_state set told_at = null, told_claimed_at = null where user_id = ' || quote_literal(pg_temp.u(705));
  execute 'update public.pace_settings set mode = ''off''';
  execute 'update public.pace_settings set mode = ''all''';
  insert into claim select 'due_after_switch_on', to_jsonb(public.pace_alert_summary_due());
  insert into claim select 'done', to_jsonb(public.pace_alert_summary_done(array[pg_temp.u(705)]));
  insert into claim select 'due_after_done', to_jsonb(public.pace_alert_summary_due());
  insert into claim select 'claim_after_done', public.pace_claim_level2_alerts();
  insert into results values ('team alert, no flood: after switch-on one summary is due; once it is sent everyone in it is told and later runs go one by one',
    (select r = 'true'::jsonb from claim where step = 'due_after_switch_on') and (select r = '1'::jsonb from claim where step = 'done')
    and (select r = 'false'::jsonb from claim where step = 'due_after_done') and (select r = '[]'::jsonb from claim where step = 'claim_after_done'),
    (select jsonb_agg(r)::text from claim where step like 'due%' or step like '%done'));
end $$;

-- ════ H. a random run: no request above the paced limit ever succeeds ════════════════════════════════════
create temp table rr (who int, asked numeric, paced numeric, in_use numeric, stored numeric, ok boolean);
grant all on rr to authenticated;
do $$
declare
  who int; i int; n int := 0; stored int; amount numeric; paced numeric; used numeric; okk boolean;
begin
  perform setseed(0.777);
  for who in 9001..9040 loop
    stored := 20 + floor(random() * 40)::int;
    perform pg_temp.mk(who, (array['20_25k', '10_15k', 'under_10k', '25k_plus'])[1 + floor(random() * 4)::int], stored, 'approved',
      case when random() < 0.1 then timestamptz '2026-08-15+07' else timestamptz '2026-11-10+07' end);
    update public.users set mal = 0 where id = pg_temp.u(who);          -- no cap on how many loans are open: only the amounts are under test
    if random() < 0.1 then insert into public.borrower_limit_ceilings (user_id, ceiling_usd) values (pg_temp.u(who), 80); end if;
    for i in 1..floor(random() * 5)::int loop
      n := n + 1;
      perform pg_temp.paid(900000 + n, who, least(stored, 10 + floor(random() * 30))::numeric, now() - (2 + random() * 40) * interval '1 day',
        (case when random() < 0.7 then 0.2 + random() * 1.5 else 16 + random() * 5 end)::numeric);
    end loop;
    if random() < 0.5 and exists (select 1 from public.loans where borrower_user_id = pg_temp.u(who)) then
      perform app_private.pace_complete_at(pg_temp.u(who), 'chomp3', gen_random_uuid(), now() - interval '1 minute');
    end if;
    for i in 1..4 loop
      amount := 1 + floor(random() * 60);
      paced := app_private.paced_limit_at(pg_temp.u(who), now(), true);
      select coalesce(sum(l.loan_amount), 0) into used from public.loans l where l.borrower_user_id = pg_temp.u(who) and l.loan_status = 'Requested';
      perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
      begin
        set local role authenticated;
        insert into public.loans (borrower_user_id, loan_amount) values (pg_temp.u(who), amount);
        okk := true;
      exception when others then okk := false;
      end;
      reset role;
      perform set_config('request.jwt.claims', '', true);
      insert into rr values (who, amount, paced, used, stored, okk);
    end loop;
  end loop;
end $$;
select pg_temp.check('random run (' || count(*) || ' requests by 40 borrowers): none above the paced limit succeeded, and none inside it was refused',
  count(*) filter (where ok and in_use + asked > paced) = 0 and count(*) filter (where not ok and in_use + asked <= paced) = 0
  and count(*) filter (where paced < stored) > 10 and count(*) filter (where ok) > 10 and count(*) filter (where not ok and asked + in_use <= stored) > 5,
  'paced below stored: ' || count(*) filter (where paced < stored) || ', accepted: ' || count(*) filter (where ok)
  || ', refused though inside the stored limit: ' || count(*) filter (where not ok and asked + in_use <= stored)
  || ', wrongly accepted: ' || count(*) filter (where ok and in_use + asked > paced) || ', wrongly refused: ' || count(*) filter (where not ok and in_use + asked <= paced)) from rr;
select pg_temp.check('random run: no stored limit was changed by the engine',
  not exists (select 1 from rr join public.users u on u.id = pg_temp.u(rr.who) where u.cs <> rr.stored));

-- S4 (the reviewer's w2): the ladder file run AGAIN after the pace engine must not put its plain version of
-- the limit-at-request trigger function back (that silently switched pacing off for every new loan). The
-- runner applies the ladder file once more after this one (suite pace_engine+ladder_again); in every order
-- the function in place must be the pace engine's, and the hooks must still be the real ones.
select pg_temp.check('S4: the limit-at-request trigger function in place is the pace engine''s (it saves the paced limit), security definer, and it still saves the tier in the team-only table',
  (select count(*) = 1 and bool_and(p.prosecdef and p.prosrc like '%loan_pace_requests%' and p.prosrc like '%paced_limit_at%' and p.prosrc like '%save_loan_request_tier%')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app_private' and p.proname = 'set_loan_limit_when_requested'));
select pg_temp.check('S4: the pace engine''s hooks are still the real ones (not the ladder file''s do-nothing versions)',
  (select count(*) = 2 and bool_and(p.prosrc not in ('select null::text', 'select null::jsonb'))
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app_private' and p.proname in ('growth_rule_override', 'pace_growth_hook')));
-- behaviour, not only the text: a paced borrower's own request saves the PACED limit on the loan
select pg_temp.mk(1960, '20_25k', 35);
select pg_temp.paid(19601, 1960, 25, now() - interval '30 hours', 1);                             -- a $25 loan repaid early, 6 hours ago
select pg_temp.form(1960, now() - interval '1 hour');                                             -- they opened the request form: level 1
grant select, insert on public.loans to authenticated;
do $$
declare v_err text := 'ok';
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  begin
    set local role authenticated;
    insert into public.loans (id, borrower_user_id, loan_amount) values (pg_temp.l(19609), pg_temp.u(1960), 20);
  exception when others then v_err := sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  insert into results values ('S4: a paced borrower''s own request still goes through', v_err = 'ok', v_err);
end $$;
select pg_temp.check('S4: pacing is still enforced at request time: the loan carries the paced limit (25, below the stored 35) as its limit at request and in the team-only loan_pace_requests',
  pg_temp.lvl(1960, now()) >= 1
  and (select limit_when_requested = 25 and (select r.paced_limit from public.loan_pace_requests r where r.loan_id = loans.id) = 25 from public.loans where id = pg_temp.l(19609)),
  (select coalesce(limit_when_requested::text, 'null') || ' / ' || coalesce((select r.paced_limit from public.loan_pace_requests r where r.loan_id = loans.id)::text, 'null') from public.loans where id = pg_temp.l(19609)));

-- ════ H. junk in the settings row (rules, mode, test_users) is clamped, never thrown ═══════════════════════
-- Like S8 for the ladder's row. A borrower who is REALLY paced (the switch on for everyone, an early
-- repayment 6 hours ago, the request form opened: level 1, paced limit 25 below the stored 35) and, under
-- every junk row: the rules, the level, the paced limit, the quest, the app's read, the quiz, the growth
-- hooks, the "repaid" trigger and, most of all, THEIR OWN LOAN REQUEST. Nothing may raise; the numbers are
-- the defaults or inside their limits; pacing is still enforced (a request over the paced limit is refused
-- with the gate's words, a small one goes through with the paced limit saved on it).
update public.pace_settings set mode = 'all', test_users = '{}';
create temp table hset as select mode, test_users, rules from public.pace_settings;
select pg_temp.mk(1970, '20_25k', 35);
select pg_temp.paid(19701, 1970, 25, now() - interval '30 hours', 1);
select pg_temp.form(1970, now() - interval '1 hour');
-- the borrower's own insert, as the app makes it: 'ok' or the error
create or replace function pg_temp.own_request(p_loan int, p_user int, p_amount numeric) returns text language plpgsql as $$
declare v text := 'ok';
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  begin
    set local role authenticated;
    insert into public.loans (id, borrower_user_id, loan_amount) values (pg_temp.l(p_loan), pg_temp.u(p_user), p_amount);
  exception when others then v := sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
create temp table hz (i int, rules text, what text, res text);
grant all on hz to authenticated;
select pg_temp.check('H: before any junk: the borrower is paced (level 1, paced limit 25 of a stored 35), a $30 request of their own is refused by the pace gate, in the gate''s words',
  pg_temp.lvl(1970, now(), true) = 1 and pg_temp.lim(1970, now()) = 25
  and pg_temp.own_request(1970900, 1970, 30) like 'P0001 loans: request exceeds available credit ($30 requested, $0 already in use, $25 limit)%',
  pg_temp.lvl(1970, now(), true) || ' / ' || pg_temp.lim(1970, now()) || ' / ' || pg_temp.own_request(1970901, 1970, 30));
do $$
declare
  junk text[] := array['"str"', '[]', 'null', '{}',
    '{"window_days":"NaN"}', '{"window_days":"Infinity","rerequest_hours":"-Infinity"}', '{"window_days":1e300,"rerequest_hours":1e300}', '{"window_days":1e12}',
    '{"window_days":-5,"rerequest_hours":-5}', '{"window_days":[30],"rerequest_hours":{"a":1}}',
    '{"level2_early":0,"level3_early":-3}', '{"level2_early":"NaN","level3_early":1e300}', '{"level2_early":5,"level3_early":2}',
    '{"cooldown_hours":"x","bump_usd":[1,2]}',
    '{"cooldown_hours":{"1":1e300,"2":"NaN","3":-1},"bump_usd":{"1":1e300,"2":"Infinity","3":-7}}',
    '{"cooldown_hours":{"1":true,"2":[],"3":{}},"bump_usd":{"1":"two","2":null,"3":2.9}}',
    '{"quiz_tries_per_day":1e300}', '{"quiz_tries_per_day":"NaN"}', '{"quiz_tries_per_day":-1}',
    '{"window_days":30.9,"rerequest_hours":24.5,"quiz_tries_per_day":2.5}'];
  i int; v text; ln int;
begin
  for i in 1..array_length(junk, 1) loop
    ln := 1970000 + i * 10;
    begin update public.pace_settings set rules = junk[i]::jsonb;
    exception when others then insert into hz values (i, junk[i], 'write settings', 'THROWS ' || sqlstate || ' ' || sqlerrm); continue; end;
    begin insert into hz values (i, junk[i], 'pace_rules', app_private.pace_rules()::text);
    exception when others then insert into hz values (i, junk[i], 'pace_rules', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
    begin insert into hz values (i, junk[i], 'level', app_private.pace_level_at(pg_temp.u(1970), now(), true)::text);
    exception when others then insert into hz values (i, junk[i], 'level', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
    begin insert into hz values (i, junk[i], 'paced limit', app_private.paced_limit_at(pg_temp.u(1970), now(), true)::text);
    exception when others then insert into hz values (i, junk[i], 'paced limit', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
    begin insert into hz values (i, junk[i], 'quest', coalesce(app_private.pace_quest_at(pg_temp.u(1970), now(), true)::text, 'null'));
    exception when others then insert into hz values (i, junk[i], 'quest', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
    begin insert into hz values (i, junk[i], 'rule override', coalesce(app_private.growth_rule_override(pg_temp.u(1970)), 'own'));
    exception when others then insert into hz values (i, junk[i], 'rule override', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
    -- the app's own calls, as the borrower
    perform pg_temp.as_user(pg_temp.u(1970));
    begin insert into hz values (i, junk[i], 'my_pace', public.my_pace(true)::text);
    exception when others then insert into hz values (i, junk[i], 'my_pace', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
    begin insert into hz values (i, junk[i], 'quiz start', left(public.pace_quiz_start()::text, 60));
    exception when others then insert into hz values (i, junk[i], 'quiz start', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
    perform pg_temp.as_user(null);
    -- THEIR OWN LOAN REQUEST: a small one goes through (and carries the paced limit); one over the paced limit is refused
    insert into hz values (i, junk[i], 'own request $1', pg_temp.own_request(ln, 1970, 1));
    insert into hz select i, junk[i], 'saved on the loan', coalesce(l.limit_when_requested::text, 'null') || ' / ' || coalesce((select r.paced_limit from public.loan_pace_requests r where r.loan_id = l.id)::text, 'null')
      from public.loans l where l.id = pg_temp.l(ln);
    begin insert into hz values (i, junk[i], 'growth hook', coalesce(app_private.pace_growth_hook(pg_temp.u(1970), pg_temp.l(ln), now())::text, 'null'));
    exception when others then insert into hz values (i, junk[i], 'growth hook', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
    delete from public.loans where id = pg_temp.l(ln);
    insert into hz values (i, junk[i], 'own request $30', pg_temp.own_request(ln + 1, 1970, 30));
    delete from public.loans where id = pg_temp.l(ln + 1);
    -- the "repaid" trigger (a test loan, so the level it works out does not move)
    begin
      insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, is_test)
      values (pg_temp.l(ln + 2), pg_temp.u(1970), 5, 'Lent', now() - interval '20 days', now() + interval '10 days', true);
      update public.loans set repayment_status = 'Paid', repaid_at = now() where id = pg_temp.l(ln + 2);
      delete from public.loans where id = pg_temp.l(ln + 2);
      insert into hz values (i, junk[i], 'repaid trigger', 'ok');
    exception when others then insert into hz values (i, junk[i], 'repaid trigger', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
  end loop;
end $$;
select pg_temp.check('H: 20 junk rules values (text, lists, null, NaN, Infinity, 1e12, 1e300, negatives, wrong types, fractions), ' || count(*) || ' calls: nothing raises (rules, level, paced limit, quest, rule override, my_pace, the quiz, the growth hook, the repaid trigger)',
  count(*) = 20 * 12 and count(*) filter (where res like 'THROWS%') = 0,
  (select string_agg(i || ' ' || rules || ' ' || what || ': ' || res, ' | ') from hz where res like 'THROWS%')) from hz;
select pg_temp.check('H: under every junk row the borrower''s OWN LOAN REQUEST goes through (20 of 20), with the paced limit saved on it (25 / 25); and pacing is still enforced: a $30 request is refused with the gate''s words, never with a database error',
  (select count(*) = 20 and bool_and(res = 'ok') from hz where what = 'own request $1')
  and (select count(*) = 20 and bool_and(res = '25 / 25') from hz where what = 'saved on the loan')
  and (select count(*) = 20 and bool_and(res like 'P0001 loans: request exceeds available credit ($30 requested, $0 already in use, $25 limit)%') from hz where what = 'own request $30')
  and (select count(*) = 20 and bool_and(res = '25') from hz where what = 'paced limit'),
  (select string_agg(i || ' ' || rules || ' ' || what || ': ' || left(res, 120), ' | ') from hz
   where (what = 'own request $1' and res <> 'ok') or (what = 'saved on the loan' and res <> '25 / 25') or (what = 'paced limit' and res <> '25')
      or (what = 'own request $30' and res not like 'P0001 loans: request exceeds available credit%')));
select pg_temp.check('H: under every junk row the rules are whole numbers inside their limits (1 to 365 days, 0 to 720 hours, level 2 from 2 early repayments and level 3 always at least one more, cooldowns 0 to 720, bumps 0 to 20, 0 to 100 quiz tries)',
  count(*) = 20 and bool_and((r->>'window_days')::int between 1 and 365 and (r->>'rerequest_hours')::int between 0 and 720
    and (r->>'level2_early')::int between 2 and 100 and (r->>'level3_early')::int between (r->>'level2_early')::int + 1 and 101
    and (r->'cooldown_hours'->>'1')::int between 0 and 720 and (r->'cooldown_hours'->>'2')::int between 0 and 720 and (r->'cooldown_hours'->>'3')::int between 0 and 720
    and (r->'bump_usd'->>'1')::int between 0 and 20 and (r->'bump_usd'->>'2')::int between 0 and 20 and (r->'bump_usd'->>'3')::int between 0 and 20
    and (r->>'quiz_tries_per_day')::int between 0 and 100
    and (select array_agg(k order by k) from jsonb_object_keys(r) k) = array['bump_usd', 'cooldown_hours', 'level2_early', 'level3_early', 'quiz_tries_per_day', 'rerequest_hours', 'window_days']),
  string_agg(r::text, ' | '))
from (select res::jsonb as r from hz where what = 'pace_rules' and res not like 'THROWS%') q;
select pg_temp.check('H: a rules value that is not an object, NaN, Infinity, 1e12, 1e300 and wrong types read as the DEFAULTS (30 days, 24 hours, 2 and 3 early, cooldowns 48 / 72 / 72, bumps 2 / 1 / 0, 3 tries), not as a huge number',
  (select count(*) = 4 and bool_and(res::jsonb = '{"window_days":30,"rerequest_hours":24,"level2_early":2,"level3_early":3,"cooldown_hours":{"1":48,"2":72,"3":72},"bump_usd":{"1":2,"2":1,"3":0},"quiz_tries_per_day":3}'::jsonb)
   from hz where what = 'pace_rules' and i in (1, 2, 3, 4))
  and (select count(*) = 5 and bool_and((res::jsonb->>'window_days')::int = 30 and (res::jsonb->>'rerequest_hours')::int = 24) from hz where what = 'pace_rules' and i in (5, 6, 7, 8, 10))
  and (select (res::jsonb->>'level2_early')::int = 2 and (res::jsonb->>'level3_early')::int = 3 from hz where what = 'pace_rules' and i = 12)
  and (select res::jsonb->'cooldown_hours' = '{"1":48,"2":72,"3":72}'::jsonb and res::jsonb->'bump_usd' = '{"1":2,"2":1,"3":0}'::jsonb from hz where what = 'pace_rules' and i = 14)
  and (select (res::jsonb->>'quiz_tries_per_day')::int = 3 from hz where what = 'pace_rules' and i = 17)
  and (select (res::jsonb->>'quiz_tries_per_day')::int = 3 from hz where what = 'pace_rules' and i = 18),
  (select string_agg(i || ': ' || res, ' | ') from hz where what = 'pace_rules' and i in (1, 7, 12, 14, 17)));
select pg_temp.check('H: below the floor reads as the floor (-5 days -> 1, -5 hours -> 0, 0 and -3 early -> 2 and 3, a cooldown of -1 -> 0, a bump of -7 -> 0, -1 tries -> 0); level 3 always needs at least one more than level 2 (5 and 2 -> 5 and 6); fractions are cut down (30.9 -> 30, 24.5 -> 24, 2.5 -> 2, a bump of 2.9 -> 2); unreadable entries inside the two tables read as that level''s default',
  (select (res::jsonb->>'window_days')::int = 1 and (res::jsonb->>'rerequest_hours')::int = 0 from hz where what = 'pace_rules' and i = 9)
  and (select (res::jsonb->>'level2_early')::int = 2 and (res::jsonb->>'level3_early')::int = 3 from hz where what = 'pace_rules' and i = 11)
  and (select (res::jsonb->>'level2_early')::int = 5 and (res::jsonb->>'level3_early')::int = 6 from hz where what = 'pace_rules' and i = 13)
  -- (so a junk 0 never moves the borrower, who has ONE early repayment, off level 1)
  and (select count(*) = 20 and bool_and(res = '1') from hz where what = 'level')
  and (select res::jsonb->'cooldown_hours' = '{"1":48,"2":72,"3":0}'::jsonb and res::jsonb->'bump_usd' = '{"1":2,"2":1,"3":0}'::jsonb from hz where what = 'pace_rules' and i = 15)
  and (select res::jsonb->'cooldown_hours' = '{"1":48,"2":72,"3":72}'::jsonb and res::jsonb->'bump_usd' = '{"1":2,"2":1,"3":2}'::jsonb from hz where what = 'pace_rules' and i = 16)
  and (select (res::jsonb->>'quiz_tries_per_day')::int = 0 from hz where what = 'pace_rules' and i = 19)
  and (select (res::jsonb->>'window_days')::int = 30 and (res::jsonb->>'rerequest_hours')::int = 24 and (res::jsonb->>'quiz_tries_per_day')::int = 2 from hz where what = 'pace_rules' and i = 20),
  (select string_agg(i || ': ' || res, ' | ') from hz where what = 'pace_rules' and i in (9, 11, 13, 15, 16, 19, 20)));
-- a quest done under a junk bump: the default (+$2 at level 1), never a huge number
update public.pace_settings set rules = '{"bump_usd":{"1":1e300,"2":"NaN"},"cooldown_hours":{"1":"Infinity"}}'::jsonb;
create temp table hq as select app_private.pace_complete_at(pg_temp.u(1970), (app_private.pace_quest_at(pg_temp.u(1970), now(), false)->>'id'), gen_random_uuid(), now()) as r;
select pg_temp.check('H: a quest completed under a junk bump and cooldown: the default +$2 (25 -> 27), the next one opens in the default 48 hours',
  (select (r->>'ok')::boolean and (r->>'earned')::numeric = 2 and (r->>'limit')::numeric = 27
          and (r->>'next_opens_at')::timestamptz between now() + interval '47 hours' and now() + interval '49 hours' from hq), (select r::text from hq));
update public.pace_settings set rules = (select rules from hset);

-- THE MODE AND THE TEST LIST. The table refuses a junk mode (a check) and a missing one (not null); they are
-- taken off here, in this throwaway database, to prove the READERS cope when the row is wrong anyway.
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.pace_settings'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%mode%' loop
    execute format('alter table public.pace_settings drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.pace_settings alter column mode drop not null;
alter table public.pace_settings alter column test_users drop not null;
create temp table hm (i int, mode text, what text, res text);
grant all on hm to authenticated;
do $$
declare
  modes text[] := array['banana', '', ' all ', 'ALL', 'on', 'true', 'test ', null];
  i int; ln int; v_due text;
begin
  for i in 1..array_length(modes, 1) loop
    ln := 1971000 + i * 10;
    begin update public.pace_settings set mode = modes[i];
    exception when others then insert into hm values (i, modes[i], 'write settings', 'THROWS ' || sqlstate || ' ' || sqlerrm); continue; end;
    -- (the team summary's "is it due" comes with 20261129170000; this file also runs without it)
    v_due := 'n/a';
    begin
      if to_regprocedure('public.pace_alert_summary_due()') is not null then
        execute 'select public.pace_alert_summary_due()::text' into v_due;
      end if;
    exception when others then v_due := 'THROWS ' || sqlstate || ' ' || sqlerrm; end;
    begin insert into hm values (i, modes[i], 'reads', app_private.pace_mode() || ' / ' || app_private.pace_applies(pg_temp.u(1970)) || ' / ' || app_private.pace_level_at(pg_temp.u(1970), now(), true)
        || ' / ' || app_private.paced_limit_at(pg_temp.u(1970), now(), true)
        || ' / ' || v_due);
    exception when others then insert into hm values (i, modes[i], 'reads', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
    insert into hm values (i, modes[i], 'own request $30', pg_temp.own_request(ln, 1970, 30));
    insert into hm select i, modes[i], 'saved on the loan', coalesce(l.limit_when_requested::text, 'null') || ' / ' || coalesce((select r.paced_limit from public.loan_pace_requests r where r.loan_id = l.id)::text, 'null')
      from public.loans l where l.id = pg_temp.l(ln);
    delete from public.loans where id = pg_temp.l(ln);
    begin
      insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, is_test)
      values (pg_temp.l(ln + 2), pg_temp.u(1970), 5, 'Lent', now() - interval '20 days', now() + interval '10 days', true);
      update public.loans set repayment_status = 'Paid', repaid_at = now() where id = pg_temp.l(ln + 2);
      delete from public.loans where id = pg_temp.l(ln + 2);
      insert into hm values (i, modes[i], 'repaid trigger', 'ok');
    exception when others then insert into hm values (i, modes[i], 'repaid trigger', 'THROWS ' || sqlstate || ' ' || sqlerrm); end;
  end loop;
end $$;
select pg_temp.check('H: a mode that is not exactly "test" or "all" (another word, empty, spaces, capitals, null) reads as OFF: nothing raises, the engine applies to nobody (level 0, the stored limit 35), the team summary is not due, and the same $30 request now goes through unpaced (35 saved on the loan, no paced limit)',
  (select count(*) = 8 * 4 and count(*) filter (where res like 'THROWS%') = 0 from hm)
  and (select bool_and(res in ('off / false / 0 / 35 / false', 'off / false / 0 / 35 / n/a')) from hm where what = 'reads')
  and (select bool_and(res = 'ok') from hm where what = 'own request $30')
  and (select bool_and(res = '35 / null') from hm where what = 'saved on the loan'),
  (select string_agg(i || ' [' || coalesce(mode, 'NULL') || '] ' || what || ': ' || left(res, 100), ' | ') from hm where what <> 'repaid trigger'));
-- the test list, with the switch on 'test'
create temp table ht (what text, applies boolean);
update public.pace_settings set mode = 'test', test_users = null;
insert into ht select 'null', app_private.pace_applies(pg_temp.u(1970));
update public.pace_settings set test_users = array[null]::uuid[];
insert into ht select 'a null inside', app_private.pace_applies(pg_temp.u(1970));
update public.pace_settings set test_users = '{}';
insert into ht select 'empty', app_private.pace_applies(pg_temp.u(1970));
update public.pace_settings set test_users = array[pg_temp.u(1), null]::uuid[];
insert into ht select 'someone else and a null', app_private.pace_applies(pg_temp.u(1970));
select pg_temp.check('H: a test list that is missing, empty, holds a null or holds only someone else lists nobody: the engine does not apply, and their own request goes through',
  (select count(*) = 4 and bool_and(applies is false) from ht) and pg_temp.own_request(1971900, 1970, 30) = 'ok',
  (select string_agg(what || '=' || coalesce(applies::text, 'NULL'), ', ') from ht));
delete from public.loans where id = pg_temp.l(1971900);
update public.pace_settings set test_users = array[null, pg_temp.u(1970)]::uuid[];
select pg_temp.check('H: on the test list (even beside a null) the engine applies again: paced, and the $30 request is refused',
  app_private.pace_applies(pg_temp.u(1970)) and pg_temp.own_request(1971901, 1970, 30) like 'P0001 loans: request exceeds available credit%');
-- a missing row: off
create temp table hrow as select * from public.pace_settings;
delete from public.pace_settings;
select pg_temp.check('H: with NO settings row at all: off, the default rules, nothing raises, the request goes through',
  app_private.pace_mode() = 'off' and not app_private.pace_applies(pg_temp.u(1970)) and (app_private.pace_rules()->>'window_days')::int = 30
  and pg_temp.lim(1970, now()) = 35 and pg_temp.own_request(1971902, 1970, 30) = 'ok');
delete from public.loans where id = pg_temp.l(1971902);
insert into public.pace_settings select * from hrow;
-- back as it was: the row, and the table's own rules
update public.pace_settings set mode = (select mode from hset), test_users = (select test_users from hset), rules = (select rules from hset);
alter table public.pace_settings alter column mode set not null;
alter table public.pace_settings alter column test_users set not null;
alter table public.pace_settings add constraint pace_settings_mode_check check (mode in ('off', 'test', 'all'));
-- LAST LINE OF DEFENCE: something else breaks inside the pace sums (here: a table they read is gone). The
-- borrower's request must still go through, unpaced, and the one deliberate refusal must still work afterwards.
alter table public.pace_quest_completions rename to pace_quest_completions_gone;
create temp table hbroken as select pg_temp.own_request(1972001, 1970, 1) as res;
insert into hbroken select coalesce(l.limit_when_requested::text, 'null') || ' / ' || coalesce((select r.paced_limit from public.loan_pace_requests r where r.loan_id = l.id)::text, 'null') from public.loans l where l.id = pg_temp.l(1972001);
alter table public.pace_quest_completions_gone rename to pace_quest_completions;
delete from public.loans where id = pg_temp.l(1972001);
select pg_temp.check('H: when the pace sums themselves fail (a table they read is missing), the borrower''s loan request still goes through, with the plain limit saved on it (35, no paced limit); with the table back the engine paces again (a $30 request is refused)',
  (select array_agg(res order by res) = array['35 / null', 'ok'] from hbroken)
  and pg_temp.own_request(1972002, 1970, 30) like 'P0001 loans: request exceeds available credit%',
  (select string_agg(res, ' | ') from hbroken) || ' then ' || pg_temp.own_request(1972003, 1970, 30));
select pg_temp.check('H: the settings row and the table''s own rules are back as they were (mode all, the seeded rules, the check on mode refuses a junk word again)',
  (select s.mode = 'all' and s.rules = h.rules and s.test_users = h.test_users from public.pace_settings s, hset h)
  and (select count(*) = 1 from pg_constraint where conrelid = 'public.pace_settings'::regclass and conname = 'pace_settings_mode_check'));

-- ════ D1. Indonesia (users.market = 'ID') is not paced: exempt from everything new in this release ═══════
-- The same early repayment and opened request form that pace borrower 1970 above, with the switch on for
-- everyone: an Indonesian borrower stays at level 0, may ask for their whole stored limit, and nothing is
-- written about them.
select pg_temp.mk(1980, null, 35); update public.users set market = 'ID' where id = pg_temp.u(1980);
select pg_temp.paid(19801, 1980, 25, now() - interval '30 hours', 1);
select pg_temp.form(1980, now() - interval '1 hour');
create temp table d1p as select pg_temp.own_request(1980900, 1980, 30) as res;
select pg_temp.check('D1: with the engine on for everyone an Indonesian borrower is not paced: it does not apply, level 0, the paced limit is the stored 35, no quest, a $30 request of their own goes through with the plain limit saved on it, and no state or history row is written',
  (select mode = 'all' from public.pace_settings) and app_private.pace_applies(pg_temp.u(1970))
  and not app_private.pace_applies(pg_temp.u(1980)) and pg_temp.lvl(1980, now(), true) = 0 and pg_temp.lim(1980, now()) = 35
  and app_private.pace_quest_at(pg_temp.u(1980), now(), true) is null
  and (select res = 'ok' from d1p)
  and (select limit_when_requested = 35 and (select r.paced_limit from public.loan_pace_requests r where r.loan_id = loans.id) is null from public.loans where id = pg_temp.l(1980900))
  and pg_temp.state_rows(1980) = 0,
  (select res from d1p) || ' / level ' || pg_temp.lvl(1980, now(), true) || ' / ' || pg_temp.lim(1980, now()) || ' / rows ' || pg_temp.state_rows(1980));

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- Uses the stand-ins of ladder5.test.sql and game_lucky_try.test.sql (part 1 of each), plus the account
-- language column the quiz reads (live since 20261023160000_preferred_locale.sql).
alter table public.users add column if not exists preferred_locale text;
\endif
