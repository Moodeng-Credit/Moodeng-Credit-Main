-- Behaviour tests for migration 20261129110000_game_lucky_try.sql (on top of the hardening and the
-- five-group ladder migrations), and the long random run of the monthly budget with game wins.
--
-- Run against a THROWAWAY Postgres database only (never production):
--
--   createdb luckytest
--   psql -d luckytest -f supabase/tests/ladder5.test.sql                 -- part 1: the ladder's stand-ins
--   psql -d luckytest -f supabase/tests/game_lucky_try.test.sql          -- part 1: the game's stand-ins
--   psql -d luckytest -f supabase/migrations/20261128190100_limit_spin_hardening.sql
--   psql -d luckytest -f supabase/migrations/20261129100000_ladder_five_groups.sql
--   psql -d luckytest -f supabase/migrations/20261129110000_game_lucky_try.sql
--   (the three migrations again, to prove that is safe)
--   psql -d luckytest -v run_tests=1 -f supabase/tests/game_lucky_try.test.sql
--
-- Expected final line: "N/N passed". All people here are made up (numbered). Clocks and rolls are passed in.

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
create or replace function pg_temp.mk(n int, p_income text, p_cs int default 15, p_status text default 'approved', p_joined timestamptz default '2026-11-10+07')
returns void language sql as $$
  insert into public.users (id, cs, monthly_income, income_type, created_at, loan_access_status, credit_progression_paused)
  values (pg_temp.u(n), p_cs, p_income, 'full-time', p_joined, p_status, false) $$;
create or replace function pg_temp.loan(n int, p int, p_funded timestamptz, p_amount numeric default 15) returns void language sql as $$
  insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at) values (pg_temp.l(n), pg_temp.u(p), p_amount, 'Lent', p_funded) $$;
create or replace function pg_temp.cs(n int) returns numeric language sql as $$ select cs::numeric from public.users where id = pg_temp.u(n) $$;
-- D3 (owner, 2026-11-30): a lucky-try WIN is only earned by a borrower with a COUNTED repayment in the last
-- 30 days. pg_temp.repays(n) makes borrower n someone who borrows and repays: one counted repayment every
-- 25 days from 2026-11-25 to early 2028 (a loan far above any limit, funded 10 days before it was repaid, on
-- time). The sections about the try itself (B to G2) use it; the D3 section below is about borrowers without one.
create or replace function pg_temp.repays(n int) returns void language sql as $$
  insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, repaid_at, repayment_status)
  select gen_random_uuid(), pg_temp.u(n), 135, 'Lent', d - interval '10 days', d + interval '3 days', d, 'Paid'
  from generate_series(timestamptz '2026-11-25 09:00+08', timestamptz '2028-01-31 09:00+08', interval '25 days') d $$;
create or replace function pg_temp.ap(p_loan int, p_kind text, p_cs numeric, p_step numeric, p_drawn numeric, p_now timestamptz)
returns jsonb language plpgsql as $$
begin
  update public.loans set repayment_status = 'Paid', repaid_at = p_now,
    due_date = coalesce(due_date, case when p_kind = 'early' then funded_at + 2 * (p_now - funded_at) + interval '10 days' else p_now end)
  where id = pg_temp.l(p_loan) and repayment_status is distinct from 'Paid';
  return app_private.apply_loan_progression_at(pg_temp.l(p_loan), p_kind, p_cs, p_step, p_drawn, p_now);
end $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
-- n game days ending at p_until (one checked session a day), and Pandesal points.
create or replace function pg_temp.played(n int, p_days int, p_until timestamptz) returns void language sql as $$
  insert into public.chomp_sessions (user_id, started_at, last_level, last_level_at)
  select pg_temp.u(n), p_until - (i || ' days')::interval, 3, p_until - (i || ' days')::interval from generate_series(0, p_days - 1) i $$;
-- p_points earned by repaying, p_other from the game and from milestones (the total holds all of them).
create or replace function pg_temp.points(n int, p_points numeric, p_other numeric default 0) returns void language plpgsql as $$
begin
  insert into public.user_trust_points (user_id, points_total) values (pg_temp.u(n), ((p_points + p_other) * 1000000)::bigint)
  on conflict (user_id) do update set points_total = excluded.points_total;
  if p_points > 0 then
    insert into public.trust_point_events (user_id, event_type, delta, source_type, source_id) values (pg_temp.u(n), 'on_time_repayment', (p_points * 1000000)::bigint, 'loan_repayment', gen_random_uuid());
  end if;
  if p_other > 0 then
    insert into public.trust_point_events (user_id, event_type, delta, source_type, source_id) values
      (pg_temp.u(n), 'level_cleared', (p_other * 500000)::bigint, 'game', gen_random_uuid()),
      (pg_temp.u(n), 'verified', (p_other * 500000)::bigint, 'milestone', gen_random_uuid());
  end if;
end $$;
create or replace function pg_temp.try(n int, p_now timestamptz, p_roll numeric) returns jsonb language sql as $$
  select app_private.game_lucky_try_at(pg_temp.u(n), null, p_now, p_roll) $$;
-- ════ 0. gate CLOSED (final review 2026-11-30, MUST-FIX 2): no try, no raise, no row, no message ══════════
update public.ladder_deploy_state set functions_deployed_at = null, backfill_done_at = null;
select pg_temp.mk(1990, 'under_10k', 15, 'approved', timestamptz '2026-11-20 00:00:00+07');
create temp table g0 as select (select count(*) from public.test_http) as http0;
select pg_temp.check('0: gate closed: a forced winning roll is no try at all (null)',
  pg_temp.try(1990, timestamptz '2026-12-20 12:00:00+08', 0) is null and not app_private.ladder_live());
select pg_temp.check('0: gate closed: limit unchanged, no game_lucky_tries row, no limit_up call',
  pg_temp.cs(1990) = 15
  and not exists (select 1 from public.game_lucky_tries where user_id = pg_temp.u(1990))
  and (select count(*) from public.test_http) = (select http0 from g0));
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07', backfill_done_at = timestamptz '2026-10-01 00:05:00+07';
create temp table t as select timestamptz '2026-12-20 12:00:00+08' as n;   -- "now" for most checks: noon Manila
-- Raises are claimed (spec 6p) only when the switch says 'on'; the ladder migration writes it OFF (S3).
-- Sections A to G check the try itself with claims OFF (a win goes straight onto the limit); section G2 and
-- the random run switch them on.
select pg_temp.check('S3: the claims switch is there and OFF after the migrations (written by the ladder file)',
  (select value = 'off' from public.telegram_bot_settings where key = 'limit_claims') and not app_private.limit_claims_on());
-- A tier with the proof it needs (as in ladder5.test.sql): 3 / 4 = said 20-25k and a clean payslip of 18,000 / 22,000; 5 = an approved document.
create or replace function pg_temp.prove(n int, p_tier int) returns void language plpgsql as $$
begin
  update public.users set monthly_income = case p_tier when 1 then 'under_10k' when 2 then '10_14k' else '20_25k' end where id = pg_temp.u(n);
  if p_tier in (3, 4) then
    insert into public.pre_screenings (user_id, grade, graded_at, verdict)
    values (pg_temp.u(n), jsonb_build_object('income', jsonb_build_object('score', 9, 'read', jsonb_build_object('doc_type', 'payslip',
      'currency', 'PHP', 'readable', true, 'problem', null, 'warnings', '[]'::jsonb, 'net_pay', case p_tier when 3 then 18000 else 22000 end))),
      now() - interval '2 days', 'good');
  elsif p_tier = 5 then
    insert into public.income_documents (user_id, doc_type, decision, status, risk, verdict, score, flags, metrics, extracted, created_at)
    values (pg_temp.u(n), 'payslip', 'approved', 'done', 'green', 'looks_good', 90, '[]'::jsonb,
      jsonb_build_object('net_pay', 30000, 'months_covered', 1, 'monthly_in', 30000), jsonb_build_object('currency', 'PHP'), now() - interval '3 days');
  end if;
end $$;

-- ════ A. the odds ═══════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check('Pandesal bonus thresholds: 0-9 -> 0, 10 -> 1, 20 -> 2, 30 -> 3, 50 -> 4, 80 -> 5',
  (select array_agg(app_private.pandesal_luck_bonus(p) order by p) from unnest(array[0, 9.99, 10, 19, 20, 29, 30, 45, 49, 50, 79, 80, 90, 500]::numeric[]) p)
    = array[0, 0, 1, 1, 2, 2, 3, 3, 3, 4, 4, 5, 5, 5]);
select pg_temp.check('Pandesal bonus by on-time repayments as points are really awarded: 1 (10) -> +1, 3 in a row (45) -> +3, 5 in a row (90) -> +5',
  app_private.pandesal_luck_bonus(10) = 1 and app_private.pandesal_luck_bonus(45) = 3 and app_private.pandesal_luck_bonus(90) = 5);
-- one person per (days, points) pair
create temp table odds as
  select row_number() over ()::int + 1000 as n, d.days, p.points
  from (values (0), (1), (4), (6), (7), (10), (13), (14), (15), (20), (30)) d(days), (values (0), (10), (45), (90)) p(points);
