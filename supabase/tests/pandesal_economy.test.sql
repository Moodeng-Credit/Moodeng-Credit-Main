-- Behaviour tests for the Pandesal economy (migrations 20261130150000 .. 20261130153000), on ONE throwaway
-- database with the whole release chain applied in deploy order, plus the LIVE points / voucher / Moo-Spin
-- files it sits on (20261114150000_repay_streak_rewards, 20261118121000_voucher_halfway_rule,
-- 20261122120000_spin_wheel) and stand-ins for the rest of the live schema.
--
-- Run (never against production): scratchpad/pandesal/run.sh [--twice|--seq2] supabase/tests/pandesal_economy.test.sql
-- Expected final line: "N/N passed". Everyone here is made up (numbered ids). Clocks and rolls are passed in.
-- Single session: PGlite has one connection, so "two taps at once" cannot be raced here. What is proven
-- instead: every function that moves the balance takes the borrower's users row lock before it reads the
-- balance (section B, read from the function bodies), an overspend is refused by the guard AND by the CHECK
-- on the wallet row, and a long random interleaving never leaves a balance below zero or off its ledger.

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
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.mk(n int, p_income text default '10_14k', p_cs int default 15, p_status text default 'approved', p_joined timestamptz default '2026-11-10+07')
returns void language sql as $$
  insert into public.users (id, cs, monthly_income, income_type, created_at, loan_access_status, credit_progression_paused)
  values (pg_temp.u(n), p_cs, p_income, 'full-time', p_joined, p_status, false) $$;
-- A tier with the proof it needs (as in ladder5.test.sql).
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
-- One loan at the borrower's full limit: funded, repaid in full at p_paid, growth run (kind 'full' = held
-- into its second half, 'early' = one spin with p_roll, null = no growth call). 30-day term, 10% fee.
create or replace function pg_temp.repay(p_loan int, p_user int, p_funded timestamptz, p_paid timestamptz, p_kind text default 'full', p_roll numeric default 0.9999)
returns jsonb language plpgsql as $$
declare v_cs numeric; r jsonb;
begin
  select cs into v_cs from public.users where id = pg_temp.u(p_user);
  insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, loan_status, funded_at, created_at, due_date, limit_when_requested)
  values (pg_temp.l(p_loan), pg_temp.u(p_user), v_cs, round(v_cs * 1.1, 2), 'Lent', p_funded, p_funded, p_funded + interval '30 days', v_cs);
  update public.loans set repayment_status = 'Paid', repaid_at = p_paid, repaid_amount = total_repayment_amount, updated_at = p_paid where id = pg_temp.l(p_loan);
  if p_kind is null then return null; end if;
  r := app_private.apply_loan_progression_roll_at(pg_temp.l(p_loan), p_kind, v_cs, null, 1, p_paid, p_roll);
  return r;
end $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.cs(n int) returns numeric language sql as $$ select cs::numeric from public.users where id = pg_temp.u(n) $$;
create or replace function pg_temp.bal(n int) returns numeric language sql as $$ select app_private.pandesal_balance(pg_temp.u(n)) / 1000000.0 $$;
create or replace function pg_temp.earned(n int) returns numeric language sql as $$ select app_private.pandesal_earned_units(pg_temp.u(n)) / 1000000.0 $$;
-- Every ledger is consistent: the wallet equals the sum of its ledger, every balance_after is the running sum, nothing below zero.
create or replace function pg_temp.ledgers_ok() returns boolean language sql as $$
  select not exists (select 1 from public.pandesal_wallets w where w.balance < 0
           or w.balance <> coalesce((select sum(g.delta) from public.pandesal_ledger g where g.user_id = w.user_id), 0))
     and not exists (select 1 from (select g.balance_after, sum(g.delta) over (partition by g.user_id order by g.id) as run from public.pandesal_ledger g) x
                     where x.balance_after <> x.run or x.balance_after < 0) $$;
-- Points given by hand (as the game_lucky_try tests do): the stored total and one event.
create or replace function pg_temp.points(n int, p_points numeric) returns void language plpgsql as $$
begin
  perform private.award_trust_points(pg_temp.u(n), 'loan_repayment', gen_random_uuid(), 'on_time_repayment', (p_points * 1000000)::bigint, '{}'::jsonb);
end $$;
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07', backfill_done_at = timestamptz '2026-10-01 00:05:00+07';
create temp table t as select timestamptz '2026-12-28 12:00:00+08' as n;   -- "now" for most checks: noon Manila
grant select on t to authenticated;

-- ════ A. everything OFF: nothing answers, nothing is written, nothing existing changes ══════════════════
select pg_temp.check('A: the seven switches exist and start off (voucher_rewards = vouchers)',
  (select count(*) = 6 and bool_and(value = 'off') from public.telegram_bot_settings where key in ('pandesal_spend', 'bakery', 'caps', 'games', 'hub', 'feed_reminder'))
  and (select value = 'vouchers' from public.telegram_bot_settings where key = 'voucher_rewards'));
select pg_temp.mk(101); select pg_temp.prove(101, 2);
select pg_temp.points(101, 40);
select pg_temp.repay(1, 101, '2026-12-09 12:00+08', '2026-12-27 12:00+08', 'full');
select pg_temp.check('A: the on-time award the bakery prices are built on is what the points function really gives (10)',
  (select delta = app_private.pe_units((app_private.pe_cfg()->>'on_time')::integer) from public.trust_point_events
       where user_id = pg_temp.u(101) and source_id = pg_temp.l(1) and event_type = 'on_time_repayment'),
  (select string_agg(event_type || ':' || delta, ',') from public.trust_point_events where user_id = pg_temp.u(101)));
create temp table a_before as
  select (select cs from public.users where id = pg_temp.u(101)) as cs,
         (select count(*) from public.limit_budget_extras) as extras, (select count(*) from public.limit_claims) as claims,
         (select count(*) from public.limit_sure_events) as sure, (select count(*) from public.game_lucky_tries) as tries,
         (select points_total from public.user_trust_points where user_id = pg_temp.u(101)) as pts,
         (select count(*) from public.trust_point_events) as evs, (select count(*) from public.telegram_bot_settings) as settings;
