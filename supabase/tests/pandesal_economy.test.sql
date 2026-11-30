-- Behaviour tests for the Pandesal economy (migrations 20261130150500 .. 20261130153000), on ONE throwaway
-- database with the whole release chain applied in deploy order, plus the LIVE points / voucher / Moo-Spin
-- files it sits on. Never against production.
--
-- Order (scratchpad/pandesal/run.sh does exactly this in PGlite; --twice = every migration twice back to
-- back, --seq2 = the whole list and then the whole list again):
--   part 1 (the stand-ins, the \else half) of: ladder5.test.sql, game_lucky_try.test.sql, pace_engine.test.sql,
--     integ/rel2-chain-stubs.sql (generated from the other suites' stand-ins), then THIS file's part 1
--   migrations: 20261114150000_repay_streak_rewards, 20261118121000_voucher_halfway_rule, 20261122120000_spin_wheel
--     (live already), then the release: 20261128190100, 20261129100000, 20261128200000, 20261129110000,
--     20261129150000, 20261129160000, 20261129170000, 20261129200000, 20261129210000, 20261130090000,
--     20261130110000, 20261130120500, 20261130130000, 20261130140000, then 20261130150500 .. 20261130153000,
--     then 20261201090000_voucher_mode_copy (the follow-up: section C's affiliate_payout check expects its gate)
--   then this file with -v run_tests=1
-- Expected final line: "N/N passed". Everyone here is made up (numbered ids). Clocks and rolls are passed in.
--
-- Two more proofs live next to this file and are run by scratchpad/pandesal/verify.sh on the chain WITHOUT
-- and WITH the four Pandesal migrations; the printed results must be identical:
--   pandesal_economy.unchanged_schema.sql   every existing function body, trigger, column and setting
--   pandesal_economy.vouchers_scenario.sql  voucher issuing end to end (8 made-up people, every reward, Moo-Spin
--                                           prizes, the digest, the previews), switches off and all-but-vouchers on
--
-- Single session: PGlite has one connection, so "two taps at once" cannot be raced here. What is proven
-- instead: every function that moves the balance takes the borrower's users row lock before it reads the
-- balance (section B, read from the function bodies), an overspend is refused by the guard AND by the CHECK
-- on the wallet row, and a long random interleaving never leaves a balance below zero or off its ledger.
-- Sections: A off = unchanged, B ledger, C voucher rewards, D bakery, E caps, F games, G hub, H the 90-day
-- random run, I the economy (information row), J grants / RLS / what a borrower can see / measurement.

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
  public.game_start('bamboo') as gs, public.game_finish(gen_random_uuid(), 10) - 'entry_refunded' as gf, public.game_board('bamboo') as gb,
  public.game_abandon(gen_random_uuid()) - 'entry_refunded' as ga, public.tansan_event('{"kind": "sound"}'::jsonb) as te,
  public.hub_state() as hub, public.feed_moodeng() as feed, public.repay_jar_set(current_date) as js, public.repay_jar_tick() as jt,
  public.lesson_week() as lw, public.lesson_answer(gen_random_uuid(), array[0, 0, 0]) as la;
reset role;
select pg_temp.check('A off: every borrower call answers {ok:false, reason:off}; my_pandesal still answers with earned, no balance, mode vouchers',
  (select bool_and(v = '{"ok": false, "reason": "off"}'::jsonb) from a_off, unnest(array[claim, shelf, trade, caps, peel, gs, gf, ga, te, gb, hub, feed, js, jt, lw, la]) v)
  and (select mine->>'earned' = '50' and mine->'to_spend' = 'null'::jsonb and mine->>'rewards_mode' = 'vouchers' and mine->'claims' = '[]'::jsonb
         and mine->'on' = '{"spend": false, "bakery": false, "caps": false, "games": false, "hub": false}'::jsonb from a_off),
  (select mine::text from a_off));
select pg_temp.check('A off: no row in any Pandesal economy table, and nothing existing moved (limit, points, raises, tries, settings)',
  (select count(*) from public.pandesal_wallets) + (select count(*) from public.pandesal_ledger) + (select count(*) from public.pandesal_rewards)
  + (select count(*) from public.voucher_cutovers) + (select count(*) from public.voucher_grandfathered) + (select count(*) from public.bakery_trades)
  + (select count(*) from public.game_plays) + (select count(*) from public.bottle_caps) + (select count(*) from public.moodeng_feeds)
  + (select count(*) from public.repay_jars) + (select count(*) from public.repay_jar_ticks) + (select count(*) from public.lesson_attempts)
  + (select count(*) from public.feed_reminders) + (select count(*) from public.tansan_events) + (select count(*) from public.pandesal_spin_tickets) = 0
  and (select b.cs = (select cs from public.users where id = pg_temp.u(101)) and b.extras = (select count(*) from public.limit_budget_extras)
         and b.claims = (select count(*) from public.limit_claims) and b.sure = (select count(*) from public.limit_sure_events)
         and b.tries = (select count(*) from public.game_lucky_tries) and b.evs = (select count(*) from public.trust_point_events)
         and b.pts = (select points_total from public.user_trust_points where user_id = pg_temp.u(101))
         and b.settings = (select count(*) from public.telegram_bot_settings) from a_before b));
select pg_temp.check('A off: the reminder list is empty', (select count(*) = 0 from public.feed_reminder_candidates(50, timestamptz '2026-12-28 19:00+08')));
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
  and app_private.voucher_eligible(pg_temp.u(201), 'first_on_time_repayment') and app_private.voucher_milestone_reached(pg_temp.u(201), 'first_on_time_repayment'));
-- 203 claims a voucher in vouchers mode: the gate lets it through untouched
set role authenticated; select pg_temp.as_user(pg_temp.u(203)); reset role;
select pg_temp.repay(2031, 203, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
set role authenticated;
create temp table c_v as select public.submit_voucher_claim('first_on_time_repayment', null, 'Test Person', '+639170000203', 'p203@example.com') as id;
reset role;
select pg_temp.check('C vouchers mode: submit_voucher_claim writes the claim exactly as before (P50, pending)',
  (select count(*) = 1 and bool_and(amount_php = 50 and status = 'pending' and reward = 'first_on_time_repayment') from public.voucher_claims where user_id = pg_temp.u(203))
  and (select count(*) = 0 from public.voucher_cutovers));

-- The cutover (review M1): grandfathering ONLY by the admin cutover. First the staged roll-out: test mode
-- for 201 (the list written in capitals with spaces: it is compared case- and space-blind), the admin
-- cutover, then everyone, the admin cutover again. 207 earned a voucher before the second run.
create or replace function pg_temp.try_voucher(p_user int, p_reward text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', pg_temp.u(p_user)::text, false);
  set local role authenticated;
  perform public.submit_voucher_claim(p_reward, null, 'Test Person', '+63917000' || lpad(p_user::text, 4, '0'), 'p' || p_user || '@example.com');
  reset role;
  return 'ok';
exception when others then reset role; return sqlstate || ' ' || sqlerrm; end $$;
create or replace function pg_temp.try_insert(p_user int, p_reward text) returns text language plpgsql as $$
begin
  insert into public.voucher_claims (user_id, reward, amount_php, full_name, mobile) values (pg_temp.u(p_user), p_reward, 50, 'Test Person', '+639170000000');
  return 'ok';
exception when others then return sqlstate || ' ' || sqlerrm; end $$;
select pg_temp.mk(207);
select pg_temp.repay(2071, 207, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
select pg_temp.sw('voucher_rewards', 'test'); select pg_temp.sw('voucher_rewards_test_user_ids', '  ' || upper(pg_temp.u(201)::text) || ' ,  bogus ');
create temp table c0b as select app_private.my_pandesal_at(pg_temp.u(201), (select n from t)) as mine;
select pg_temp.check('C test mode: the listed id (written in capitals, with spaces) is in pandesal mode, nobody else; before the admin cutover nothing is cut over by looking: no row, no reward, the voucher is hidden and a claim waits',
  app_private.voucher_mode_for(pg_temp.u(201)) = 'pandesal' and app_private.voucher_mode_for(pg_temp.u(207)) = 'vouchers'
  and app_private.voucher_mode_for(pg_temp.u(202)) = 'vouchers'
  and (select mine->'claims' = '[]'::jsonb and mine->'vouchers_left' = '[]'::jsonb from c0b)
  and (select count(*) = 0 from public.voucher_cutovers) and (select count(*) = 0 from public.pandesal_rewards)
  and not app_private.voucher_eligible(pg_temp.u(201), 'first_on_time_repayment')
  and pg_temp.try_insert(201, 'first_on_time_repayment') like 'P0001 vouchers_closed%'
  and (select count(*) = 0 from public.voucher_cutovers), (select mine::text from c0b));
create temp table c0c as select public.admin_voucher_rewards_cutover((select n from t)) as r;
create temp table c1 as select app_private.my_pandesal_at(pg_temp.u(201), (select n from t)) as mine;
select pg_temp.check('C admin cutover in test mode: only the listed person is cut over, what they could claim is grandfathered (a voucher still), no stamp for everyone',
  (select r->>'cut_over' = '1' and r->'stamp' = 'null'::jsonb from c0c)
  and (select mine->>'rewards_mode' = 'pandesal' and mine->'claims' = '[]'::jsonb and mine->'vouchers_left' = '["first_on_time_repayment"]'::jsonb from c1)
  and (select count(*) = 1 from public.voucher_cutovers where user_id = pg_temp.u(201))
  and (select count(*) = 1 and bool_and(reward = 'first_on_time_repayment') from public.voucher_grandfathered where user_id = pg_temp.u(201)),
  (select r::text from c0c) || (select mine::text from c1));
select pg_temp.sw('voucher_rewards', 'pandesal');
create temp table c1b as select pg_temp.try_voucher(207, 'first_on_time_repayment') as v, app_private.my_pandesal_at(pg_temp.u(207), (select n from t)) as mine;
select pg_temp.check('C pandesal for everyone, before the second admin run: 207''s earned voucher waits (claim refused, no row, nothing cut over by looking)',
  (select v like '42501 not eligible%' and mine->'claims' = '[]'::jsonb from c1b)
  and not exists (select 1 from public.voucher_claims where user_id = pg_temp.u(207))
  and not exists (select 1 from public.voucher_cutovers where user_id = pg_temp.u(207)), (select v || ' ' || mine::text from c1b));
create temp table c1c as select public.admin_voucher_rewards_cutover((select n from t) + interval '1 minute') as r;
select pg_temp.check('C admin cutover for everyone (the staged roll-out''s second run): everybody without a row is cut over, 207''s voucher earned before it is grandfathered; the stamp is set to this run',
  (select (r->>'cut_over')::int >= 4 and (r->>'stamp')::timestamptz = (select n from t) + interval '1 minute' from c1c)
  and (select count(*) = 1 from public.voucher_grandfathered where user_id = pg_temp.u(207) and reward = 'first_on_time_repayment')
  and pg_temp.try_voucher(207, 'first_on_time_repayment') = 'ok'
  and (select count(*) from public.voucher_cutovers) = (select count(*) from public.users where market is distinct from 'ID')
  and not exists (select 1 from public.voucher_cutovers where user_id = pg_temp.u(104)), (select r::text from c1c));
-- two more on time in a row AFTER the cutover -> the 3-in-a-row milestone
select pg_temp.repay(2002, 201, '2026-12-10 12:00+08', '2026-12-28 13:00+08', null);
select pg_temp.repay(2003, 201, '2026-12-11 12:00+08', '2026-12-29 12:00+08', null);
create temp table c2 as select app_private.my_pandesal_at(pg_temp.u(201), timestamptz '2026-12-29 13:00+08') as mine;
select pg_temp.check('C: 3 on time in a row after the cutover = a Pandesal reward to claim (15 = the existing 3-in-a-row bonus), decided by the existing voucher rule',
  app_private.voucher_milestone_reached(pg_temp.u(201), 'streak_3')
  and (select jsonb_array_length(mine->'claims') = 1 and mine->'claims'->0->>'kind' = 'streak_3' and mine->'claims'->0->>'amount' = '15'
         and mine->>'claims_total' = '15' from c2)
  and (select delta = 15000000 from public.trust_point_events where user_id = pg_temp.u(201) and event_type = 'on_time_streak_3'),
  (select mine::text from c2));
select app_private.my_pandesal_at(pg_temp.u(201), timestamptz '2026-12-29 13:05+08');
set role authenticated; select pg_temp.as_user(pg_temp.u(201));
create temp table c2b as select public.get_my_rewards() as r;
reset role;
select pg_temp.check('C lists: the milestone that became Pandesal is gone from every voucher list (the one rule they all ask is wrapped); the grandfathered voucher is still listed',
  not app_private.voucher_eligible(pg_temp.u(201), 'streak_3') and app_private.voucher_eligible(pg_temp.u(201), 'first_on_time_repayment')
  and (select (select array_agg(x->>'reward') from jsonb_array_elements(r->'claimable') x) = array['first_on_time_repayment'] from c2b)
  and (select not (public.voucher_daily_digest()->'unclaimed')::text like '%streak_3%'), (select r::text from c2b));
select pg_temp.sw('voucher_rewards', 'vouchers');
select pg_temp.check('C lists: for someone in vouchers mode (and nothing of theirs given as Pandesal) the wrapped rule answers exactly what the live rule answers, for every reward',
  (select bool_and(app_private.voucher_eligible(pg_temp.u(104), t) is not distinct from app_private.voucher_milestone_reached(pg_temp.u(104), t)
                   and app_private.voucher_eligible(pg_temp.u(203), t) is not distinct from app_private.voucher_milestone_reached(pg_temp.u(203), t))
   from unnest(array['first_on_time_repayment', 'streak_3', 'streak_5', 'tier_rising', 'tier_prime', 'tier_apex', 'bogus']) t));
select pg_temp.sw('voucher_rewards', 'pandesal');
select pg_temp.check('C: looking again makes no second reward', (select count(*) = 1 from public.pandesal_rewards where user_id = pg_temp.u(201)));
-- the voucher forms: the grandfathered one still works, the new milestone is refused
set role authenticated; select pg_temp.as_user(pg_temp.u(201));
do $$
declare v_code text := 'ok'; v_msg text;
begin
  begin
    perform public.submit_voucher_claim('streak_3', null, 'Test Person', '+639170000201', 'p201@example.com');
  exception when others then v_code := sqlstate; v_msg := sqlerrm; end;
  perform pg_temp.check('C: the old voucher form refuses a milestone reached after the cutover (not eligible: the wrapped rule)',
    v_code = '42501' and v_msg like 'not eligible%', v_code || ' ' || coalesce(v_msg, ''));
  v_code := 'ok';
  begin
    perform public.submit_voucher_claim('first_on_time_repayment', null, 'Test Person', '+639170000201', 'p201@example.com');
  exception when others then v_code := sqlstate; v_msg := sqlerrm; end;
  perform pg_temp.check('C gate: the voucher earned before the cutover is still claimable through the old function', v_code = 'ok', v_code || ' ' || coalesce(v_msg, ''));
end $$;
reset role;
do $$
declare v_code text := 'ok'; v_msg text;
begin
  begin
    insert into public.voucher_claims (user_id, reward, amount_php, full_name, mobile) values (pg_temp.u(201), 'streak_3', 50, 'Test Person', '+639170000201');
  exception when others then v_code := sqlstate; v_msg := sqlerrm; end;
  perform pg_temp.check('C gate (second line of defence): even a direct insert of that voucher claim is refused by the trigger (vouchers_closed)',
    v_code = 'P0001' and v_msg like 'vouchers_closed%', v_code || ' ' || coalesce(v_msg, ''));
end $$;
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
  not app_private.voucher_milestone_reached(pg_temp.u(205), 'first_on_time_repayment') and (select count(*) = 0 from public.pandesal_rewards where user_id = pg_temp.u(205)));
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
-- 208: an EXPIRED prize from before the cutover and a new prize after it: the old one cannot stand in for the new one
select pg_temp.mk(208);
select app_private.my_pandesal_at(pg_temp.u(208), (select n from t));
insert into public.spin_tickets (id, user_id, source, used_at, created_at) values
  (pg_temp.l(9011), pg_temp.u(208), 'welcome', now(), now()), (pg_temp.l(9012), pg_temp.u(208), 'extra', now(), now());
insert into public.spins (id, user_id, ticket_id, source, segment, prize, amount_php, is_test, expires_at, created_at) values
  (pg_temp.l(9111), pg_temp.u(208), pg_temp.l(9011), 'welcome', 'new', 'food50', 50, false, now() - interval '1 day', (select n from t) - interval '30 days'),
  (pg_temp.l(9112), pg_temp.u(208), pg_temp.l(9012), 'extra', 'new', 'food50', 50, false, now() + interval '10 days', (select n from t) + interval '1 hour');
create temp table c7b as select app_private.my_pandesal_at(pg_temp.u(208), (select n from t) + interval '2 hours') as mine;
set role authenticated; select pg_temp.as_user(pg_temp.u(208));
do $$
declare v_code text := 'ok'; v_msg text;
begin
  begin
    perform public.claim_spin_prize(pg_temp.l(9112), 'Test Person', '+639170000208', 'p208@example.com');
  exception when others then v_code := sqlstate; v_msg := sqlerrm; end;
  perform pg_temp.check('C Moo-Spin gate: an expired prize from before the cutover does not let a new prize be taken as a voucher',
    v_code = 'P0001' and v_msg like 'vouchers_closed%', v_code || ' ' || coalesce(v_msg, ''));
end $$;
reset role;
select pg_temp.check('C Moo-Spin: ... the new prize is Pandesal only (25 to claim), nothing is left as a voucher, no voucher row',
  (select jsonb_array_length(mine->'claims') = 1 and mine->'claims'->0->>'amount' = '25' and mine->'vouchers_left' = '[]'::jsonb from c7b)
  and not exists (select 1 from public.voucher_claims where user_id = pg_temp.u(208)), (select mine::text from c7b));
-- Review M1 (the reviewer's V2): pandesal mode, the admin cutover already ran; a borrower with NO cutover row
-- repays on time and goes straight to the voucher form. Before the fix the gate cut them over at claim time
-- and grandfathered the very milestone being claimed: a real P50 voucher.
select pg_temp.mk(209);
select pg_temp.repay(2091, 209, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
create temp table c10 as select app_private.voucher_milestone_reached(pg_temp.u(209), 'first_on_time_repayment') as reached,
  pg_temp.try_voucher(209, 'first_on_time_repayment') as form, pg_temp.try_insert(209, 'first_on_time_repayment') as direct;
select pg_temp.check('C M1: pandesal mode, no cutover row: the voucher form refuses (not eligible), a direct insert is refused by the gate (vouchers_closed); no voucher row, no cutover written, nothing grandfathered',
  (select reached and form like '42501 not eligible%' and direct like 'P0001 vouchers_closed%' from c10)
  and not exists (select 1 from public.voucher_claims where user_id = pg_temp.u(209))
  and not exists (select 1 from public.voucher_cutovers where user_id = pg_temp.u(209))
  and not exists (select 1 from public.voucher_grandfathered where user_id = pg_temp.u(209)), (select form || ' | ' || direct from c10));
create temp table c11 as select app_private.my_pandesal_at(pg_temp.u(209), (select n from t) + interval '1 hour') as mine;
select pg_temp.check('C M1: ... their first look cuts them over dated at the admin cutover with nothing grandfathered: the milestone is 10 Pandesal to claim, still no voucher',
  (select mine->'claims'->0->>'kind' = 'first_on_time' and mine->'vouchers_left' = '[]'::jsonb from c11)
  and (select at = (select n from t) + interval '1 minute' from public.voucher_cutovers where user_id = pg_temp.u(209))
  and not exists (select 1 from public.voucher_grandfathered where user_id = pg_temp.u(209))
  and pg_temp.try_voucher(209, 'first_on_time_repayment') like '42501 not eligible%' and not exists (select 1 from public.voucher_claims where user_id = pg_temp.u(209)),
  (select mine::text from c11));
-- A dormant borrower who joins after the stamp, earns a milestone and never opens the app; the admin runs the
-- cutover again: nothing of theirs is grandfathered.
select pg_temp.mk(210);
select pg_temp.repay(2101, 210, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
create temp table c8 as select public.admin_voucher_rewards_cutover((select n from t) + interval '2 days') as r;
select pg_temp.check('C: an admin re-run while on for everyone: a borrower with no row gets one dated at the first stamp, nothing grandfathered; the stamp never moves',
  (select (r->>'cut_over')::int >= 1 and (r->>'stamp')::timestamptz = (select n from t) + interval '1 minute' from c8)
  and (select at = (select n from t) + interval '1 minute' from public.voucher_cutovers where user_id = pg_temp.u(210))
  and not exists (select 1 from public.voucher_grandfathered where user_id = pg_temp.u(210))
  and pg_temp.try_voucher(210, 'first_on_time_repayment') like '42501 not eligible%'
  and (select count(*) from public.voucher_cutovers) = (select count(*) from public.users where market is distinct from 'ID'), (select r::text from c8));
create temp table c9 as select public.admin_voucher_rewards_cutover() as r;
select pg_temp.check('C: ... again: 0', (select r->>'cut_over' = '0' from c9));
-- Review M2: back to vouchers (rollback). A milestone already given as Pandesal (202: first on time; 201:
-- 3 in a row, claimed) never becomes a voucher too; the grandfathered ones still are.
select pg_temp.sw('voucher_rewards', 'vouchers');
create temp table c12 as select pg_temp.try_voucher(202, 'first_on_time_repayment') as a, pg_temp.try_insert(202, 'first_on_time_repayment') as b,
  pg_temp.try_voucher(201, 'streak_3') as c, pg_temp.try_insert(201, 'streak_3') as d, pg_temp.try_voucher(209, 'first_on_time_repayment') as e;
select pg_temp.check('C M2 rollback to vouchers: a milestone already given as Pandesal (claimed or waiting) counts as claimed: hidden from the voucher lists, the form refuses, a direct insert is refused; never paid twice',
  (select a like '42501 not eligible%' and b like 'P0001 vouchers_closed%' and c like '42501 not eligible%' and d like 'P0001 vouchers_closed%' and e like '42501 not eligible%' from c12)
  and not app_private.voucher_eligible(pg_temp.u(202), 'first_on_time_repayment') and not app_private.voucher_eligible(pg_temp.u(201), 'streak_3')
  and not exists (select 1 from public.voucher_claims where user_id in (pg_temp.u(202), pg_temp.u(209)))
  and (select count(*) = 0 from public.voucher_claims where user_id = pg_temp.u(201) and reward = 'streak_3'),
  (select a || ' | ' || b || ' | ' || c || ' | ' || d || ' | ' || e from c12));
set role authenticated; select pg_temp.as_user(pg_temp.u(204));
do $$
declare v_code text := 'ok'; v_msg text;
begin
  begin
    perform public.claim_spin_prize(pg_temp.l(9102), 'Test Person', '+639170000204', 'p204@example.com');
  exception when others then v_code := sqlstate; v_msg := sqlerrm; end;
  perform pg_temp.check('C M2 rollback to vouchers: a Moo-Spin prize already given as Pandesal cannot also be claimed as a voucher (the spin gate refuses the whole claim)',
    v_code = 'P0001' and v_msg like 'vouchers_closed%', v_code || ' ' || coalesce(v_msg, ''));
end $$;
reset role;
select pg_temp.check('C M2: ... no voucher row was left behind by the refused claim',
  (select count(*) = 1 from public.voucher_claims where user_id = pg_temp.u(204)) and (select voucher_claim_id is null from public.spins where id = pg_temp.l(9102)));
select pg_temp.sw('voucher_rewards', 'pandesal');
-- Review SHOULD 5: a prize owed in pandesal mode is credited even when they first look after the 14-day window.
select pg_temp.mk(211);
select app_private.my_pandesal_at(pg_temp.u(211), (select n from t));
insert into public.spin_tickets (id, user_id, source, used_at, created_at) values (pg_temp.l(9021), pg_temp.u(211), 'welcome', now(), now());
insert into public.spins (id, user_id, ticket_id, source, segment, prize, amount_php, is_test, expires_at, created_at) values
  (pg_temp.l(9121), pg_temp.u(211), pg_temp.l(9021), 'welcome', 'new', 'grab100', 100, false, now() - interval '1 day', (select n from t) + interval '1 hour');
create temp table c13 as select app_private.spin_status(s) as status, app_private.my_pandesal_at(pg_temp.u(211), (select n from t) + interval '20 days') as mine from public.spins s where s.id = pg_temp.l(9121);
select pg_temp.check('C SHOULD 5: a Moo-Spin prize won in pandesal mode whose voucher window has passed (expired) is still 50 Pandesal to claim',
  (select status = 'expired' and jsonb_array_length(mine->'claims') = 1 and mine->'claims'->0->>'kind' = 'spin_prize' and mine->'claims'->0->>'amount' = '50' from c13),
  (select status || ' ' || mine::text from c13));
set role authenticated; select pg_temp.as_user(pg_temp.u(207));
do $$
declare v_code text := 'ok';
begin
  begin perform public.admin_voucher_rewards_cutover(); exception when others then v_code := sqlstate; end;
  perform pg_temp.check('C: a borrower cannot run the all-at-once cutover', v_code = '42501', v_code);
end $$;
reset role;
-- (voucher-mode follow-up 20261201090000: referral pay is USDC only; no new affiliate voucher in pandesal mode.
--  Before it, this row went through: affiliate_payout is not a borrower reward and the release gate leaves it alone.)
do $$
declare v text := 'ok'; v_gate boolean := to_regprocedure('app_private.voucher_mode_affiliate_gate()') is not null;
begin
  begin
    insert into public.voucher_claims (user_id, reward, amount_php, full_name, mobile) values (pg_temp.u(207), 'affiliate_payout', 250, 'Test Person', '+639170000207');
  exception when others then v := sqlstate || ' ' || sqlerrm; end;
  if v_gate then
    perform pg_temp.check('C gate: no new affiliate_payout voucher in pandesal mode (refused by zz_voucher_mode_affiliate_gate, 20261201090000)',
      v like 'P0001 vouchers_closed%' and (select count(*) = 0 from public.voucher_claims where user_id = pg_temp.u(207) and reward = 'affiliate_payout'), v);
  else
    perform pg_temp.check('C gate: affiliate_payout is not a borrower reward: it goes through in pandesal mode (release chain without 20261201090000)',
      v = 'ok' and (select count(*) = 1 from public.voucher_claims where user_id = pg_temp.u(207) and reward = 'affiliate_payout'), v);
  end if;
end $$;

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
-- the request key: a retry gets the first answer and takes nothing twice
select pg_temp.mk(330); select pg_temp.prove(330, 2); select pg_temp.points(330, 50);
select pg_temp.repay(3300, 330, '2026-12-09 12:00+08', '2026-12-27 12:00+08', 'full');
create temp table dk as select app_private.bakery_trade_at(pg_temp.u(330), 'lucky', (select n from t), pg_temp.l(777)) as first, null::jsonb as again, null::jsonb as other;
update dk set again = app_private.bakery_trade_at(pg_temp.u(330), 'lucky', (select n from t) + interval '10 seconds', pg_temp.l(777));
update dk set other = app_private.bakery_trade_at(pg_temp.u(330), 'limit', (select n from t) + interval '20 seconds', pg_temp.l(777));
select pg_temp.check('D request key: the same key again (even with another item) returns the first answer with "repeat": true; one trade row, one try, 10 Pandesal taken once',
  (select first->>'ok' = 'true' and again = first || '{"repeat": true}'::jsonb and other = first || '{"repeat": true}'::jsonb from dk)
  and (select count(*) = 1 from public.bakery_trades where user_id = pg_temp.u(330) and request_key = pg_temp.l(777))
  and (select count(*) = 1 from public.game_lucky_tries where user_id = pg_temp.u(330)) and pg_temp.bal(330) = 50,
  (select first::text || again::text from dk));
select pg_temp.sw('bakery', 'off');
select pg_temp.check('D request key (review SHOULD 7): the same key again after the bakery was switched off still returns the first stored answer (not "off"), nothing taken',
  app_private.bakery_trade_at(pg_temp.u(330), 'lucky', (select n from t) + interval '30 seconds', pg_temp.l(777)) = (select first from dk) || '{"repeat": true}'::jsonb
  and pg_temp.bal(330) = 50);
select pg_temp.sw('bakery', 'on');
select pg_temp.check('D shelf: each item says what it gives, and the real award numbers for "How to bake more"',
  (select (select jsonb_agg(i->'gives' order by ord) from jsonb_array_elements(s->'items') with ordinality x(i, ord))
            = '[{"limit_amount": 1}, {"spins": 1}, {"lucky_tries": 1}, {"fee_amount": 1}]'::jsonb
          and s->'awards' = '{"on_time": 10, "streak_3": 15, "streak_5": 25, "streak_10": 50}'::jsonb from d0)
  and (select delta = 15000000 from public.trust_point_events where user_id = pg_temp.u(201) and event_type = 'on_time_streak_3'));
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
-- (Voucher-mode follow-up 20261201090000, spec 6s: Moo-Spin is retired for borrowers and the bakery no longer sells
--  it. With that migration in the chain, the rest of this section replays the sale exactly as it worked before - the
--  release's own pandesal_moo_spin_block and the wheel's own spin_block_reason (the retired wrapper set aside) - so the
--  Pandesal-spin protections below stay proven for tickets bought before the retirement. voucher_mode_copy.test.sql
--  proves the retirement itself. Without the migration nothing here changes.)
create temp table moo_retired as select to_regprocedure('app_private.moo_spin_refund_all(timestamptz)') is not null as yes;
do $do$
begin
  if (select yes from moo_retired) then
    alter function app_private.spin_block_reason(uuid) rename to spin_block_reason_retired;
    alter function app_private.spin_block_reason_base(uuid) rename to spin_block_reason;
    execute $legacy$
create or replace function app_private.pandesal_moo_spin_block(p_user uuid)
returns text language plpgsql stable security definer set search_path to '' as $function$
declare
  v text;
begin
  if to_regclass('public.spin_tickets') is null or to_regprocedure('app_private.spin_block_reason(uuid)') is null then
    return 'not_now';
  end if;
  if app_private.voucher_mode_for(p_user) <> 'pandesal' then
    return 'not_now';
  end if;
  v := app_private.spin_block_reason(p_user);
  return case when v is null then null when v = 'overdue' then 'overdue' else 'not_now' end;
end;
$function$;
    $legacy$;
  end if;
end
$do$;
update public.telegram_bot_settings set value = (app_private.spin_default_config() || '{"mode": "on"}'::jsonb)::text where key = 'spin_wheel';
select pg_temp.sw('voucher_rewards', 'vouchers');
select pg_temp.check('D spin: while the wheel still gives food vouchers (voucher_rewards = vouchers) a spin is NOT sold for points, even with the wheel open',
  app_private.spin_block_reason(pg_temp.u(301)) is null
  and app_private.bakery_trade_at(pg_temp.u(301), 'spin', (select n from t) + interval '10 minutes 30 seconds') = '{"ok": false, "reason": "not_now"}'::jsonb
  and pg_temp.bal(301) = 140 and not exists (select 1 from public.spin_tickets where user_id = pg_temp.u(301)));
select pg_temp.sw('voucher_rewards', 'pandesal');
create temp table d6 as select app_private.bakery_trade_at(pg_temp.u(301), 'spin', (select n from t) + interval '11 minutes') as r;
select pg_temp.check('D spin: 15 Pandesal -> one more Moo-Spin ticket (the wheel''s own "extra" kind), ready now',
  (select r->>'ok' = 'true' and r->>'to_spend' = '125' and r->'result' = '{"spins_ready": 1}'::jsonb from d6)
  and (select count(*) = 1 and bool_and(source = 'extra' and used_at is null) from public.spin_tickets where user_id = pg_temp.u(301)), (select r::text from d6));
-- review M2 (the reviewer's V3): a Moo-Spin bought with Pandesal, spun, then the switch goes back to vouchers.
-- Its prize is Pandesal or nothing in every mode: never a voucher row.
update public.telegram_bot_settings set value = (app_private.spin_default_config() || '{"mode": "on", "odds": {"new": {"food50": 100}, "comeback": {"food50": 100}, "regular": {"food50": 100}}}'::jsonb)::text where key = 'spin_wheel';
update public.spin_tickets set available_at = now() where user_id = pg_temp.u(301) and used_at is null;   -- (the wheel reads the real clock)
set role authenticated; select pg_temp.as_user(pg_temp.u(301));
create temp table dv3 as select public.spin_wheel() as s;
reset role;
select pg_temp.sw('voucher_rewards', 'vouchers');
create temp table dv3m as select app_private.my_pandesal_at(pg_temp.u(301), (select n from t) + interval '11 minutes 30 seconds') as m;
create temp table dv3c (code text, msg text); grant all on dv3c to authenticated;
create temp table dv3id as select ((select s from dv3)->>'spinId')::uuid as id; grant select on dv3id to authenticated;
set role authenticated; select pg_temp.as_user(pg_temp.u(301));
do $$
declare v_code text := 'ok'; v_msg text;
begin
  begin
    perform public.claim_spin_prize((select id from dv3id), 'Test Person', '+639170000301', 'p301@example.com');
  exception when others then v_code := sqlstate; v_msg := sqlerrm; end;
  insert into dv3c values (v_code, v_msg);
end $$;
reset role;
select pg_temp.check('D spin M2: the prize of a spin bought with Pandesal cannot be claimed as a voucher after a rollback to vouchers (vouchers_closed), no voucher row; it is Pandesal to claim instead, in vouchers mode too',
  (select code = 'P0001' and msg like 'vouchers_closed%' from dv3c)
  and not exists (select 1 from public.voucher_claims where user_id = pg_temp.u(301))
  and (select (select s->>'prize' from dv3) = 'food50' and m->>'rewards_mode' = 'vouchers'
              and exists (select 1 from jsonb_array_elements(m->'claims') c where c->>'kind' = 'spin_prize' and c->>'amount' = '25') from dv3m),
  (select code || ' ' || coalesce(msg, '') from dv3c) || ' ' || (select s::text from dv3) || (select m::text from dv3m));
select pg_temp.sw('voucher_rewards', 'pandesal');
update public.telegram_bot_settings set value = (app_private.spin_default_config() || '{"mode": "on"}'::jsonb)::text where key = 'spin_wheel';
-- the 'extra' prize of a bought ticket writes a follow-up ticket: it is followed through the chain
select pg_temp.mk(346);
insert into public.spin_tickets (id, user_id, source, used_at, created_at) values
  (pg_temp.l(3461), pg_temp.u(346), 'extra', now(), timestamptz '2026-12-20 10:00+08'),
  (pg_temp.l(3462), pg_temp.u(346), 'extra', now(), timestamptz '2026-12-21 10:00+08'),
  (pg_temp.l(3463), pg_temp.u(346), 'welcome', now(), timestamptz '2026-12-19 10:00+08');
insert into public.pandesal_spin_tickets (ticket_id, user_id) values (pg_temp.l(3461), pg_temp.u(346));
insert into public.spins (id, user_id, ticket_id, source, segment, prize, amount_php, is_test, expires_at, created_at) values
  (pg_temp.l(3471), pg_temp.u(346), pg_temp.l(3461), 'extra', 'new', 'extra', null, false, null, timestamptz '2026-12-21 10:00+08'),
  (pg_temp.l(3472), pg_temp.u(346), pg_temp.l(3462), 'extra', 'new', 'food50', 50, false, now() + interval '10 days', timestamptz '2026-12-22 10:00+08'),
  (pg_temp.l(3473), pg_temp.u(346), pg_temp.l(3463), 'welcome', 'new', 'food50', 50, false, now() + interval '10 days', timestamptz '2026-12-19 10:00+08');
select pg_temp.check('D spin M2: the follow-up ticket of a bought ticket''s "extra" prize is followed (Pandesal or nothing); an ordinary ticket is not',
  app_private.pandesal_points_spin(pg_temp.u(346), pg_temp.l(3461)) and app_private.pandesal_points_spin(pg_temp.u(346), pg_temp.l(3462))
  and not app_private.pandesal_points_spin(pg_temp.u(346), pg_temp.l(3463)));
-- ... and through the real wheel: a bought ticket that draws "extra" gets a follow-up ticket from spin_wheel itself
select pg_temp.mk(347); select pg_temp.prove(347, 2); select pg_temp.points(347, 50);
create temp table dv5 as select app_private.bakery_trade_at(pg_temp.u(347), 'spin', (select n from t)) as r;
update public.telegram_bot_settings set value = (app_private.spin_default_config() || '{"mode": "on", "odds": {"new": {"extra": 100}, "comeback": {"extra": 100}, "regular": {"extra": 100}}}'::jsonb)::text where key = 'spin_wheel';
update public.spin_tickets set available_at = now() where user_id = pg_temp.u(347) and used_at is null;
set role authenticated; select pg_temp.as_user(pg_temp.u(347));
create temp table dv5s as select public.spin_wheel() as s;
reset role;
update public.telegram_bot_settings set value = (app_private.spin_default_config() || '{"mode": "on"}'::jsonb)::text where key = 'spin_wheel';
select pg_temp.check('D spin M2: a real spin_wheel() "extra" prize on a ticket bought with Pandesal writes a follow-up ticket that is followed too (its prize is Pandesal or nothing)',
  (select r->>'ok' = 'true' from dv5) and (select s->>'prize' = 'extra' from dv5s)
  and (select count(*) = 1 and bool_and(app_private.pandesal_points_spin(pg_temp.u(347), k.id)) from public.spin_tickets k
       where k.user_id = pg_temp.u(347) and k.used_at is null and not exists (select 1 from public.pandesal_spin_tickets x where x.ticket_id = k.id)),
  (select s::text from dv5s));
-- (the follow-up's retirement back in place: never sold again, the wheel the team's only)
do $do$
begin
  if (select yes from moo_retired) then
    execute $retired$
      create or replace function app_private.pandesal_moo_spin_block(p_user uuid)
      returns text language sql stable security definer set search_path to '' as $f$ select 'not_now'::text $f$;
    $retired$;
    alter function app_private.spin_block_reason(uuid) rename to spin_block_reason_base;
    alter function app_private.spin_block_reason_retired(uuid) rename to spin_block_reason;
  end if;
end
$do$;
-- one lucky try, played in the call
select pg_temp.check('D lucky (330, above): 10 Pandesal -> the try is played through the game''s own function (one row), the answer is the game''s own view (won + luck, never a chance)',
  (select first->>'ok' = 'true' and first->'result' ? 'won' and first->'result' ? 'luck' and first::text !~* 'chance|pct|percent' from dk)
  and (select count(*) = 1 from public.game_lucky_tries where user_id = pg_temp.u(330)), (select first::text from dk));
select pg_temp.check('D lucky: a second one the same day is refused (tried_today), no points taken, no second try',
  app_private.bakery_trade_at(pg_temp.u(330), 'lucky', (select n from t) + interval '1 minute') = '{"ok": false, "reason": "tried_today"}'::jsonb
  and pg_temp.bal(330) = 50 and (select count(*) = 1 from public.game_lucky_tries where user_id = pg_temp.u(330)));
select pg_temp.check('D lucky (review M5): with the month''s dollars used up a try is NOT sold (a win could not land inside the month): month_full, no points taken, no try',
  app_private.bakery_trade_at(pg_temp.u(301), 'lucky', (select n from t) + interval '12 minutes') = '{"ok": false, "reason": "month_full"}'::jsonb
  and pg_temp.bal(301) = 125 and not exists (select 1 from public.game_lucky_tries where user_id = pg_temp.u(301)));
-- the fee coupon
select pg_temp.check('D fee: while the fee discount is off the coupon is refused (not_now), nothing taken',
  app_private.bakery_trade_at(pg_temp.u(301), 'fee', (select n from t) + interval '14 minutes') = '{"ok": false, "reason": "not_now"}'::jsonb and pg_temp.bal(301) = 125);
select pg_temp.sw('fee_discount', 'on');
select pg_temp.check('D fee: never more than half the fees they paid: 301 paid $1.50 in fees to nobody we count -> refused (not_now, no reason given)',
  public.fee_discount_lifetime_room(pg_temp.u(301)) < 1
  and app_private.bakery_trade_at(pg_temp.u(301), 'fee', (select n from t) + interval '15 minutes') = '{"ok": false, "reason": "not_now"}'::jsonb and pg_temp.bal(301) = 125);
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
-- Checked (no change needed): the bakery coupon is used through the fee discount's own hold, which keeps
-- "never more than half the fee on THIS loan" (fee_too_small) and the lifetime room; and a ghosted
-- account gets no coupon (review SHOULD 7).
select pg_temp.sw('fee_discount_reserve_wallet', '0x' || repeat('a', 40));
create temp table d9h as select public.fee_discount_hold(pg_temp.u(310), 15, 16.5, false, 100000000, 100000000) as small,
  null::jsonb as fits, public.fee_discount_lifetime_room(pg_temp.u(310)) as room_before;
update d9h set fits = public.fee_discount_hold(pg_temp.u(310), 20, 22, false, 100000000, 100000000);
select pg_temp.check('D fee at hold time: the $1 bakery coupon is refused on a loan whose fee is under $2 (fee_too_small: never more than half the fee on this loan) and held on a $2 fee; the hold counts against the lifetime room',
  (select small->>'reason' = 'fee_too_small' and fits->>'ok' = 'true' and (fits->>'amount')::numeric = 1 from d9h)
  and public.fee_discount_lifetime_room(pg_temp.u(310)) = (select room_before - 1 from d9h),
  (select small::text || fits::text || ' room ' || room_before from d9h));
select pg_temp.mk(345); select pg_temp.prove(345, 2); select pg_temp.points(345, 60);
insert into public.loans (id, borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, repaid_amount, loan_status, repayment_status, funded_at, created_at, due_date, repaid_at)
select pg_temp.l(3450 + i), pg_temp.u(345), pg_temp.u(399), 15, 16.5, 16.5, 'Lent', 'Paid', now() - interval '80 days', now() - interval '80 days', now() - interval '50 days', now() - interval '60 days'
from generate_series(1, 3) i;
update public.users set ghosted_at = now() where id = pg_temp.u(345);
select pg_temp.check('D fee (review SHOULD 7): a ghosted account with room under the fee rule is refused (not_now), nothing taken, no credit',
  public.fee_discount_lifetime_room(pg_temp.u(345)) >= 1
  and app_private.bakery_trade_at(pg_temp.u(345), 'fee', (select n from t)) = '{"ok": false, "reason": "not_now"}'::jsonb
  and not exists (select 1 from public.fee_discount_credits where user_id = pg_temp.u(345)));
update public.users set ghosted_at = null where id = pg_temp.u(345);
select pg_temp.sw('fee_discount', 'off');
-- a borrower the pace engine has put on the lower bracket's rule (a team pin here; pace level 2+ sets the same override)
select pg_temp.mk(320); select pg_temp.prove(320, 4); select pg_temp.points(320, 300);
select pg_temp.repay(3200, 320, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
create temp table d10 as select app_private.pandesal_month_at(pg_temp.u(320), (select n from t)) as own;
insert into public.pace_rule_pins (user_id, rule) values (pg_temp.u(320), 'budget');
create temp table d11 as select i, app_private.bakery_trade_at(pg_temp.u(320), 'limit', (select n from t) + i * interval '1 minute') as r from generate_series(1, 4) i;
select pg_temp.check('D +$1 under the pace engine''s override (a higher-tier borrower held to the lower bracket''s rule): their own month would be $10; under the override it is $3: three trades land, the fourth is month_full',
  (select own = '{"used": 0, "cap": 10}'::jsonb from d10)
  and (select count(*) filter (where r->>'ok' = 'true') = 3 from d11 where i <= 3)
  and (select r->'result'->'month' = '{"used": 3, "cap": 3}'::jsonb from d11 where i = 3)
  and (select r = '{"ok": false, "reason": "month_full"}'::jsonb from d11 where i = 4)
  and pg_temp.cs(320) = 18 and pg_temp.bal(320) = 220,
  (select string_agg(r::text, ' | ' order by i) from d11) || ' own ' || (select own::text from d10));
delete from public.pace_rule_pins where user_id = pg_temp.u(320);
select pg_temp.check('D: earned never changed by any trade; every ledger adds up; every trade and refusal is a row',
  pg_temp.earned(301) = 200 and pg_temp.earned(302) = 100 and pg_temp.ledgers_ok()
  and (select count(*) filter (where ok) = 3 and count(*) filter (where not ok) >= 6 from public.bakery_trades where user_id = pg_temp.u(301)),
  (select count(*) filter (where ok) || ' ok, ' || count(*) filter (where not ok) || ' refused' from public.bakery_trades where user_id = pg_temp.u(301)));

-- D2. review M5 (the reviewer's s_bakery2): a lucky try from the bakery is sold only when its win could land:
-- a counted repayment in the last 30 days, not tier 1, fewer than two wins in 30 days, a dollar of the month
-- left WITHOUT any overshoot. The roll is forced to 0 here (a try always wins when its chance is above 0).
create temp table ru as select pg_get_functiondef('app_private.random_unit()'::regprocedure) as def;
create or replace function app_private.random_unit() returns numeric language sql volatile set search_path to '' as $f$ select 0::numeric $f$;
select pg_temp.mk(340); select pg_temp.prove(340, 2); select pg_temp.points(340, 100);
select pg_temp.mk(341, 'under_10k'); select pg_temp.prove(341, 1); select pg_temp.points(341, 100);
select pg_temp.repay(3410, 341, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
select pg_temp.mk(342); select pg_temp.prove(342, 2); select pg_temp.points(342, 200);
select pg_temp.repay(3420, 342, '2026-12-09 12:00+08', '2026-12-27 12:00+08', 'full');
select pg_temp.mk(343); select pg_temp.prove(343, 2); select pg_temp.points(343, 100);
select pg_temp.repay(3430, 343, '2026-12-09 12:00+08', '2026-12-27 12:00+08', 'full');
insert into public.game_lucky_tries (user_id, try_day, engagement_days, pandesal, pandesal_bonus, chance_pct, won, applied_usd, banked, from_limit, to_limit, created_at)
select pg_temp.u(343), date '2026-12-20' + i, 1, 0, 0, 10, true, 0, false, 16, 16, timestamptz '2026-12-20 12:00+08' + i * interval '1 day' from generate_series(1, 2) i;
create temp table d20 as select
  app_private.bakery_trade_at(pg_temp.u(340), 'lucky', (select n from t)) as no_repay,
  app_private.bakery_trade_at(pg_temp.u(341), 'lucky', (select n from t)) as tier1,
  app_private.bakery_trade_at(pg_temp.u(343), 'lucky', (select n from t)) as win_cap,
  (select (i->>'available')::boolean from jsonb_array_elements(app_private.bakery_shelf_at(pg_temp.u(340), (select n from t) + interval '1 minute')->'items') i where i->>'id' = 'lucky') as shelf_340;
select pg_temp.check('D2 M5 lucky: no counted repayment in 30 days -> needs_repay; tier 1 -> not_now; two wins in 30 days -> not_now; never charged, no try written, the shelf shows it unavailable',
  (select no_repay = '{"ok": false, "reason": "needs_repay"}'::jsonb and tier1 = '{"ok": false, "reason": "not_now"}'::jsonb
          and win_cap = '{"ok": false, "reason": "not_now"}'::jsonb and not shelf_340 from d20)
  and pg_temp.bal(340) = 100 and pg_temp.bal(341) = 110 and pg_temp.bal(343) = 110 and pg_temp.cs(340) = 15
  and not exists (select 1 from public.game_lucky_tries where user_id in (pg_temp.u(340), pg_temp.u(341)))
  and (select count(*) = 2 from public.game_lucky_tries where user_id = pg_temp.u(343)),
  (select no_repay::text || tier1::text || win_cap::text from d20));
create temp table d21 as select 1 as d, app_private.bakery_trade_at(pg_temp.u(342), 'lucky', (select n from t)) as r;
insert into d21 select 2, app_private.bakery_trade_at(pg_temp.u(342), 'lucky', (select n from t) + interval '1 day');
insert into d21 select 3, app_private.bakery_trade_at(pg_temp.u(342), 'lucky', (select n from t) + interval '2 days');
select pg_temp.check('D2 M5 lucky: tier 2 with a counted repayment (month 1 of 3): two winning tries land ($16 -> $18, 3 of 3), the third day the month is full: month_full, not charged; the month never passes $3 (no overshoot)',
  (select r->>'ok' = 'true' and r->'result'->>'won' = 'true' and r->'result'->>'limit' = '17' from d21 where d = 1)
  and (select r->>'ok' = 'true' and r->'result'->>'limit' = '18' from d21 where d = 2)
  and (select r = '{"ok": false, "reason": "month_full"}'::jsonb from d21 where d = 3)
  and pg_temp.cs(342) = 18 and pg_temp.bal(342) = 190
  and app_private.spin_budget_used(pg_temp.u(342), (select n from t) + interval '2 days 1 hour', null, true) = 3,
  (select string_agg(d || ':' || r::text, ' ' order by d) from d21));
do $$ begin execute (select def from ru); end $$;
select pg_temp.check('D2: the real random_unit is back', (select pg_get_functiondef('app_private.random_unit()'::regprocedure) = def from ru));
-- review SHOULD 2: refusals are rate limited and bounded (the reviewer's 300 refused trades in one instant)
select pg_temp.mk(344); select pg_temp.prove(344, 2); select pg_temp.points(344, 100);
create temp table d22 as select i, app_private.bakery_trade_at(pg_temp.u(344), 'limit', (select n from t)) as r from generate_series(1, 300) i;
select pg_temp.check('D2 SHOULD 2: 300 refused trades in the same instant: the first is needs_repay, every other one too_fast; ONE row written',
  (select count(*) filter (where r = '{"ok": false, "reason": "needs_repay"}'::jsonb) = 1 and count(*) filter (where r = '{"ok": false, "reason": "too_fast"}'::jsonb) = 299 from d22)
  and (select count(*) = 1 from public.bakery_trades where user_id = pg_temp.u(344)));
create temp table d23 as select i, app_private.bakery_trade_at(pg_temp.u(344), 'limit', (select n from t) + i * interval '3 seconds') as r from generate_series(1, 80) i;
select pg_temp.check('D2 SHOULD 2: 80 more refusals 3 seconds apart: each still answers needs_repay, but at most 50 refusal rows are written a Manila day',
  (select bool_and(r = '{"ok": false, "reason": "needs_repay"}'::jsonb) from d23)
  and (select count(*) = 50 from public.bakery_trades where user_id = pg_temp.u(344)) and pg_temp.bal(344) = 100);
-- review SHOULD 7: claiming and the fee coupon need an approved account that is not ghosted / blocked
update public.users set ghosted_at = now() where id = pg_temp.u(202);
select pg_temp.check('D2 SHOULD 7: claim_pandesal for a ghosted account: not_now, nothing claimed',
  app_private.claim_pandesal_at(pg_temp.u(202), (select id from public.pandesal_rewards where user_id = pg_temp.u(202) and kind = 'first_on_time'), (select n from t)) = '{"ok": false, "reason": "not_now"}'::jsonb
  and (select claimed_at is null from public.pandesal_rewards where user_id = pg_temp.u(202) and kind = 'first_on_time'));
update public.users set ghosted_at = null where id = pg_temp.u(202);

-- ════ E. bottle caps ═══════════════════════════════════════════════════════════════════════════════════
select pg_temp.sw('caps', 'on');
select pg_temp.mk(401); select pg_temp.prove(401, 2); select pg_temp.points(401, 20);
-- a loan repaid BEFORE caps started gives no cap
select pg_temp.repay(4000, 401, '2026-12-08 12:00+08', '2026-12-17 12:00+08', 'early');
create temp table e0 as select app_private.my_caps_at(pg_temp.u(401), timestamptz '2026-12-18 12:00+08') as c;
select pg_temp.check('E: caps start is stamped the first time anyone is seen with the switch on; repayments before it give no cap',
  (select c->>'ok' = 'true' and c->'unpeeled' = '[]'::jsonb and c->>'album_size' = '20' from e0)
  and (select value::timestamptz = timestamptz '2026-12-18 12:00+08' from public.telegram_bot_settings where key = 'caps_since'), (select c::text from e0));
-- an early repayment (one spin, lost) and a counted repayment
select pg_temp.repay(4001, 401, '2026-12-10 12:00+08', '2026-12-19 12:00+08', 'early');
select pg_temp.repay(4002, 401, '2026-12-09 12:00+08', '2026-12-27 12:00+08', 'full');
select pg_temp.check('E setup: loan 4001 got an early-repayment spin, loan 4002 was a counted repayment',
  (select count(*) = 1 from public.limit_boost_spins where loan_id = pg_temp.l(4001) and kind = 'early')
  and (select count(*) = 1 from public.limit_sure_events where ref = pg_temp.l(4002) and kind = 'repaid'));
create temp table e1 as select app_private.my_caps_at(pg_temp.u(401), (select n from t)) as c;
select app_private.my_caps_at(pg_temp.u(401), (select n from t) + interval '1 minute');
select pg_temp.check('E: one cap per repaid loan (spin or counted), written once; the list shows id, design and date only: never what is under it',
  (select jsonb_array_length(c->'unpeeled') = 2 from e1)
  and (select count(*) = 2 and count(distinct loan_id) = 2 from public.bottle_caps where user_id = pg_temp.u(401))
  and (select bool_and((select array_agg(k order by k) from jsonb_object_keys(x) k) = array['created_at', 'design', 'id']) from e1, jsonb_array_elements(c->'unpeeled') x),
  (select c::text from e1));
select pg_temp.check('E: a loan that is both an early spin and a counted repayment still gives ONE cap (unique per loan)',
  (select count(*) = 1 from pg_constraint where conrelid = 'public.bottle_caps'::regclass and contype = 'u'));
create temp table e2 as select id, kind, points, design from public.bottle_caps where user_id = pg_temp.u(401) and kind <> 'gold' order by created_at, id limit 1;
create temp table e3 as select pg_temp.bal(401) as bal, pg_temp.earned(401) as earned;
create temp table e4 as select app_private.peel_cap_at(pg_temp.u(401), (select id from e2), (select n from t) + interval '2 minutes') as r;
create temp table e5 as select app_private.peel_cap_at(pg_temp.u(401), (select id from e2), (select n from t) + interval '3 minutes') as r;
select pg_temp.check('E peel: pays exactly the value the server stored when the cap was written, to spend only; a second peel answers already with the same numbers and adds nothing',
  (select r->>'ok' = 'true' and r->>'already' = 'false' and r->>'kind' = (select kind from e2) and (r->>'points')::int = (select points from e2)
          and (r->>'to_spend')::numeric = (select bal + (select points from e2) from e3) from e4)
  and (select r->>'already' = 'true' and (r->>'points')::int = (select points from e2) and (r->>'to_spend')::numeric = (select bal + (select points from e2) from e3) from e5)
  and (select count(*) = 1 from public.pandesal_ledger where user_id = pg_temp.u(401) and kind = 'cap')
  and pg_temp.earned(401) = (select earned from e3), (select r::text from e4));
select pg_temp.check('E peel: not theirs -> not_found; peel_cap takes only an id (the client cannot send a value)',
  app_private.peel_cap_at(pg_temp.u(301), (select id from e2), (select n from t)) = '{"ok": false, "reason": "not_found"}'::jsonb
  and (select pg_get_function_identity_arguments(p.oid) = 'p_id uuid' from pg_proc p where p.proname = 'peel_cap' and p.pronamespace = 'public'::regnamespace));
-- too fast: two different caps within a second
create temp table e6 as select id from public.bottle_caps where user_id = pg_temp.u(401) and peeled_at is null limit 1;
update public.bottle_caps set kind = 'small', points = 5 where id = (select id from e6);
select pg_temp.check('E peel: a second cap inside one second is too_fast (it stays unpeeled), then peels fine',
  app_private.peel_cap_at(pg_temp.u(401), (select id from e6), (select n from t) + interval '2 minutes 0.5 seconds') = '{"ok": false, "reason": "too_fast"}'::jsonb
  and (select peeled_at is null from public.bottle_caps where id = (select id from e6)));
select app_private.peel_cap_at(pg_temp.u(401), (select id from e6), (select n from t) + interval '4 minutes');
select pg_temp.check('E peel: ... then peels fine (+5)', (select paid_points = 5 and paid_kind = 'small' from public.bottle_caps where id = (select id from e6)));
-- the draw: 300 caps for a borrower whose month is full (301: 3 of 3 used) and 300 for one with room, gold chance at its maximum (20%)
select pg_temp.sw('pandesal_economy', '{"caps": {"gold_pct": 20}}');
insert into public.limit_sure_events (user_id, kind, ref, amount, created_at)
select pg_temp.u(301), 'repaid', pg_temp.l(410000 + i), 1, (select n from t) from generate_series(1, 300) i;
select app_private.caps_sync(pg_temp.u(301), (select n from t) + interval '5 minutes');
select pg_temp.check('E draw: with the month full NO golden cap is ever written (300 caps at a 20% golden chance), and every cap has points in its range',
  (select count(*) = 301 and count(*) filter (where kind = 'gold') = 0 and count(*) filter (where kind = 'big') between 25 and 95
          and bool_and(case kind when 'small' then points between 3 and 8 else points between 15 and 25 end)
          and bool_and(design between 1 and 20) from public.bottle_caps where user_id = pg_temp.u(301)),
  (select string_agg(kind || ':' || n, ' ') from (select kind, count(*) n from public.bottle_caps where user_id = pg_temp.u(301) group by kind) x));
select pg_temp.sw('pandesal_economy', '{}');
select pg_temp.mk(402); select pg_temp.prove(402, 2); select pg_temp.points(402, 20);
select pg_temp.repay(4020, 402, '2026-12-09 12:00+08', '2026-12-27 12:00+08', 'full');
do $$
begin
  for i in 1..400 loop
    insert into public.limit_sure_events (user_id, kind, ref, amount, created_at) values (pg_temp.u(402), 'repaid', pg_temp.l(420000 + i), 1, timestamptz '2026-12-28 12:00+08');
    perform app_private.caps_sync(pg_temp.u(402), timestamptz '2026-12-28 12:00+08');
  end loop;
end $$;
select pg_temp.check('E draw (defaults, a borrower with room): mostly small, sometimes big, rarely golden',
  (select count(*) = 401 and count(*) filter (where kind = 'small') between 270 and 345 and count(*) filter (where kind = 'big') between 40 and 110
          and count(*) filter (where kind = 'gold') between 3 and 40 from public.bottle_caps where user_id = pg_temp.u(402)),
  (select string_agg(kind || ':' || n, ' ') from (select kind, count(*) n from public.bottle_caps where user_id = pg_temp.u(402) group by kind) x));
-- golden caps: each peel EARNS a +$1 through the ladder; the month's cap holds (402: 1 of 3 used by its step)
select pg_temp.sw('limit_claims', 'on');
create temp table e7 (i int, r jsonb);
do $$
declare c record; i int := 0;
begin
  for c in select id from public.bottle_caps where user_id = pg_temp.u(402) and kind = 'gold' order by created_at, id limit 4 loop
    i := i + 1;
    insert into e7 values (i, app_private.peel_cap_at(pg_temp.u(402), c.id, timestamptz '2026-12-28 13:00+08' + i * interval '1 minute'));
  end loop;
end $$;
select pg_temp.check('E golden: the first two golden caps each give a +$1 TO CLAIM (0 points); once the month is full (3 of 3) the next golden cap pays its stored big-cap points instead: never empty, never past the month',
  (select r->>'kind' = 'gold' and r->>'points' = '0' and r->'golden'->>'amount' = '1' and r->'golden' ? 'claim_id' from e7 where i = 1)
  and (select r->>'kind' = 'gold' and r->'golden' ? 'claim_id' from e7 where i = 2)
  and (select r->>'kind' = 'big' and (r->>'points')::int between 15 and 25 and r->'golden' = 'null'::jsonb from e7 where i = 3)
  and app_private.spin_budget_used(pg_temp.u(402), timestamptz '2026-12-28 14:00+08', null, true) = 3
  and app_private.pending_claims(pg_temp.u(402)) = 2 and pg_temp.cs(402) = 16
  and not exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(402)),
  (select string_agg(r::text, ' | ' order by i) from e7));
create temp table e8 as select app_private.claim_limit_increase_at(pg_temp.u(402), ((select r from e7 where i = 1)->'golden'->>'claim_id')::uuid, timestamptz '2026-12-28 14:00+08') as r;
select pg_temp.check('E golden: the borrower claims it with the existing claim function', (select r->>'claimed' = '1' and r->>'new_limit' = '17' from e8), (select r::text from e8));
-- review SHOULD 7: a golden cap only gives its +$1 to an approved account that is not ghosted (the ladder's
-- own checks through pandesal_dollar_block_at); a ghosted borrower's golden cap pays its big-cap points.
select pg_temp.mk(403); select pg_temp.prove(403, 2); select pg_temp.points(403, 20);
select pg_temp.repay(4030, 403, '2026-12-09 12:00+08', '2026-12-27 12:00+08', 'full');
insert into public.bottle_caps (id, user_id, loan_id, source, kind, points, design, created_at) values
  (pg_temp.l(4031), pg_temp.u(403), pg_temp.l(4031), 'repaid', 'gold', 20, 1, timestamptz '2026-12-28 12:00+08'),
  (pg_temp.l(4032), pg_temp.u(403), pg_temp.l(4032), 'repaid', 'gold', 20, 2, timestamptz '2026-12-28 12:00+08');
create temp table e9p as select app_private.pending_claims(pg_temp.u(403)) as p0;
update public.users set ghosted_at = now() where id = pg_temp.u(403);
create temp table e9 as select app_private.peel_cap_at(pg_temp.u(403), pg_temp.l(4031), timestamptz '2026-12-28 13:00+08') as r;
update public.users set ghosted_at = null where id = pg_temp.u(403);
create temp table e10 as select app_private.peel_cap_at(pg_temp.u(403), pg_temp.l(4032), timestamptz '2026-12-28 13:01+08') as r;
select pg_temp.check('E golden (review SHOULD 7): ghosted -> the golden cap pays its 20 points, no +$1; the same cap for the same borrower not ghosted -> the +$1 to claim',
  (select r->>'kind' = 'big' and r->>'points' = '20' and r->'golden' = 'null'::jsonb from e9)
  and (select r->>'kind' = 'gold' and r->'golden' ? 'claim_id' from e10) and app_private.pending_claims(pg_temp.u(403)) = (select p0 + 1 from e9p),
  (select r::text from e9) || (select r::text from e10));
select pg_temp.sw('limit_claims', 'off');
select pg_temp.check('E: ledgers add up after caps', pg_temp.ledgers_ok());

-- ════ E2. the release's rules as they are NOW (integration 2026-11-30) ══════════════════════════════════
-- The bakery +$1, golden caps and the lucky try go through the release's own earn / claim functions, so its
-- current rules hold here too: a counted repayment in the last 30 days for any +$1, claims that wait while the
-- borrower is overdue, tier 1 never grows, and a missing limit_claims row reads OFF.
select pg_temp.mk(701); select pg_temp.prove(701, 2); select pg_temp.points(701, 40);
insert into public.bottle_caps (user_id, loan_id, source, kind, points, design, created_at)
values (pg_temp.u(701), pg_temp.l(7010), 'repaid', 'gold', 20, 1, timestamptz '2026-12-28 12:00+08');
create temp table k1 as select app_private.peel_cap_at(pg_temp.u(701), (select id from public.bottle_caps where user_id = pg_temp.u(701)), timestamptz '2026-12-28 13:00+08') as r;
select pg_temp.check('E2 golden cap with NO counted repayment in 30 days: no +$1 (earned or waiting), it pays its stored points',
  (select r->>'kind' = 'big' and r->>'points' = '20' and r->'golden' = 'null'::jsonb from k1)
  and pg_temp.cs(701) = 15 and not exists (select 1 from public.limit_claims where user_id = pg_temp.u(701))
  and not exists (select 1 from public.limit_budget_extras where user_id = pg_temp.u(701))
  and not exists (select 1 from public.limit_spin_bonus_bank where user_id = pg_temp.u(701)),
  (select r::text from k1));
select pg_temp.check('E2 +$1 at the bakery with no counted repayment: refused needs_repay (no points taken)',
  app_private.bakery_trade_at(pg_temp.u(701), 'limit', timestamptz '2026-12-28 13:05+08') = '{"ok": false, "reason": "needs_repay"}'::jsonb
  and pg_temp.bal(701) = 60);
-- a golden +$1 waiting to be claimed, then the borrower goes overdue: the claim waits (the release's claim rules)
select pg_temp.sw('limit_claims', 'on');
select pg_temp.mk(702); select pg_temp.prove(702, 2); select pg_temp.points(702, 20);
select pg_temp.repay(7020, 702, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
insert into public.bottle_caps (user_id, loan_id, source, kind, points, design, created_at)
values (pg_temp.u(702), pg_temp.l(7021), 'repaid', 'gold', 20, 1, timestamptz '2026-12-28 12:00+08');
create temp table k2 as select app_private.peel_cap_at(pg_temp.u(702), (select id from public.bottle_caps where user_id = pg_temp.u(702)), timestamptz '2026-12-28 13:00+08') as r;
insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, loan_status, funded_at, created_at, due_date)
values (pg_temp.l(7022), pg_temp.u(702), 15, 16.5, 'Lent', '2026-11-20 12:00+08', '2026-11-20 12:00+08', '2026-12-20 12:00+08');
create temp table k3 as select app_private.claim_limit_increase_at(pg_temp.u(702), ((select r from k2)->'golden'->>'claim_id')::uuid, timestamptz '2026-12-28 14:00+08') as r;
select pg_temp.check('E2 golden +$1 waits to be claimed; while the borrower is overdue the claim does not land (limit unchanged, still waiting)',
  (select r->>'kind' = 'gold' and r->'golden' ? 'claim_id' from k2)
  and (select coalesce((r->>'claimed')::numeric, 0) = 0 from k3) and pg_temp.cs(702) = 15
  and (select count(*) = 1 from public.limit_claims where user_id = pg_temp.u(702) and claimed_at is null),
  (select r::text from k2) || ' / ' || (select r::text from k3));
delete from public.loans where id = pg_temp.l(7022);
create temp table k4 as select app_private.claim_limit_increase_at(pg_temp.u(702), ((select r from k2)->'golden'->>'claim_id')::uuid, timestamptz '2026-12-28 15:00+08') as r;
select pg_temp.check('E2 ... and lands once nothing is overdue ($16)',
  (select r->>'claimed' = '1' from k4) and pg_temp.cs(702) = 16, (select r::text from k4));
select pg_temp.sw('limit_claims', 'off');
-- tier 1: a lucky try bought at the bakery plays with no chance; a +$1 is refused; a golden cap pays points
select pg_temp.mk(703, 'under_10k'); select pg_temp.prove(703, 1); select pg_temp.points(703, 60);
select pg_temp.repay(7030, 703, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
create temp table k5 as select app_private.bakery_trade_at(pg_temp.u(703), 'lucky', timestamptz '2026-12-28 16:00+08') as r;
select pg_temp.check('E2 tier 1: the bakery sells no lucky try (not_now, no try played, no points taken; a win could never land)',
  (select r = '{"ok": false, "reason": "not_now"}'::jsonb from k5)
  and not exists (select 1 from public.game_lucky_tries where user_id = pg_temp.u(703))
  and pg_temp.bal(703) = pg_temp.earned(703) and pg_temp.cs(703) = 15,
  (select r::text from k5));
select pg_temp.check('E2 tier 1: the bakery +$1 is refused not_now (never told why)',
  app_private.bakery_trade_at(pg_temp.u(703), 'limit', timestamptz '2026-12-28 16:05+08') = '{"ok": false, "reason": "not_now"}'::jsonb and pg_temp.cs(703) = 15);
-- no limit_claims row at all: reads OFF (the ladder file's rule): the bakery +$1 lands at once, no claim row
delete from public.telegram_bot_settings where key = 'limit_claims';
select pg_temp.mk(704); select pg_temp.prove(704, 2); select pg_temp.points(704, 40);
select pg_temp.repay(7040, 704, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
create temp table k6 as select app_private.bakery_trade_at(pg_temp.u(704), 'limit', timestamptz '2026-12-28 17:00+08') as r;
select pg_temp.check('E2 limit_claims missing = off: the +$1 is applied directly ($16), no claim row',
  not app_private.limit_claims_on() and (select r->>'ok' = 'true' from k6) and pg_temp.cs(704) = 16
  and not exists (select 1 from public.limit_claims where user_id = pg_temp.u(704)), (select r::text from k6));
select pg_temp.sw('limit_claims', 'off');
insert into public.pandesal_rewards (user_id, kind, ref, amount, created_at)
values (pg_temp.u(704), 'spin_prize', '22222222-0000-0000-0000-000000000001', 25000000, timestamptz '2026-12-28 17:30+08'),
       (pg_temp.u(704), 'streak_3', 'x-704', 15000000, timestamptz '2026-12-28 17:31+08');
create temp table k7 as select app_private.my_pandesal_at(pg_temp.u(704), timestamptz '2026-12-28 18:00+08') as r;
select pg_temp.check('E2 my_pandesal: a waiting Moo-Spin prize says which spin it is (spin_id), other claims do not (the Moo-Spin page claims the right row in either mode)',
  (select bool_or(c->>'kind' = 'spin_prize' and c->>'spin_id' = '22222222-0000-0000-0000-000000000001')
          and bool_and(c->>'kind' = 'spin_prize' or not c ? 'spin_id') from k7, jsonb_array_elements(r->'claims') c),
  (select r->'claims' from k7)::text);
delete from public.pandesal_rewards where user_id = pg_temp.u(704) and claimed_at is null;
-- the server texts' switch (voucher_rewards_view): the same rule as my_pandesal().rewards_mode, service role only
create temp table k8 as select (select value from public.telegram_bot_settings where key = 'voucher_rewards') as was;
select pg_temp.sw('voucher_rewards', 'vouchers');
create temp table k9 as select public.voucher_rewards_view(array[pg_temp.u(701), pg_temp.u(702)]) as v;
select pg_temp.sw('voucher_rewards', 'pandesal');
create temp table k10 as select public.voucher_rewards_view(array[pg_temp.u(701), pg_temp.u(702)]) as v;
select pg_temp.check('E2 voucher_rewards_view: vouchers = nobody listed; pandesal = exactly the people whose rewards_mode is pandesal; the awards the shelf shows; not for borrowers',
  (select v->'pandesal' = '[]'::jsonb from k9)
  and (select jsonb_array_length(v->'pandesal') = (select count(*) from unnest(array[pg_temp.u(701), pg_temp.u(702)]) u where app_private.voucher_mode_for(u) = 'pandesal') from k10)
  and (select jsonb_array_length(v->'pandesal') = 2 from k10)
  and (select v->'awards' = app_private.pe_cfg()->'awards' from k10)
  and not has_function_privilege('authenticated', 'public.voucher_rewards_view(uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.voucher_rewards_view(uuid[])', 'execute'),
  (select v::text from k9) || ' / ' || (select v::text from k10));
select pg_temp.sw('voucher_rewards', coalesce((select was from k8), 'vouchers'));
select pg_temp.check('E2: ledgers add up', pg_temp.ledgers_ok());

-- ════ F. the games ═════════════════════════════════════════════════════════════════════════════════════
select pg_temp.sw('games', 'on');
-- Sections F and F2 check the mechanics with the first build's payouts (8 / 5 / 3 / 1, premium 2) and the day's cap out
-- of the way; F3 checks the defaults (5 / 4 / 3 / 3, last place gets the entry back) and the cap.
select pg_temp.sw('pandesal_economy', '{"games": {"pay": [8, 5, 3, 1], "first_premium": 2, "daily_net_cap": 1000, "bamboo": {"kiko": {"ahead": 3}}}}');
select pg_temp.mk(501); select pg_temp.points(501, 100);
create temp table g (k text primary key, r jsonb);
create temp table gt as select timestamptz '2026-12-21 10:00:00+08' as n;      -- a Monday
insert into g select 's1', app_private.game_start_at(pg_temp.u(501), 'bamboo', 'ios-messenger', (select n from gt), 4242);
select pg_temp.check('F start: takes the entry (3), fixes three rivals (slow < middle < quick, inside the settings ranges), gives a seed, a window and the payouts; never a percentage',
  (select r->>'ok' = 'true' and r->>'to_spend' = '97' and r->>'entry' = '3' and r->>'duration_s' = '10' and r->>'window_s' = '100' and r->>'plays_left' = '2'
     and r ? 'seed' and r->>'seed' <> '4242' and r->'pay' = '[8, 5, 3, 1]'::jsonb and r->>'daily_full' = 'false'
     and (select array_agg(x->>'id' order by ord) from jsonb_array_elements(r->'rivals') with ordinality y(x, ord)) = array['pio', 'kiko', 'tala']
     and r::text !~* 'pct|percent|chance|odds' from g where k = 's1')
  and (select seed = 4242 and (rivals->0->>'score')::int between 50 and 58 and (rivals->1->>'score')::int between 59 and 91 and (rivals->2->>'score')::int between 92 and 104
       from public.game_plays where id = ((select r from g where k = 's1')->>'session')::uuid), (select r::text from g where k = 's1'));
select pg_temp.check('F start: the answer carries NO rival total: only a pace (actions a second) per rival, within 8% of her stored total / seconds; the seed sent is not the one the totals come from',
  (select not exists (select 1 from jsonb_array_elements(r->'rivals') x where x ? 'score')
     and (select bool_and((select array_agg(k order by k) from jsonb_object_keys(x) k) = array['id', 'pace']) from jsonb_array_elements(r->'rivals') x)
     and (select bool_and(abs((a.x->>'pace')::numeric * 10 - (b.y->>'score')::numeric) <= (b.y->>'score')::numeric * 0.08 + 0.1)
          from jsonb_array_elements(r->'rivals') with ordinality a(x, i)
          join jsonb_array_elements((select rivals from public.game_plays where id = (r->>'session')::uuid)) with ordinality b(y, i) using (i))
   from g where k = 's1'), (select (r->'rivals')::text from g where k = 's1'));
insert into g select 's1b', app_private.game_start_at(pg_temp.u(501), 'bamboo', null, (select n from gt) + interval '1 second', 4242);
select pg_temp.check('F start: the same seed gives the same rivals (the server fixes them, the client only animates)',
  (select (select r->'rivals' from g where k = 's1') = (select r->'rivals' from g where k = 's1b')
     and (select count(distinct rivals::text) = 1 from public.game_plays where user_id = pg_temp.u(501))));
-- finish s1: 80 beats the slow and the middle rival (kiko is at most 76 for a first-timer) -> 2nd
insert into g select 'f1', app_private.game_finish_at(pg_temp.u(501), ((select r from g where k = 's1')->>'session')::uuid, 80, '[8,8,8,8,8,8,8,8,8,8]'::jsonb, (select n from gt) + interval '14 seconds');
select pg_temp.check('F finish: 2nd of four pays 5; rivals'' scores are the ones fixed at the start; no "faster than" line without real data',
  (select r->>'ok' = 'true' and r->>'place' = '2' and r->>'payout' = '5' and r->>'premium' = '0' and r->>'to_spend' = '99' and r->>'best' = '80' and r->>'new_best' = 'true'
     and r->'faster_than' = 'null'::jsonb and r->'rivals' = (select rivals from public.game_plays where id = ((select r from g where k = 's1')->>'session')::uuid)
     and r->'rivals'->0 ? 'score' from g where k = 'f1'), (select r::text from g where k = 'f1'));
insert into g select 'f1r', app_private.game_finish_at(pg_temp.u(501), ((select r from g where k = 's1')->>'session')::uuid, 150, null, (select n from gt) + interval '15 seconds');
select pg_temp.check('F finish: one finish per play: a second one is replayed and pays nothing',
  (select r = '{"ok": false, "reason": "replayed", "entry_refunded": false}'::jsonb from g where k = 'f1r') and pg_temp.bal(501) = 99);
-- finish s1b: 120 beats everyone -> 1st, + the first-place premium of the day
insert into g select 'f1b', app_private.game_finish_at(pg_temp.u(501), ((select r from g where k = 's1b')->>'session')::uuid, 120, null, (select n from gt) + interval '16 seconds');
select pg_temp.check('F finish: 1st pays 8, plus the first-place premium (2) once a day',
  (select r->>'place' = '1' and r->>'payout' = '8' and r->>'premium' = '2' and r->>'to_spend' = '109' and r->>'plays_left' = '1' from g where k = 'f1b'), (select r::text from g where k = 'f1b'));
insert into g select 's3', app_private.game_start_at(pg_temp.u(501), 'tug', null, (select n from gt) + interval '5 minutes', 7);
insert into g select 'f3', app_private.game_finish_at(pg_temp.u(501), ((select r from g where k = 's3')->>'session')::uuid, 60, null, (select n from gt) + interval '5 minutes 12 seconds');
select pg_temp.check('F finish: a second 1st place the same day pays 8 with NO premium',
  (select r->>'place' = '1' and r->>'payout' = '8' and r->>'premium' = '0' from g where k = 'f3'), (select r::text from g where k = 'f3'));
insert into g select 's4', app_private.game_start_at(pg_temp.u(501), 'bangka', null, (select n from gt) + interval '10 minutes', 7);
select pg_temp.check('F daily cap: the 4th start of a Manila day is refused (daily_cap), no entry taken',
  (select r = '{"ok": false, "reason": "daily_cap"}'::jsonb from g where k = 's4') and pg_temp.bal(501) = 114 and (select count(*) = 3 from public.game_plays where user_id = pg_temp.u(501)));
-- next day: the checks that refuse a finish
insert into g select 'd2a', app_private.game_start_at(pg_temp.u(501), 'bamboo', null, (select n from gt) + interval '1 day', 1);
insert into g select 'd2a_f', app_private.game_finish_at(pg_temp.u(501), ((select r from g where k = 'd2a')->>'session')::uuid, 154, null, (select n from gt) + interval '1 day 12 seconds');
insert into g select 'd2b', app_private.game_start_at(pg_temp.u(501), 'bamboo', null, (select n from gt) + interval '1 day 1 minute', 1);
insert into g select 'd2b_f', app_private.game_finish_at(pg_temp.u(501), ((select r from g where k = 'd2b')->>'session')::uuid, 20, null, (select n from gt) + interval '1 day 1 minute 3 seconds');
insert into g select 'd2c', app_private.game_start_at(pg_temp.u(501), 'bamboo', null, (select n from gt) + interval '1 day 2 minutes', 1);
insert into g select 'd2c_f', app_private.game_finish_at(pg_temp.u(501), ((select r from g where k = 'd2c')->>'session')::uuid, 70, null, (select n from gt) + interval '1 day 2 minutes 101 seconds');
select pg_temp.check('F plausibility: more than cap rate x seconds + burst (15 x 10 + 3 = 153) is impossible; finishing a 10-second race after 3 seconds is early; after its window (10 + 90 s) is late',
  (select r = '{"ok": false, "reason": "impossible", "entry_refunded": false}'::jsonb from g where k = 'd2a_f')
  and (select r = '{"ok": false, "reason": "early", "entry_refunded": true}'::jsonb from g where k = 'd2b_f')
  and (select r = '{"ok": false, "reason": "late", "entry_refunded": true}'::jsonb from g where k = 'd2c_f'),
  (select string_agg(k || ':' || r::text, ' ') from g where k like 'd2%_f'));
select pg_temp.check('F plausibility: a refused finish closes the play: nothing is paid; the entry of the impossible one stays spent, early and late get theirs back; it cannot be finished again',
  pg_temp.bal(501) = 111
  and (select count(*) = 3 and bool_and(payout = 0 and place is null) from public.game_plays where user_id = pg_temp.u(501) and status = 'rejected')
  and app_private.game_finish_at(pg_temp.u(501), ((select r from g where k = 'd2a')->>'session')::uuid, 60, null, (select n from gt) + interval '1 day 13 seconds')->>'reason' = 'replayed');
-- day 3: traces, a zero, bite ending early
insert into g select 'd3a', app_private.game_start_at(pg_temp.u(501), 'bamboo', null, (select n from gt) + interval '2 days', 1);
insert into g select 'd3a_f', app_private.game_finish_at(pg_temp.u(501), ((select r from g where k = 'd3a')->>'session')::uuid, 60, '[6,6,6,6,6,6,6,6,6,5]'::jsonb, (select n from gt) + interval '2 days 13 seconds');
insert into g select 'd3b', app_private.game_start_at(pg_temp.u(501), 'bamboo', null, (select n from gt) + interval '2 days 1 minute', 1);
insert into g select 'd3b_f', app_private.game_finish_at(pg_temp.u(501), ((select r from g where k = 'd3b')->>'session')::uuid, 0, null, (select n from gt) + interval '2 days 1 minute 13 seconds');
insert into g select 'd3c', app_private.game_start_at(pg_temp.u(501), 'bite', null, (select n from gt) + interval '2 days 2 minutes', 1);
insert into g select 'd3c_f', app_private.game_finish_at(pg_temp.u(501), ((select r from g where k = 'd3c')->>'session')::uuid, 12, '{"swallowed": [3,3,3,3], "landed": [0,1,1,1]}'::jsonb, (select n from gt) + interval '2 days 2 minutes 6 seconds');
select pg_temp.check('F trace: a trace that does not add up to the score is bad_trace; a score of 0 is last and pays 0; Big Bite may end early (three landed) with a score its seconds allow',
  (select r->>'reason' = 'bad_trace' from g where k = 'd3a_f')
  and (select r->>'ok' = 'true' and r->>'place' = '4' and r->>'payout' = '0' from g where k = 'd3b_f')
  and (select r->>'ok' = 'true' and (r->>'payout')::int >= 1 from g where k = 'd3c_f'),
  (select string_agg(k || ':' || r::text, ' ') from g where k like 'd3%_f'));
-- day 4: more trace shapes, Big Bite too many for its seconds
insert into g select 'd4a', app_private.game_start_at(pg_temp.u(501), 'bamboo', null, (select n from gt) + interval '3 days', 1);
insert into g select 'd4a_f', app_private.game_finish_at(pg_temp.u(501), ((select r from g where k = 'd4a')->>'session')::uuid, 60, '[30,30]'::jsonb, (select n from gt) + interval '3 days 13 seconds');
insert into g select 'd4b', app_private.game_start_at(pg_temp.u(501), 'bamboo', null, (select n from gt) + interval '3 days 1 minute', 1);
insert into g select 'd4b_f', app_private.game_finish_at(pg_temp.u(501), ((select r from g where k = 'd4b')->>'session')::uuid, 13, '[1,1,1,1,1,1,1,1,1,1,1,1,1]'::jsonb, (select n from gt) + interval '3 days 1 minute 13 seconds');
insert into g select 'd4c', app_private.game_start_at(pg_temp.u(501), 'bite', null, (select n from gt) + interval '3 days 2 minutes', 1);
insert into g select 'd4c_f', app_private.game_finish_at(pg_temp.u(501), ((select r from g where k = 'd4c')->>'session')::uuid, 29, null, (select n from gt) + interval '3 days 2 minutes 6 seconds');
select pg_temp.check('F trace: more in one second than the cap allows, or a trace longer than the race, is bad_trace; Big Bite 29 in 6 seconds (4 a second + 4) is impossible',
  (select r->>'reason' = 'bad_trace' from g where k = 'd4a_f')
  and (select r->>'reason' = 'bad_trace' from g where k = 'd4b_f')
  and (select r->>'reason' = 'impossible' from g where k = 'd4c_f'),
  (select string_agg(k || ':' || r::text, ' ') from g where k like 'd4%_f'));
-- who cannot start
select pg_temp.mk(502); select pg_temp.points(502, 2);
select pg_temp.mk(503, '10_14k', 15, 'pending'); select pg_temp.points(503, 50);
select pg_temp.check('F start refusals: fewer points than the entry -> short (+need), nothing written; not approved -> not_now; unknown game; someone else''s session -> not_found',
  app_private.game_start_at(pg_temp.u(502), 'bamboo', null, (select n from gt), 1) = '{"ok": false, "reason": "short", "need": 1}'::jsonb
  and app_private.game_start_at(pg_temp.u(503), 'bamboo', null, (select n from gt), 1) = '{"ok": false, "reason": "not_now"}'::jsonb
  and app_private.game_start_at(pg_temp.u(501), 'poker', null, (select n from gt), 1) = '{"ok": false, "reason": "unknown_game"}'::jsonb
  and app_private.game_finish_at(pg_temp.u(502), ((select r from g where k = 'd4a')->>'session')::uuid, 10, null, (select n from gt))->>'reason' = 'not_found'
  and not exists (select 1 from public.game_plays where user_id in (pg_temp.u(502), pg_temp.u(503))) and pg_temp.bal(502) = 2);
-- rate limit (the daily cap raised so it is not what stops them)
select pg_temp.sw('pandesal_economy', '{"games": {"plays_per_day": 20, "pay": [8, 5, 3, 1], "first_premium": 2, "daily_net_cap": 1000, "bamboo": {"kiko": {"ahead": 3}}}}');
select pg_temp.mk(504); select pg_temp.points(504, 100);
create temp table g5 as select i, app_private.game_start_at(pg_temp.u(504), 'tug', null, (select n from gt) + i * interval '5 seconds', i) as r from generate_series(1, 6) i;
select pg_temp.check('F rate limit: at most 4 starts in a minute; the 5th is too_fast and takes no entry',
  (select count(*) filter (where r->>'ok' = 'true') = 4 and count(*) filter (where r = '{"ok": false, "reason": "too_fast"}'::jsonb) = 2 from g5) and pg_temp.bal(504) = 88);
select pg_temp.sw('pandesal_economy', '{"games": {"pay": [8, 5, 3, 1], "first_premium": 2, "daily_net_cap": 1000, "bamboo": {"kiko": {"ahead": 3}}}}');
-- the middle rival follows the caller: someone whose own median is 88
select pg_temp.mk(505); select pg_temp.points(505, 100);
insert into public.game_plays (user_id, game, play_day, started_at, seed, duration_s, rivals, status, finished_at, score, place)
select pg_temp.u(505), 'bamboo', date '2026-12-15' + i, timestamptz '2026-12-15 10:00+08' + i * interval '1 day', 1, 10, '[]'::jsonb, 'done',
       timestamptz '2026-12-15 10:00:12+08' + i * interval '1 day', 86 + i, 2 from generate_series(0, 4) i;
create temp table g6 as select s, app_private.game_rivals_at(pg_temp.u(505), 'bamboo', (select n from gt), s) as r from generate_series(1, 40) s;
select pg_temp.check('F rivals: the middle rival is centred just above the caller''s own median (88 + 3 +/- 6, inside the settings'' 59..91) and always strictly between the other two',
  (select bool_and((r->'rivals'->1->>'score')::int between 85 and 91 and (r->'rivals'->0->>'score')::int < (r->'rivals'->1->>'score')::int
                   and (r->'rivals'->1->>'score')::int < (r->'rivals'->2->>'score')::int and r->>'source' = 'settings') from g6),
  (select string_agg(r->'rivals'->1->>'score', ',') from g6));
-- real scores: 60 checked plays by other people in the last 7 days -> the rivals come from them
select pg_temp.mk(n) from generate_series(520, 579) n;
insert into public.game_plays (user_id, game, play_day, started_at, seed, duration_s, rivals, status, finished_at, score, place)
select pg_temp.u(520 + i), 'tug', date '2026-12-20', timestamptz '2026-12-20 10:00+08', 1, 8, '[]'::jsonb, 'done', timestamptz '2026-12-20 10:00:10+08', 20 + (i % 30), 2
from generate_series(0, 59) i;
create temp table g7 as select app_private.game_rivals_at(pg_temp.u(501), 'tug', (select n from gt), 5) as r,
  (select percentile_disc(0.25) within group (order by score) from public.game_plays where game = 'tug' and status = 'done' and user_id between pg_temp.u(520) and pg_temp.u(579)) as p25,
  (select percentile_disc(0.75) within group (order by score) from public.game_plays where game = 'tug' and status = 'done' and user_id between pg_temp.u(520) and pg_temp.u(579)) as p90;
select pg_temp.check('F rivals from real scores (50+ person-days in 7 days): slow = the 25th percentile, quick = the 75th (review SHOULD 4), each moved by at most 6% per play; the middle one strictly between',
  (select r->>'source' = 'real' and (r->'rivals'->0->>'score')::int between floor(p25 * 0.94) and ceil(p25 * 1.06)
          and (r->'rivals'->2->>'score')::int between floor(p90 * 0.94) and ceil(p90 * 1.06)
          and (r->'rivals'->1->>'score')::int > (r->'rivals'->0->>'score')::int and (r->'rivals'->1->>'score')::int < (r->'rivals'->2->>'score')::int from g7),
  (select r::text || ' p25 ' || p25 || ' p75 ' || p90 from g7));
select pg_temp.check('F rivals in real mode differ from play to play (review M3: a screen cannot know the next play''s rivals)',
  (select count(distinct (app_private.game_rivals_at(pg_temp.u(501), 'tug', (select n from gt), s)->'rivals')::text) >= 5 from generate_series(1, 30) s));
-- review SHOULD 4 (the reviewer's s_real): scripted scores at the cap rate, and one person playing all day, do not drag the rivals up
select pg_temp.mk(n) from generate_series(2101, 2167) n;
insert into public.game_plays (user_id, game, play_day, started_at, seed, duration_s, rivals, status, finished_at, score, place)
select pg_temp.u(2101 + i), 'bangka', date '2026-12-20', timestamptz '2026-12-20 10:00+08', 1, 10, '[]'::jsonb, 'done', timestamptz '2026-12-20 10:00:11+08', 60 + (i % 30), 2
from generate_series(0, 59) i;
insert into public.game_plays (user_id, game, play_day, started_at, seed, duration_s, rivals, status, finished_at, score, place)
select pg_temp.u(2161 + (i % 6)), 'bangka', date '2026-12-20', timestamptz '2026-12-20 11:00+08' + i * interval '1 minute', 1, 10, '[]'::jsonb, 'done',
       timestamptz '2026-12-20 11:00:11+08' + i * interval '1 minute', 122, 1 from generate_series(0, 5) i;
insert into public.game_plays (user_id, game, play_day, started_at, seed, duration_s, rivals, status, finished_at, score, place)
select pg_temp.u(2167), 'bangka', date '2026-12-20', timestamptz '2026-12-20 12:00+08' + i * interval '1 minute', 1, 10, '[]'::jsonb, 'done',
       timestamptz '2026-12-20 12:00:11+08' + i * interval '1 minute', 115, 1 from generate_series(0, 39) i;
create temp table g7b as select app_private.game_rivals_at(pg_temp.u(501), 'bangka', (select n from gt), s) as r from generate_series(1, 20) s;
create temp table g7c as select percentile_disc(0.75) within group (order by x) as p75 from (select 60 + (i % 30) as x from generate_series(0, 59) i union all select 115) y;
select pg_temp.check('F rivals (review SHOULD 4): scores above the human ceiling (bangka 115; six scripts at 122) are left out and one person counts once a day (40 plays at 115 = one score): the quick rival stays at the honest 75th percentile',
  (select bool_and(r->>'source' = 'real' and (r->'rivals'->2->>'score')::int between floor(p75 * 0.94) and ceil(p75 * 1.06)) from g7b, g7c),
  (select string_agg(r->'rivals'->2->>'score', ',') || ' p75 ' || (select p75 from g7c) from g7b));
select pg_temp.check('F rivals: bamboo (no real plays yet) still comes from the settings',
  app_private.game_rivals_at(pg_temp.u(501), 'bamboo', (select n from gt), 5)->>'source' = 'settings');
-- "faster than N of 10": only from real scores of today
select pg_temp.check('F faster_than: null with fewer than 10 other players today',
  app_private.game_faster_than(pg_temp.u(501), 'tug', 40, timestamptz '2026-12-21 12:00+08') is null
  and app_private.game_faster_than(pg_temp.u(501), 'tug', 40, timestamptz '2026-12-20 12:00+08') is not null);
select pg_temp.check('F faster_than: with 60 other players today it is their real share below the score, as N of 10 (never 10, never 0)',
  app_private.game_faster_than(pg_temp.u(501), 'tug', 35, timestamptz '2026-12-20 12:00+08')
    = floor(10.0 * (select count(*) from public.game_plays where game = 'tug' and user_id between pg_temp.u(520) and pg_temp.u(579) and score < 35) / 60)
  and app_private.game_faster_than(pg_temp.u(501), 'tug', 999, timestamptz '2026-12-20 12:00+08') = 9
  and app_private.game_faster_than(pg_temp.u(501), 'tug', 20, timestamptz '2026-12-20 12:00+08') is null);
-- the board
create temp table g8 as select app_private.game_board_at(pg_temp.u(501), 'bamboo', (select n from gt) + interval '1 hour') as b;
select pg_temp.check('F board: the three characters and "you" (today''s best), best first; your best ever; never another borrower',
  (select b->>'ok' = 'true' and b->>'your_best' = '120' and (select array_agg(x->>'id' order by x->>'id') from jsonb_array_elements(b->'rows') x) = array['kiko', 'pio', 'tala', 'you']
          and b->'rows'->0->>'id' = 'you' and b->'rows'->0->>'score' = '120' and b::text !~ '[0-9a-f]{8}-[0-9a-f]{4}-' from g8), (select b::text from g8));
select pg_temp.check('F: no game answer carries anyone''s id but the play''s own session',
  (select bool_and(regexp_replace(r::text, '"session": "[0-9a-f-]{36}"', '') !~ '[0-9a-f]{8}-[0-9a-f]{4}-') from g));
select pg_temp.check('F: earned never moved by playing (100 by hand, still 100); every start and finish is a row with score, place, seconds, device; ledgers add up',
  pg_temp.earned(501) = 100 and pg_temp.ledgers_ok()
  and (select count(*) = 12 and count(*) filter (where status = 'done') = 5 and count(*) filter (where status = 'rejected') = 7
              and bool_and(elapsed_ms is not null) and count(*) filter (where device = 'ios-messenger') = 1 from public.game_plays where user_id = pg_temp.u(501)),
  (select count(*) || ' plays, done ' || count(*) filter (where status = 'done') || ', rejected ' || count(*) filter (where status = 'rejected') from public.game_plays where user_id = pg_temp.u(501)));

-- F2. giving the entry back: abandon, a play never finished, and the strict checks
select pg_temp.sw('pandesal_economy', '{"games": {"plays_per_day": 6, "pay": [8, 5, 3, 1], "first_premium": 2, "daily_net_cap": 1000, "bamboo": {"kiko": {"ahead": 3}}}}');
select pg_temp.mk(590); select pg_temp.points(590, 50);
create temp table g2 (k text primary key, r jsonb);
create temp table g2t as select timestamptz '2026-12-24 10:00:00+08' as n;
insert into g2 select 'a1', app_private.game_start_at(pg_temp.u(590), 'bamboo', null, (select n from g2t), null);
insert into g2 select 'a1x', app_private.game_abandon_at(pg_temp.u(590), ((select r from g2 where k = 'a1')->>'session')::uuid, (select n from g2t) + interval '4 seconds');
insert into g2 select 'a1y', app_private.game_abandon_at(pg_temp.u(590), ((select r from g2 where k = 'a1')->>'session')::uuid, (select n from g2t) + interval '5 seconds');
insert into g2 select 'a1f', app_private.game_finish_at(pg_temp.u(590), ((select r from g2 where k = 'a1')->>'session')::uuid, 60, null, (select n from g2t) + interval '12 seconds');
select pg_temp.check('F2 abandon: the entry comes back once (47 -> 50), the play is not used, a second call answers already and adds nothing; finishing it afterwards is replayed',
  (select r->>'ok' = 'true' and r->>'already' = 'false' and r->>'entry_refunded' = 'true' and r->>'to_spend' = '50' and r->>'plays_left' = '6' from g2 where k = 'a1x')
  and (select r->>'already' = 'true' and r->>'to_spend' = '50' from g2 where k = 'a1y')
  and (select r->>'reason' = 'replayed' and r->>'entry_refunded' = 'true' from g2 where k = 'a1f')
  and pg_temp.bal(590) = 50 and (select count(*) = 1 from public.pandesal_ledger where user_id = pg_temp.u(590) and kind = 'game_refund'),
  (select string_agg(k || ':' || r::text, ' ') from g2));
insert into g2 select 'a2', app_private.game_start_at(pg_temp.u(590), 'bamboo', null, (select n from g2t) + interval '1 minute', null);
select pg_temp.check('F2: after a returned play the same game meets the SAME rivals that day (a return is no way to draw easier ones)',
  (select (select r->'rivals' from g2 where k = 'a1') = (select r->'rivals' from g2 where k = 'a2') and (select r->>'seed' from g2 where k = 'a1') = (select r->>'seed' from g2 where k = 'a2')
     and (select count(distinct rivals::text) = 1 and count(*) = 2 from public.game_plays where user_id = pg_temp.u(590) and game = 'bamboo')));
-- a2 is never finished: the sweep on the next look gives the entry back (second free return of the day)
create temp table g2m as select app_private.my_pandesal_at(pg_temp.u(590), (select n from g2t) + interval '5 minutes') as m;
select pg_temp.check('F2 sweep: a play left open past its window (10 + 90 s) is closed on the next my_pandesal: entry back, play not used; my_pandesal carries the stall numbers',
  (select m->>'to_spend' = '50' and m->'games' = '{"entry": 3, "plays_per_day": 6, "plays_left": 6, "pay": [8, 5, 3, 1], "first_premium": 2, "daily_full": false}'::jsonb from g2m)
  and (select status = 'expired' and entry_refunded and not uses_play from public.game_plays where id = ((select r from g2 where k = 'a2')->>'session')::uuid),
  (select m::text from g2m));
insert into g2 select 'a2f', app_private.game_finish_at(pg_temp.u(590), ((select r from g2 where k = 'a2')->>'session')::uuid, 60, null, (select n from g2t) + interval '6 minutes');
insert into g2 select 'a3', app_private.game_start_at(pg_temp.u(590), 'tug', null, (select n from g2t) + interval '10 minutes', null);
insert into g2 select 'a3x', app_private.game_abandon_at(pg_temp.u(590), ((select r from g2 where k = 'a3')->>'session')::uuid, (select n from g2t) + interval '10 minutes 3 seconds');
select pg_temp.check('F2: a finish sent for a swept play answers late with the entry already back; the THIRD return of a day still gives the entry back but uses the play (leaving a bad race is not a free retry for ever)',
  (select r->>'reason' = 'late' and r->>'entry_refunded' = 'true' from g2 where k = 'a2f')
  and (select r->>'entry_refunded' = 'true' and r->>'to_spend' = '50' and r->>'plays_left' = '5' from g2 where k = 'a3x'),
  (select string_agg(k || ':' || r::text, ' ') from g2 where k in ('a2f', 'a3x')));
-- the strict checks give the entry back; an impossible score does not, and is flagged
insert into g2 select 'b1', app_private.game_start_at(pg_temp.u(590), 'bangka', null, (select n from g2t) + interval '20 minutes', null);
insert into g2 select 'b1f', app_private.game_finish_at(pg_temp.u(590), ((select r from g2 where k = 'b1')->>'session')::uuid, 30, null, (select n from g2t) + interval '20 minutes 2 seconds');
insert into g2 select 'b2', app_private.game_start_at(pg_temp.u(590), 'bangka', null, (select n from g2t) + interval '21 minutes', null);
insert into g2 select 'b2f', app_private.game_finish_at(pg_temp.u(590), ((select r from g2 where k = 'b2')->>'session')::uuid, 30, '[3, -1, 28]'::jsonb, (select n from g2t) + interval '21 minutes 12 seconds');
insert into g2 select 'b3', app_private.game_start_at(pg_temp.u(590), 'bangka', null, (select n from g2t) + interval '22 minutes', null);
insert into g2 select 'b3f', app_private.game_finish_at(pg_temp.u(590), ((select r from g2 where k = 'b3')->>'session')::uuid, 900, null, (select n from g2t) + interval '22 minutes 12 seconds');
select pg_temp.check('F2: early and bad_trace (a negative count) give the entry back and use the play; impossible keeps the entry, pays nothing and is flagged for the team',
  (select r = '{"ok": false, "reason": "early", "entry_refunded": true}'::jsonb from g2 where k = 'b1f')
  and (select r = '{"ok": false, "reason": "bad_trace", "entry_refunded": true}'::jsonb from g2 where k = 'b2f')
  and (select r = '{"ok": false, "reason": "impossible", "entry_refunded": false}'::jsonb from g2 where k = 'b3f')
  and pg_temp.bal(590) = 47 and app_private.game_plays_left(pg_temp.u(590), (select n from g2t) + interval '23 minutes') = 2
  and (select flagged and not entry_refunded from public.game_plays where id = ((select r from g2 where k = 'b3')->>'session')::uuid)
  and (select count(*) = 1 from public.game_plays where user_id = pg_temp.u(590) and flagged),
  (select string_agg(k || ':' || r::text, ' ') from g2 where k like 'b%f') || ' bal ' || pg_temp.bal(590));
-- Big Bite: ends when three land, any time; its trace is swallowed + landed per second
insert into g2 select 'c1', app_private.game_start_at(pg_temp.u(590), 'bite', null, (select n from g2t) + interval '30 minutes', null);
insert into g2 select 'c1f', app_private.game_finish_at(pg_temp.u(590), ((select r from g2 where k = 'c1')->>'session')::uuid, 5,
  '{"swallowed": [3, 3], "landed": [1, 2]}'::jsonb, (select n from g2t) + interval '30 minutes 2 seconds', '{"v": 1, "dt": 0.0083, "game": "bite", "n": 2, "cut": false, "e": [[120, "t"], [480, "s!"]]}'::jsonb);
insert into g2 select 'c2', app_private.game_start_at(pg_temp.u(590), 'bite', null, (select n from g2t) + interval '31 minutes', null);
insert into g2 select 'c2f', app_private.game_finish_at(pg_temp.u(590), ((select r from g2 where k = 'c2')->>'session')::uuid, 7,
  '{"swallowed": [3, 3], "landed": [1, 2]}'::jsonb, (select n from g2t) + interval '31 minutes 3 seconds',
  (select jsonb_agg(i) from generate_series(1, 6000) i));
select pg_temp.check('F2 Big Bite: a finish after 2 seconds is accepted (no "early"); the score may be below what was swallowed (chili), never above (bad_trace); the input log is stored when small and dropped when over 16 kB',
  (select r->>'ok' = 'true' and r->>'score' = '5' and r->>'entry_refunded' = 'false' from g2 where k = 'c1f')
  and (select r = '{"ok": false, "reason": "bad_trace", "entry_refunded": true}'::jsonb from g2 where k = 'c2f')
  and (select input_log = '{"v": 1, "dt": 0.0083, "game": "bite", "n": 2, "cut": false, "e": [[120, "t"], [480, "s!"]]}'::jsonb from public.game_plays where id = ((select r from g2 where k = 'c1')->>'session')::uuid)
  and (select input_log is null from public.game_plays where id = ((select r from g2 where k = 'c2')->>'session')::uuid),
  (select string_agg(k || ':' || r::text, ' ') from g2 where k like 'c%f'));
select pg_temp.sw('pandesal_economy', '{"games": {"pay": [8, 5, 3, 1], "first_premium": 2, "daily_net_cap": 1000, "bamboo": {"kiko": {"ahead": 3}}}}');
select pg_temp.mk(591); select pg_temp.points(591, 50);
insert into g2 select 'e1', app_private.game_start_at(pg_temp.u(591), 'bite', null, (select n from g2t), null);
insert into g2 select 'e1f', app_private.game_finish_at(pg_temp.u(591), ((select r from g2 where k = 'e1')->>'session')::uuid, 10, '{"swallowed": [4, 4, 4], "landed": [2, 2]}'::jsonb, (select n from g2t) + interval '4 seconds');
insert into g2 select 'e2', app_private.game_start_at(pg_temp.u(591), 'bamboo', null, (select n from g2t) + interval '1 minute', null);
insert into g2 select 'e2f', app_private.game_finish_at(pg_temp.u(591), ((select r from g2 where k = 'e2')->>'session')::uuid, 10, '{"swallowed": [10], "landed": [0]}'::jsonb, (select n from g2t) + interval '1 minute 12 seconds');
insert into g2 select 'e3', app_private.game_start_at(pg_temp.u(591), 'bite', null, (select n from g2t) + interval '2 minutes', null);
insert into g2 select 'e3f', app_private.game_finish_at(pg_temp.u(591), ((select r from g2 where k = 'e3')->>'session')::uuid, 5,
  '{"swallowed": [3, 3], "landed": [1, 2], "note": "free text"}'::jsonb, (select n from g2t) + interval '2 minutes 3 seconds',
  '{"v": 1, "note": "hello there", "e": [[1, "t"]]}'::jsonb);
select pg_temp.check('F2 trace: more than three landed in Big Bite, or the Big Bite shape sent for another game, or a Big Bite trace with any other key, is bad_trace; a refused trace is never stored, a log with an unknown key is dropped (review M4)',
  (select r->>'reason' = 'bad_trace' from g2 where k = 'e1f') and (select r->>'reason' = 'bad_trace' from g2 where k = 'e2f')
  and (select r->>'reason' = 'bad_trace' from g2 where k = 'e3f')
  and (select bool_and(trace is null) from public.game_plays where reject_reason = 'bad_trace' and user_id = pg_temp.u(591))
  and (select input_log is null from public.game_plays where id = ((select r from g2 where k = 'e3')->>'session')::uuid)
  and app_private.pandesal_log_clean('{"v": 1, "game": "Free text here"}'::jsonb) is null
  and app_private.pandesal_log_clean('{"v": 1, "e": [[1, "t"], [2, "a b c"]]}'::jsonb) is null
  and app_private.pandesal_log_clean('[1, 2]'::jsonb) is null);
-- what the screens did (review M4: the reviewer's s_misc M1)
create temp table ev1 as select
  app_private.tansan_event_at(pg_temp.u(591), '{"kind": "tap_version", "game": "tug", "on": true, "session": "0f1e2d3c-4b5a-4968-8776-655443322110"}'::jsonb, (select n from g2t)) as ok1,
  app_private.tansan_event_at(pg_temp.u(591), '{"game": "tug"}'::jsonb, (select n from g2t)) as no_kind,
  app_private.tansan_event_at(pg_temp.u(591), '{"kind": "Drop Table"}'::jsonb, (select n from g2t)) as bad_kind,
  app_private.tansan_event_at(pg_temp.u(591), '[1]'::jsonb, (select n from g2t)) as not_object,
  app_private.tansan_event_at(pg_temp.u(591), jsonb_build_object('kind', 'screen_time', 'x', repeat('a', 600)), (select n from g2t)) as too_big,
  app_private.tansan_event_at(pg_temp.u(591), '{"kind": "bakery_trade", "item": "limit", "ok": false, "reason": "month_full", "note": "my name is Juan", "screen": "free text with spaces", "ms": 4200, "nested": {"a": 1}}'::jsonb, (select n from g2t)) as stripped,
  app_private.tansan_event_at(pg_temp.u(104), '{"kind": "sound"}'::jsonb, (select n from g2t)) as indonesia;
create temp table ev2 as select i, app_private.tansan_event_at(pg_temp.u(591), jsonb_build_object('kind', 'screen_time', 'screen', 'fiesta', 'ms', i), (select n from g2t) + interval '10 seconds') as r from generate_series(1, 30) i;
select pg_temp.check('F2 tansan_event: a valid event is one row with only known keys and short scalars (free text, unknown keys and nested values are left out); no kind, a bad kind, not an object, over 500 bytes are bad_event; off for Indonesia',
  (select ok1 = '{"ok": true}'::jsonb and no_kind->>'reason' = 'bad_event' and bad_kind->>'reason' = 'bad_event' and not_object->>'reason' = 'bad_event'
          and too_big->>'reason' = 'bad_event' and stripped = '{"ok": true}'::jsonb and indonesia->>'reason' = 'off' from ev1)
  and (select data = '{"game": "tug", "on": true, "session": "0f1e2d3c-4b5a-4968-8776-655443322110"}'::jsonb from public.tansan_events where user_id = pg_temp.u(591) and kind = 'tap_version')
  and (select data = '{"item": "limit", "ok": false, "reason": "month_full", "ms": 4200}'::jsonb from public.tansan_events where user_id = pg_temp.u(591) and kind = 'bakery_trade'),
  (select string_agg(kind || ' ' || data::text, ' | ') from public.tansan_events where user_id = pg_temp.u(591)));
select pg_temp.check('F2 tansan_event: at most 20 a minute; past that the event is dropped SILENTLY (the answer is still ok, nothing is written)',
  (select bool_and(r = '{"ok": true}'::jsonb) from ev2)
  and (select count(*) = 20 from public.tansan_events where user_id = pg_temp.u(591)));
create temp table ev3 as select i, app_private.tansan_event_at(pg_temp.u(591), '{"kind": "peel", "how": "drag"}'::jsonb, (select n from g2t) + i * interval '4 seconds') as r from generate_series(1, 400) i;
select pg_temp.check('F2 tansan_event: at most 300 a Manila day per person, past that dropped silently',
  (select bool_and(r = '{"ok": true}'::jsonb) from ev3)
  and (select count(*) = 300 from public.tansan_events where user_id = pg_temp.u(591) and created_at < (select n from g2t) + interval '1 day'));
-- retention (review M4): old raw measurement goes, called from the hourly book_nudge run (_shared/feedReminder.ts)
insert into public.tansan_events (user_id, kind, data, created_at) values (pg_temp.u(591), 'old', '{}'::jsonb, (select n from g2t) - interval '91 days');
update public.game_plays set started_at = started_at - interval '120 days' where id = ((select r from g2 where k = 'c1')->>'session')::uuid;
create temp table ev4 as select public.pandesal_retention_sweep((select n from g2t)) as r;
select pg_temp.check('F2 retention sweep: events and play logs older than 90 days go (the play row and its score stay); newer ones stay; service role only',
  (select (r->>'events')::int = 1 and (r->>'logs')::int = 1 from ev4)
  and not exists (select 1 from public.tansan_events where kind = 'old')
  and (select input_log is null and trace is null and score = 5 from public.game_plays where id = ((select r from g2 where k = 'c1')->>'session')::uuid)
  and (select count(*) = 300 from public.tansan_events where user_id = pg_temp.u(591))
  and not has_function_privilege('authenticated', 'public.pandesal_retention_sweep(timestamptz)', 'execute')
  and has_function_privilege('service_role', 'public.pandesal_retention_sweep(timestamptz)', 'execute'),
  (select r::text from ev4));
update public.game_plays set started_at = started_at + interval '120 days' where id = ((select r from g2 where k = 'c1')->>'session')::uuid;
select pg_temp.check('F2: ledgers add up after returns; earned untouched', pg_temp.ledgers_ok() and pg_temp.earned(590) = 50);

-- F3. the defaults: 5 / 4 / 3 / 3 with an entry of 3, and the day's cap on net Pandesal from games
select pg_temp.sw('pandesal_economy', '{"games": {"plays_per_day": 8, "daily_net_cap": 3}}');
select pg_temp.mk(592); select pg_temp.points(592, 30);
create temp table g3 (k text primary key, r jsonb);
create temp table g3t as select timestamptz '2026-12-25 10:00:00+08' as n;
insert into g3 select 's1', app_private.game_start_at(pg_temp.u(592), 'bamboo', null, (select n from g3t), 11);
insert into g3 select 'f1', app_private.game_finish_at(pg_temp.u(592), ((select r from g3 where k = 's1')->>'session')::uuid, 1, null, (select n from g3t) + interval '12 seconds');
select pg_temp.check('F3 defaults: last place gets the entry back (pays 3 for an entry of 3): nobody loses Pandesal by finishing a race',
  (select r->'pay' = '[5, 4, 3, 3]'::jsonb from g3 where k = 's1')
  and (select r->>'place' = '4' and r->>'payout' = '3' and r->>'to_spend' = '30' and r->>'daily_full' = 'false' from g3 where k = 'f1'), (select r::text from g3 where k = 'f1'));
insert into g3 select 's2', app_private.game_start_at(pg_temp.u(592), 'bamboo', null, (select n from g3t) + interval '1 minute', 11);
insert into g3 select 'f2', app_private.game_finish_at(pg_temp.u(592), ((select r from g3 where k = 's2')->>'session')::uuid, 150, null, (select n from g3t) + interval '1 minute 12 seconds');
insert into g3 select 's3', app_private.game_start_at(pg_temp.u(592), 'bamboo', null, (select n from g3t) + interval '2 minutes', 11);
insert into g3 select 'f3', app_private.game_finish_at(pg_temp.u(592), ((select r from g3 where k = 's3')->>'session')::uuid, 150, null, (select n from g3t) + interval '2 minutes 12 seconds');
insert into g3 select 's4', app_private.game_start_at(pg_temp.u(592), 'bamboo', null, (select n from g3t) + interval '3 minutes', 11);
insert into g3 select 'f4', app_private.game_finish_at(pg_temp.u(592), ((select r from g3 where k = 's4')->>'session')::uuid, 150, null, (select n from g3t) + interval '3 minutes 12 seconds');
select pg_temp.check('F3 day cap (3 here): a win pays 5 for 3 (+2), the next win is CUT so the day stops at +3 (daily_full), and after that a play costs no entry and pays 0, with a kind flag and no refusal',
  (select r->>'place' = '1' and r->>'payout' = '5' and r->>'daily_full' = 'false' and r->>'to_spend' = '32' from g3 where k = 'f2')
  and (select r->>'place' = '1' and r->>'payout' = '4' and r->>'daily_full' = 'true' and r->>'to_spend' = '33' from g3 where k = 'f3')
  and (select r->>'ok' = 'true' and r->>'entry' = '0' and r->>'daily_full' = 'true' and r->>'to_spend' = '33' from g3 where k = 's4')
  and (select r->>'ok' = 'true' and r->>'place' = '1' and r->>'payout' = '0' and r->>'daily_full' = 'true' and r->>'to_spend' = '33' from g3 where k = 'f4')
  and app_private.game_net_today(pg_temp.u(592), (select n from g3t) + interval '5 minutes') = 3
  and (app_private.games_view_at(pg_temp.u(592), (select n from g3t) + interval '5 minutes')->>'daily_full')::boolean,
  (select string_agg(k || ':' || r::text, ' ') from g3 where k in ('f2', 'f3', 's4', 'f4')));
insert into g3 select 's5', app_private.game_start_at(pg_temp.u(592), 'bamboo', null, (select n from g3t) + interval '1 day', 11);
select pg_temp.check('F3 day cap: the next Manila day starts fresh (entry 3 again)',
  (select r->>'entry' = '3' and r->>'daily_full' = 'false' from g3 where k = 's5'));
select pg_temp.sw('pandesal_economy', '{}');
select pg_temp.check('F3: ledgers add up', pg_temp.ledgers_ok());

-- F4. the review's game findings (s_games, s_misc M4)
select pg_temp.sw('pandesal_economy', '{}');
select pg_temp.mk(506); select pg_temp.points(506, 50);
create temp table g4 (k text primary key, r jsonb);
create temp table g4t as select timestamptz '2026-12-26 12:00:00+08' as n;
insert into g4 select 'b0', app_private.game_board_at(pg_temp.u(506), 'bamboo', (select n from g4t));
insert into g4 select 's1', app_private.game_start_at(pg_temp.u(506), 'bamboo', null, (select n from g4t), 4242);
insert into g4 select 'b1', app_private.game_board_at(pg_temp.u(506), 'bamboo', (select n from g4t) + interval '1 second');
select pg_temp.check('F4 M3 board: before the first finish of the day it shows no rival at all (rows []), and DURING an open play never that play''s rivals',
  (select r->'rows' = '[]'::jsonb from g4 where k = 'b0') and (select r->'rows' = '[]'::jsonb from g4 where k = 'b1'),
  (select string_agg(k || ':' || r::text, ' ') from g4 where k like 'b%'));
insert into g4 select 'f1', app_private.game_finish_at(pg_temp.u(506), ((select r from g4 where k = 's1')->>'session')::uuid, 80, null, (select n from g4t) + interval '12 seconds');
insert into g4 select 's2', app_private.game_start_at(pg_temp.u(506), 'bamboo', null, (select n from g4t) + interval '1 minute', 999);
insert into g4 select 'b2', app_private.game_board_at(pg_temp.u(506), 'bamboo', (select n from g4t) + interval '1 minute 1 second');
select pg_temp.check('F4 M3 board: after a finish it shows that FINISHED play''s rivals and "you"; a new open play''s rivals stay hidden',
  (select (select jsonb_agg(x order by x->>'id') from jsonb_array_elements(r->'rows') x where x->>'id' <> 'you')
          = (select jsonb_agg(x order by x->>'id') from jsonb_array_elements((select f.r->'rivals' from g4 f where f.k = 'f1')) x)
          and exists (select 1 from jsonb_array_elements(r->'rows') x where x->>'id' = 'you' and x->>'score' = '80') from g4 where k = 'b2')
  and (select rivals <> (select x.r->'rivals' from g4 x where x.k = 'f1') from public.game_plays where id = ((select r from g4 where k = 's2')->>'session')::uuid),
  (select r::text from g4 where k = 'b2'));
-- review SHOULD 1: a late (rejected) finish meets the same rivals on the next start, like an abandoned one
select pg_temp.mk(507); select pg_temp.points(507, 50);
insert into g4 select 'l1', app_private.game_start_at(pg_temp.u(507), 'tug', null, (select n from g4t), 1111);
insert into g4 select 'l1f', app_private.game_finish_at(pg_temp.u(507), ((select r from g4 where k = 'l1')->>'session')::uuid, 1, null, (select n from g4t) + interval '1 minute 50 seconds');
insert into g4 select 'l2', app_private.game_start_at(pg_temp.u(507), 'tug', null, (select n from g4t) + interval '5 minutes', 2222);
select pg_temp.check('F4 SHOULD 1: after a LATE finish (entry back) the next start of that game meets the same rivals (same seed), not new ones',
  (select r = '{"ok": false, "reason": "late", "entry_refunded": true}'::jsonb from g4 where k = 'l1f')
  and (select a.seed = 1111 and a.rivals = b.rivals from public.game_plays a, public.game_plays b
       where a.id = ((select r from g4 where k = 'l2')->>'session')::uuid and b.id = ((select r from g4 where k = 'l1')->>'session')::uuid),
  (select string_agg(seed || ' ' || rivals::text, ' | ') from public.game_plays where user_id = pg_temp.u(507)));
-- review SHOULD 6: the day's net cap is the day the play STARTED on (a finish just after midnight)
select pg_temp.sw('pandesal_economy', '{"games": {"plays_per_day": 8, "daily_net_cap": 9}}');
select pg_temp.mk(508); select pg_temp.points(508, 30);
do $$ declare i int; s jsonb; t0 timestamptz; begin
  for i in 0..3 loop t0 := timestamptz '2026-12-28 20:00+08' + i * interval '5 minutes';
    s := app_private.game_start_at(pg_temp.u(508), 'bamboo', null, t0, 7);
    perform app_private.game_finish_at(pg_temp.u(508), (s->>'session')::uuid, 153, null, t0 + interval '11 seconds'); end loop;
end $$;
insert into g4 select 'm1', app_private.game_start_at(pg_temp.u(508), 'bamboo', null, timestamptz '2026-12-28 23:59:55+08', 7);
insert into g4 select 'm1f', app_private.game_finish_at(pg_temp.u(508), ((select r from g4 where k = 'm1')->>'session')::uuid, 153, null, timestamptz '2026-12-29 00:00:06+08');
select pg_temp.check('F4 SHOULD 6: four wins at night leave the day at +8 of 9; a play started at 23:59:55 and finished after midnight is cut to the START day''s room (+1): the day ends at exactly 9, never more',
  app_private.game_net_today(pg_temp.u(508), timestamptz '2026-12-28 23:00+08') = 9
  and (select r->>'daily_full' = 'true' from g4 where k = 'm1f') and app_private.game_net_today(pg_temp.u(508), timestamptz '2026-12-29 12:00+08') = 0,
  (select r::text from g4 where k = 'm1f'));
select pg_temp.sw('pandesal_economy', '{}');
select pg_temp.check('F4: ledgers add up', pg_temp.ledgers_ok());

-- ════ G. the hub ═══════════════════════════════════════════════════════════════════════════════════════
select pg_temp.sw('hub', 'on');
select pg_temp.mk(601); select pg_temp.prove(601, 2); select pg_temp.points(601, 30);
create temp table h (k text primary key, r jsonb);
create temp table ht as select timestamptz '2026-12-07 09:00:00+08' as n;      -- a Monday
insert into h select 'f1', app_private.feed_moodeng_at(pg_temp.u(601), (select n from ht));
insert into h select 'f1again', app_private.feed_moodeng_at(pg_temp.u(601), (select n from ht) + interval '10 hours');
insert into h select 'f2', app_private.feed_moodeng_at(pg_temp.u(601), (select n from ht) + interval '1 day');
select pg_temp.check('G feed: once a Manila day: day 1 streak 1, the same day again answers already (no second row), the next day streak 2; no Pandesal for an ordinary day',
  (select r = '{"ok": true, "already": false, "streak": 1, "best": 1, "milestone": null}'::jsonb from h where k = 'f1')
  and (select r->>'already' = 'true' and r->>'streak' = '1' from h where k = 'f1again')
  and (select r->>'streak' = '2' and r->'milestone' = 'null'::jsonb from h where k = 'f2')
  and (select count(*) = 2 from public.moodeng_feeds where user_id = pg_temp.u(601))
  and (select count(*) = 0 from public.pandesal_rewards where user_id = pg_temp.u(601)), (select string_agg(k || ':' || r::text, ' ') from h));
-- a missed day resets; then seven in a row
insert into h select 'f4', app_private.feed_moodeng_at(pg_temp.u(601), (select n from ht) + interval '3 days');
insert into h select 'f' || (4 + i), app_private.feed_moodeng_at(pg_temp.u(601), (select n from ht) + (3 + i) * interval '1 day') from generate_series(1, 6) i;
select pg_temp.check('G feed: a missed day starts again at 1; the 7th day in a row gives ONE Pandesal reward to claim (5, from the settings), best = 7',
  (select r->>'streak' = '1' from h where k = 'f4')
  and (select r->>'streak' = '7' and r->>'best' = '7' and r->'milestone'->>'amount' = '5' and r->'milestone' ? 'claim_id' from h where k = 'f10')
  and (select count(*) = 1 and bool_and(kind = 'feed_7' and amount = 5000000 and claimed_at is null) from public.pandesal_rewards where user_id = pg_temp.u(601)),
  (select r::text from h where k = 'f10'));
create temp table h1 as select app_private.claim_pandesal_at(pg_temp.u(601), ((select r from h where k = 'f10')->'milestone'->>'claim_id')::uuid, (select n from ht) + interval '9 days 1 hour') as r;
select pg_temp.check('G feed: the milestone reward is claimed into "to spend" only (30 -> 35); earned stays 30',
  (select r->>'claimed' = '5' and r->>'to_spend' = '35' and r->>'earned' = '30' from h1), (select r::text from h1));
-- the board: five other feeders with live streaks 3, 5, 9, 12, and one that died
select pg_temp.mk(n) from generate_series(611, 615) n;
insert into public.moodeng_feeds (user_id, day, streak) values
  (pg_temp.u(611), date '2026-12-16', 3), (pg_temp.u(612), date '2026-12-16', 5), (pg_temp.u(613), date '2026-12-15', 9),
  (pg_temp.u(614), date '2026-12-16', 12), (pg_temp.u(615), date '2026-12-10', 30);
create temp table h2 as select app_private.hub_state_at(pg_temp.u(601), (select n from ht) + interval '9 days 2 hours') as s;
select pg_temp.check('G hub_state: one call: feed (streak 7, fed today, 7-day row), claims, caps, jar, lesson, play, luck 1..3, board = rank and count only',
  (select s->>'ok' = 'true' and s->'feed'->>'streak' = '7' and s->'feed'->>'fed_today' = 'true' and jsonb_array_length(s->'feed'->'week') = 7
     and s->'feed'->'week'->6->>'day' = '2026-12-16' and s->'feed'->>'to_milestone' = '7'
     and s->'board' = '{"rank": 3, "of": 5}'::jsonb and s->>'luck' = '1' and s->'pandesal'->>'to_spend' = '35' and s->'jar' = 'null'::jsonb
     and s->'lesson'->>'tries_left' = '3' and s->'play'->>'plays_left_today' = '3'
     and s->'sure' ? 'notches_for' and s->'limit_claims'->>'count' = '0'
     and (select array_agg(k order by k) from jsonb_object_keys(s) k) = array['board', 'caps', 'feed', 'jar', 'lesson', 'limit', 'limit_claims', 'luck', 'ok', 'on', 'pandesal', 'play', 'sure']
     and s->'feed'->>'milestone_amount' = '5' and s->'play'->>'target' = '3' and s->'limit' = '{"now": 15, "top": 25}'::jsonb
     and s->'sure'->>'state' = 'filling' and s->'sure'->>'amount' = '1' and s->'sure'->'sources' = '[]'::jsonb and s->'sure'->>'saved' = '0'
   from h2), (select s::text from h2));
select pg_temp.check('G hub_state: nothing about tiers, chances or other people (no names, no ids but their own loan)',
  (select s::text !~* 'tier|"group"|g[1-5]"|pct|percent|chance|odds|starter|username|display_name' and s::text !~ '0000-0000-0000-0000000006(11|12|13|14|15)' from h2));
-- the repay jar
select pg_temp.check('G jar: without an open loan -> no_loan',
  app_private.repay_jar_set_at(pg_temp.u(601), date '2026-12-20', (select n from ht)) = '{"ok": false, "reason": "no_loan"}'::jsonb
  and app_private.repay_jar_tick_at(pg_temp.u(601), (select n from ht)) = '{"ok": false, "reason": "no_loan"}'::jsonb);
insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, loan_status, funded_at, created_at, due_date)
values (pg_temp.l(6001), pg_temp.u(601), 10, 11, 'Lent', '2026-12-10 12:00+08', '2026-12-10 12:00+08', '2027-01-09 00:00+00');
create temp table h3 as select app_private.jar_view_at(pg_temp.u(601), timestamptz '2026-12-17 09:00+08') as j;
select pg_temp.check('G jar: the days on offer run from the start of the loan''s second half to its due day',
  (select j->>'first_day' = app_private.pe_day(app_private.loan_reward_from_at(l))::text and j->>'due_day' = '2027-01-09' and j->>'total' = '11' and j->'planned_day' = 'null'::jsonb
   from h3, public.loans l where l.id = pg_temp.l(6001)), (select j::text from h3));
select pg_temp.check('G jar: a day in the first half, or after the due day, is bad_day; ticking without a plan is no_plan',
  app_private.repay_jar_set_at(pg_temp.u(601), date '2026-12-20', timestamptz '2026-12-17 09:00+08') = '{"ok": false, "reason": "bad_day"}'::jsonb
  and app_private.repay_jar_set_at(pg_temp.u(601), date '2027-01-10', timestamptz '2026-12-17 09:00+08') = '{"ok": false, "reason": "bad_day"}'::jsonb
  and app_private.repay_jar_tick_at(pg_temp.u(601), timestamptz '2026-12-17 09:00+08') = '{"ok": false, "reason": "no_plan"}'::jsonb
  and not exists (select 1 from public.repay_jars));
insert into h select 'j1', app_private.repay_jar_set_at(pg_temp.u(601), date '2027-01-06', timestamptz '2026-12-17 09:00+08');
insert into h select 'j2', app_private.repay_jar_tick_at(pg_temp.u(601), timestamptz '2026-12-17 10:00+08');
insert into h select 'j3', app_private.repay_jar_tick_at(pg_temp.u(601), timestamptz '2026-12-19 10:00+08');
insert into h select 'j4', app_private.repay_jar_tick_at(pg_temp.u(601), timestamptz '2026-12-22 10:00+08');
insert into h select 'j5', app_private.repay_jar_tick_at(pg_temp.u(601), timestamptz '2026-12-29 10:00+08');
insert into h select 'j6', app_private.repay_jar_tick_at(pg_temp.u(601), timestamptz '2027-01-05 10:00+08');
select pg_temp.check('G jar: a plan 20 days out = 3 weekly ticks; one tick a week (a second tap the same week answers already); full after the third; no Pandesal for it',
  (select r->>'ok' = 'true' and r->'jar'->>'planned_day' = '2027-01-06' and r->'jar'->>'weeks' = '3' from h where k = 'j1')
  and (select r = '{"ok": true, "already": false, "ticks": 1, "weeks": 3, "full": false}'::jsonb from h where k = 'j2')
  and (select r->>'already' = 'true' and r->>'ticks' = '1' from h where k = 'j3')
  and (select r->>'ticks' = '2' from h where k = 'j4') and (select r->>'ticks' = '3' and r->>'full' = 'true' from h where k = 'j5')
  and (select r->>'already' = 'true' and r->>'ticks' = '3' from h where k = 'j6')
  and (select count(*) = 3 from public.repay_jar_ticks where user_id = pg_temp.u(601))
  and pg_temp.bal(601) = 35, (select string_agg(k || ':' || r::text, ' ') from h where k like 'j%'));
-- the lesson of the week (the account language is Filipino: no Filipino questions exist yet -> English)
update public.users set preferred_locale = 'fil' where id = pg_temp.u(601);
insert into h select 'l1', app_private.lesson_week_at(pg_temp.u(601), timestamptz '2026-12-21 10:00+08');
insert into h select 'l1again', app_private.lesson_week_at(pg_temp.u(601), timestamptz '2026-12-21 10:05+08');
select pg_temp.check('G lesson: three questions from the existing quiz table (English fallback), the same attempt on a reload, and never which option is right',
  (select r->>'ok' = 'true' and r->>'done' = 'false' and jsonb_array_length(r->'questions') = 3 and r::text !~* 'correct'
          and (select bool_and((select array_agg(k order by k) from jsonb_object_keys(q) k) = array['id', 'options', 'question']) from jsonb_array_elements(r->'questions') q)
          and (select bool_and(exists (select 1 from public.pace_quiz_questions p where p.id = (q->>'id')::int and p.active and p.lang = 'en')) from jsonb_array_elements(r->'questions') q)
   from h where k = 'l1')
  and (select (select r->>'attempt' from h where k = 'l1') = (select r->>'attempt' from h where k = 'l1again'))
  and (select count(*) = 1 from public.lesson_attempts where user_id = pg_temp.u(601)), (select r::text from h where k = 'l1'));
-- one wrong answer, then all right
insert into h select 'l2', app_private.lesson_answer_at(pg_temp.u(601), ((select r from h where k = 'l1')->>'attempt')::uuid,
  (select array_agg((p.correct + case when o.ord = 1 then 1 else 0 end) % 3 order by o.ord)
   from public.lesson_attempts a, unnest(a.question_ids) with ordinality o(id, ord) join public.pace_quiz_questions p on p.id = o.id
   where a.id = ((select r from h where k = 'l1')->>'attempt')::uuid), timestamptz '2026-12-21 10:06+08');
insert into h select 'l3', app_private.lesson_week_at(pg_temp.u(601), timestamptz '2026-12-21 10:07+08');
insert into h select 'l4', app_private.lesson_answer_at(pg_temp.u(601), ((select r from h where k = 'l3')->>'attempt')::uuid,
  (select array_agg(p.correct order by o.ord)
   from public.lesson_attempts a, unnest(a.question_ids) with ordinality o(id, ord) join public.pace_quiz_questions p on p.id = o.id
   where a.id = ((select r from h where k = 'l3')->>'attempt')::uuid), timestamptz '2026-12-21 10:08+08');
insert into h select 'l5', app_private.lesson_week_at(pg_temp.u(601), timestamptz '2026-12-21 10:09+08');
insert into h select 'l6', app_private.lesson_answer_at(pg_temp.u(601), ((select r from h where k = 'l3')->>'attempt')::uuid, array[0, 0, 0], timestamptz '2026-12-21 10:10+08');
select pg_temp.check('G lesson: one wrong -> not passed (2 tries left, luck unchanged; review SHOULD 3: only passed or not, never which answer or how many were right); all right -> passed, luck goes up; then the week is done; an attempt is answered once; no Pandesal',
  (select r = '{"ok": true, "passed": false, "luck": 1, "tries_left": 2}'::jsonb from h where k = 'l2')
  and (select (select r->>'attempt' from h where k = 'l3') <> (select r->>'attempt' from h where k = 'l1'))
  and (select r = '{"ok": true, "passed": true, "luck": 2, "tries_left": 1}'::jsonb from h where k = 'l4')
  and (select r = '{"ok": true, "done": true, "passed": true}'::jsonb from h where k = 'l5')
  and (select r = '{"ok": false, "reason": "not_found"}'::jsonb from h where k = 'l6')
  and pg_temp.bal(601) = 35 and pg_temp.earned(601) = 30, (select string_agg(k || ':' || r::text, ' ') from h where k like 'l%'));
select pg_temp.check('G lesson: next week it is open again; luck is back to 1',
  app_private.hub_luck_at(pg_temp.u(601), timestamptz '2026-12-28 10:00+08') = 1 and not app_private.lesson_passed(pg_temp.u(601), timestamptz '2026-12-28 10:00+08'));
-- three wrong tries in a week
select pg_temp.mk(602);
do $$
declare r jsonb; i int;
begin
  for i in 1..3 loop
    r := app_private.lesson_week_at(pg_temp.u(602), timestamptz '2026-12-21 11:00+08' + i * interval '1 minute');
    perform app_private.lesson_answer_at(pg_temp.u(602), (r->>'attempt')::uuid,
      (select array_agg((p.correct + 1) % 3 order by o.ord) from unnest(array(select (q->>'id')::int from jsonb_array_elements(r->'questions') q)) with ordinality o(id, ord)
       join public.pace_quiz_questions p on p.id = o.id), timestamptz '2026-12-21 11:00:30+08' + i * interval '1 minute');
  end loop;
end $$;
select pg_temp.check('G lesson: after this week''s three tries -> tries_used',
  app_private.lesson_week_at(pg_temp.u(602), timestamptz '2026-12-21 12:00+08') = '{"ok": false, "reason": "tries_used"}'::jsonb);
-- luck: three play days this week
insert into public.chomp_sessions (user_id, started_at, last_level) values
  (pg_temp.u(601), timestamptz '2026-12-21 20:00+08', 2), (pg_temp.u(601), timestamptz '2026-12-22 20:00+08', 1), (pg_temp.u(601), timestamptz '2026-12-20 20:00+08', 3);
select pg_temp.check('G luck: two play days this week (Sunday belongs to last week) + the passed lesson = 2',
  app_private.play_days_week(pg_temp.u(601), timestamptz '2026-12-23 10:00+08') = 2 and app_private.hub_luck_at(pg_temp.u(601), timestamptz '2026-12-23 10:00+08') = 2);
insert into public.game_plays (user_id, game, play_day, started_at, seed, duration_s, rivals, status, finished_at, score, place)
values (pg_temp.u(601), 'tug', date '2026-12-23', timestamptz '2026-12-23 09:00+08', 1, 8, '[]'::jsonb, 'done', timestamptz '2026-12-23 09:00:10+08', 30, 2);
select pg_temp.check('G luck: a third play day (a finished fiesta game counts) + the passed lesson = 3, the top; never more',
  app_private.play_days_week(pg_temp.u(601), timestamptz '2026-12-23 10:00+08') = 3 and app_private.hub_luck_at(pg_temp.u(601), timestamptz '2026-12-23 10:00+08') = 3);
-- play days count every game: a Base game played again for fun counts, its first (lesson) run does not
insert into public.base_lesson_attempts (user_id, kind, shown_at, status, replay, started_at) values
  (pg_temp.u(602), 'basket', 'play', 'finished', true, timestamptz '2026-12-22 09:00+08'),
  (pg_temp.u(602), 'pinball', 'cashout', 'finished', false, timestamptz '2026-12-23 09:00+08'),
  (pg_temp.u(602), 'toss', 'play', 'started', true, timestamptz '2026-12-24 09:00+08'),
  (pg_temp.u(602), 'lesson', 'play', 'finished', true, timestamptz '2026-12-25 09:00+08');
select pg_temp.check('G play days: one definition for every game: a finished Base replay game is a play day; the required first run, an unfinished one and the lesson itself are not',
  app_private.play_days_week(pg_temp.u(602), timestamptz '2026-12-26 10:00+08') = 1);
-- the notch bar: where each notch came from, and what the bar says
select pg_temp.mk(620); select pg_temp.prove(620, 2);
select pg_temp.repay(6201, 620, '2026-12-08 12:00+08', '2026-12-16 12:00+08', 'early', 0.9999);
insert into public.chomp_sessions (user_id, started_at, last_level) values (pg_temp.u(620), timestamptz '2026-12-17 09:00+08', 3);
select app_private.game_lucky_try_at(pg_temp.u(620), null, timestamptz '2026-12-17 09:01+08', 0.9999);
create temp table h7 as select app_private.hub_state_at(pg_temp.u(620), timestamptz '2026-12-17 10:00+08') as s;
select pg_temp.check('G hub_state sure path: two notches with their sources in order (a spin that missed, then a lucky try that missed), state filling, the amount (+$1)',
  (select s->'sure'->>'notches' = '2' and s->'sure'->'sources' = '["spin", "try"]'::jsonb and s->'sure'->>'state' = 'filling' and s->'sure'->>'amount' = '1' from h7),
  (select (s->'sure')::text from h7));
update public.limit_sure_state set notches = 5 where user_id = pg_temp.u(620);
update public.loans set loan_amount = 1 where id = pg_temp.l(6201);
create temp table h8 as select app_private.hub_state_at(pg_temp.u(620), timestamptz '2026-12-17 10:00+08') as s;
select pg_temp.sw('limit_claims', 'on');
select app_private.sure_bump_at(pg_temp.u(301), 'test', gen_random_uuid(), (select n from t) + interval '40 days', false);
create temp table h9 as select app_private.hub_state_at(pg_temp.u(301), (select n from t) + interval '40 days') as s;
select pg_temp.sw('limit_claims', 'off');
select pg_temp.check('G hub_state sure path: a full bar with no counted repayment says needs_repay; a +$1 waiting to be claimed says waiting',
  (select s->'sure'->>'state' = 'needs_repay' and s->'sure'->>'needs_repay' = 'true' from h8)
  and (select s->'sure'->>'state' = 'waiting' and s->'limit_claims'->>'count' = '1' from h9),
  (select (s->'sure')::text from h8) || (select (s->'sure')::text from h9));
-- "Moodeng is hungry"
update public.users set messenger_psid = 'psid-' || right(id::text, 3) where id in (pg_temp.u(601), pg_temp.u(611), pg_temp.u(612), pg_temp.u(613), pg_temp.u(614));
insert into public.messenger_contacts (contact_id, last_seen_at) values
  ('psid-601', timestamptz '2026-12-17 10:00+08'), ('psid-611', timestamptz '2026-12-17 10:00+08'), ('psid-612', timestamptz '2026-12-15 10:00+08'),
  ('psid-614', timestamptz '2026-12-17 10:00+08');
-- on 2026-12-17: 601 (streak 7), 611 (3), 612 (5), 614 (12) fed yesterday; 613 (9) fed the day before (streak dead)
select pg_temp.check('G reminder: switched off -> nobody', (select count(*) = 0 from public.feed_reminder_candidates(50, timestamptz '2026-12-17 19:00+08')));
select pg_temp.sw('feed_reminder', 'on');
insert into public.moodeng_feeds (user_id, day, streak) values (pg_temp.u(611), date '2026-12-17', 4);
create temp table h5 as select * from public.feed_reminder_candidates(50, timestamptz '2026-12-17 19:00+08');
select pg_temp.check('G reminder: only a live streak of 2+ that was not fed today, inside the 24-hour Messenger window: 601 and 614 (611 fed today, 612 is outside the window, 613''s streak is dead)',
  (select array_agg(right(user_id::text, 3) order by user_id) = array['601', '614'] from h5), (select string_agg(right(user_id::text, 3) || ':' || streak, ',') from h5));
select pg_temp.check('G reminder: not before the set hour (18:00 Manila) and not late at night',
  (select count(*) = 0 from public.feed_reminder_candidates(50, timestamptz '2026-12-17 17:59+08'))
  and (select count(*) = 0 from public.feed_reminder_candidates(50, timestamptz '2026-12-17 22:10+08')));
create temp table h6 as select public.feed_reminder_claim(pg_temp.u(601), 7, timestamptz '2026-12-17 19:00+08') as first, false as second;
update h6 set second = public.feed_reminder_claim(pg_temp.u(601), 7, timestamptz '2026-12-17 20:00+08');
select pg_temp.check('G reminder: claimed before sending, once a day: the second claim is false and they leave the list',
  (select first and not second from h6)
  and (select array_agg(right(user_id::text, 3)) = array['614'] from public.feed_reminder_candidates(50, timestamptz '2026-12-17 20:00+08')));
update public.users set is_test = true where id = pg_temp.u(614);
select pg_temp.check('G reminder (review SHOULD 7): a team test account (users.is_test) is never on the list',
  (select count(*) = 0 from public.feed_reminder_candidates(50, timestamptz '2026-12-17 20:00+08')));
update public.users set is_test = false where id = pg_temp.u(614);
select pg_temp.sw('feed_reminder', 'off');
select pg_temp.check('G: ledgers add up after the hub', pg_temp.ledgers_ok());

-- ════ H. the long random run: 90 days of loans, spins, steps, lucky tries, the sure path, bakery +$1s and golden caps ══
-- 12 made-up borrowers, three in each of tiers 2 to 5, starting at $15, plenty of Pandesal, claims ON (two
-- in three claim now and then). Golden caps at their maximum chance so they really happen. Whatever is asked for:
-- every raise that is not a game win leaves the closed 30-day window at or under the tier's monthly cap, a game
-- win at or under cap + $2, nobody passes their limit cap, and a bakery / golden +$1 is never banked.
select pg_temp.sw('limit_claims', 'on');
select pg_temp.sw('pandesal_economy', '{"caps": {"gold_pct": 20}}');
select pg_temp.sw('caps_since', '2026-12-01 00:00:00+08');
create temp table h_trades (who int, at timestamptz, r jsonb);
do $$
declare
  who int; v_tier int; tt timestamptz; noon timestamptz; cs numeric; k text; r jsonb; n int := 0; f timestamptz; c record;
begin
  perform setseed(0.31337);
  for who in 8001..8012 loop
    v_tier := 2 + (who % 4);
    perform pg_temp.mk(who, 'under_200', 15);
    perform pg_temp.prove(who, v_tier);
    perform pg_temp.points(who, 5000);
    tt := timestamptz '2026-12-09 09:00+08';
    while tt < timestamptz '2027-03-09 00:00+08' loop
      tt := tt + (6 + random() * 54) * interval '1 hour';
      noon := ((tt at time zone 'Asia/Manila')::date::timestamp + time '12:00') at time zone 'Asia/Manila';
      perform app_private.unlock_limit_spins_at(noon);
      if random() < 0.45 then
        n := n + 1;
        select u.cs into cs from public.users u where u.id = pg_temp.u(who);
        k := case when random() < 0.5 then 'early' else 'full' end;
        f := case when k = 'early' then noon - (7.2 + random() * 5) * interval '1 day' else noon - (17 + random() * 9) * interval '1 day' end;
        if f >= timestamptz '2026-12-08 00:00+07' then
          insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, loan_status, funded_at, created_at, due_date, limit_when_requested)
          values (pg_temp.l(800000 + n), pg_temp.u(who), cs, round(cs * 1.1, 2), 'Lent', f, f, f + interval '30 days', cs);
          update public.loans set repayment_status = 'Paid', repaid_at = noon, repaid_amount = total_repayment_amount, updated_at = noon where id = pg_temp.l(800000 + n);
          perform app_private.apply_loan_progression_roll_at(pg_temp.l(800000 + n), k, cs, null, 1, noon, random()::numeric);
        end if;
      end if;
      if random() < 0.4 then
        insert into public.chomp_sessions (user_id, started_at, last_level) values (pg_temp.u(who), noon, 3);
        perform app_private.game_lucky_try_at(pg_temp.u(who), null, noon + interval '1 minute', (case when random() < 0.5 then 0 else 0.9999 end)::numeric);
      end if;
      -- the Pandesal economy, as hard as it can be pushed: +$1 at the bakery (twice), every cap peeled
      if random() < 0.7 then
        insert into h_trades values (who, noon + interval '5 minutes', app_private.bakery_trade_at(pg_temp.u(who), 'limit', noon + interval '5 minutes'));
        insert into h_trades values (who, noon + interval '6 minutes', app_private.bakery_trade_at(pg_temp.u(who), 'limit', noon + interval '6 minutes'));
      end if;
      if random() < 0.2 then
        insert into h_trades values (who, noon + interval '7 minutes', app_private.bakery_trade_at(pg_temp.u(who), 'lucky', noon + interval '7 minutes'));
      end if;
      perform app_private.caps_sync(pg_temp.u(who), noon + interval '8 minutes');
      n := n + 1;
      for c in select b.id from public.bottle_caps b where b.user_id = pg_temp.u(who) and b.peeled_at is null order by b.created_at loop
        n := n + 1;
        perform app_private.peel_cap_at(pg_temp.u(who), c.id, noon + interval '9 minutes' + (n % 50) * interval '2 seconds');
      end loop;
      if who % 3 <> 0 and random() < 0.3 then
        perform app_private.claim_limit_increase_at(pg_temp.u(who), null, noon + interval '30 minutes');
      end if;
    end loop;
  end loop;
end $$;
create temp table ev as
  select s.user_id, s.applied_at as at, s.to_limit - s.from_limit as amt, 'spin'::text as kind, null::text as why from public.limit_boost_spins s where s.applied_at is not null and s.to_limit > s.from_limit
  union all select p.user_id, p.created_at, p.to_limit - p.from_limit, 'step', null from public.loan_progressions p where p.kind = 'step' and p.to_limit > p.from_limit
  union all select e.user_id, e.created_at, e.amount, e.kind,
      (select x.reason from public.limit_sure_events x where x.kind = 'bump' and x.ref = e.ref and x.user_id = e.user_id and x.created_at = e.created_at limit 1)
    from public.limit_budget_extras e;
create temp table runs as
  select e.user_id, e.at, e.kind, e.why, e.amt, g.budget_usd as budget, g.pos as tier,
    (select sum(x.amt) from ev x where x.user_id = e.user_id and x.at <= e.at and x.at >= e.at - interval '30 days') as total
  from ev e
  join public.users u on u.id = e.user_id and u.id between pg_temp.u(8001) and pg_temp.u(8012)
  join app_private.ladder_groups() g on g.id = app_private.limit_ceiling(u.id)->>'group';
select pg_temp.check('H: the run really exercised everything in every tier: ' || count(*) || ' raises',
  count(*) filter (where kind = 'spin') > 3 and count(*) filter (where kind = 'step') > 2 and count(*) filter (where kind = 'game') > 5
  and count(*) filter (where why = 'bakery') > 30 and count(*) filter (where why = 'cap') > 0
  and count(*) filter (where kind = 'sure' and why in ('repaid', 'notches')) > 3 and count(distinct tier) = 4
  -- (at_top is no longer reached in this run since game wins stay inside the month, owner 2026-11-30; the
  --  at_top refusal has its own checks in section D)
  and (select count(*) filter (where r->>'reason' = 'month_full') > 50
              and count(*) filter (where r->>'reason' = 'needs_repay') > 0 from h_trades),
  'spin ' || count(*) filter (where kind = 'spin') || ', step ' || count(*) filter (where kind = 'step') || ', game ' || count(*) filter (where kind = 'game')
  || ', bakery ' || count(*) filter (where why = 'bakery') || ', golden cap ' || count(*) filter (where why = 'cap')
  || ', sure path ' || count(*) filter (where kind = 'sure' and why in ('repaid', 'notches'))
  || '; refused: ' || (select string_agg(reason || ' ' || n, ', ') from (select r->>'reason' as reason, count(*) n from h_trades where r->>'ok' = 'false' group by 1) x)) from runs;
select pg_temp.check('H: every bakery +$1, golden cap +$1, spin, step and guaranteed +$1 leaves the closed 30-day window at or under the tier''s monthly cap (game wins counted as used)',
  not exists (select 1 from runs where kind in ('spin', 'step', 'sure') and total > budget),
  (select jsonb_agg(to_jsonb(x))::text from (select * from runs where kind in ('spin', 'step', 'sure') and total > budget limit 5) x));
select pg_temp.check('H: a game win never takes the window past the monthly cap (no overshoot, owner 2026-11-30)',
  not exists (select 1 from runs where kind = 'game' and total > budget));
select pg_temp.check('H tier 2: never more than $3 in any closed 30 days without a game win in it, and every single raise is exactly +$1 (bakery and golden caps included)',
  not exists (select 1 from runs where tier = 2 and amt <> 1)
  and not exists (select 1 from runs r where r.tier = 2 and r.kind <> 'game' and r.total > 3),
  (select string_agg(kind || ':' || amt, ' ') from runs where tier = 2 and amt <> 1));
select pg_temp.check('H: bakery and golden-cap dollars per borrower per closed 30 days never exceed the tier''s monthly cap on their own either',
  not exists (select 1 from runs r where r.why in ('bakery', 'cap')
              and (select sum(x.amt) from runs x where x.user_id = r.user_id and x.why in ('bakery', 'cap') and x.at <= r.at and x.at >= r.at - interval '30 days') > r.budget));
select pg_temp.check('H: nobody''s earned limit (stored + waiting to be claimed) is above their ceiling, and it is exactly 15 + everything earned',
  not exists (select 1 from public.users u where u.id between pg_temp.u(8001) and pg_temp.u(8012)
              and (u.cs + app_private.pending_claims(u.id) > (app_private.limit_ceiling(u.id)->>'ceiling')::numeric
                   or u.cs + app_private.pending_claims(u.id) <> 15 + coalesce((select sum(e.amt) from ev e where e.user_id = u.id), 0))),
  (select string_agg(u.cs::text || '+' || app_private.pending_claims(u.id) || ' vs ' || (15 + coalesce((select sum(e.amt) from ev e where e.user_id = u.id), 0)), ', ')
   from public.users u where u.id between pg_temp.u(8001) and pg_temp.u(8012)));
select pg_temp.check('H: a bakery or golden-cap +$1 is never banked ("save for next month" does not exist), and a refused trade took no points',
  not exists (select 1 from public.limit_sure_events e where e.kind = 'banked' and e.reason in ('bakery', 'cap'))
  and (select count(*) from public.limit_sure_events e where e.kind = 'bump' and e.reason = 'bakery' and e.user_id between pg_temp.u(8001) and pg_temp.u(8012))
      = (select count(*) from public.pandesal_ledger g where g.kind = 'spend' and g.note = 'limit' and g.user_id between pg_temp.u(8001) and pg_temp.u(8012))
  and (select count(*) from h_trades where r->>'ok' = 'true' and r->>'item' = 'limit')
      = (select count(*) from public.pandesal_ledger g where g.kind = 'spend' and g.note = 'limit' and g.user_id between pg_temp.u(8001) and pg_temp.u(8012)));
select pg_temp.check('H: a bakery +$1 was always claimed in the same call (nothing from the bakery is left waiting); golden-cap dollars wait for the borrower',
  not exists (select 1 from public.limit_claims c join public.bakery_trades b on b.id = c.ref where c.claimed_at is null)
  and exists (select 1 from public.limit_claims c join public.bottle_caps b on b.id = c.ref));
select pg_temp.check('H: after ' || (select count(*) from public.pandesal_ledger) || ' ledger rows no balance is below zero, every wallet equals its ledger, earned is still exactly what the points table holds',
  pg_temp.ledgers_ok()
  and not exists (select 1 from public.users u where u.id between pg_temp.u(8001) and pg_temp.u(8012)
                  and app_private.pandesal_earned_units(u.id) <> (select sum(e.delta) from public.trust_point_events e where e.user_id = u.id)));
select pg_temp.sw('limit_claims', 'off');
select pg_temp.sw('pandesal_economy', '{}');

-- ════ I. the economy: three kinds of player over 30 days, default settings, each of the four games ════════
-- Each: plays all 3 plays every day of ONE game, scores drawn in the prototype's bands for that game (casual /
-- quick / very fast). Twice: at launch (rivals from the settings) and once real scores drive the rivals.
-- The Bamboo Munch players also feed every day, pass the weekly lesson, repay one loan on time in the month
-- (a counted one), peel its cap and claim every reward: their NET is the whole month. Everyone starts with
-- 20 to spend. Reported in the information row; the bounds checked are the targets.
create temp table sim (phase text, who int, game text, kind text, lo int, hi int);
insert into sim
select ph.phase, 9000 + ph.o * 100 + gm.o * 10 + k.o, gm.game, k.kind, k.lo, k.hi
from (values ('launch', 0), ('real', 1)) ph(phase, o),
     (values ('bamboo', 0), ('bite', 1), ('tug', 2), ('bangka', 3)) gm(game, o),
     lateral (select * from (values
       ('bamboo', 'casual', 1, 55, 65), ('bamboo', 'quick', 2, 75, 90), ('bamboo', 'very fast', 3, 95, 110),
       ('bite', 'casual', 1, 10, 16), ('bite', 'quick', 2, 18, 24), ('bite', 'very fast', 3, 26, 31),
       ('tug', 'casual', 1, 20, 26), ('tug', 'quick', 2, 30, 38), ('tug', 'very fast', 3, 42, 50),
       ('bangka', 'casual', 1, 55, 65), ('bangka', 'quick', 2, 75, 90), ('bangka', 'very fast', 3, 95, 110)) v(game, kind, o, lo, hi)
       where v.game = gm.game) k;
select pg_temp.mk(who) from sim; select pg_temp.prove(who, 2) from sim;
select pg_temp.points(who, 20) from sim;
create temp table sim_plays (who int, day int, place int, payout int, premium int, source text);
do $$
declare
  s record; d int; i int; t0 timestamptz; r jsonb; f jsonb; v_score int; c record; w record; ph text; v_secs int;
begin
  -- Deterministic (review SHOULD 9): every draw comes from random() under this seed, the game seeds are passed
  -- in, and the caps' draws use a random_unit that reads random() for this run only (restored below).
  create or replace function app_private.random_unit() returns numeric language sql volatile set search_path to '' as $f$ select random()::numeric $f$;
  perform setseed(0.777);
  foreach ph in array array['launch', 'real'] loop
    -- (real phase: three players a game, one score per person a day = 21 person-days a week, so the run
    -- lowers real_after_plays to 15 for the real rivals to take over after the first days)
    perform pg_temp.sw('pandesal_economy', case when ph = 'launch' then '{"games": {"real_after_plays": 100000}}' else '{"games": {"real_after_plays": 15}}' end);
    for d in 0..29 loop
      for s in select * from sim where phase = ph order by who loop
        t0 := timestamptz '2027-04-05 08:00+08' + d * interval '1 day' + (case when ph = 'real' then interval '60 days' else interval '0' end);
        perform app_private.pandesal_sync(pg_temp.u(s.who), t0);
        if s.game = 'bamboo' then
          perform app_private.feed_moodeng_at(pg_temp.u(s.who), t0);
          if d = 20 then
            perform pg_temp.repay(900000 + s.who, s.who, t0 - interval '20 days', t0 + interval '1 hour', 'full');
          end if;
          if d % 7 = 1 then
            r := app_private.lesson_week_at(pg_temp.u(s.who), t0 + interval '2 hours');
            if r->>'attempt' is not null then
              perform app_private.lesson_answer_at(pg_temp.u(s.who), (r->>'attempt')::uuid,
                (select array_agg(p.correct order by o.ord) from unnest(array(select (q->>'id')::int from jsonb_array_elements(r->'questions') q)) with ordinality o(id, ord)
                 join public.pace_quiz_questions p on p.id = o.id), t0 + interval '2 hours 1 minute');
            end if;
          end if;
        end if;
        for i in 1..3 loop
          r := app_private.game_start_at(pg_temp.u(s.who), s.game, 'sim', t0 + interval '3 hours' + i * interval '3 minutes', floor(random() * 2147483647)::int);
          if (r->>'ok')::boolean then
            v_score := s.lo + floor(random() * (s.hi - s.lo + 1))::int;
            v_secs := (r->>'duration_s')::int + 3;
            f := app_private.game_finish_at(pg_temp.u(s.who), (r->>'session')::uuid, v_score, null, t0 + interval '3 hours' + i * interval '3 minutes' + v_secs * interval '1 second');
            insert into sim_plays values (s.who, d, (f->>'place')::int, (f->>'payout')::int, (f->>'premium')::int,
              (select rivals_source from public.game_plays where id = (r->>'session')::uuid));
          else
            insert into sim_plays values (s.who, d, null, 0, 0, r->>'reason');
          end if;
        end loop;
        if s.game = 'bamboo' then
          perform app_private.caps_sync(pg_temp.u(s.who), t0 + interval '4 hours');
          for c in select b.id from public.bottle_caps b where b.user_id = pg_temp.u(s.who) and b.peeled_at is null loop
            perform app_private.peel_cap_at(pg_temp.u(s.who), c.id, t0 + interval '4 hours 1 minute');
          end loop;
          for w in select x.id from public.pandesal_rewards x where x.user_id = pg_temp.u(s.who) and x.claimed_at is null loop
            perform app_private.claim_pandesal_at(pg_temp.u(s.who), w.id, t0 + interval '5 hours');
          end loop;
        end if;
      end loop;
    end loop;
  end loop;
  perform pg_temp.sw('pandesal_economy', '{}');
  execute (select def from ru);
end $$;
create temp table sim_out as
  select s.phase, s.game, s.kind, s.who,
    (select count(*) from sim_plays p where p.who = s.who and p.place is not null) as plays,
    (select count(*) from sim_plays p where p.who = s.who and p.place is null) as not_played,
    (select round(avg(p.place), 2) from sim_plays p where p.who = s.who and p.place is not null) as avg_place,
    (select coalesce(sum(-g.delta), 0) / 1000000 from public.pandesal_ledger g where g.user_id = pg_temp.u(s.who) and g.kind = 'game_entry') as entries,
    (select coalesce(sum(g.delta), 0) / 1000000 from public.pandesal_ledger g where g.user_id = pg_temp.u(s.who) and g.kind = 'game_payout') as payouts,
    (select coalesce(sum(g.delta), 0) / 1000000 from public.pandesal_ledger g where g.user_id = pg_temp.u(s.who) and g.kind = 'claim') as feed_claims,
    (select coalesce(sum(g.delta), 0) / 1000000 from public.pandesal_ledger g where g.user_id = pg_temp.u(s.who) and g.kind = 'earn') as repay_earn,
    (select coalesce(sum(g.delta), 0) / 1000000 from public.pandesal_ledger g where g.user_id = pg_temp.u(s.who) and g.kind = 'cap') as caps,
    (select w.balance / 1000000 - 20 from public.pandesal_wallets w where w.user_id = pg_temp.u(s.who)) as total,
    (select max(x.net) from (select sum(p.payout + p.premium - p.entry) / 1000000 as net from public.game_plays p where p.user_id = pg_temp.u(s.who) group by p.play_day) x) as best_day
  from sim s;
select pg_temp.check('I economy: the real phase really plays against rivals made from real scores (after its first week)',
  (select count(*) filter (where source = 'real') > 0.9 * count(*) from sim_plays p join sim s on s.who = p.who where s.phase = 'real' and p.day >= 7 and p.place is not null),
  (select string_agg(distinct source, ',') from sim_plays p join sim s on s.who = p.who where s.phase = 'real'));
select pg_temp.check('I economy: nobody goes negative from playing (in any game, against either kind of rival), and no day''s net from games passes the cap (10)',
  (select bool_and(payouts - entries >= 0) and bool_and(best_day <= 10) and bool_and(plays = 90) from sim_out),
  (select string_agg(phase || '/' || game || '/' || kind || ' ' || round(payouts - entries) || ' best day ' || round(best_day), ', ') from sim_out where payouts - entries < 0 or best_day > 10 or plays <> 90));
select pg_temp.check('I economy targets (whole month, Bamboo players; +$1 = ' || app_private.bakery_price('limit') || ', a tier-2 month allows 3 = ' || 3 * app_private.bakery_price('limit') || '): casual about +30 to +60, quick about +80 to +110, very fast at most +200',
  (select bool_and(case kind when 'casual' then total between 20 and 80 when 'quick' then total between 60 and 120 else total <= 200 end) from sim_out where game = 'bamboo'),
  (select string_agg(phase || '/' || kind || ' ' || round(total), ', ' order by who) from sim_out where game = 'bamboo'));
select pg_temp.check('I economy: no game is a clearly better farm: for each kind of player the games'' monthly nets are within 45 of each other',
  (select bool_and(spread <= 45) from (select phase, kind, max(payouts - entries) - min(payouts - entries) as spread from sim_out group by phase, kind) x),
  (select string_agg(phase || '/' || kind || ' ' || round(spread), ', ') from (select phase, kind, max(payouts - entries) - min(payouts - entries) as spread from sim_out group by phase, kind) x));
insert into results select 'I economy table (information)', true,
  (select string_agg(format('%s | %s | %s | avg place %s | game net %s | best day %s', phase, game, kind, avg_place, round(payouts - entries), round(best_day))
     || case when game = 'bamboo' then format(' | feed +%s, repayment +%s, cap +%s | MONTH NET %s = %s x the +$1 price', round(feed_claims), round(repay_earn), round(caps), round(total), round(total::numeric / app_private.bakery_price('limit'), 1)) else '' end,
     E'\n' order by who) from sim_out);

-- ════ J. grants, row level security, and what a borrower can see ═══════════════════════════════════════
create temp table pe_tables as select unnest(array['pandesal_wallets', 'pandesal_ledger', 'pandesal_rewards', 'voucher_cutovers', 'voucher_grandfathered',
  'bakery_trades', 'game_plays', 'moodeng_feeds', 'repay_jars', 'repay_jar_ticks', 'lesson_attempts', 'bottle_caps', 'feed_reminders', 'tansan_events', 'pandesal_spin_tickets']) as t;
select pg_temp.check('J: every new table has row level security on, no policy, and no privilege at all for anon or authenticated',
  (select bool_and(c.relrowsecurity) and count(*) = 15 from pe_tables p join pg_class c on c.oid = ('public.' || p.t)::regclass)
  and not exists (select 1 from pg_policy pol join pe_tables p on pol.polrelid = ('public.' || p.t)::regclass)
  and not exists (select 1 from pe_tables p, unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) a
                  where has_table_privilege(r, 'public.' || p.t, a)),
  (select string_agg(p.t || '/' || r || '/' || a, ' ') from pe_tables p, unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) a
   where has_table_privilege(r, 'public.' || p.t, a)));
select pg_temp.check('J: the two measurement views give nothing to anon or authenticated',
  not has_table_privilege('authenticated', 'public.user_engagement', 'select') and not has_table_privilege('anon', 'public.user_engagement', 'select')
  and not has_table_privilege('authenticated', 'public.loan_engagement', 'select') and not has_table_privilege('anon', 'public.loan_engagement', 'select'));
create temp table pe_fns as
  select p.oid, n.nspname, p.proname, p.prosecdef, p.provolatile, p.proconfig, pg_get_functiondef(p.oid) as src
  from (select * from pg_proc where prokind = 'f' and pronamespace in ('app_private'::regnamespace, 'public'::regnamespace) offset 0) p
  join pg_namespace n on n.oid = p.pronamespace
  where p.proname ~ '^(pe_|pandesal_|bakery_|game_(start|finish|board|cfg|my_median|rivals_at|rival_paces|net_today|plays_left|faster_than|abandon|return|sweep)|games_(cfg|view_at)|tansan_event|screen_event|voucher_(mode_for|cutover|spins_before|claims_pandesal_gate|reward_is_pandesal)|vouchers_left|my_pandesal|claim_pandesal|admin_voucher_rewards_cutover|my_caps|peel_cap|caps_|hub_|feed_|jar_|repay_jar_|lesson_|play_days_week|engagement_signals|admin_pandesal)'
    and p.proname not in ('pandesal_total', 'pandesal_for_luck', 'pandesal_luck_bonus', 'voucher_milestone_reached');
select pg_temp.check('J: ' || count(*) || ' functions; every one has search_path '''' and is SECURITY DEFINER, except pure helpers that read no table',
  count(*) > 80 and bool_and(proconfig @> array['search_path=""'])
  and bool_and(prosecdef or (provolatile = 'i' and src !~* 'from public\.|from app_private\.|into public\.')),
  string_agg(proname, ',') filter (where not (proconfig @> array['search_path=""']) or not (prosecdef or (provolatile = 'i' and src !~* 'from public\.|into public\.')))) from pe_fns;
select pg_temp.check('J: nothing in app_private can be run by anon or authenticated; the service-only functions neither',
  not exists (select 1 from pe_fns f, unnest(array['anon', 'authenticated']) r where f.nspname = 'app_private' and has_function_privilege(r, f.oid, 'execute'))
  and not exists (select 1 from pe_fns f, unnest(array['anon', 'authenticated']) r
                  where f.proname in ('feed_reminder_candidates', 'feed_reminder_claim', 'admin_voucher_rewards_cutover', 'pandesal_retention_sweep') and has_function_privilege(r, f.oid, 'execute'))
  and (select bool_and(has_function_privilege('service_role', f.oid, 'execute')) from pe_fns f where f.proname in ('feed_reminder_candidates', 'feed_reminder_claim', 'admin_voucher_rewards_cutover', 'pandesal_retention_sweep')),
  (select string_agg(f.proname, ',') from pe_fns f where f.nspname = 'app_private' and has_function_privilege('authenticated', f.oid, 'execute')));
select pg_temp.check('J: the 18 borrower functions (and the admin read) can be run by authenticated and not by anon',
  (select count(*) = 19 from pe_fns f where f.nspname = 'public' and f.proname in ('screen_event', 'my_pandesal', 'claim_pandesal', 'bakery_shelf', 'bakery_trade', 'my_caps', 'peel_cap',
     'game_start', 'game_finish', 'game_abandon', 'tansan_event', 'game_board', 'hub_state', 'feed_moodeng', 'repay_jar_set', 'repay_jar_tick', 'lesson_week', 'lesson_answer', 'admin_pandesal')
     and has_function_privilege('authenticated', f.oid, 'execute') and not has_function_privilege('anon', f.oid, 'execute')));
select pg_temp.check('J: every borrower function takes its caller from auth.uid(): none has a user id argument',
  not exists (select 1 from pe_fns f where f.nspname = 'public' and f.proname not in ('admin_pandesal', 'feed_reminder_claim', 'admin_voucher_rewards_cutover', 'pandesal_retention_sweep')
              and pg_get_function_identity_arguments(f.oid) ~* 'p_user'));
select pg_temp.check('J: no trigger of the Pandesal economy on loans, on the points tables or on the limit tables; exactly two: the voucher gate on voucher_claims and the spin gate on spins (only when a voucher is linked)',
  (select count(*) = 2 and count(*) filter (where tgrelid = 'public.voucher_claims'::regclass) = 1 and count(*) filter (where tgrelid = 'public.spins'::regclass) = 1
   from pg_trigger t join pg_proc p on p.oid = t.tgfoid where not t.tgisinternal and p.oid in (select oid from pe_fns))
  and (select pg_get_triggerdef(t.oid) ~* 'before update of voucher_claim_id' from pg_trigger t where t.tgname = 'zz_pandesal_spin_gate'));
-- through the real grants, as a signed-in borrower with everything on
select pg_temp.sw('limit_claims', 'off');
set role authenticated;
select pg_temp.as_user(pg_temp.u(601));
create temp table j_live as select
  public.my_pandesal() as mine, public.bakery_shelf() as shelf, public.bakery_trade('cake') as trade, public.my_caps() as caps,
  public.game_board('bamboo') as board, public.hub_state() as hub, public.feed_moodeng() as feed, public.lesson_week() as lesson,
  public.screen_event('{"kind": "screen_time", "screen": "bakery", "ms": 4200}'::jsonb) as ev;
create temp table j_game as select public.game_start('tug', 'android-chrome') as s;
create temp table j_fin as select public.game_finish(((select s from j_game)->>'session')::uuid, 5) as f;
select pg_temp.as_user(null);
create temp table j_anon (code text);
do $$
declare v text := 'ok';
begin
  begin perform public.my_pandesal(); exception when others then v := sqlstate; end;
  insert into j_anon values (v);
end $$;
reset role;
select pg_temp.check('J live: as a signed-in borrower every call answers through its grant (finishing a race at once is "early"); with no user it raises 28000',
  (select mine->>'ok' = 'true' and shelf->>'ok' = 'true' and trade->>'reason' = 'unknown_item' and caps->>'ok' = 'true' and board->>'ok' = 'true'
          and hub->>'ok' = 'true' and feed->>'ok' = 'true' and lesson->>'ok' = 'true' and ev = '{"ok": true}'::jsonb from j_live)
  and (select s->>'ok' = 'true' from j_game) and (select f = '{"ok": false, "reason": "early", "entry_refunded": true}'::jsonb from j_fin)
  and (select code = '28000' from j_anon),
  (select mine::text || shelf::text || hub::text from j_live) || (select s::text from j_game) || (select f::text from j_fin) || (select code from j_anon));
select pg_temp.check('J live: no answer carries a tier, a tier name, a chance or another person''s id',
  (select bool_and(v::text !~* 'tier|"group"|"g[1-5]"|\m(starter|core|growth|prime)\M|no loan|pct|percent|chance|odds|"roll"')
          and bool_and(replace(v::text, pg_temp.u(601)::text, '') !~ '00000000-0000-0000-0000-0000000')
   from j_live, unnest(array[mine, shelf, trade, caps, board, hub, feed, lesson, (select s from j_game), (select f from j_fin)]) v),
  (select string_agg(v::text, ' ') from j_live, unnest(array[mine, shelf, hub]) v where v::text ~* 'tier|"group"|"g[1-5]"|starter|core|growth|prime|pct|percent|chance|odds'));
-- the admin read
insert into public.admin_users (user_id, active) values (pg_temp.u(699), true) on conflict do nothing;
set role authenticated;
select pg_temp.as_user(pg_temp.u(699));
create temp table j_admin as select public.admin_pandesal(pg_temp.u(601)) as a;
select pg_temp.as_user(pg_temp.u(601));
create temp table j_admin2 (code text);
do $$
declare v text := 'ok';
begin
  begin perform public.admin_pandesal(pg_temp.u(601)); exception when others then v := sqlstate; end;
  insert into j_admin2 values (v);
end $$;
reset role;
select pg_temp.check('J admin_pandesal: balances, ledger tail, claims, caps, plays, trades, feed, jar, lessons for the team; a borrower gets 42501; it writes nothing',
  (select a ? 'earned' and a ? 'to_spend' and jsonb_array_length(a->'ledger') > 0 and a ? 'caps' and a ? 'plays' and a ? 'trades' and a->'feed' ? 'streak'
          and jsonb_array_length(a->'jar') = 1 and jsonb_array_length(a->'lessons') >= 2 from j_admin)
  and (select code = '42501' from j_admin2)
  and (select provolatile = 's' from pg_proc where proname = 'admin_pandesal'), (select a::text from j_admin));
-- measurement
select pg_temp.check('J measurement: user_engagement has one row per person with their plays, caps, feeds, jar ticks, lessons, trades and claims',
  (select game_starts = 12 and game_finishes = 5 and game_rejected = 7 from public.user_engagement where user_id = pg_temp.u(501))
  and (select feed_days >= 9 and feed_best_streak = 7 and jar_ticks = 3 and lessons_passed = 1 and lesson_tries = 2 and pandesal_claims = 1 from public.user_engagement where user_id = pg_temp.u(601))
  and (select trades = 3 and trades_limit = 2 and trades_refused >= 5 and pandesal_spent = 75 from public.user_engagement where user_id = pg_temp.u(301))
  and (select count(*) from public.user_engagement) = (select count(*) from public.users),
  (select to_jsonb(x)::text from public.user_engagement x where user_id = pg_temp.u(601)));
select pg_temp.check('J measurement: loan_engagement has one row per funded loan (what they did between funding and repayment) and joins loan_behaviour on loan_id',
  (select count(*) from public.loan_engagement) = (select count(*) from public.loans where funded_at is not null)
  and (select jar_ticks = 3 and lessons_passed = 1 from public.loan_engagement where loan_id = pg_temp.l(6001))
  and (select count(*) = 1 from public.loan_behaviour b left join public.loan_engagement e using (loan_id) left join public.user_engagement u on u.user_id = b.user_id
       where b.loan_id = pg_temp.l(6001) and e.jar_ticks = 3 and u.feed_best_streak = 7),
  (select to_jsonb(x)::text from public.loan_engagement x where loan_id = pg_temp.l(6001)));

select name as info, detail from results where name like '%(information)%';
select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- PART 1: stand-ins for the live schema this sits on, loaded AFTER the release chain's stand-ins and BEFORE
-- the migrations.
-- Stand-ins for the LIVE points / voucher schema the Pandesal economy sits on (tables as the migrations
-- left them; functions copied verbatim from their migrations by pandesal/extract.py).
create table if not exists public.trust_point_events (
  id bigserial primary key, user_id uuid not null, event_type text not null, delta bigint not null,
  source_type text not null, source_id uuid not null, created_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb);
create unique index if not exists trust_point_events_unique_event on public.trust_point_events (user_id, source_type, source_id, event_type);
create table if not exists public.user_trust_points (
  user_id uuid primary key, points_total bigint not null default 0, updated_at timestamptz not null default now(), last_event_id bigint);
alter table public.user_trust_points add column if not exists last_event_id bigint, add column if not exists updated_at timestamptz not null default now();
alter table public.trust_point_events add column if not exists metadata jsonb not null default '{}'::jsonb, add column if not exists created_at timestamptz not null default now();
create table if not exists public.voucher_claims (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, reward text not null, friend_referral_id uuid,
  amount_php numeric(10, 2) not null, full_name text not null, mobile text not null, email text,
  status text not null default 'pending', admin_note text, sent_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  brand text not null default 'food', received_at timestamptz, receipt_issue_at timestamptz,
  constraint voucher_claims_status check (status in ('pending', 'sent', 'rejected')));
create table if not exists public.voucher_codes (id uuid primary key default gen_random_uuid(), claim_id uuid, code text, created_at timestamptz not null default now());
create table if not exists app_private.voucher_blocked_users (user_id uuid primary key);
alter table public.users add column if not exists username text, add column if not exists display_name text,
  add column if not exists email text, add column if not exists messenger_psid text, add column if not exists facebook_name text,
  add column if not exists facebook_contact text, add column if not exists messenger_verified_at timestamptz,
  add column if not exists whatsapp_number text, add column if not exists is_test boolean default false,
  add column if not exists user_role text, add column if not exists preferred_locale text;
alter table public.friend_referrals add column if not exists created_at timestamptz not null default now();
alter table public.users add column if not exists account_status text default 'active', add column if not exists ghosted_at timestamptz,
  add column if not exists blocked_for_good_at timestamptz;
drop function if exists app_private.loan_reward_from_at(public.loans);
create table if not exists auth.users (id uuid primary key, phone text);
drop function if exists private.award_trust_points(uuid, text, uuid, text, bigint, jsonb);
create or replace function private.award_trust_points(
  user_id_input uuid,
  source_type_input text,
  source_id_input uuid,
  event_type_input text,
  delta_input bigint,
  metadata_input jsonb default '{}'::jsonb
)
returns table(applied boolean, event_id bigint, points_total bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted_event_id bigint;
  existing_event_id bigint;
  updated_total bigint;
begin
  insert into public.trust_point_events (user_id, event_type, delta, source_type, source_id, metadata)
  values (user_id_input, event_type_input, delta_input, source_type_input, source_id_input, coalesce(metadata_input, '{}'::jsonb))
  on conflict (user_id, source_type, source_id, event_type) do nothing
  returning id into inserted_event_id;

  if inserted_event_id is not null then
    insert into public.user_trust_points (user_id, points_total, updated_at, last_event_id)
    values (user_id_input, delta_input, now(), inserted_event_id)
    on conflict (user_id) do update
      set points_total = public.user_trust_points.points_total + excluded.points_total,
          updated_at = now(),
          last_event_id = excluded.last_event_id;
  else
    select tpe.id
    into existing_event_id
    from public.trust_point_events as tpe
    where tpe.user_id = user_id_input
      and tpe.source_type = source_type_input
      and tpe.source_id = source_id_input
      and tpe.event_type = event_type_input;

    insert into public.user_trust_points (user_id, points_total, updated_at)
    values (user_id_input, 0, now())
    on conflict (user_id) do nothing;
  end if;

  select utp.points_total
  into updated_total
  from public.user_trust_points as utp
  where utp.user_id = user_id_input;

  return query
    select inserted_event_id is not null,
      coalesce(inserted_event_id, existing_event_id),
      coalesce(updated_total, 0);
end;
$$;

create or replace function private.award_repayment_pandesal(p_loan_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loan public.loans;
  v_paid_at timestamptz;
  v_streak int := 0;
  v_bonus bigint;
  prior public.loans;
begin
  select * into v_loan from public.loans where id = p_loan_id;
  if v_loan.id is null or v_loan.borrower_user_id is null or not app_private.is_loan_repaid_on_time(v_loan) then
    return;
  end if;

  perform private.award_trust_points(
    v_loan.borrower_user_id, 'loan_repayment', v_loan.id, 'on_time_repayment', 10000000,
    jsonb_build_object('loan_id', v_loan.id, 'reason', 'On-time repayment')
  );

  -- Count consecutive on-time repayments ending at this one (newest first), stopping at the first late one.
  v_paid_at := coalesce(v_loan.repaid_at, v_loan.updated_at);
  for prior in
    select l.*
    from public.loans l
    where l.borrower_user_id = v_loan.borrower_user_id
      and app_private.is_loan_fully_repaid(l)
      and coalesce(l.repaid_at, l.updated_at) <= v_paid_at
    order by coalesce(l.repaid_at, l.updated_at) desc, l.id desc
  loop
    exit when not app_private.is_loan_repaid_on_time(prior);
    v_streak := v_streak + 1;
  end loop;

  v_bonus := case v_streak when 3 then 15000000 when 5 then 25000000 when 10 then 50000000 else null end;
  if v_bonus is not null then
    perform private.award_trust_points(
      v_loan.borrower_user_id, 'loan_repayment', v_loan.id, 'on_time_streak_' || v_streak, v_bonus,
      jsonb_build_object('loan_id', v_loan.id, 'streak', v_streak, 'reason', v_streak || ' on-time repayments in a row')
    );
  end if;
end;
$$;

create or replace function private.award_repayment_pandesal_from_loan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.award_repayment_pandesal(new.id);
  return new;
end;
$$;

create or replace function app_private.pandesal_total(p_user_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select points_total from public.user_trust_points where user_id = p_user_id), 0) / 1000000.0;
$$;

create or replace function app_private.tier_voucher(p_reward text, out min_pandesal numeric, out amount_php numeric)
language sql
immutable
set search_path = ''
as $$
  select v.min_pandesal, v.amount_php
  from (values ('tier_rising', 60::numeric, 50::numeric), ('tier_prime', 200, 100), ('tier_apex', 400, 150)) as v(reward, min_pandesal, amount_php)
  where v.reward = p_reward;
$$;

drop trigger if exists award_repayment_pandesal_on_loans on public.loans;
create trigger award_repayment_pandesal_on_loans
  after insert or update of repayment_status, repaid_amount, total_repayment_amount, repaid_at, refunded_at
  on public.loans for each row when (new.repayment_status::text = 'Paid')
  execute function private.award_repayment_pandesal_from_loan();
CREATE OR REPLACE FUNCTION app_private.loan_day_end(p_day date, p_zone text)
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  select (p_day + 1)::timestamp
    at time zone (case when app_private.is_usable_timezone(p_zone) then p_zone else 'Asia/Manila' end);
$$;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active) $$;
-- The chain's stand-ins create cut-down copies of tables that later migrations of the same chain create in full
-- ("create table if not exists" then keeps the cut-down one). The Pandesal economy calls the real functions on
-- them, so the cut-down copies go and the migrations create the real tables.
drop table if exists public.game_lucky_tries, public.chomp_sessions, public.pace_quiz_attempts, public.pace_quest_completions, public.pace_level_history cascade;
\endif