select pg_temp.mk(n, '20_25k') from odds;
select pg_temp.played(n, days, (select n from t) - interval '1 hour') from odds where days > 0;
select pg_temp.points(n, points) from odds;
create temp table odds_r as select o.*, app_private.game_luck(pg_temp.u(o.n), (select n from t)) as luck from odds o;
select pg_temp.check('the odds table: chance = 5 + game days (at most 15) + Pandesal bonus, never over 25 (' || count(*) || ' combinations)',
  bool_and((luck->>'chance')::numeric = least(5 + least(days, 15) + app_private.pandesal_luck_bonus(points), 25)
           and (luck->>'days')::int = days and (luck->>'bonus')::int = app_private.pandesal_luck_bonus(points)),
  string_agg(days || '/' || points || '=' || (luck->>'chance'), ' ')) from odds_r;
select pg_temp.check('the lowest chance is 5 (never played, no Pandesal) and the highest is 25',
  (select min((luck->>'chance')::numeric) = 5 and max((luck->>'chance')::numeric) = 25 from odds_r));
select pg_temp.check('luck level = thirds of 5..25: under 12 -> 1, 12 to 18 -> 2, 19 and up -> 3',
  bool_and((luck->>'level')::int = case when (luck->>'chance')::numeric >= 19 then 3 when (luck->>'chance')::numeric >= 12 then 2 else 1 end)
  and count(distinct luck->>'level') = 3) from odds_r;
select pg_temp.mk(1100, '20_25k');
insert into public.chomp_sessions (user_id, started_at, last_level) values
  (pg_temp.u(1100), '2026-12-19 10:00+08', 3), (pg_temp.u(1100), '2026-12-19 22:00+08', 2),   -- the same Manila day twice
  (pg_temp.u(1100), '2026-12-18 23:30+08', 1),                                                 -- the day before
  (pg_temp.u(1100), '2026-12-17 10:00+08', 0),                                                 -- started, no checked level: not a game day
  (pg_temp.u(1100), '2026-11-20 11:00+08', 3),                                                 -- 30 days and an hour ago: outside
  (pg_temp.u(1100), '2026-11-20 13:00+08', 3);                                                 -- 29 days 23 hours ago: inside
select pg_temp.check('game days: distinct Manila days with a CHECKED session in the last 30 days (3 here)',
  (app_private.game_luck(pg_temp.u(1100), (select n from t))->>'days')::int = 3, app_private.game_luck(pg_temp.u(1100), (select n from t))::text);
select pg_temp.mk(1101, '20_25k'); select pg_temp.points(1101, 10, 300);
select pg_temp.check('Pandesal for luck counts only points earned by repaying (310 points, 300 from the game and milestones -> 10 -> +1)',
  app_private.pandesal_for_luck(pg_temp.u(1101)) = 10 and (app_private.game_luck(pg_temp.u(1101), (select n from t))->>'bonus')::int = 1);
select pg_temp.check('random_unit: always in [0, 1), and not constant',
  (select min(r) >= 0 and max(r) < 1 and count(distinct r) > 150 from (select app_private.random_unit() r from generate_series(1, 200)) x));

-- ════ B. one try: the roll, the row, the limit ═══════════════════════════════════════════════════════════
select pg_temp.mk(1201, '20_25k', 15); select pg_temp.repays(1201); select pg_temp.played(1201, 5, (select n from t)); select pg_temp.points(1201, 45);    -- chance 5 + 5 + 3 = 13
select pg_temp.mk(1202, '20_25k', 15); select pg_temp.repays(1202); select pg_temp.played(1202, 5, (select n from t)); select pg_temp.points(1202, 45);
create temp table b1 as select pg_temp.try(1201, (select n from t), 0.129999) as r;
create temp table b2 as select pg_temp.try(1202, (select n from t), 0.13) as r;
select pg_temp.check('a roll just under the chance (13%) wins: +$1 on the limit (15 -> 16)',
  (select (r->>'won')::boolean and (r->>'applied')::numeric = 1 and (r->>'to_limit')::numeric = 16 from b1) and pg_temp.cs(1201) = 16, (select r::text from b1));
select pg_temp.check('a roll equal to the chance loses: the limit stays', (select not (r->>'won')::boolean from b2) and pg_temp.cs(1202) = 15, (select r::text from b2));
select pg_temp.check('one audit row per try: day, game days, Pandesal, bonus, chance, won, applied',
  (select try_day = date '2026-12-20' and engagement_days = 5 and pandesal = 45 and pandesal_bonus = 3 and chance_pct = 13 and won and applied_usd = 1
          and not banked and from_limit = 15 and to_limit = 16 and created_at = (select n from t)
   from public.game_lucky_tries where user_id = pg_temp.u(1201))
  and (select not won and applied_usd = 0 and chance_pct = 13 from public.game_lucky_tries where user_id = pg_temp.u(1202)));
select pg_temp.check('a win is written to limit_budget_extras (kind game, $1), a loss is not; a LOST try is one notch on the sure path, a won one is none',
  (select count(*) = 1 and sum(amount) = 1 from public.limit_budget_extras where user_id = pg_temp.u(1201) and kind = 'game')
  and not exists (select 1 from public.limit_budget_extras where user_id = pg_temp.u(1202))
  and (select notches = 1 from public.limit_sure_state where user_id = pg_temp.u(1202)) and (select (r->'notch'->>'notches')::int = 1 from b2)
  and not exists (select 1 from public.limit_sure_state where user_id = pg_temp.u(1201))
  and (select count(*) = 1 from public.limit_sure_events where user_id = pg_temp.u(1202) and kind = 'notch_game'));
select pg_temp.check('Pandesal is never spent or changed by a try',
  (select points_total = 45000000 from public.user_trust_points where user_id = pg_temp.u(1201))
  and (select count(*) = 1 and sum(delta) = 45000000 from public.trust_point_events where user_id = pg_temp.u(1201)));
create temp table b3 as select pg_temp.try(1201, (select n from t) + interval '5 hours', 0) as r;
create temp table b4 as select pg_temp.try(1202, timestamptz '2026-12-20 23:59:59+08', 0) as r;
create temp table b5 as select pg_temp.try(1202, timestamptz '2026-12-21 00:00:00+08', 0) as r;
select pg_temp.check('one try per Manila day: a second try the same day is nothing (no row, no raise), win or lose',
  (select r is null from b3) and (select r is null from b4) and pg_temp.cs(1201) = 16
  and (select count(*) = 1 from public.game_lucky_tries where user_id = pg_temp.u(1201)));
select pg_temp.check('the next Manila day (00:00 Manila) a new try is allowed', (select (r->>'won')::boolean from b5) and pg_temp.cs(1202) = 16);
create temp table b6 (failed boolean);
do $$ begin perform pg_temp.try(1201, timestamptz '2026-12-25 12:00+08', 1); insert into b6 values (false);
exception when others then insert into b6 values (true); end $$;
select pg_temp.check('a roll outside [0, 1) is an error, not a win', (select failed from b6));

-- ════ C. two wins in any 30 days ═════════════════════════════════════════════════════════════════════════
select pg_temp.mk(1301, '25k_plus', 15); select pg_temp.repays(1301);
create temp table c1 as select d, pg_temp.try(1301, d, 0) as r from (values
  (timestamptz '2026-12-01 12:00+08'), ('2026-12-02 12:00+08'), ('2026-12-03 12:00+08'), ('2026-12-31 12:00+08'), ('2026-12-31 13:00+08'), ('2027-01-01 12:00:01+08')) v(d) order by d;
select pg_temp.check('two wins, then a third try inside 30 days plays with no chance (recorded: chance 0, win_cap) and the limit stays at +2',
  (select bool_and((r->>'won')::boolean) from c1 where d <= '2026-12-02 12:00+08')
  and (select not (r->>'won')::boolean and (r->>'chance')::numeric = 0 and r->>'note' = 'win_cap' from c1 where d = '2026-12-03 12:00+08'),
  (select jsonb_agg(r)::text from c1));
select pg_temp.check('exactly 30 days after the first win it still counts (closed window); a second later only one win is inside and a win is possible again',
  (select not (r->>'won')::boolean from c1 where d = '2026-12-31 12:00+08') and (select r is null from c1 where d = '2026-12-31 13:00+08')
  and (select (r->>'won')::boolean from c1 where d = '2027-01-01 12:00:01+08') and pg_temp.cs(1301) = 18, pg_temp.cs(1301)::text);