set role authenticated;
select pg_temp.as_user(pg_temp.u(101));
create temp table a_off as select
  public.my_pandesal() as mine, public.claim_pandesal(gen_random_uuid()) as claim, public.bakery_shelf() as shelf,
  public.bakery_trade('limit') as trade, public.my_caps() as caps, public.peel_cap(gen_random_uuid()) as peel,
  public.game_start('bamboo') as gs, public.game_finish(gen_random_uuid(), 10) as gf, public.game_board('bamboo') as gb,
  public.hub_state() as hub, public.feed_moodeng() as feed, public.repay_jar_set(current_date) as js, public.repay_jar_tick() as jt,
  public.lesson_week() as lw, public.lesson_answer(gen_random_uuid(), array[0, 0, 0]) as la;
reset role;
select pg_temp.check('A off: every borrower call answers {ok:false, reason:off}; my_pandesal still answers with earned, no balance, mode vouchers',
  (select bool_and(v = '{"ok": false, "reason": "off"}'::jsonb) from a_off, unnest(array[claim, shelf, trade, caps, peel, gs, gf, gb, hub, feed, js, jt, lw, la]) v)
  and (select mine->>'earned' = '50' and mine->'to_spend' = 'null'::jsonb and mine->>'rewards_mode' = 'vouchers' and mine->'claims' = '[]'::jsonb
         and mine->'on' = '{"spend": false, "bakery": false, "caps": false, "games": false, "hub": false}'::jsonb from a_off),
  (select mine::text from a_off));
select pg_temp.check('A off: no row in any Pandesal economy table, and nothing existing moved (limit, points, raises, tries, settings)',
  (select count(*) from public.pandesal_wallets) + (select count(*) from public.pandesal_ledger) + (select count(*) from public.pandesal_rewards)
  + (select count(*) from public.voucher_cutovers) + (select count(*) from public.voucher_grandfathered) + (select count(*) from public.bakery_trades)
  + (select count(*) from public.game_plays) + (select count(*) from public.bottle_caps) + (select count(*) from public.moodeng_feeds)
  + (select count(*) from public.repay_jars) + (select count(*) from public.repay_jar_ticks) + (select count(*) from public.lesson_attempts)
  + (select count(*) from public.feed_reminders) = 0
  and (select b.cs = (select cs from public.users where id = pg_temp.u(101)) and b.extras = (select count(*) from public.limit_budget_extras)
         and b.claims = (select count(*) from public.limit_claims) and b.sure = (select count(*) from public.limit_sure_events)
         and b.tries = (select count(*) from public.game_lucky_tries) and b.evs = (select count(*) from public.trust_point_events)
         and b.pts = (select points_total from public.user_trust_points where user_id = pg_temp.u(101))
         and b.settings = (select count(*) from public.telegram_bot_settings) from a_before b));
select pg_temp.check('A off: the reminder list is empty', (select count(*) = 0 from public.feed_reminder_candidates()));
select pg_temp.sw('pandesal_spend', 'test');
select pg_temp.sw('pandesal_spend_test_user_ids', pg_temp.u(101)::text || ', ' || pg_temp.u(102)::text);
select pg_temp.sw('bakery', 'on');
select pg_temp.mk(103); select pg_temp.mk(104);
update public.users set market = 'ID' where id = pg_temp.u(104);
select pg_temp.check('A: test mode = only the listed ids; bakery needs pandesal_spend too',
  app_private.pe_on('pandesal_spend', pg_temp.u(101)) and not app_private.pe_on('pandesal_spend', pg_temp.u(103))
  and app_private.pe_on('bakery', pg_temp.u(101)) and not app_private.pe_on('bakery', pg_temp.u(103)));
select pg_temp.sw('pandesal_spend', 'on');
select pg_temp.sw('voucher_rewards', 'pandesal');
select pg_temp.check('A: Indonesia never, whatever the switches say',
  app_private.pe_on('pandesal_spend', pg_temp.u(103)) and not app_private.pe_on('pandesal_spend', pg_temp.u(104))
  and not app_private.pe_on('bakery', pg_temp.u(104)) and app_private.voucher_mode_for(pg_temp.u(104)) = 'vouchers'
  and app_private.voucher_mode_for(pg_temp.u(103)) = 'pandesal');
select pg_temp.sw('voucher_rewards', 'vouchers');
select pg_temp.sw('bakery', 'off');

-- ════ B. the two numbers and the ledger ════════════════════════════════════════════════════════════════
-- 101 has 50 earned (40 by hand + 10 for loan 1). pandesal_spend is on. (One write per statement: a check
-- never reads what the same statement wrote.)
select pg_temp.check('B: before the first look the balance reads as the earned total; nothing is written by reading',
  pg_temp.bal(101) = 50 and (select count(*) = 0 from public.pandesal_wallets));
create temp table b1 as select app_private.pandesal_sync(pg_temp.u(101), (select n from t)) as bal;
select pg_temp.check('B: first sync opens the wallet at the earned total: one opening row per existing event',
  (select bal = 50000000 from b1)
  and (select balance = 50000000 and opening = 50000000 from public.pandesal_wallets where user_id = pg_temp.u(101))
  and (select count(*) = 2 and bool_and(kind = 'opening') and bool_and(trust_event_id is not null) from public.pandesal_ledger where user_id = pg_temp.u(101))
  and pg_temp.ledgers_ok());
select app_private.pandesal_sync(pg_temp.u(101), (select n from t));
select pg_temp.check('B: syncing again writes nothing', pg_temp.bal(101) = 50
  and (select count(*) = 2 from public.pandesal_ledger where user_id = pg_temp.u(101)));
select pg_temp.points(101, 10);
select pg_temp.check('B: a later award shows in the balance before it is mirrored', pg_temp.bal(101) = 60
  and (select balance = 50000000 from public.pandesal_wallets where user_id = pg_temp.u(101)));
select app_private.pandesal_sync(pg_temp.u(101), (select n from t));
select app_private.pandesal_sync(pg_temp.u(101), (select n from t));
select pg_temp.check('B: ... and is mirrored once as an earn row; earned is what the points table says',
  pg_temp.bal(101) = 60 and (select balance = 60000000 from public.pandesal_wallets where user_id = pg_temp.u(101))
  and (select count(*) = 1 and sum(delta) = 10000000 from public.pandesal_ledger where user_id = pg_temp.u(101) and kind = 'earn')
  and pg_temp.earned(101) = 60 and pg_temp.ledgers_ok());
