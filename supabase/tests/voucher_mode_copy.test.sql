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

-- A tier with the proof it needs and a repaid loan (as pandesal_economy.test.sql does).
create or replace function pg_temp.prove(n int, p_tier int) returns void language plpgsql as $$
begin
  update public.users set monthly_income = case p_tier when 1 then 'under_10k' when 2 then '10_14k' else '20_25k' end where id = pg_temp.u(n);
end $$;
create or replace function pg_temp.repay(p_loan int, p_user int, p_funded timestamptz, p_paid timestamptz) returns void language plpgsql as $$
declare v_cs numeric;
begin
  select cs into v_cs from public.users where id = pg_temp.u(p_user);
  insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, loan_status, funded_at, created_at, due_date, limit_when_requested)
  values (pg_temp.l(p_loan), pg_temp.u(p_user), v_cs, round(v_cs * 1.1, 2), 'Lent', p_funded, p_funded, p_funded + interval '30 days', v_cs);
  update public.loans set repayment_status = 'Paid', repaid_at = p_paid, repaid_amount = total_repayment_amount, updated_at = p_paid where id = pg_temp.l(p_loan);
end $$;
create or replace function pg_temp.ledgers_ok() returns boolean language sql as $$
  select not exists (select 1 from public.pandesal_wallets w where w.balance < 0
           or w.balance <> coalesce((select sum(g.delta) from public.pandesal_ledger g where g.user_id = w.user_id), 0)) $$;
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07', backfill_done_at = timestamptz '2026-10-01 00:05:00+07';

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


-- ════ G. Moo-Spin retired for borrowers (spec 6s): the wheel is the team's only ════════════════════════
select pg_temp.mk(821); select pg_temp.mk(822);
insert into public.admin_users (user_id, active) values (pg_temp.u(822), true) on conflict (user_id) do update set active = true;
update public.telegram_bot_settings set value = (app_private.spin_default_config() || '{"mode": "on"}'::jsonb)::text where key = 'spin_wheel';
select pg_temp.check('G mode on: a borrower is off (the wheel would have let them: base answer null); the team still spins',
  app_private.spin_block_reason(pg_temp.u(821)) = 'off' and app_private.spin_block_reason_base(pg_temp.u(821)) is null
  and app_private.spin_block_reason(pg_temp.u(822)) is null);
set role authenticated; select pg_temp.as_user(pg_temp.u(821));
create temp table g1 as select public.get_spin_state(null) as st, public.answer_spin_campaign('NOPE', null) as ans;
reset role;
select pg_temp.check('G a borrower''s /spin: blocked off, no welcome ticket written, a campaign answer refused',
  (select st->>'blocked' = 'off' and ans->>'ok' = 'false' from g1)
  and not exists (select 1 from public.spin_tickets where user_id = pg_temp.u(821)), (select st::text || ans::text from g1));
update public.telegram_bot_settings set value = (app_private.spin_default_config() || '{"mode": "team"}'::jsonb)::text where key = 'spin_wheel';
select pg_temp.check('G team mode as today: the team spins, a borrower is off',
  app_private.spin_block_reason(pg_temp.u(822)) is null and app_private.spin_block_reason(pg_temp.u(821)) = 'off');

-- ════ H. the bakery sells no Moo-Spin; a bought, unspun ticket comes back once ════════════════════════
select pg_temp.sw('voucher_rewards', 'pandesal'); select pg_temp.sw('pandesal_spend', 'on'); select pg_temp.sw('bakery', 'on');
select pg_temp.mk(831); select pg_temp.mk(832);
select private.award_trust_points(pg_temp.u(831), 'loan_repayment', gen_random_uuid(), 'on_time_repayment', 60000000, '{}'::jsonb);
select private.award_trust_points(pg_temp.u(832), 'loan_repayment', gen_random_uuid(), 'on_time_repayment', 60000000, '{}'::jsonb);
set role authenticated; select pg_temp.as_user(pg_temp.u(831));
create temp table h1 as select public.bakery_shelf() as shelf, public.bakery_trade('spin', null) as trade;
reset role;
select pg_temp.check('H shelf: no Moo-Spin item, the lucky try stays; buying one is refused (not_now), nothing taken',
  (select not exists (select 1 from jsonb_array_elements(shelf->'items') i where i->>'id' = 'spin')
          and exists (select 1 from jsonb_array_elements(shelf->'items') i where i->>'id' = 'lucky')
          and trade = '{"ok": false, "reason": "not_now"}'::jsonb from h1)
  and app_private.pandesal_balance(pg_temp.u(831)) = 60000000, (select shelf::text || trade::text from h1));