-- ════ D. the monthly cap: game wins count inside it, no overshoot (owner 2026-11-30) ══════════════════════════════════
select pg_temp.mk(1401, '10_14k', 15); select pg_temp.repays(1401);                                   -- tier 2: $3 a month, cap 25
select pg_temp.loan(14011, 1401, '2026-12-08 10:00+08'); select pg_temp.loan(14012, 1401, '2026-12-16 10:00+08', 20);
create temp table d1 as select pg_temp.ap(14011, 'full', 15, null, null, '2026-12-15 10:00+08') as r;      -- held 7 days into its second half: +1 = 16
insert into public.limit_budget_extras (user_id, kind, amount, created_at) values (pg_temp.u(1401), 'admin', 2, '2026-12-15 11:00+08');   -- the rest of the month's 3
create temp table d2 as select pg_temp.try(1401, '2026-12-16 12:00+08', 0) as r;                           -- banked
create temp table d3 as select pg_temp.try(1401, '2026-12-17 12:00+08', 0) as r;                           -- banked
create temp table d4 as select pg_temp.ap(14012, 'full', 16, null, null, '2026-12-25 10:00+08') as r;      -- asked at 16: full-limit; nothing left
select pg_temp.check('tier 2 with the month''s $3 used: two game wins are BANKED, not applied (16 stays 16: no overshoot)',
  (select (r->>'applied')::numeric = 0 and r->>'note' = 'over_month' from d2) and (select (r->>'applied')::numeric = 0 and r->>'note' = 'over_month' from d3)
  and pg_temp.cs(1401) = 16,
  (select r::text from d2) || (select r::text from d3));
select pg_temp.check('the month stays at its $3: the next held loan adds nothing (used 3 of 3)',
  (select r->>'status' = 'none' and r->>'reason' = 'budget' from d4) and pg_temp.cs(1401) = 16
  and app_private.spin_budget_used(pg_temp.u(1401), '2026-12-25 10:00+08', null, true) = 3, (select r::text from d4));
select pg_temp.mk(1402, '20_25k', 15); select pg_temp.repays(1402); select pg_temp.prove(1402, 3);    -- tier 3: $5 a month
select pg_temp.loan(14021, 1402, '2026-12-08 10:00+08');
create temp table d5 as select pg_temp.try(1402, '2026-12-10 12:00+08', 0) as r;                           -- 16 (used 1)
create temp table d6 as select pg_temp.ap(14021, 'full', 16, null, null, '2026-12-15 10:00+08') as r;      -- only 4 left: 20
select pg_temp.check('a game win first: the held loan then gets what is left of the month (tier 3: +4, 16 -> 20); steps never pass the cap',
  pg_temp.cs(1402) = 20 and (select (r->>'to_limit')::numeric = 20 from d6), (select r::text from d6));
select pg_temp.mk(1403, '10_14k', 10); select pg_temp.repays(1403);                                   -- tier 2: $3 a month
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(1403), null, 5, 0, 5, 10, '2026-12-05 10:00+08', '2026-12-05 10:00+08', false, 'spin');  -- an old +5: already at 3 + 2
create temp table d7 as select pg_temp.try(1403, '2026-12-10 12:00+08', 0) as r;
select pg_temp.check('tier 2 already past its month (an old +5): a win is banked, not applied',
  (select (r->>'won')::boolean and (r->>'banked')::boolean and (r->>'applied')::numeric = 0 and r->>'note' = 'over_month' from d7) and pg_temp.cs(1403) = 10
  and exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(1403)), (select r::text from d7));
select pg_temp.mk(1404, '10_14k', 10); select pg_temp.repays(1404);
create temp table d8 as select d, pg_temp.try(1404, d, 0) as r from (values (timestamptz '2026-12-10 12:00+08'), ('2026-12-11 12:00+08')) v(d);
select pg_temp.check('tier 2 with nothing used: two wins apply (10 -> 12)', pg_temp.cs(1404) = 12);
select pg_temp.mk(1405, 'under_10k', 15);
create temp table d9 as select pg_temp.try(1405, '2026-12-10 12:00+08', 0) as r, pg_temp.try(1405, '2026-12-11 12:00+08', 0.9999) as r2;
select pg_temp.check('M2: tier 1 (no loan tier): the try plays with NO chance (a roll of 0 does not win), nothing is banked (a win was banked before and could land later), a loss collects no notch',
  (select not (r->>'won')::boolean and not (r->>'banked')::boolean and (r->>'chance')::numeric = 0 and r->>'note' = 'tier1' and (r->>'applied')::numeric = 0
          and r2->'notch' = 'null'::jsonb and r2->>'note' = 'tier1' from d9) and pg_temp.cs(1405) = 15
  and not exists (select 1 from public.limit_sure_state where user_id = pg_temp.u(1405))
  and not exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(1405)), (select r::text || r2::text from d9));
-- Nit: the +$2 a game win may go past the month's cap is for tiers 2 and 3 only. Tiers 4 and 5 stay inside
-- their $10 month. Each borrower here has the whole month used already (a raise 5 days before).
select pg_temp.mk(1410 + t, null, 20), pg_temp.prove(1410 + t, t) from generate_series(2, 5) t; select pg_temp.repays(1410 + t) from generate_series(2, 5) t;
update public.users set cs = 12 where id = pg_temp.u(1412);
insert into public.limit_budget_extras (user_id, kind, amount, created_at)
select pg_temp.u(1410 + t), 'admin', case t when 2 then 3 when 3 then 5 else 10 end, timestamptz '2026-12-05 12:00+08' from generate_series(2, 5) t;
create temp table d10 as select t, d, pg_temp.try(1410 + t, d, 0) as r from generate_series(2, 5) t,
  (values (timestamptz '2026-12-10 12:00+08'), ('2026-12-11 12:00+08')) v(d);
select pg_temp.check('owner 2026-11-30: no overshoot in ANY tier: with the month''s cap used up, both wins are BANKED in tiers 2 to 5 (12 stays 12, 20 stays 20), never applied past the month',
  pg_temp.cs(1412) = 12 and pg_temp.cs(1413) = 20 and pg_temp.cs(1414) = 20 and pg_temp.cs(1415) = 20
  and (select bool_and((r->>'won')::boolean and (r->>'applied')::numeric = 0 and (r->>'banked')::boolean and r->>'note' = 'over_month') from d10)
  and (select bool_and(amount = 2) from public.limit_spin_bonus_bank where user_id in (select pg_temp.u(1410 + t) from generate_series(2, 5) t))
  and (select count(*) = 4 from public.limit_spin_bonus_bank where user_id in (select pg_temp.u(1410 + t) from generate_series(2, 5) t)),
  (select jsonb_agg(jsonb_build_object('t', t, 'applied', r->'applied', 'note', r->'note') order by t, d)::text from d10));
-- Nit: the bank holds 20 at most. A win that cannot be applied while it is full is not saved and is recorded
-- as "bank_full", never silently as "banked".
select pg_temp.mk(1420, '10_14k', 25); select pg_temp.repays(1420);                                   -- tier 2 at its cap
insert into public.limit_spin_bonus_bank (user_id, amount) values (pg_temp.u(1420), 19);
create temp table d11 as select d, pg_temp.try(1420, d, 0) as r, (select amount from public.limit_spin_bonus_bank where user_id = pg_temp.u(1420)) as bank
from (values (timestamptz '2026-12-10 12:00+08'), ('2026-12-11 12:00+08')) v(d) order by d;
select pg_temp.check('nit: the bank at 19: the first win is banked (20); the second finds it full: not saved, the try says "bank_full" and banked false (it said banked before), the bank stays at 20',
  (select (r->>'banked')::boolean and r->>'note' = 'at_ceiling' from d11 where d = timestamptz '2026-12-10 12:00+08')
  and (select (r->>'won')::boolean and not (r->>'banked')::boolean and r->>'note' = 'bank_full' and (r->>'applied')::numeric = 0 from d11 where d = timestamptz '2026-12-11 12:00+08')
  and (select amount = 20 from public.limit_spin_bonus_bank where user_id = pg_temp.u(1420)) and pg_temp.cs(1420) = 25
  and (select count(*) = 1 from public.game_lucky_tries where user_id = pg_temp.u(1420) and won and not banked and note = 'bank_full')
  and app_private.lucky_try_view((select r from d11 where d = timestamptz '2026-12-11 12:00+08')) = '{"won": true, "luck": 1, "bank_full": true}'::jsonb,
  (select jsonb_agg(r order by d)::text from d11));

-- M2 (the reviewer's g1 / g2): tier 1 with a TEAM NUMBER above the limit. 1406: said under 10k, team number
-- 40. 1407: the team named tier 1, number 40. Rolls of 0 on two days, then on day 45.
select pg_temp.mk(1406, 'under_10k', 20); insert into public.borrower_limit_ceilings (user_id, ceiling_usd, note) values (pg_temp.u(1406), 40, 'team');
select pg_temp.mk(1407, '20_25k', 20); insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id, note) values (pg_temp.u(1407), 40, 'g1', 'team');
create temp table d9b as select n, d, pg_temp.try(n, d, 0) as r from unnest(array[1406, 1407]) n,
  (values (timestamptz '2026-12-10 12:00+08'), ('2026-12-11 12:00+08'), ('2027-01-25 12:00+08')) v(d);