-- a stored total that is more than its events (points from before events existed)
select pg_temp.mk(105); select pg_temp.points(105, 20);
update public.user_trust_points set points_total = points_total + 7000000 where user_id = pg_temp.u(105);
select app_private.pandesal_sync(pg_temp.u(105), (select n from t));
select pg_temp.check('B: opening = the stored total even when it is more than its events (one extra opening row)',
  pg_temp.bal(105) = 27 and (select balance = 27000000 from public.pandesal_wallets where user_id = pg_temp.u(105))
  and (select count(*) = 2 from public.pandesal_ledger where user_id = pg_temp.u(105) and kind = 'opening') and pg_temp.ledgers_ok());
-- start_with zero
select pg_temp.sw('pandesal_economy', '{"start_with": "zero"}');
select pg_temp.mk(106); select pg_temp.points(106, 30);
select pg_temp.check('B: setting start_with = zero: the balance reads 0 before the wallet opens', pg_temp.bal(106) = 0);
select app_private.pandesal_sync(pg_temp.u(106), (select n from t));
select pg_temp.points(106, 10);
select app_private.pandesal_sync(pg_temp.u(106), (select n from t));
select pg_temp.check('B: start_with = zero: the wallet opened at 0 and only the later award counts; earned is untouched (40)',
  pg_temp.bal(106) = 10 and (select opening = 0 and balance = 10000000 from public.pandesal_wallets where user_id = pg_temp.u(106))
  and pg_temp.earned(106) = 40 and pg_temp.ledgers_ok());
select pg_temp.sw('pandesal_economy', '{not json');
select pg_temp.check('B: an unreadable settings row falls back to the defaults', app_private.pe_cfg() = app_private.pe_defaults());
select pg_temp.sw('pandesal_economy', '{"prices": {"limit": 45}}');
select pg_temp.check('B: a settings row is laid over the defaults key by key', app_private.bakery_price('limit') = 45 and app_private.bakery_price('spin') = 15
  and app_private.pe_cfg()->'games'->'bamboo'->>'secs' = '10');
select pg_temp.sw('pandesal_economy', '{"prices": {"limit": "free"}, "games": {"plays_per_day": 999, "entry": -5}}');
select pg_temp.check('B: junk in the settings row is clamped or ignored, never thrown',
  app_private.bakery_price('limit') = 30 and app_private.games_cfg()->>'plays_per_day' = '20' and app_private.games_cfg()->>'entry' = '0');
select pg_temp.sw('pandesal_economy', '{}');
select pg_temp.mk(107); select pg_temp.points(107, 5);
select app_private.pandesal_sync(pg_temp.u(107), (select n from t));
do $$
declare v_code text := 'none';
begin
  begin
    perform app_private.pandesal_post(pg_temp.u(107), 'spend', -6000000, 'test', null, null, now());
  exception when others then v_code := sqlstate; end;
  perform pg_temp.check('B: pandesal_post(-6) on a balance of 5 raises PD001', v_code = 'PD001', v_code);
  v_code := 'none';
  begin
    update public.pandesal_wallets set balance = -1 where user_id = pg_temp.u(107);
  exception when others then v_code := sqlstate; end;
  perform pg_temp.check('B: the wallet row itself cannot go below zero (CHECK)', v_code = '23514', v_code);
  v_code := 'none';
  begin
    insert into public.pandesal_ledger (user_id, kind, delta, balance_after) values (pg_temp.u(107), 'spend', -9000000, -4000000);
  exception when others then v_code := sqlstate; end;
  perform pg_temp.check('B: a ledger row cannot record a balance below zero (CHECK)', v_code = '23514', v_code);
end $$;
select pg_temp.check('B: after the refused spends the balance is still 5 and the ledger adds up', pg_temp.bal(107) = 5 and pg_temp.ledgers_ok());
-- the lock trace: every function that moves the balance takes the users row lock (directly or through pandesal_sync) BEFORE its first pandesal_post
create temp table fn_src as
  select p.proname, n.nspname, pg_get_functiondef(p.oid) as src
  from (select * from pg_proc where prokind = 'f' and pronamespace in ('app_private'::regnamespace, 'public'::regnamespace) offset 0) p
  join pg_namespace n on n.oid = p.pronamespace;
select pg_temp.check('B locks: every mover takes the borrower''s users row lock (FOR UPDATE, or pandesal_sync which takes it) before it posts',
  (select count(*) >= 6 and bool_and(lock_at < post_at) from (
     select proname, position('pandesal_post(' in src) as post_at,
       least(coalesce(nullif(position('for update' in lower(src)), 0), 1000000), coalesce(nullif(position('pandesal_sync(p_user' in src), 0), 1000000)) as lock_at
     from fn_src where nspname = 'app_private' and proname <> 'pandesal_post' and src like '%pandesal_post(%') x),
  (select string_agg(proname, ',') from fn_src where nspname = 'app_private' and proname <> 'pandesal_post' and src like '%pandesal_post(%'));
select pg_temp.check('B locks: pandesal_sync locks the users row before it reads the wallet',
  (select position('for update' in lower(src)) between 1 and position('from public.pandesal_wallets' in src) from fn_src where proname = 'pandesal_sync'));

