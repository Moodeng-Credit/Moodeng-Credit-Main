-- Behaviour tests for 20261201090000_voucher_mode_copy, on ONE throwaway database: the stand-ins and migrations
-- of pandesal_economy.test.sql (same order), plus 20261115140000_moo_affiliate_for_everyone (the live affiliate
-- swap: submit_voucher_claim, affiliate_voucher_available) before the release, then 20261201090000 last; then this
-- file with -v run_tests=1. Expected final line: "N/N passed". Everyone here is made up (numbered ids).
-- Also the rule the app's words rest on (section E): in pandesal mode an EARLY repayment (before the loan's halfway
-- day) still gets the ordinary on-time Pandesal (+10 earned), but no streak reward (no "to claim" row, no streak step).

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
create or replace function pg_temp.mk(n int) returns void language sql as $$
  insert into public.users (id, cs, monthly_income, income_type, created_at, loan_access_status, credit_progression_paused)
  values (pg_temp.u(n), 15, '10_14k', 'full-time', '2026-11-10+07', 'approved', false) $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
-- A $2 still owed for a friend (as queue_interest_refunds writes it).
create or replace function pg_temp.owed(n int, p_ref int) returns void language sql as $$
  insert into public.interest_refunds (id, user_id, friend_referral_id, kind, status, interest_usd, amount_usd)
  values (pg_temp.l(p_ref), pg_temp.u(n), pg_temp.l(p_ref + 100), 'cash', 'pending', 2, 2) $$;
-- The affiliate's own call to swap that $2 for a voucher: 'ok' or the SQLSTATE + message.
create or replace function pg_temp.swap(n int, p_ref int) returns text language plpgsql as $$
declare v text := 'ok';
begin
  perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false);
  begin
    perform public.submit_voucher_claim('affiliate_payout', pg_temp.l(p_ref + 100), 'Test Person', '+63917000' || lpad(n::text, 4, '0'), 'p' || n || '@example.com');
  exception when others then v := sqlstate || ' ' || sqlerrm; end;
  return v;
end $$;

-- ════ A. vouchers mode (the default): exactly today ═══════════════════════════════════════════════════════
select pg_temp.sw('giftaway_enabled', 'true');
select pg_temp.mk(801); select pg_temp.owed(801, 1);
select pg_temp.check('A vouchers mode: the ₱250 swap is offered (affiliate_voucher_available = base answer = true)',
  app_private.affiliate_voucher_available(pg_temp.u(801)) and app_private.affiliate_voucher_available_base(pg_temp.u(801)));
create temp table a1 as select pg_temp.swap(801, 1) as v;
select pg_temp.check('A vouchers mode: the swap goes through (claim row written, the $2 marked voucher)',
  (select v = 'ok' from a1)
  and (select count(*) = 1 from public.voucher_claims where user_id = pg_temp.u(801) and reward = 'affiliate_payout' and amount_php = 250)
  and (select status = 'voucher' from public.interest_refunds where id = pg_temp.l(1)),
  (select v from a1));
select pg_temp.sw('giftaway_enabled', 'false');
select pg_temp.check('A vouchers mode: Giftaway off still means no swap (the base rule decides)',
  not app_private.affiliate_voucher_available(pg_temp.u(801)));
select pg_temp.sw('giftaway_enabled', 'true');
insert into public.users (id, cs, market, loan_access_status) values (pg_temp.u(802), 15, 'ID', 'approved');
select pg_temp.check('A vouchers mode: Indonesia still gets no swap (base rule)', not app_private.affiliate_voucher_available(pg_temp.u(802)));

-- ════ B. pandesal mode: no new affiliate voucher ═══════════════════════════════════════════════════════════
select pg_temp.sw('voucher_rewards', 'pandesal');
select pg_temp.mk(803); select pg_temp.owed(803, 3);
select pg_temp.check('B pandesal mode: the swap is not offered', not app_private.affiliate_voucher_available(pg_temp.u(803)));
create temp table b1 as select pg_temp.swap(803, 3) as v;
select pg_temp.check('B pandesal mode: submit_voucher_claim refuses it and the $2 stays owed in USDC (pending, no claim row)',
  (select v like '42501 not eligible%' from b1)
  and (select count(*) = 0 from public.voucher_claims where user_id = pg_temp.u(803))
  and (select status = 'pending' and voucher_claim_id is null from public.interest_refunds where id = pg_temp.l(3)),
  (select v from b1));