select pg_temp.check('M2: tier 1 with a team number of 40 (named by the team or not): three tries with the best roll win nothing (20 stays 20; it went 21, 22, 23 before): chance 0, nothing applied, banked, claimed or charged to the month, no notch',
  (select count(*) = 6 and bool_and(not (r->>'won')::boolean and (r->>'chance')::numeric = 0 and (r->>'applied')::numeric = 0 and not (r->>'banked')::boolean
     and r->>'note' = 'tier1' and r->'notch' = 'null'::jsonb and (r->>'to_limit')::numeric = 20) from d9b)
  and pg_temp.cs(1406) = 20 and pg_temp.cs(1407) = 20
  and (app_private.limit_ceiling(pg_temp.u(1406))->>'ceiling')::numeric = 40 and app_private.limit_ceiling(pg_temp.u(1407))->>'group' = 'g1'
  and not exists (select 1 from public.limit_spin_bonus_bank where user_id in (pg_temp.u(1406), pg_temp.u(1407)))
  and not exists (select 1 from public.limit_claims where user_id in (pg_temp.u(1406), pg_temp.u(1407)))
  and not exists (select 1 from public.limit_budget_extras where user_id in (pg_temp.u(1406), pg_temp.u(1407)))
  and not exists (select 1 from public.limit_sure_state where user_id in (pg_temp.u(1406), pg_temp.u(1407))),
  (select jsonb_agg(r)::text from d9b));

-- ════ E. never past the ceiling: banked as a boost ═══════════════════════════════════════════════════════
select pg_temp.mk(1501, '15_20k', 45); select pg_temp.repays(1501);                                   -- far above the tier 2 cap
create temp table e1 as select pg_temp.try(1501, (select n from t), 0) as r;
select pg_temp.check('at the ceiling a win is banked (limit_spin_bonus_bank), the limit stays, nothing counts as used',
  (select (r->>'won')::boolean and (r->>'banked')::boolean and (r->>'applied')::numeric = 0 and r->>'note' = 'at_ceiling' from e1) and pg_temp.cs(1501) = 45
  and exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(1501))
  and not exists (select 1 from public.limit_budget_extras where user_id = pg_temp.u(1501)), (select r::text from e1));
select pg_temp.mk(1502, 'under_200', 50); select pg_temp.loan(15021, 1502, '2026-11-20 10:00+08', 50);    -- frozen above the g2 top
create temp table e2 as select pg_temp.try(1502, (select n from t), 0) as r;
select pg_temp.check('a borrower frozen above their group''s top: banked too, the limit does not grow', (select (r->>'banked')::boolean from e2) and pg_temp.cs(1502) = 50);
select pg_temp.mk(1503, '10_14k', 24); select pg_temp.repays(1503);
create temp table e3 as select d, pg_temp.try(1503, d, 0) as r from (values (timestamptz '2026-12-19 12:00+08'), ('2026-12-20 12:00+08')) v(d);
select pg_temp.check('one dollar under the cap: the first win applies (24 -> 25), the second is banked', pg_temp.cs(1503) = 25
  and (select (r->>'banked')::boolean from e3 where d = '2026-12-20 12:00+08'));
select pg_temp.mk(1504, '20_25k', 25); select pg_temp.repays(1504); select pg_temp.prove(1504, 4); select pg_temp.loan(15041, 1504, '2026-12-08 10:00+08', 25);
create temp table e4 as select pg_temp.try(1504, '2026-12-10 12:00+08', 0) as r;
create temp table e5 as select pg_temp.ap(15041, 'full', 26, null, null, '2026-12-23 10:00+08') as r;
select pg_temp.check('tier 4: the $1 is not swallowed by the step, and it counts in the month (25 -> 26, then the held loan adds the 9 that are left: 35)',
  pg_temp.cs(1504) = 35 and (select r->>'status' = 'applied' from e5), (select r::text from e5));

-- ════ F. who gets no try ═════════════════════════════════════════════════════════════════════════════════
select pg_temp.mk(1601, '20_25k', 25, 'rejected');
select pg_temp.mk(1602, '20_25k', 25); update public.users set credit_progression_paused = true where id = pg_temp.u(1602);
select pg_temp.mk(1603, '20_25k', 25, 'approved', '2026-08-15+07');
select pg_temp.mk(1604, '20_25k', 25);
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date) values (pg_temp.l(16041), pg_temp.u(1604), 25, 'Lent', '2026-11-10 10:00+08', '2026-12-10 00:00+00');
select pg_temp.mk(1605, '20_25k', 25);                                    -- a loan out, due later: fine
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date) values (pg_temp.l(16051), pg_temp.u(1605), 25, 'Lent', '2026-12-10 10:00+08', '2027-01-09 00:00+00');
select pg_temp.mk(1606, '20_25k', 25);                                    -- due TODAY: not overdue until the day ends
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date) values (pg_temp.l(16061), pg_temp.u(1606), 25, 'Lent', '2026-12-01 10:00+08', '2026-12-20 00:00+00');
create temp table f1 as select n, pg_temp.try(n, (select n from t), 0) as r from generate_series(1601, 1606) n;
select pg_temp.check('no try (no row, no raise) for: not approved, growth paused, joined before 2026-09-01, an overdue loan',
  (select bool_and(r is null) from f1 where n <= 1604)
  and not exists (select 1 from public.game_lucky_tries where user_id in (pg_temp.u(1601), pg_temp.u(1602), pg_temp.u(1603), pg_temp.u(1604)))
  and pg_temp.cs(1601) = 25 and pg_temp.cs(1604) = 25, (select jsonb_agg(r)::text from f1));
select pg_temp.check('a loan that is out but not overdue (due later, or due today) does not block the try',
  (select bool_and((r->>'won')::boolean) from f1 where n >= 1605));
-- S7: a two-payment loan whose FIRST part is late is overdue, although its final due date is weeks away
select pg_temp.mk(1607, '25k_plus', 70); select pg_temp.mk(1608, '25k_plus', 70);
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, repaid_amount, repayment_schedule) values
  (pg_temp.l(16071), pg_temp.u(1607), 70, 'Lent', '2026-11-25 10:00+08', '2027-01-09 00:00+00', 0,
   '[{"due": "2026-12-10", "amount": 38.5}, {"due": "2027-01-09", "amount": 38.5}]'::jsonb),
  (pg_temp.l(16081), pg_temp.u(1608), 70, 'Lent', '2026-11-25 10:00+08', '2027-01-09 00:00+00', 38.5,
   '[{"due": "2026-12-10", "amount": 38.5}, {"due": "2027-01-09", "amount": 38.5}]'::jsonb);
create temp table f2 as select n, pg_temp.try(n, (select n from t), 0) as r from generate_series(1607, 1608) n;
select pg_temp.check('S7: two-payment loan, first part unpaid past its date: overdue, no try; first part paid: not overdue, the try plays',
  (select r is null from f2 where n = 1607) and (select (r->>'won')::boolean from f2 where n = 1608), (select jsonb_agg(r)::text from f2));
-- N3: never two tries within 6 hours, whatever the calendar day
select pg_temp.mk(1609, '25k_plus', 30);
create temp table f3 as select d, pg_temp.try(1609, d, 0.9999) as r from (values
  (timestamptz '2026-12-18 23:55+08'), ('2026-12-19 00:05+08'), ('2026-12-19 05:54+08'), ('2026-12-19 05:55+08')) v(d) order by d;
select pg_temp.check('N3: a try at 23:55, then 00:05 and 05:54 the next day: nothing (under 6 hours); at 05:55 the next try plays',
  (select r is not null from f3 where d = '2026-12-18 23:55+08') and (select r is null from f3 where d = '2026-12-19 00:05+08')
  and (select r is null from f3 where d = '2026-12-19 05:54+08') and (select r is not null from f3 where d = '2026-12-19 05:55+08')
  and (select count(*) = 2 from public.game_lucky_tries where user_id = pg_temp.u(1609)));

-- ════ G. the game's own call (chomp_level_reward) and what the borrower's app sees ═══════════════════════
select pg_temp.mk(1701, '20_25k', 25);
update public.users set account_status = 'active' where id = pg_temp.u(1701);
insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (pg_temp.u(1701), null, 2, 0, 25, 27, now() + interval '2 days', null, true, 'spin');
insert into public.chomp_sessions (id, user_id, started_at, last_level, last_level_at)
  values (pg_temp.l(1701), pg_temp.u(1701), now() - interval '5 minutes', 2, now() - interval '1 minute');
create temp table g1 (step text, r jsonb);
grant all on g1 to authenticated;
set role authenticated;
select pg_temp.as_user(pg_temp.u(1701));
insert into g1 select 'luck_before', public.my_game_luck();
insert into g1 select 'no_session', public.chomp_level_reward(3, null);
insert into g1 select 'level3', public.chomp_level_reward(3, pg_temp.l(1701));
insert into g1 select 'level3_again', public.chomp_level_reward(3, pg_temp.l(1701));
insert into g1 select 'luck_after', public.my_game_luck();
reset role;
select pg_temp.check('chomp_level_reward: level 3 without a checked session gives no try; with one it gives exactly one',
  (select not (r ? 'lucky') from g1 where step = 'no_session') and (select r ? 'lucky' from g1 where step = 'level3')
  and (select not (r ? 'lucky') from g1 where step = 'level3_again')
  and (select count(*) = 1 from public.game_lucky_tries where user_id = pg_temp.u(1701) and session_id = pg_temp.l(1701)), (select jsonb_agg(r)::text from g1));