-- ════ C. rewards that replace food vouchers ════════════════════════════════════════════════════════════
-- 201 repaid one loan on time BEFORE the switch (a ₱50 voucher is theirs to claim); 202 has repaid nothing yet.
select pg_temp.mk(201); select pg_temp.mk(202); select pg_temp.mk(203); select pg_temp.mk(204);
select pg_temp.repay(2001, 201, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
create temp table c0 as select app_private.my_pandesal_at(pg_temp.u(201), (select n from t)) as mine;
select pg_temp.check('C vouchers mode: no cutover, no reward rows, the voucher is claimable as today',
  (select mine->>'rewards_mode' = 'vouchers' and mine->'claims' = '[]'::jsonb and mine->'vouchers_left' = '[]'::jsonb from c0)
  and (select count(*) = 0 from public.voucher_cutovers) and (select count(*) = 0 from public.pandesal_rewards)
  and app_private.voucher_eligible(pg_temp.u(201), 'first_on_time_repayment'));
-- 203 claims a voucher in vouchers mode: the gate lets it through untouched
set role authenticated; select pg_temp.as_user(pg_temp.u(203)); reset role;
select pg_temp.repay(2031, 203, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
set role authenticated;
create temp table c_v as select public.submit_voucher_claim('first_on_time_repayment', null, 'Test Person', '+639170000203', 'p203@example.com') as id;
reset role;
select pg_temp.check('C vouchers mode: submit_voucher_claim writes the claim exactly as before (P50, pending)',
  (select count(*) = 1 and bool_and(amount_php = 50 and status = 'pending' and reward = 'first_on_time_repayment') from public.voucher_claims where user_id = pg_temp.u(203))
  and (select count(*) = 0 from public.voucher_cutovers));

select pg_temp.sw('voucher_rewards', 'pandesal');
create temp table c1 as select app_private.my_pandesal_at(pg_temp.u(201), (select n from t)) as mine;
select pg_temp.check('C cutover: the voucher they could already claim is grandfathered: it stays a voucher, no Pandesal reward is made for it',
  (select mine->>'rewards_mode' = 'pandesal' and mine->'claims' = '[]'::jsonb and mine->'vouchers_left' = '["first_on_time_repayment"]'::jsonb from c1)
  and (select count(*) = 1 from public.voucher_cutovers where user_id = pg_temp.u(201))
  and (select count(*) = 1 and bool_and(reward = 'first_on_time_repayment') from public.voucher_grandfathered where user_id = pg_temp.u(201)),
  (select mine::text from c1));
-- two more on time in a row AFTER the cutover -> the 3-in-a-row milestone
select pg_temp.repay(2002, 201, '2026-12-10 12:00+08', '2026-12-28 13:00+08', null);
select pg_temp.repay(2003, 201, '2026-12-11 12:00+08', '2026-12-29 12:00+08', null);
create temp table c2 as select app_private.my_pandesal_at(pg_temp.u(201), timestamptz '2026-12-29 13:00+08') as mine;
select pg_temp.check('C: 3 on time in a row after the cutover = a Pandesal reward to claim (15 = the existing 3-in-a-row bonus), decided by the existing voucher rule',
  app_private.voucher_eligible(pg_temp.u(201), 'streak_3')
  and (select jsonb_array_length(mine->'claims') = 1 and mine->'claims'->0->>'kind' = 'streak_3' and mine->'claims'->0->>'amount' = '15'
         and mine->>'claims_total' = '15' from c2)
  and (select delta = 15000000 from public.trust_point_events where user_id = pg_temp.u(201) and event_type = 'on_time_streak_3'),
  (select mine::text from c2));
select app_private.my_pandesal_at(pg_temp.u(201), timestamptz '2026-12-29 13:05+08');
select pg_temp.check('C: looking again makes no second reward', (select count(*) = 1 from public.pandesal_rewards where user_id = pg_temp.u(201)));
-- the voucher forms: the grandfathered one still works, the new milestone is refused
set role authenticated; select pg_temp.as_user(pg_temp.u(201));
do $$
declare v_code text := 'ok'; v_msg text;
begin
  begin
    perform public.submit_voucher_claim('streak_3', null, 'Test Person', '+639170000201', 'p201@example.com');
  exception when others then v_code := sqlstate; v_msg := sqlerrm; end;
  perform pg_temp.check('C gate: a voucher claim for a milestone reached after the cutover is refused (vouchers_closed)',
    v_code = 'P0001' and v_msg like 'vouchers_closed%', v_code || ' ' || coalesce(v_msg, ''));
  v_code := 'ok';
  begin
    perform public.submit_voucher_claim('first_on_time_repayment', null, 'Test Person', '+639170000201', 'p201@example.com');
  exception when others then v_code := sqlstate; v_msg := sqlerrm; end;
  perform pg_temp.check('C gate: the voucher earned before the cutover is still claimable through the old function', v_code = 'ok', v_code || ' ' || coalesce(v_msg, ''));
end $$;
reset role;
select pg_temp.check('C gate: one voucher row for 201 (the grandfathered one), none for streak_3',
  (select count(*) = 1 and bool_and(reward = 'first_on_time_repayment') from public.voucher_claims where user_id = pg_temp.u(201))
  and app_private.vouchers_left(pg_temp.u(201)) = '[]'::jsonb);
-- claim the Pandesal
create temp table c3 as select app_private.pandesal_earned_units(pg_temp.u(201)) as earned_before, pg_temp.bal(201) as bal_before,
  (select id from public.pandesal_rewards where user_id = pg_temp.u(201)) as rid;
create temp table c4 as select app_private.claim_pandesal_at(pg_temp.u(201), (select rid from c3), timestamptz '2026-12-29 13:10+08') as r;
select pg_temp.check('C claim: +15 to spend, earned not touched, one claim row in the ledger',
  (select r->>'ok' = 'true' and r->>'claimed' = '15' and r->>'already' = 'false' and (r->>'to_spend')::numeric = (select bal_before + 15 from c3) from c4)
  and app_private.pandesal_earned_units(pg_temp.u(201)) = (select earned_before from c3)
  and (select count(*) = 1 and sum(delta) = 15000000 from public.pandesal_ledger where user_id = pg_temp.u(201) and kind = 'claim') and pg_temp.ledgers_ok(),
  (select r::text from c4));
create temp table c5 as select app_private.claim_pandesal_at(pg_temp.u(201), (select rid from c3), timestamptz '2026-12-29 13:11+08') as r;
select pg_temp.check('C claim: a second tap answers already and adds nothing; someone else''s id is not_found',
  (select r->>'ok' = 'true' and r->>'already' = 'true' and r->>'claimed' = '0' and (r->>'to_spend')::numeric = (select bal_before + 15 from c3) from c5)
  and (select count(*) = 1 from public.pandesal_ledger where user_id = pg_temp.u(201) and kind = 'claim')
  and app_private.claim_pandesal_at(pg_temp.u(202), (select rid from c3), (select n from t)) = '{"ok": false, "reason": "not_found"}'::jsonb);
-- 202: first on-time repayment after the cutover
select app_private.my_pandesal_at(pg_temp.u(202), (select n from t));
select pg_temp.repay(2021, 202, '2026-12-09 12:00+08', '2026-12-28 14:00+08', null);
create temp table c6 as select app_private.my_pandesal_at(pg_temp.u(202), timestamptz '2026-12-28 15:00+08') as mine;
select pg_temp.check('C: a first on-time repayment after the cutover = 10 Pandesal to claim (what one on-time repayment awards), no voucher left',
  (select mine->'claims'->0->>'kind' = 'first_on_time' and mine->'claims'->0->>'amount' = '10' and mine->'vouchers_left' = '[]'::jsonb from c6), (select mine::text from c6));
-- overdue: nothing is claimed (the voucher rule kept)
insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, loan_status, funded_at, created_at, due_date)
values (pg_temp.l(2022), pg_temp.u(202), 15, 16.5, 'Lent', now() - interval '40 days', now() - interval '40 days', now() - interval '5 days');
select pg_temp.check('C claim: refused while a loan is overdue, nothing moves',
  app_private.claim_pandesal_at(pg_temp.u(202), (select id from public.pandesal_rewards where user_id = pg_temp.u(202)), (select n from t)) = '{"ok": false, "reason": "overdue"}'::jsonb
  and (select count(*) = 1 from public.pandesal_rewards where user_id = pg_temp.u(202) and claimed_at is null));
delete from public.loans where id = pg_temp.l(2022);
-- an early repayment (before the second half) earns no voucher today, so it earns no reward either
select pg_temp.mk(205);
select app_private.my_pandesal_at(pg_temp.u(205), (select n from t));
select pg_temp.repay(2051, 205, '2026-12-09 12:00+08', '2026-12-17 12:00+08', null);
select app_private.my_pandesal_at(pg_temp.u(205), timestamptz '2026-12-28 15:00+08');
select pg_temp.check('C: a repayment the voucher rules do not count (before the second half) makes no reward',
  not app_private.voucher_eligible(pg_temp.u(205), 'first_on_time_repayment') and (select count(*) = 0 from public.pandesal_rewards where user_id = pg_temp.u(205)));
-- Moo-Spin prizes: one won before the cutover (stays a voucher), one after (Pandesal)
select app_private.my_pandesal_at(pg_temp.u(204), (select n from t));
insert into public.spin_tickets (id, user_id, source, used_at, created_at) values
  (pg_temp.l(9001), pg_temp.u(204), 'welcome', now(), now()), (pg_temp.l(9002), pg_temp.u(204), 'extra', now(), now()), (pg_temp.l(9003), pg_temp.u(204), 'extra', now(), now());
insert into public.spins (id, user_id, ticket_id, source, segment, prize, amount_php, is_test, expires_at, created_at) values
  (pg_temp.l(9101), pg_temp.u(204), pg_temp.l(9001), 'welcome', 'new', 'food50', 50, false, now() + interval '10 days', (select n from t) - interval '3 days'),
  (pg_temp.l(9102), pg_temp.u(204), pg_temp.l(9002), 'extra', 'new', 'food50', 50, false, now() + interval '10 days', (select n from t) + interval '1 hour'),
  (pg_temp.l(9103), pg_temp.u(204), pg_temp.l(9003), 'extra', 'new', 'grab100', 100, true, now() + interval '10 days', (select n from t) + interval '1 hour');
create temp table c7 as select app_private.my_pandesal_at(pg_temp.u(204), (select n from t) + interval '2 hours') as mine;
select pg_temp.check('C Moo-Spin: the prize won after the cutover is 25 Pandesal to claim; the one from before stays a voucher; a team test spin gives nothing',
  (select jsonb_array_length(mine->'claims') = 1 and mine->'claims'->0->>'kind' = 'spin_prize' and mine->'claims'->0->>'amount' = '25'
          and mine->'vouchers_left' = '["spin_win"]'::jsonb from c7)
  and (select ref = pg_temp.l(9102)::text from public.pandesal_rewards where user_id = pg_temp.u(204)), (select mine::text from c7));
set role authenticated; select pg_temp.as_user(pg_temp.u(204));
do $$
declare v_code text := 'ok'; v_msg text;
begin
  begin
    perform public.claim_spin_prize(pg_temp.l(9101), 'Test Person', '+639170000204', 'p204@example.com');
  exception when others then v_code := sqlstate; v_msg := sqlerrm; end;
  perform pg_temp.check('C Moo-Spin gate: the old prize is still claimed as a voucher through claim_spin_prize', v_code = 'ok', v_code || ' ' || coalesce(v_msg, ''));
  v_code := 'ok';
  begin
    perform public.claim_spin_prize(pg_temp.l(9102), 'Test Person', '+639170000204', 'p204@example.com');
  exception when others then v_code := sqlstate; v_msg := sqlerrm; end;
  perform pg_temp.check('C Moo-Spin gate: the new prize cannot ALSO be claimed as a voucher (vouchers_closed)', v_code = 'P0001' and v_msg like 'vouchers_closed%', v_code || ' ' || coalesce(v_msg, ''));
end $$;
reset role;
select pg_temp.check('C Moo-Spin: exactly one spin voucher, linked to the old prize; nothing left to claim as a voucher',
  (select count(*) = 1 from public.voucher_claims where user_id = pg_temp.u(204) and reward = 'spin_win')
  and (select voucher_claim_id is not null from public.spins where id = pg_temp.l(9101))
  and (select voucher_claim_id is null from public.spins where id = pg_temp.l(9102))
  and app_private.vouchers_left(pg_temp.u(204)) = '[]'::jsonb);
-- test mode and the all-at-once cutover
select pg_temp.sw('voucher_rewards', 'test'); select pg_temp.sw('voucher_rewards_test_user_ids', pg_temp.u(206)::text);
select pg_temp.mk(206); select pg_temp.mk(207);
select pg_temp.check('C test mode: only the listed id is in pandesal mode',
  app_private.voucher_mode_for(pg_temp.u(206)) = 'pandesal' and app_private.voucher_mode_for(pg_temp.u(207)) = 'vouchers'
  and app_private.voucher_mode_for(pg_temp.u(201)) = 'vouchers');
select pg_temp.sw('voucher_rewards', 'pandesal');
select pg_temp.repay(2071, 207, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
create temp table c8 as select public.admin_voucher_rewards_cutover() as r;
select pg_temp.check('C: the all-at-once cutover writes everyone who had none and grandfathers what they could already claim; running it again adds nobody',
  (select (r->>'cut_over')::int >= 2 from c8)
  and (select count(*) = 1 from public.voucher_grandfathered where user_id = pg_temp.u(207) and reward = 'first_on_time_repayment')
  and (select count(*) from public.voucher_cutovers) = (select count(*) from public.users where market is distinct from 'ID')
  and not exists (select 1 from public.voucher_cutovers where user_id = pg_temp.u(104)), (select r::text from c8));
create temp table c9 as select public.admin_voucher_rewards_cutover() as r;
select pg_temp.check('C: ... again: 0', (select r->>'cut_over' = '0' from c9));
set role authenticated; select pg_temp.as_user(pg_temp.u(207));
do $$
declare v_code text := 'ok';
begin
  begin perform public.admin_voucher_rewards_cutover(); exception when others then v_code := sqlstate; end;
  perform pg_temp.check('C: a borrower cannot run the all-at-once cutover', v_code = '42501', v_code);
end $$;
reset role;
insert into public.voucher_claims (user_id, reward, amount_php, full_name, mobile) values (pg_temp.u(207), 'affiliate_payout', 250, 'Test Person', '+639170000207');
select pg_temp.check('C gate: affiliate_payout is not a borrower reward: it goes through in pandesal mode',
  (select count(*) = 1 from public.voucher_claims where user_id = pg_temp.u(207) and reward = 'affiliate_payout'));

-- ════ D. the bakery ════════════════════════════════════════════════════════════════════════════════════
select pg_temp.sw('bakery', 'on');
-- 301: tier 2 at $15, one counted repayment (its step +$1 lands directly: claims are off) -> $16, month 1 of 3
select pg_temp.mk(301); select pg_temp.prove(301, 2); select pg_temp.points(301, 190);
select pg_temp.repay(3001, 301, '2026-12-09 12:00+08', '2026-12-27 12:00+08', 'full');
select pg_temp.check('D setup: tier 2 at $16 after one counted repayment, 200 earned', pg_temp.cs(301) = 16 and pg_temp.earned(301) = 200
  and app_private.repaid_lately_at(pg_temp.u(301), (select n from t)), pg_temp.cs(301)::text);
create temp table d0 as select app_private.bakery_shelf_at(pg_temp.u(301), (select n from t)) as s;
select pg_temp.check('D shelf: four items at the settings prices, all on offer and affordable; month 1 of 3; limit 16 of 25; no tier anywhere',
  (select s->>'ok' = 'true' and s->>'to_spend' = '200' and s->>'earned' = '200'
     and (select array_agg((i->>'id') || ':' || (i->>'price') order by ord) from jsonb_array_elements(s->'items') with ordinality x(i, ord)) = array['limit:30', 'spin:15', 'lucky:10', 'fee:25']
     and s->'items'->0->>'available' = 'true' and s->'items'->0->>'can_afford' = 'true'
     and s->'month' = '{"used": 1, "cap": 3}'::jsonb and s->'limit' = '{"now": 16, "top": 25}'::jsonb and s->'hint'->>'on_time_payments' = '0'
     and s::text !~* 'tier|g[1-5]"|starter|group' from d0), (select s::text from d0));
create temp table d1 as select app_private.bakery_trade_at(pg_temp.u(301), 'limit', (select n from t) + interval '1 minute') as r;
select pg_temp.check('D +$1: one tap: 30 Pandesal spent, the limit is $17 now, month 2 of 3, earned unchanged',
  (select r->>'ok' = 'true' and r->>'price' = '30' and r->>'to_spend' = '170' and r->>'earned' = '200'
     and r->'result' = '{"amount": 1, "new_limit": 17, "month": {"used": 2, "cap": 3}}'::jsonb from d1)
  and pg_temp.cs(301) = 17 and pg_temp.earned(301) = 200 and pg_temp.bal(301) = 170, (select r::text from d1));
select pg_temp.check('D +$1: it went through the ladder''s own path: a sure-path budget row and bump event for the trade, nothing banked',
  (select count(*) = 1 from public.limit_budget_extras e join public.bakery_trades b on b.id = e.ref where e.user_id = pg_temp.u(301) and e.kind = 'sure' and e.amount = 1 and b.ok)
  and (select count(*) = 1 from public.limit_sure_events e where e.user_id = pg_temp.u(301) and e.kind = 'bump' and e.reason = 'bakery')
  and not exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(301))
  and (select count(*) = 1 and sum(delta) = -30000000 from public.pandesal_ledger where user_id = pg_temp.u(301) and kind = 'spend'));
select pg_temp.check('D +$1: a second tap within 2 seconds is too_fast, nothing taken',
  app_private.bakery_trade_at(pg_temp.u(301), 'limit', (select n from t) + interval '1 minute 1 second') = '{"ok": false, "reason": "too_fast"}'::jsonb
  and pg_temp.bal(301) = 170);
create temp table d2 as select app_private.bakery_trade_at(pg_temp.u(301), 'limit', (select n from t) + interval '2 minutes') as r;
create temp table d3 as select app_private.bakery_trade_at(pg_temp.u(301), 'limit', (select n from t) + interval '3 minutes') as r;
select pg_temp.check('D +$1: the third dollar of the month lands ($18, 3 of 3); the next is REFUSED month_full: no points taken, nothing saved for next month',
  (select r->'result'->>'new_limit' = '18' and r->'result'->'month' = '{"used": 3, "cap": 3}'::jsonb from d2)
  and (select r = '{"ok": false, "reason": "month_full"}'::jsonb from d3)
  and pg_temp.cs(301) = 18 and pg_temp.bal(301) = 140 and pg_temp.earned(301) = 200
  and not exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(301))
  and (select count(*) = 2 from public.limit_budget_extras where user_id = pg_temp.u(301) and kind = 'sure')
  and (select count(*) = 1 from public.bakery_trades where user_id = pg_temp.u(301) and not ok and reason = 'month_full'),
  (select r::text from d3));