do $$
declare v text := 'ok';
begin
  begin
    insert into public.voucher_claims (user_id, reward, amount_php, full_name, mobile) values (pg_temp.u(803), 'affiliate_payout', 250, 'Test Person', '+639170000803');
  exception when others then v := sqlstate || ' ' || sqlerrm; end;
  perform pg_temp.check('B pandesal mode: the gate refuses a direct affiliate_payout row too (vouchers_closed)', v like 'P0001 vouchers_closed%', v);
end $$;
-- Even if the wrapper were bypassed: with the base answer forced true the insert is still refused, and the $2 too stays.
alter function app_private.affiliate_voucher_available(uuid) rename to avb_saved;
create function app_private.affiliate_voucher_available(p_user uuid) returns boolean language sql as $$ select true $$;
create temp table b2 as select pg_temp.swap(803, 3) as v;
select pg_temp.check('B pandesal mode: with the availability check bypassed, the trigger still refuses and the $2 stays pending',
  (select v like 'P0001 vouchers_closed%' from b2)
  and (select count(*) = 0 from public.voucher_claims where user_id = pg_temp.u(803))
  and (select status = 'pending' from public.interest_refunds where id = pg_temp.l(3)),
  (select v from b2));
drop function app_private.affiliate_voucher_available(uuid);
alter function app_private.avb_saved(uuid) rename to affiliate_voucher_available;
select pg_temp.check('B: the affiliate row written in vouchers mode before the switch is left alone',
  (select count(*) = 1 from public.voucher_claims where user_id = pg_temp.u(801) and reward = 'affiliate_payout'));

-- ════ C. test mode: only the listed people ════════════════════════════════════════════════════════════════
select pg_temp.sw('voucher_rewards', 'test');
select pg_temp.sw('voucher_rewards_test_user_ids', pg_temp.u(803)::text);
select pg_temp.mk(804); select pg_temp.owed(804, 4);
select pg_temp.check('C test mode: a listed person gets no swap, anyone else still does',
  not app_private.affiliate_voucher_available(pg_temp.u(803)) and app_private.affiliate_voucher_available(pg_temp.u(804)));
select pg_temp.check('C test mode: an unlisted person''s swap goes through', pg_temp.swap(804, 4) = 'ok');
select pg_temp.sw('voucher_rewards', 'vouchers');
select pg_temp.check('C back to vouchers: the swap is offered again (nothing was changed for good)',
  app_private.affiliate_voucher_available(pg_temp.u(803)));

-- ════ D. my_pandesal() also gives the reward amounts ═══════════════════════════════════════════════════
set role authenticated; select pg_temp.as_user(pg_temp.u(803));
create temp table d1 as select public.my_pandesal() as mine;
reset role;
select pg_temp.check('D my_pandesal: reward_amounts are the server''s numbers (10 / 15 / 25, growth 200 -> 50, 400 -> 75), the rest unchanged',
  (select mine->'reward_amounts' = '{"first_on_time": 10, "streak_3": 15, "streak_5": 25, "grow": [{"at": 200, "amount": 50}, {"at": 400, "amount": 75}],
                                     "spin": {"grab100": 50, "food50": 25, "locked50": 25}}'::jsonb
     and not mine ? 'voucher_cutover_at'
     and mine - 'reward_amounts' = app_private.my_pandesal_at(pg_temp.u(803), now()) from d1),
  (select mine::text from d1));
select pg_temp.sw('pandesal_economy', '{"rewards": {"tier_prime": 60}}');
set role authenticated; select pg_temp.as_user(pg_temp.u(803));
create temp table d2 as select public.my_pandesal() as mine;
reset role;
select pg_temp.check('D my_pandesal: a changed setting shows (the 200 row: 60), and no answer names a level or tier',
  (select mine->'reward_amounts'->'grow'->0 = '{"at": 200, "amount": 60}'::jsonb
     and mine::text !~* 'tier|\m(starter|core|growth|prime|apex|rising)\M' from d2), (select mine::text from d2));
select pg_temp.sw('pandesal_economy', '{}');
do $$
declare v text := 'ok';
begin
  perform set_config('request.jwt.claim.sub', '', false);
  begin perform public.my_pandesal(); exception when others then v := sqlstate; end;
  perform pg_temp.check('D my_pandesal: still refuses a call with no user (28000)', v = '28000', v);
end $$;
select pg_temp.check('D grants: anon cannot call my_pandesal, nobody but the owner can call the helpers',
  not has_function_privilege('anon', 'public.my_pandesal()', 'execute')
  and has_function_privilege('authenticated', 'public.my_pandesal()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.voucher_mode_reward_amounts()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.voucher_mode_cutover_at(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.affiliate_voucher_available(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.affiliate_voucher_available_base(uuid)', 'execute'));