-- tickets bought before the retirement (written as the old sale wrote them): 831 has one unspun, 832 one spun
do $$
declare v_t uuid; v_tr uuid; n int;
begin
  foreach n in array array[831, 832] loop
    v_tr := gen_random_uuid();
    perform app_private.pandesal_sync(pg_temp.u(n), now());
    perform app_private.pandesal_post(pg_temp.u(n), 'spend', -15000000, 'bakery_trade', v_tr, 'spin', now());
    insert into public.bakery_trades (id, user_id, item, price, ok, result, created_at) values (v_tr, pg_temp.u(n), 'spin', 15000000, true, '{"spins_ready": 1}', now());
    insert into public.spin_tickets (user_id, source, available_at, used_at, created_at)
      values (pg_temp.u(n), 'extra', now(), case when n = 832 then now() end, now()) returning id into v_t;
    insert into public.pandesal_spin_tickets (ticket_id, user_id, trade_id, created_at) values (v_t, pg_temp.u(n), v_tr, now());
  end loop;
end $$;
create temp table h2 as select app_private.moo_spin_refund_all(now()) as first, app_private.moo_spin_refund_all(now()) as again;
select pg_temp.check('H refund: the unspun ticket''s 15 Pandesal come back once (a second run gives nothing), the ticket is closed; a spun one is not refunded',
  (select first = 1 and again = 0 from h2)
  and app_private.pandesal_balance(pg_temp.u(831)) = 60000000 and app_private.pandesal_balance(pg_temp.u(832)) = 45000000
  and not exists (select 1 from public.spin_tickets where user_id = pg_temp.u(831) and used_at is null)
  and (select count(*) = 1 from public.pandesal_ledger where user_id = pg_temp.u(831) and kind = 'adjust' and delta = 15000000 and ref_type = 'moo_spin_refund')
  and pg_temp.ledgers_ok(), (select first || '/' || again from h2));
set role authenticated; select pg_temp.as_user(pg_temp.u(831));
create temp table h3 as select public.my_pandesal() as mine;
select pg_temp.as_user(pg_temp.u(832));
create temp table h4 as select public.my_pandesal() as mine;
reset role;
select pg_temp.check('H my_pandesal: the kind notice for the refunded person only ({kind: moo_spin_refund, amount: 15})',
  (select mine->'notice' = '{"kind": "moo_spin_refund", "amount": 15}'::jsonb from h3) and (select not mine ? 'notice' from h4), (select mine::text from h3));

-- ════ I. a campaign link gives one lucky try (setting campaign_lucky_try) ═══════════════════════════════
insert into public.spin_campaigns (code, title, body, question, options, answer_index)
values ('PAYDAY', 'Payday tip', 'Before you spend, put some aside.', 'What do you do first?', '["Spend it all", "Put some aside"]', 1),
       ('SECOND', 'Second tip', 'Another lesson.', null, '[]', null)
on conflict (code) do nothing;
select pg_temp.mk(841); select pg_temp.prove(841, 2);
select pg_temp.repay(8410, 841, now() - interval '20 days', now() - interval '2 days');
insert into public.users (id, cs, market, loan_access_status, created_at) values (pg_temp.u(842), 15, 'ID', 'approved', '2026-11-10+07');
create temp table i0 as select app_private.campaign_lucky_try_at(pg_temp.u(841), 'PAYDAY', 1, now(), 0.9999) as r;
select pg_temp.check('I off (the default): no try, nothing written', (select r = '{"ok": false, "reason": "off"}'::jsonb from i0)
  and not exists (select 1 from public.game_lucky_tries where user_id = pg_temp.u(841)), (select r::text from i0));