select pg_temp.check('D shelf: with the month full the +$1 shows as not available (month_full); the other items are still there',
  (select s->'items'->0->>'available' = 'false' and s->'items'->0->>'reason' = 'month_full' and s->'items'->1->>'id' = 'spin' and s->'month' = '{"used": 3, "cap": 3}'::jsonb
   from (select app_private.bakery_shelf_at(pg_temp.u(301), (select n from t) + interval '4 minutes') as s) x));
select pg_temp.check('D +$1: 31 days later the month has room again',
  app_private.pandesal_dollar_block_at(pg_temp.u(301), (select n from t) + interval '31 days') is distinct from 'month_full');
-- claims ON: the raise is a claim row, claimed in the same call
select pg_temp.sw('limit_claims', 'on');
select pg_temp.mk(302); select pg_temp.prove(302, 2); select pg_temp.points(302, 90);
select pg_temp.repay(3002, 302, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
create temp table d4 as select app_private.bakery_trade_at(pg_temp.u(302), 'limit', (select n from t)) as r;
select pg_temp.check('D +$1 with claimed raises on: earned as a claim and claimed in the same call (one tap): limit $16, nothing left waiting',
  (select r->>'ok' = 'true' and r->'result'->>'new_limit' = '16' from d4) and pg_temp.cs(302) = 16
  and (select count(*) = 1 and bool_and(claimed_at is not null and source = 'sure' and claimed_amount = 1) from public.limit_claims where user_id = pg_temp.u(302))
  and app_private.pending_claims(pg_temp.u(302)) = 0 and pg_temp.bal(302) = 70, (select r::text from d4));
-- a claim that cannot land (blocked after the checks would pass is not reachable; ghosted is refused up front)
update public.users set ghosted_at = now() where id = pg_temp.u(302);
select pg_temp.check('D +$1: a ghosted account is refused with the neutral not_now, no points taken, no raise earned',
  app_private.bakery_trade_at(pg_temp.u(302), 'limit', (select n from t) + interval '1 hour') = '{"ok": false, "reason": "not_now"}'::jsonb
  and pg_temp.bal(302) = 70 and pg_temp.cs(302) = 16 and (select count(*) = 1 from public.limit_claims where user_id = pg_temp.u(302)));
update public.users set ghosted_at = null where id = pg_temp.u(302);
select pg_temp.sw('limit_claims', 'off');
-- every other refusal
select pg_temp.mk(303, '10_14k', 25); select pg_temp.prove(303, 2); select pg_temp.points(303, 90);
select pg_temp.repay(3003, 303, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
select pg_temp.mk(304); select pg_temp.prove(304, 2); select pg_temp.points(304, 90);
select pg_temp.mk(305, 'under_10k'); select pg_temp.prove(305, 1); select pg_temp.points(305, 90);
select pg_temp.repay(3005, 305, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
select pg_temp.mk(306, '10_14k', 15, 'approved', '2026-08-01+07'); select pg_temp.points(306, 90);
select pg_temp.repay(3006, 306, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
select pg_temp.mk(307); select pg_temp.prove(307, 2); select pg_temp.points(307, 90);
select pg_temp.repay(3007, 307, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, loan_status, funded_at, created_at, due_date)
values (pg_temp.l(3077), pg_temp.u(307), 15, 16.5, 'Lent', '2026-11-01 12:00+08', '2026-11-01 12:00+08', '2026-12-01 12:00+08');
select pg_temp.mk(308); select pg_temp.prove(308, 2); select pg_temp.points(308, 90);
select pg_temp.repay(3008, 308, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
update public.users set credit_progression_paused = true where id = pg_temp.u(308);
select pg_temp.mk(309); select pg_temp.prove(309, 2); select pg_temp.points(309, 5);
select pg_temp.repay(3009, 309, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
create temp table d5 as
  select n, app_private.bakery_trade_at(pg_temp.u(n), 'limit', (select n from t)) as r, pg_temp.cs(n) as cs
  from unnest(array[303, 304, 305, 306, 307, 308, 309]) n;
select pg_temp.check('D +$1 refusals: at the top -> at_top; no counted repayment in 30 days -> needs_repay; tier 1 and a legacy joiner -> not_now (never told why); overdue -> overdue; growth paused -> not_now; too few points -> short + need',
  (select r = '{"ok": false, "reason": "at_top"}'::jsonb from d5 where n = 303)
  and (select r = '{"ok": false, "reason": "needs_repay"}'::jsonb from d5 where n = 304)
  and (select r = '{"ok": false, "reason": "not_now"}'::jsonb from d5 where n = 305)
  and (select r = '{"ok": false, "reason": "not_now"}'::jsonb from d5 where n = 306)
  and (select r = '{"ok": false, "reason": "overdue"}'::jsonb from d5 where n = 307)
  and (select r = '{"ok": false, "reason": "not_now"}'::jsonb from d5 where n = 308)
  and (select r = '{"ok": false, "reason": "short", "need": 15}'::jsonb from d5 where n = 309),
  (select string_agg(n || ':' || r::text, ' ') from d5));
select pg_temp.check('D +$1 refusals: no points taken, no limit moved, nothing banked, no budget row, one refused trade row each',
  (select bool_and(pg_temp.cs(n) = cs) from d5)
  and (select bool_and(pg_temp.bal(n) = pg_temp.earned(n)) from d5)
  and not exists (select 1 from public.pandesal_ledger g where g.user_id in (select pg_temp.u(n) from d5) and g.kind = 'spend')
  and not exists (select 1 from public.limit_spin_bonus_bank b where b.user_id in (select pg_temp.u(n) from d5))
  and not exists (select 1 from public.limit_budget_extras e where e.user_id in (select pg_temp.u(n) from d5))
  and (select count(*) = 7 from public.bakery_trades b where b.user_id in (select pg_temp.u(n) from d5) and not b.ok));
select pg_temp.check('D +$1: before the ladder''s switch date it answers not_now',
  app_private.bakery_trade_at(pg_temp.u(301), 'limit', timestamptz '2026-12-07 12:00+08') = '{"ok": false, "reason": "not_now"}'::jsonb
  and app_private.bakery_trade_at(pg_temp.u(301), 'cake', (select n from t)) = '{"ok": false, "reason": "unknown_item"}'::jsonb);
-- one more Moo-Spin
select pg_temp.check('D spin: while the wheel is not open to them (team mode) the trade is refused, nothing taken',
  app_private.bakery_trade_at(pg_temp.u(301), 'spin', (select n from t) + interval '10 minutes') = '{"ok": false, "reason": "not_now"}'::jsonb and pg_temp.bal(301) = 140);
update public.telegram_bot_settings set value = (app_private.spin_default_config() || '{"mode": "on"}'::jsonb)::text where key = 'spin_wheel';
create temp table d6 as select app_private.bakery_trade_at(pg_temp.u(301), 'spin', (select n from t) + interval '11 minutes') as r;
select pg_temp.check('D spin: 15 Pandesal -> one more Moo-Spin ticket (the wheel''s own "extra" kind), ready now',
  (select r->>'ok' = 'true' and r->>'to_spend' = '125' and r->'result' = '{"spins_ready": 1}'::jsonb from d6)
  and (select count(*) = 1 and bool_and(source = 'extra' and used_at is null) from public.spin_tickets where user_id = pg_temp.u(301)), (select r::text from d6));
-- one lucky try, played in the call
create temp table d7 as select app_private.bakery_trade_at(pg_temp.u(301), 'lucky', (select n from t) + interval '12 minutes') as r;
select pg_temp.check('D lucky: 10 Pandesal -> the try is played through the game''s own function (one row), the answer is the game''s own view (won + luck, never a chance)',
  (select r->>'ok' = 'true' and r->>'to_spend' = '115' and r->'result' ? 'won' and r->'result' ? 'luck' and r::text !~* 'chance|pct|percent' from d7)
  and (select count(*) = 1 from public.game_lucky_tries where user_id = pg_temp.u(301)), (select r::text from d7));
select pg_temp.check('D lucky: a second one the same day is refused (tried_today), no points taken, no second try',
  app_private.bakery_trade_at(pg_temp.u(301), 'lucky', (select n from t) + interval '13 minutes') = '{"ok": false, "reason": "tried_today"}'::jsonb
  and pg_temp.bal(301) = 115 and (select count(*) = 1 from public.game_lucky_tries where user_id = pg_temp.u(301)));
-- the fee coupon
select pg_temp.check('D fee: while the fee discount is off the coupon is refused (not_now), nothing taken',
  app_private.bakery_trade_at(pg_temp.u(301), 'fee', (select n from t) + interval '14 minutes') = '{"ok": false, "reason": "not_now"}'::jsonb and pg_temp.bal(301) = 115);
select pg_temp.sw('fee_discount', 'on');
select pg_temp.check('D fee: never more than half the fees they paid: 301 paid $1.50 in fees to nobody we count -> refused (not_now, no reason given)',
  public.fee_discount_lifetime_room(pg_temp.u(301)) < 1
  and app_private.bakery_trade_at(pg_temp.u(301), 'fee', (select n from t) + interval '15 minutes') = '{"ok": false, "reason": "not_now"}'::jsonb and pg_temp.bal(301) = 115);
-- 310 paid $4.50 in fees on three loans funded by an unrelated lender
select pg_temp.mk(310); select pg_temp.prove(310, 2); select pg_temp.points(310, 60); select pg_temp.mk(399);
insert into public.loans (id, borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, repaid_amount, loan_status, repayment_status, funded_at, created_at, due_date, repaid_at)
select pg_temp.l(3100 + i), pg_temp.u(310), pg_temp.u(399), 15, 16.5, 16.5, 'Lent', 'Paid', now() - interval '80 days', now() - interval '80 days', now() - interval '50 days', now() - interval '60 days'
from generate_series(1, 3) i;
create temp table d8 as select public.fee_discount_lifetime_room(pg_temp.u(310)) as room, pg_temp.bal(310) as bal;
create temp table d9 as select app_private.bakery_trade_at(pg_temp.u(310), 'fee', (select n from t)) as r;
select pg_temp.check('D fee: with room under the fee discount''s own rule: 25 Pandesal -> a $1 credit in its own table (60 days), an "earned" event, visible in my_fee_discount',
  (select room >= 1 from d8)
  and (select r->>'ok' = 'true' and r->'result'->>'amount' = '1' and (r->>'to_spend')::numeric = (select bal - 25 from d8) from d9)
  and (select count(*) = 1 and bool_and(amount = 1 and expires_at > now() + interval '59 days') from public.fee_discount_credits where user_id = pg_temp.u(310))
  and (select count(*) = 1 from public.fee_discount_events where user_id = pg_temp.u(310) and kind = 'earned' and detail->>'source' = 'bakery')
  and (public.fee_discount_available_credit(pg_temp.u(310))).id is not null, (select r::text || ' room ' || (select room from d8) from d9));
select pg_temp.check('D fee: a second coupon inside 30 days is refused (their one-per-30-days rule), nothing taken',
  app_private.bakery_trade_at(pg_temp.u(310), 'fee', (select n from t) + interval '1 hour') = '{"ok": false, "reason": "not_now"}'::jsonb
  and (select count(*) = 1 from public.fee_discount_credits where user_id = pg_temp.u(310)));
select pg_temp.sw('fee_discount', 'off');
select pg_temp.check('D: earned never changed by any trade; every ledger adds up; every trade and refusal is a row',
  pg_temp.earned(301) = 200 and pg_temp.earned(302) = 100 and pg_temp.ledgers_ok()
  and (select count(*) filter (where ok) = 4 and count(*) filter (where not ok) >= 5 from public.bakery_trades where user_id = pg_temp.u(301)),
  (select count(*) filter (where ok) || ' ok, ' || count(*) filter (where not ok) || ' refused' from public.bakery_trades where user_id = pg_temp.u(301)));

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- (no stand-ins of its own: scratchpad/pandesal/prod-stubs.sql and the release chain's stand-ins)
\endif