select pg_temp.check('what the app gets for a try: only won, luck (1-3), limit / claim + amount / banked, and their notch bar after a lost one. Never the chance, the days'' weight or the roll',
  (select (select bool_and(k in ('won', 'luck', 'limit', 'banked', 'claim', 'amount', 'notches', 'notches_for', 'sure', 'sure_needs_repay', 'saved_needs_repay', 'bank_full')) from jsonb_object_keys(r->'lucky') k)
          and (r->'lucky'->>'luck')::int between 1 and 3 and jsonb_typeof(r->'lucky'->'won') = 'boolean'
          and r::text !~* 'chance|pct|percent|roll' from g1 where step = 'level3'), (select r::text from g1 where step = 'level3'));
select pg_temp.check('the old Shark bonus is gone: bonus and banked are always false, the waiting spin got no +$1, nothing was banked by the game',
  (select bool_and(not (r->>'bonus')::boolean and not (r->>'banked')::boolean) from g1 where step like 'level3%' or step = 'no_session')
  and (select bonus = 0 from public.limit_boost_spins where user_id = pg_temp.u(1701))
  and ((select (r->'lucky'->>'won')::boolean from g1 where step = 'level3') or not exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(1701))));
select pg_temp.check('the game gives no Pandesal any more (spec 6d): points 0 on every call, no point event written',
  (select bool_and((r->>'points')::int = 0) from g1 where step like 'level3%' or step = 'no_session')
  and not exists (select 1 from public.trust_point_events where user_id = pg_temp.u(1701)));
select pg_temp.check('my_game_luck: luck 1-3, their own days and Pandesal, tried_today; never a percentage',
  (select (select bool_and(k in ('luck', 'days', 'pandesal', 'tried_today')) from jsonb_object_keys(r) k) and (r->>'luck')::int between 1 and 3
          and not (r->>'tried_today')::boolean from g1 where step = 'luck_before')
  and (select (r->>'tried_today')::boolean from g1 where step = 'luck_after'), (select jsonb_agg(r)::text from g1 where step like 'luck%'));
select pg_temp.check('lucky_try_view: a banked win says banked and no limit; a loss says only won = false and the luck level',
  app_private.lucky_try_view('{"won": true, "applied": 0, "banked": true, "to_limit": 45, "level": 2, "chance": 13}'::jsonb) = '{"won": true, "luck": 2, "banked": true}'::jsonb
  and app_private.lucky_try_view('{"won": false, "applied": 0, "banked": false, "to_limit": 45, "level": 1, "chance": 6}'::jsonb) = '{"won": false, "luck": 1}'::jsonb
  and app_private.lucky_try_view('{"won": true, "applied": 1, "banked": false, "to_limit": 26, "level": 3, "chance": 25}'::jsonb) = '{"won": true, "luck": 3, "limit": 26}'::jsonb
  and app_private.lucky_try_view('{"won": true, "applied": 1, "claim": true, "banked": false, "to_limit": 26, "level": 3, "chance": 25}'::jsonb) = '{"won": true, "luck": 3, "claim": true, "amount": 1}'::jsonb
  and app_private.lucky_try_view('{"won": false, "applied": 0, "banked": false, "level": 1, "chance": 6, "notch": {"notches": 2, "need": 5}}'::jsonb) = '{"won": false, "luck": 1, "notches": 2, "notches_for": 5, "sure": false}'::jsonb
  and app_private.lucky_try_view('{"won": false, "applied": 0, "banked": false, "level": 1, "notch": {"notches": 0, "need": 5, "bump": {"status": "applied"}}}'::jsonb) = '{"won": false, "luck": 1, "notches": 0, "notches_for": 5, "sure": true}'::jsonb
  -- S1: a full bar waiting for a counted repayment: the app is told so, with one plain yes
  and app_private.lucky_try_view('{"won": false, "applied": 0, "banked": false, "level": 1, "notch": {"notches": 5, "need": 5, "needs_repay": true}}'::jsonb) = '{"won": false, "luck": 1, "notches": 5, "notches_for": 5, "sure": false, "sure_needs_repay": true}'::jsonb);
select pg_temp.check('grants: the borrower''s app can call chomp_level_reward and my_game_luck, and cannot reach the try itself or the table',
  has_function_privilege('authenticated', 'public.chomp_level_reward(integer, uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.my_game_luck()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.game_lucky_try_at(uuid, uuid, timestamptz, numeric)', 'execute')
  and not has_function_privilege('anon', 'public.my_game_luck()', 'execute')
  and not has_table_privilege('authenticated', 'public.game_lucky_tries', 'select'));

-- ════ G2. the sure path and claimed raises, from the game ═══════════════════════════════════════════════
select pg_temp.mk(1801, '10_14k', 15); select pg_temp.repays(1801);
-- (S1) 1801 repaid a loan that counts (their full limit, on time, 10 days after funding) five days before:
-- the notch bar only pays out for someone who is really borrowing and repaying.
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, repaid_at, repayment_status)
values (pg_temp.l(18011), pg_temp.u(1801), 15, 'Lent', timestamptz '2026-11-25 10:00+08', timestamptz '2026-12-25 10:00+08', timestamptz '2026-12-05 10:00+08', 'Paid');
create temp table g2 as select d, pg_temp.try(1801, d, 0.9999) as r, pg_temp.cs(1801) as cs
  from (select timestamptz '2026-12-10 12:00+08' + (i || ' days')::interval as d from generate_series(0, 5) i) x order by d;
select pg_temp.check('five lost tries on five days: notches 1, 2, 3, 4, then the guaranteed +$1 (15 -> 16) and the bar starts again; the sixth is notch 1',
  (select array_agg((r->'notch'->>'notches')::int order by d) from g2) = array[1, 2, 3, 4, 0, 1]
  and (select array_agg(cs order by d) from g2) = array[15, 15, 15, 15, 16, 16]::numeric[]
  and (select r->'notch'->'bump'->>'status' = 'applied' from g2 where d = '2026-12-14 12:00+08')
  and (select count(*) = 1 and sum(amount) = 1 from public.limit_budget_extras where user_id = pg_temp.u(1801) and kind = 'sure'), (select jsonb_agg(r->'notch' order by d)::text from g2));
update public.ladder_settings set rules = '{"sure": {"notch_lucky_try": 0}}'::jsonb;
create temp table g2b as select pg_temp.try(1801, '2026-12-20 12:00+08', 0.9999) as r;
select pg_temp.check('the settings row can switch lucky-try notches off (notch_lucky_try 0): a lost try then adds nothing',
  (select r->'notch' = 'null'::jsonb from g2b) and (select notches = 1 from public.limit_sure_state where user_id = pg_temp.u(1801)), (select r::text from g2b));