select pg_temp.sw('campaign_lucky_try', 'test'); select pg_temp.sw('campaign_lucky_try_test_user_ids', pg_temp.u(841)::text || ',' || pg_temp.u(842)::text);
set role authenticated; select pg_temp.as_user(pg_temp.u(841));
create temp table i1 as select public.spin_page_state('payday') as st, public.spin_page_state(null) as plain;
select pg_temp.as_user(pg_temp.u(822));
create temp table i1t as select public.spin_page_state('PAYDAY') as st;
reset role;
select pg_temp.check('I spin_page_state: a borrower gets the campaign (never its answer) and not the team flag; the team gets the wheel',
  (select st->>'team' = 'false' and st->'campaign'->>'code' = 'PAYDAY' and st->'campaign'->>'done' = 'false'
          and not st->'campaign' ? 'answer_index' and plain->'campaign' = 'null'::jsonb from i1)
  and (select st->>'team' = 'true' and st->'campaign' = 'null'::jsonb from i1t), (select st::text from i1));
create temp table i2 as select app_private.campaign_lucky_try_at(pg_temp.u(841), 'PAYDAY', 0, now(), 0.9999) as wrong;
create temp table i3 as select app_private.campaign_lucky_try_at(pg_temp.u(841), 'PAYDAY', 1, now(), 0.9999) as r;
select pg_temp.check('I wrong answer: refused, no try; right answer: ONE lucky try through the lucky try itself (its own view: won + luck, never a chance)',
  (select wrong = '{"ok": false, "reason": "wrong_answer"}'::jsonb from i2)
  and (select r->>'ok' = 'true' and r->>'already' = 'false' and r->'lucky' ? 'won' and r->'lucky' ? 'luck' and r::text !~* 'chance|pct|percent|odds' from i3)
  and (select count(*) = 1 from public.game_lucky_tries where user_id = pg_temp.u(841))
  and (select count(*) = 1 from public.campaign_lucky_tries where user_id = pg_temp.u(841)), (select r::text from i3));
create temp table i4 as select app_private.campaign_lucky_try_at(pg_temp.u(841), 'PAYDAY', 1, now() + interval '2 days', 0.0) as again,
  app_private.campaign_lucky_try_at(pg_temp.u(841), 'SECOND', null, now() + interval '1 minute', 0.0) as other_same_day;
select pg_temp.check('I one per person per campaign (the same answer again, no second try even days later); another campaign the same day: the lucky try''s one-a-day rule says not_now, nothing recorded',
  (select again->>'already' = 'true' and again->'lucky' = (select r->'lucky' from i3) from i4)
  and (select other_same_day = '{"ok": false, "reason": "not_now"}'::jsonb from i4)
  and (select count(*) = 1 from public.game_lucky_tries where user_id = pg_temp.u(841))
  and not exists (select 1 from public.campaign_lucky_tries where user_id = pg_temp.u(841) and campaign_code = 'SECOND'), (select again::text || other_same_day::text from i4));
select pg_temp.check('I Indonesia never (even when listed); a campaign that is over says so',
  app_private.campaign_lucky_try_at(pg_temp.u(842), 'PAYDAY', 1, now(), 0.0) = '{"ok": false, "reason": "off"}'::jsonb
  and app_private.campaign_lucky_try_at(pg_temp.u(841), 'GONE', 1, now(), 0.0) = '{"ok": false, "reason": "campaign_over"}'::jsonb);
update public.ladder_deploy_state set functions_deployed_at = null;
select pg_temp.sw('campaign_lucky_try', 'on');
select pg_temp.mk(843); select pg_temp.prove(843, 2); select pg_temp.repay(8430, 843, now() - interval '20 days', now() - interval '2 days');
select pg_temp.check('I the ladder gate closed: no try at all (not_now), nothing written',
  app_private.campaign_lucky_try_at(pg_temp.u(843), 'PAYDAY', 1, now(), 0.0) = '{"ok": false, "reason": "not_now"}'::jsonb
  and not exists (select 1 from public.game_lucky_tries where user_id = pg_temp.u(843)));
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07';
select pg_temp.check('I grants: the borrower calls only the two public functions; the table is closed',
  has_function_privilege('authenticated', 'public.campaign_lucky_try(text, integer)', 'execute')
  and has_function_privilege('authenticated', 'public.spin_page_state(text)', 'execute')
  and not has_function_privilege('anon', 'public.campaign_lucky_try(text, integer)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.campaign_lucky_try_at(uuid, text, integer, timestamptz, numeric)', 'execute')
  and not has_table_privilege('authenticated', 'public.campaign_lucky_tries', 'select'));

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