-- ════ E. the rule behind the app's words: an early repayment in pandesal mode ════════════════════════════
select pg_temp.sw('voucher_rewards', 'pandesal');
select pg_temp.sw('pandesal_spend', 'on');
select pg_temp.mk(811); select pg_temp.mk(812);
select public.admin_voucher_rewards_cutover();
-- 811 repays on day 2 of a 30-day loan (before halfway); 812 repays on day 20 (second half). Both on time.
insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, loan_status, funded_at, created_at, due_date, limit_when_requested)
values (pg_temp.l(811), pg_temp.u(811), 15, 16.5, 'Lent', now() - interval '2 days', now() - interval '2 days', now() + interval '28 days', 15),
       (pg_temp.l(812), pg_temp.u(812), 15, 16.5, 'Lent', now() - interval '20 days', now() - interval '20 days', now() + interval '10 days', 15);
update public.loans set repayment_status = 'Paid', repaid_at = now() - interval '1 minute', repaid_amount = total_repayment_amount,
  updated_at = now() - interval '1 minute' where id in (pg_temp.l(811), pg_temp.l(812));
set role authenticated; select pg_temp.as_user(pg_temp.u(811));
create temp table e0 as select public.my_pandesal() as mine;
reset role;
select pg_temp.check('E my_pandesal: after the cutover it gives the caller''s own cutover moment (Moo-Spin prizes before it stay vouchers)',
  (select (mine->>'voucher_cutover_at')::timestamptz = (select c.at from public.voucher_cutovers c where c.user_id = pg_temp.u(811)) from e0),
  (select mine::text from e0));
create temp table e1 as select n, app_private.my_pandesal_at(pg_temp.u(n), now()) as mine,
  (select count(*) from public.trust_point_events e where e.user_id = pg_temp.u(n) and e.event_type = 'on_time_repayment') as on_time_events,
  (select current_streak from app_private.repay_streak(pg_temp.u(n))) as streak
  from (values (811), (812)) v(n);
select pg_temp.check('E early repayment, pandesal mode: the usual on-time Pandesal still lands (+10 earned and to spend)',
  (select on_time_events = 1 and mine->>'earned' = '10' and mine->>'to_spend' = '10' from e1 where n = 811), (select mine::text from e1 where n = 811));
select pg_temp.check('E early repayment, pandesal mode: but no streak reward (no first-on-time Pandesal to claim, streak 0)',
  (select mine->'claims' = '[]'::jsonb and streak = 0 from e1 where n = 811), (select mine::text || ' streak ' || streak from e1 where n = 811));
select pg_temp.check('E second-half repayment, pandesal mode: +10 earned AND the first-on-time reward to claim (10), streak 1',
  (select on_time_events = 1 and mine->'claims'->0->>'kind' = 'first_on_time' and mine->'claims'->0->>'amount' = '10' and streak = 1 from e1 where n = 812),
  (select mine::text || ' streak ' || streak from e1 where n = 812));

-- Run twice (scratchpad runner --twice applies every migration twice back to back): still one of each.
select pg_temp.check('F one wrapper, one base, one trigger (also after the file ran twice)',
  (select count(*) = 1 from pg_proc where proname = 'affiliate_voucher_available_base')
  and (select count(*) = 1 from pg_proc where proname = 'affiliate_voucher_available')
  and (select count(*) = 1 from pg_trigger where tgname = 'zz_voucher_mode_affiliate_gate')
  and (select prosrc like '%affiliate_voucher_available_base%' from pg_proc where proname = 'affiliate_voucher_available')
  and (select prosrc not like '%affiliate_voucher_available_base%' from pg_proc where proname = 'affiliate_voucher_available_base'));

select * from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- Stand-ins for what 20261115140000_moo_affiliate_for_everyone alters (live tables, made up minimal here): the
-- referral claims list. Everything else comes from pandesal_economy.test.sql's part 1 and the chain.
create table if not exists public.referral_claims (
  id uuid primary key default gen_random_uuid(), referral_code_id uuid not null, owner_user_id uuid, matched_user_id uuid,
  friend_name text, friend_contact text, status text not null default 'pending', created_at timestamptz not null default now());
-- interest_refunds as 20261122200000_shark_fighter_friend_rewards leaves it (kind) and the voucher link.
alter table public.interest_refunds add column if not exists kind text not null default 'cash';
alter table public.interest_refunds add column if not exists voucher_claim_id uuid;
alter table public.interest_refunds add column if not exists updated_at timestamptz not null default now();
\endif