update public.ladder_settings set rules = '{}'::jsonb;
-- S1 (the reviewer's d3 D8): NO borrowing at all, one LOST lucky try a day and the hourly job once a day, for
-- 180 days, tiers 2 to 5 (claims off: a raise would go straight onto the limit). Before the fix the limit
-- climbed with games alone (tier 2: 10 -> 25 and 20 banked; tiers 4 and 5: 15 -> 51).
create temp table d8s (tier int, day int, cs numeric, bank int, notches int);
do $$
declare tr int; d int; v_now timestamptz;
begin
  for tr in 2..5 loop
    perform pg_temp.mk(1880 + tr, null, case when tr = 2 then 10 else 15 end);
    perform pg_temp.prove(1880 + tr, tr);
    for d in 1..180 loop
      v_now := timestamptz '2026-12-10 12:00+08' + make_interval(days => d);
      perform app_private.game_lucky_try_at(pg_temp.u(1880 + tr), null, v_now, 0.999);
      perform app_private.unlock_limit_spins_at(v_now + interval '1 hour');
      if d % 30 = 0 then
        insert into d8s select tr, d, pg_temp.cs(1880 + tr), coalesce((select amount from public.limit_spin_bonus_bank where user_id = pg_temp.u(1880 + tr)), 0),
          (select notches from public.limit_sure_state where user_id = pg_temp.u(1880 + tr));
      end if;
    end loop;
  end loop;
end $$;
select pg_temp.check('S1: 180 days of a lost lucky try every day and NO loan, tiers 2 to 5: zero growth (10 / 15 / 15 / 15 throughout), nothing banked, nothing waiting to be claimed; the bar sits full at 5',
  (select count(*) = 24 and bool_and(cs = case when tier = 2 then 10 else 15 end and bank = 0 and notches = 5) from d8s)
  and (select count(*) = 4 * 180 from public.game_lucky_tries where user_id in (select pg_temp.u(1880 + t) from generate_series(2, 5) t))
  and not exists (select 1 from public.limit_claims where user_id in (select pg_temp.u(1880 + t) from generate_series(2, 5) t))
  and not exists (select 1 from public.limit_budget_extras where user_id in (select pg_temp.u(1880 + t) from generate_series(2, 5) t))
  and not exists (select 1 from public.limit_sure_events where kind in ('bump', 'banked', 'landed') and user_id in (select pg_temp.u(1880 + t) from generate_series(2, 5) t))
  and not exists (select 1 from public.loans where borrower_user_id in (select pg_temp.u(1880 + t) from generate_series(2, 5) t)),
  (select string_agg('t' || tier || ' d' || day || ': $' || cs || ' bank ' || bank || ' notches ' || notches, ' | ' order by tier, day) from d8s));
select pg_temp.check('S1: the try''s own answer says the bar is full and waiting (sure_needs_repay), through what the app may see',
  (select app_private.lucky_try_view(app_private.game_lucky_try_at(pg_temp.u(1883), null, timestamptz '2027-07-01 12:00+08', 0.999))
     = '{"won": false, "luck": 1, "notches": 5, "notches_for": 5, "sure": false, "sure_needs_repay": true}'::jsonb));
-- ════ D3. games alone do not climb, WINS included (owner, 2026-11-30) ═══════════════════════════════════
-- The reviewer's D9: tier 2 at $10, NO loan ever, a try every day for 150 days, a winning roll on every
-- 15th day (the two wins a month the rules allow), the hourly job once a day. Before: $10 -> $17.
select pg_temp.mk(1900, '10_14k', 10);
do $$
declare d int; v_now timestamptz;
begin
  for d in 1..150 loop
    v_now := timestamptz '2026-12-10 12:00+08' + make_interval(days => d);
    perform app_private.game_lucky_try_at(pg_temp.u(1900), null, v_now, case when d % 15 = 1 then 0 else 0.999 end);
    perform app_private.unlock_limit_spins_at(v_now + interval '1 hour');
  end loop;
end $$;
select pg_temp.check('D3: a NON-BORROWER (tier 2, no loan ever) with two winning rolls a month for 150 days ends at their START limit ($10; it was $17 before): every win is saved, none is earned, nothing lands, the month is never charged, nothing waits to be claimed',
  pg_temp.cs(1900) = 10
  and (select count(*) filter (where won) between 5 and 10 and bool_and(applied_usd = 0 and to_limit = from_limit) and bool_and(banked and note = 'needs_repay') filter (where won)
       from public.game_lucky_tries where user_id = pg_temp.u(1900))
  and (select amount from public.limit_spin_bonus_bank where user_id = pg_temp.u(1900)) = (select count(*) from public.game_lucky_tries where user_id = pg_temp.u(1900) and won)
  and not exists (select 1 from public.limit_budget_extras where user_id = pg_temp.u(1900))
  and not exists (select 1 from public.limit_claims where user_id = pg_temp.u(1900))
  and not exists (select 1 from public.limit_sure_events where user_id = pg_temp.u(1900) and kind in ('bump', 'landed'))
  and not exists (select 1 from public.loans where borrower_user_id = pg_temp.u(1900)),
  (select 'cs ' || pg_temp.cs(1900) || ', wins ' || count(*) filter (where won) || ', bank ' || coalesce((select amount::text from public.limit_spin_bonus_bank where user_id = pg_temp.u(1900)), 'none')
     || ', notes ' || coalesce(string_agg(distinct note, ',') filter (where won), '') from public.game_lucky_tries where user_id = pg_temp.u(1900)));
select pg_temp.check('D3: never more than 2 wins in any 30 days, saved ones included',
  (select coalesce(max(c), 0) <= 2 from (select (select count(*) from public.game_lucky_tries y where y.user_id = x.user_id and y.won and y.created_at <= x.created_at and y.created_at >= x.created_at - interval '30 days') c
                                         from public.game_lucky_tries x where x.user_id = pg_temp.u(1900) and x.won) q));
-- what the try answers, and what the app may see of it
select pg_temp.mk(1901, '10_14k', 10);
create temp table d3a as select pg_temp.try(1901, timestamptz '2026-12-20 12:00+08', 0) as r;
select pg_temp.check('D3: the try''s answer for a saved win: won, nothing applied, banked, note needs_repay, "saved_needs_repay": true and 1 dollar saved; the app sees banked (an older app says "saved") + saved_needs_repay + amount 1, and no limit, no claim',
  (select (r->>'won')::boolean and (r->>'applied')::numeric = 0 and (r->>'banked')::boolean and r->>'note' = 'needs_repay' and (r->>'saved_needs_repay')::boolean
          and (r->>'saved')::int = 1 and (r->>'to_limit')::numeric = 10 and not (r->>'claim')::boolean from d3a)
  and (select app_private.lucky_try_view(r) = '{"won": true, "luck": 1, "banked": true, "saved_needs_repay": true, "amount": 1}'::jsonb from d3a)
  and pg_temp.cs(1901) = 10 and (select amount = 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(1901)),
  (select r::text || ' view ' || app_private.lucky_try_view(r)::text from d3a));
-- the 30 days, exactly: a counted repayment 31 days before the win does not count, one 29 days before does
select pg_temp.mk(1902, '20_25k', 15); select pg_temp.prove(1902, 4);
select pg_temp.mk(1903, '20_25k', 15); select pg_temp.prove(1903, 4);
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date, repaid_at, repayment_status) values
  (pg_temp.l(19021), pg_temp.u(1902), 15, 'Lent', '2026-12-09 12:00+08', '2027-01-08 12:00+08', '2026-12-19 11:00+08', 'Paid'),   -- 31 days and an hour before
  (pg_temp.l(19031), pg_temp.u(1903), 15, 'Lent', '2026-12-09 12:00+08', '2027-01-08 12:00+08', '2026-12-21 12:00+08', 'Paid'),   -- 29 days before
  (pg_temp.l(19032), pg_temp.u(1903), 14, 'Lent', '2026-12-09 12:00+08', '2027-01-08 12:00+08', '2026-12-22 12:00+08', 'Paid');   -- smaller than the limit: never counted
create temp table d3b as select n, pg_temp.try(n, timestamptz '2027-01-19 12:00+08', 0) as r, pg_temp.cs(n) as cs from (values (1902), (1903)) v(n);
select pg_temp.check('D3: the same rule as the sure path (app_private.repaid_lately_at): a counted repayment 31 days ago -> the win is saved (15 stays 15); one 29 days ago -> the win is EARNED as before (15 -> 16, charged to the month, no "saved" keys)',
  (select (r->>'banked')::boolean and r->>'note' = 'needs_repay' and cs = 15 from d3b where n = 1902)
  and (select (r->>'applied')::numeric = 1 and not (r->>'banked')::boolean and r->>'note' is null and cs = 16 and not (r ? 'saved_needs_repay') and not (r ? 'saved') from d3b where n = 1903)
  and (select count(*) = 1 from public.limit_budget_extras where user_id = pg_temp.u(1903) and kind = 'game')
  and not exists (select 1 from public.limit_budget_extras where user_id = pg_temp.u(1902)),
  (select jsonb_agg(r order by n)::text from d3b));
-- the saved wins LAND once they repay a loan that counts: one dollar a run of the job, inside the month's cap
-- (tier 2: $3 in any 30 days), and stop again 30 days after that repayment.
create temp table d3c (step text, cs numeric, bank integer, landed bigint, used numeric);
create or replace function pg_temp.d3c(p_step text, p_now timestamptz) returns void language sql as $$
  insert into d3c select p_step, pg_temp.cs(1900), coalesce((select amount from public.limit_spin_bonus_bank where user_id = pg_temp.u(1900)), 0),
    (select count(*) from public.limit_sure_events where user_id = pg_temp.u(1900) and kind = 'landed'),
    app_private.spin_budget_used(pg_temp.u(1900), p_now, null, true) $$;
select pg_temp.d3c('before', timestamptz '2027-05-20 12:00+08');
insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, due_date) values (pg_temp.l(19001), pg_temp.u(1900), 10, 'Lent', '2027-05-20 12:00+08', '2027-06-19 12:00+08');
create temp table d3c_r as select pg_temp.ap(19001, 'full', 10, null, null, timestamptz '2027-06-10 12:00+08') as r;       -- held into its second half, on time
select pg_temp.d3c('repaid', timestamptz '2027-06-10 12:00+08');
do $$ declare d int; begin
  for d in 1..10 loop perform app_private.unlock_limit_spins_at(timestamptz '2027-06-10 13:00+08' + make_interval(days => d)); end loop;
end $$;
select pg_temp.d3c('ten days of the job', timestamptz '2027-06-20 13:00+08');
do $$ declare d int; begin
  for d in 31..60 loop perform app_private.unlock_limit_spins_at(timestamptz '2027-06-10 13:00+08' + make_interval(days => d)); end loop;
end $$;
select pg_temp.d3c('days 31 to 60, no new repayment', timestamptz '2027-08-09 13:00+08');
select pg_temp.check('D3: the saved wins land once they make a counted repayment: one dollar a run, and with that repayment''s own raises never more than the month''s cap (tier 2: $3 in 30 days: 10 -> 13); each landing takes one out of the bank and is logged',
  (select cs = 10 and landed = 0 from d3c where step = 'before')
  -- (the repayment itself gave the tier's step, 10 -> 11, and the full notch bar's +$1 went into the bank)
  and (select r.cs = 11 and a.cs = 13 and a.used = 3 and a.landed = 2 and a.landed = r.bank - a.bank and a.cs - r.cs = a.landed
       from d3c a, d3c r where a.step = 'ten days of the job' and r.step = 'repaid'),
  (select string_agg(step || ': $' || cs || ' bank ' || bank || ' landed ' || landed || ' used ' || used, ' | ') from d3c) || ' ' || (select r::text from d3c_r));
select pg_temp.check('D3: more than 30 days after that repayment (no new one) nothing more lands, though the month has room again and wins are still saved',
  (select a.cs = b.cs and a.landed = b.landed and a.bank = b.bank and a.bank > 0 and a.used = 0
   from d3c a, d3c b where a.step = 'days 31 to 60, no new repayment' and b.step = 'ten days of the job'),
  (select string_agg(step || ': $' || cs || ' bank ' || bank || ' landed ' || landed || ' used ' || used, ' | ') from d3c));
-- the bank's 20: a non-borrower's win that finds it full is NOT saved, and the app is told
select pg_temp.mk(1904, '10_14k', 10);
insert into public.limit_spin_bonus_bank (user_id, amount) values (pg_temp.u(1904), 19);
create temp table d3d as select d, pg_temp.try(1904, d, 0) as r from (values (timestamptz '2026-12-20 12:00+08'), ('2026-12-21 12:00+08')) v(d) order by d;
select pg_temp.check('D3: the bank''s maximum is respected: at 19 the win is saved (20, saved_needs_repay); the next finds it full: not saved, note bank_full, banked false, no "saved" keys, and the app gets "bank_full": true (never "saved", never a new limit)',
  (select (r->>'banked')::boolean and (r->>'saved_needs_repay')::boolean and (r->>'saved')::int = 1 from d3d where d = timestamptz '2026-12-20 12:00+08')
  and (select (r->>'won')::boolean and not (r->>'banked')::boolean and r->>'note' = 'bank_full' and not (r ? 'saved_needs_repay') from d3d where d = timestamptz '2026-12-21 12:00+08')
  and (select app_private.lucky_try_view(r) = '{"won": true, "luck": 1, "bank_full": true}'::jsonb from d3d where d = timestamptz '2026-12-21 12:00+08')
  and (select amount = 20 from public.limit_spin_bonus_bank where user_id = pg_temp.u(1904)) and pg_temp.cs(1904) = 10,
  (select jsonb_agg(r order by d)::text from d3d));
-- Indonesia (fix round 2026-11-30, review s12): NO lucky try at all, exactly as on staging (the game never
-- touched an Indonesian limit there): no try, no row, the limit stays; the game's own call answers its plain shape.
select pg_temp.mk(1905, null, 15, 'approved', '2026-10-15+07'); update public.users set market = 'ID', account_status = 'active' where id = pg_temp.u(1905);
create temp table d3e as select pg_temp.try(1905, timestamptz '2026-12-20 12:00+08', 0) as r;
select pg_temp.check('D3 / review s12: Indonesia (users.market = ID) gets no lucky try: a winning roll with no loan gives nothing (null, no row), the limit stays 15, nothing banked',
  (select r is null from d3e) and pg_temp.cs(1905) = 15 and not exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(1905))
  and not exists (select 1 from public.game_lucky_tries where user_id = pg_temp.u(1905)), (select coalesce(r::text, 'null') from d3e));
insert into public.chomp_sessions (id, user_id, started_at, last_level, last_level_at)
  values (pg_temp.l(1905), pg_temp.u(1905), now() - interval '5 minutes', 2, now() - interval '1 minute');
create temp table d3f (r jsonb);
grant all on d3f to authenticated;
create or replace function app_private.random_unit() returns numeric language sql as $$ select 0::numeric $$;   -- (a sure win, if a try were made)
set role authenticated;
select pg_temp.as_user(pg_temp.u(1905));
insert into d3f select public.chomp_level_reward(3, pg_temp.l(1905));
reset role;
select pg_temp.check('D3 / review s12: an Indonesian borrower clearing level 3 in a checked session gets the plain answer {points 0, bonus false, banked false} (no "lucky"), and the limit stays 15',
  (select r = '{"points": 0, "bonus": false, "banked": false}'::jsonb from d3f) and pg_temp.cs(1905) = 15
  and not exists (select 1 from public.game_lucky_tries where user_id = pg_temp.u(1905)), (select r::text from d3f));
create or replace function app_private.random_unit() returns numeric language sql volatile set search_path to '' as $$
  select ('x' || right(replace(gen_random_uuid()::text, '-', ''), 12))::bit(48)::bigint / 281474976710656.0 $$;
update public.telegram_bot_settings set value = 'on' where key = 'limit_claims';
select pg_temp.mk(1802, '10_14k', 24); select pg_temp.repays(1802);
update public.users set account_status = 'active' where id = pg_temp.u(1802);
create temp table g3 as select d, pg_temp.try(1802, d, 0) as r, pg_temp.cs(1802) as cs from (values (timestamptz '2026-12-10 12:00+08'), ('2026-12-11 12:00+08')) v(d) order by d;
select pg_temp.check('claims on: a win is EARNED (a waiting row, source game, the try as ref; the stored limit stays 24) and charged at once: the month counts it and the cap is reached, so the second win is banked',
  (select (r->>'claim')::boolean and (r->>'applied')::numeric = 1 and (r->>'from_limit')::numeric = 24 and (r->>'to_limit')::numeric = 25 from g3 where d = '2026-12-10 12:00+08')
  and (select (r->>'banked')::boolean and r->>'note' = 'at_ceiling' from g3 where d = '2026-12-11 12:00+08') and pg_temp.cs(1802) = 24
  and (select count(*) = 1 and max(source) = 'game' and max(amount) = 1 and bool_and(claimed_at is null and ref = (select id from public.game_lucky_tries where user_id = pg_temp.u(1802) and won and applied_usd = 1))
       from public.limit_claims where user_id = pg_temp.u(1802))
  and app_private.spin_budget_used(pg_temp.u(1802), '2026-12-11 12:00+08', null, true) = 1, (select jsonb_agg(r order by d)::text from g3));
create temp table g3b (v jsonb);
grant all on g3b to authenticated;
set role authenticated;
select pg_temp.as_user(pg_temp.u(1802));
insert into g3b select public.claim_limit_increase();
reset role;
select pg_temp.check('claims on: the game win lands when they claim (24 -> 25)', (select (v->>'claimed')::numeric = 1 and (v->>'new_limit')::numeric = 25 from g3b) and pg_temp.cs(1802) = 25);

-- ════ H. the long random run: loans funded before and after the switch, spins, steps, game wins, claims ══
-- 16 made-up borrowers, four in each of tiers 2 to 5, starting at $15, about three months each, claims ON
-- (some claim now and then, some never). Whatever the callers ask for:
--   every spin, step or guaranteed +$1 EARNED from the switch leaves the last 30 days (closed) at or under the
--   tier's monthly cap; every game win leaves them at or under cap + $2; nobody passes their limit cap.
do $$
declare
  who int; v_tier int; t timestamptz; noon timestamptz; cs numeric; k text; r jsonb; n int := 0; f timestamptz;
begin
  perform setseed(0.4242);
  for who in 8001..8016 loop
    v_tier := 2 + (who % 4);
    perform pg_temp.mk(who, 'under_200', 15);
    perform pg_temp.prove(who, v_tier);
    t := timestamptz '2026-12-05 09:00+08';
    while t < timestamptz '2027-03-01 00:00+08' loop
      t := t + (6 + random() * 54) * interval '1 hour';
      noon := ((t at time zone 'Asia/Manila')::date::timestamp + time '12:00') at time zone 'Asia/Manila';
      perform app_private.unlock_limit_spins_at(noon);
      if random() < 0.2 then
        update public.limit_boost_spins set bonus = 1 where id = (select id from public.limit_boost_spins where user_id = pg_temp.u(who) and applied_at is null and bonus = 0 order by unlocks_at limit 1);
      end if;
      if random() < 0.1 then insert into public.limit_spin_bonus_bank (user_id) values (pg_temp.u(who)) on conflict do nothing; end if;
      if random() < 0.55 then
        n := n + 1;
        select u.cs into cs from public.users u where u.id = pg_temp.u(who);
        f := greatest(noon - (0.1 + random() * 25) * interval '1 day', timestamptz '2026-11-26 00:00+08');
        insert into public.loans (id, borrower_user_id, loan_amount, loan_status, funded_at, limit_when_requested)
          values (pg_temp.l(800000 + n), pg_temp.u(who), cs, 'Lent', f, null);
        k := case when random() < 0.5 then 'early' else 'full' end;
        r := pg_temp.ap(800000 + n, k, cs, null, (1 + floor(random() * 3))::numeric, noon);
        if r->>'status' = 'changed' and r->>'reason' = 'rule' then
          if r->>'rule' = 'spin' then r := pg_temp.ap(800000 + n, 'spin', cs, null, (2 + floor(random() * 4))::numeric, noon);
          else r := pg_temp.ap(800000 + n, 'step', cs, cs + 10, null, noon); end if;
        end if;
      end if;
      if random() < 0.6 then
        insert into public.chomp_sessions (user_id, started_at, last_level) values (pg_temp.u(who), noon, 3);
        perform app_private.game_lucky_try_at(pg_temp.u(who), null, noon + interval '1 minute', (case when random() < 0.6 then 0 else 0.9999 end)::numeric);
      end if;
      if who % 3 <> 0 and random() < 0.25 then
        perform set_config('request.jwt.claim.sub', pg_temp.u(who)::text, false);
        perform public.claim_limit_increase();
      end if;
    end loop;
  end loop;
  perform set_config('request.jwt.claim.sub', '', false);
end $$;
create temp table ev as
  select s.user_id, s.applied_at as at, s.to_limit - s.from_limit as amt, 'spin'::text as kind from public.limit_boost_spins s where s.applied_at is not null and s.to_limit > s.from_limit
  union all select p.user_id, p.created_at, p.to_limit - p.from_limit, 'step' from public.loan_progressions p where p.kind = 'step' and p.to_limit > p.from_limit
  union all select e.user_id, e.created_at, e.amount, e.kind from public.limit_budget_extras e;
create temp table runs as
  select e.user_id, e.at, e.kind, e.amt, g.budget_usd as budget, g.pos as tier,
    (select sum(x.amt) from ev x where x.user_id = e.user_id and x.at <= e.at and x.at >= e.at - interval '30 days') as total,
    (select coalesce(sum(x.amt), 0) from ev x where x.user_id = e.user_id and x.kind <> 'game' and x.at <= e.at and x.at >= e.at - interval '30 days') as spins_steps
  from ev e
  join public.users u on u.id = e.user_id and u.id between pg_temp.u(8001) and pg_temp.u(8016)
  join app_private.ladder_groups() g on g.id = app_private.limit_ceiling(u.id)->>'group';
select pg_temp.check('random run: it really exercised everything in every tier (spins, steps, guaranteed +1s, game wins, both sides of the switch, claims; ' || count(*) || ' raises)',
  count(*) filter (where kind = 'spin') > 5 and count(*) filter (where kind = 'step') > 5 and count(*) filter (where kind = 'game') > 10
  and count(*) filter (where kind = 'sure') > 5 and count(distinct tier) = 4
  and count(*) filter (where at < app_private.ladder5_from()) > 0 and count(*) filter (where at >= app_private.ladder5_from()) > 50
  and exists (select 1 from public.limit_claims c where c.user_id between pg_temp.u(8001) and pg_temp.u(8016) and c.claimed_at is not null)
  and exists (select 1 from public.limit_claims c where c.user_id between pg_temp.u(8001) and pg_temp.u(8016) and c.claimed_at is null),
  'spin ' || count(*) filter (where kind = 'spin') || ', step ' || count(*) filter (where kind = 'step') || ', game ' || count(*) filter (where kind = 'game')
  || ', sure ' || count(*) filter (where kind = 'sure') || ', before the switch ' || count(*) filter (where at < app_private.ladder5_from())) from runs;
select pg_temp.check('random run: every spin, step or guaranteed +1 earned from the switch leaves the closed 30-day window at or under the tier''s monthly cap (game wins counted as used)',
  not exists (select 1 from runs where at >= app_private.ladder5_from() and kind in ('spin', 'step', 'sure') and total > budget),
  (select jsonb_agg(to_jsonb(x))::text from (select * from runs where at >= app_private.ladder5_from() and kind in ('spin', 'step', 'sure') and total > budget limit 5) x));
select pg_temp.check('random run: spins + steps + guaranteed +1s alone never pass the monthly cap in any closed 30-day window ending at a raise from the switch',
  not exists (select 1 from runs where at >= app_private.ladder5_from() and kind in ('spin', 'step', 'sure') and spins_steps > budget));
select pg_temp.check('random run, tier 2: from the switch every single raise is exactly +1',
  not exists (select 1 from runs where tier = 2 and at >= app_private.ladder5_from() and amt <> 1),
  (select string_agg(kind || ':' || amt, ' ') from runs where tier = 2 and at >= app_private.ladder5_from() and amt <> 1));
select pg_temp.check('random run: with game wins, never more than the monthly cap in any closed 30-day window ending at a game win (no overshoot)',
  not exists (select 1 from runs where at >= app_private.ladder5_from() and kind = 'game' and total > budget),
  (select jsonb_agg(to_jsonb(x))::text from (select * from runs where at >= app_private.ladder5_from() and kind = 'game' and total > budget limit 5) x));
select pg_temp.check('random run: never more than 2 game wins in any closed 30 days',
  not exists (select 1 from public.game_lucky_tries a where a.won and a.user_id between pg_temp.u(8001) and pg_temp.u(8016)
              and (select count(*) from public.game_lucky_tries b where b.user_id = a.user_id and b.won and b.created_at <= a.created_at and b.created_at >= a.created_at - interval '30 days') > 2));
select pg_temp.check('random run: nobody''s earned limit (stored + waiting to be claimed) is above their ceiling, it is exactly 15 + everything earned, and the stored limit is exactly 15 + what they claimed (or was applied directly before they were on claims)',
  not exists (select 1 from public.users u where u.id between pg_temp.u(8001) and pg_temp.u(8016)
              and (u.cs + app_private.pending_claims(u.id) > (app_private.limit_ceiling(u.id)->>'ceiling')::numeric
                   or u.cs + app_private.pending_claims(u.id) <> 15 + coalesce((select sum(e.amt) from ev e where e.user_id = u.id), 0))),
  (select string_agg(u.cs::text || '+' || app_private.pending_claims(u.id), ',') from public.users u where u.id between pg_temp.u(8001) and pg_temp.u(8016)));

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- Stand-ins for what 20261129110000_game_lucky_try.sql needs on top of the ladder's (ladder5.test.sql part 1):
-- the play sessions of 20261128200000_chomp_bonus_proof.sql, Pandesal points, and a few user / loan columns.
alter table public.users add column if not exists account_status text default 'active',
  add column if not exists ghosted_at timestamptz, add column if not exists blocked_for_good_at timestamptz;
alter table public.loans add column if not exists due_timezone text;
create table if not exists app_private.voucher_blocked_users (user_id uuid primary key);
create table if not exists public.chomp_sessions (
   id uuid primary key default gen_random_uuid(),
   user_id uuid not null references public.users(id) on delete cascade,
   started_at timestamptz not null default now(),
   last_level integer not null default 0,
   last_level_at timestamptz,
   bonus_granted boolean not null default false
);
create table if not exists public.trust_point_events (
  id bigserial primary key, user_id uuid not null references public.users(id) on delete cascade, event_type text not null,
  delta bigint not null, source_type text not null, source_id uuid not null, created_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb);
create unique index if not exists trust_point_events_unique_event on public.trust_point_events (user_id, source_type, source_id, event_type);
create table if not exists public.user_trust_points (
  user_id uuid primary key references public.users(id) on delete cascade, points_total bigint not null default 0, updated_at timestamptz not null default now());
create or replace function private.award_trust_points(p_user uuid, p_source_type text, p_source_id uuid, p_event text, p_delta bigint, p_meta jsonb)
returns table (applied boolean) language plpgsql security definer set search_path to '' as $$
begin
  insert into public.trust_point_events (user_id, event_type, delta, source_type, source_id, metadata)
  values (p_user, p_event, p_delta, p_source_type, p_source_id, p_meta) on conflict do nothing;
  if not found then return query select false; return; end if;
  insert into public.user_trust_points (user_id, points_total) values (p_user, p_delta)
  on conflict (user_id) do update set points_total = public.user_trust_points.points_total + excluded.points_total;
  return query select true;
end $$;
-- The real ones end the day in the loan's own zone; here: Manila. loan_past_due_at as live (20261116120000):
-- for a two-payment loan (repayment_schedule) the deadline of the first part that is not fully paid yet,
-- otherwise the end of the final due day.
alter table public.loans add column if not exists repayment_schedule jsonb;
create or replace function app_private.loan_day_end(p_day date, p_zone text) returns timestamptz language sql immutable as $$
  select ((p_day + 1)::timestamp at time zone 'Asia/Manila') $$;
create or replace function app_private.loan_past_due_at(p_loan public.loans) returns timestamptz language plpgsql stable set search_path to '' as $$
declare
  part jsonb;
  cumulative numeric := 0;
begin
  if p_loan.repayment_schedule is not null and jsonb_typeof(p_loan.repayment_schedule) = 'array' then
    for part in select value from jsonb_array_elements(p_loan.repayment_schedule) loop
      cumulative := cumulative + coalesce((part ->> 'amount')::numeric, 0);
      if coalesce(p_loan.repaid_amount, 0) + 0.005 < cumulative then
        return app_private.loan_day_end((part ->> 'due')::date, p_loan.due_timezone);
      end if;
    end loop;
  end if;
  return app_private.loan_day_end((p_loan.due_date at time zone 'UTC')::date, p_loan.due_timezone);
end $$;
\endif
