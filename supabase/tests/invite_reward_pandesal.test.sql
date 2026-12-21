-- Behaviour tests for 20261201120000_invite_reward_pandesal_share_wins, on ONE throwaway database (PGlite) with
-- every migration applied in order (once, then the file again for "twice"). Never against production.
-- Runner: scratchpad share-wins/sql/run.mjs, with share-wins/sql/fixture.sql in front of this file (made-up
-- people: I = ...01 inviter, L = ...02 lender, P = ...03 partner with code PART5, G = ...04 joined with PART5,
-- F5..F16 = ...05..16 friends I invited; each friend has one loan, t_repay(n) repays it on time).
-- Every check prints "ok <name>" or "FAIL <name>". Off = unchanged is proven separately: base.sql prints the
-- same output on the chain without and with the migration (and the unchanged_schema file).

create or replace function public.t_as(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', coalesce(p::text, ''), false);
$$;
create or replace function public.t_check(p_name text, p_ok boolean) returns text language sql as $$
  select case when coalesce(p_ok, false) then 'ok ' else 'FAIL ' end || p_name;
$$;
create or replace function public.t_rows(p_kind text) returns int language sql as $$
  select count(*)::int from public.pandesal_rewards where user_id = '00000000-0000-4000-8000-000000000001' and kind = p_kind;
$$;
create or replace function public.t_cash(p_kind text) returns int language sql as $$
  select count(*)::int from public.interest_refunds where user_id = '00000000-0000-4000-8000-000000000001' and kind = p_kind;
$$;

-- ── A. cash (default): 7 friends repay → 7 × $2 rows, no Pandesal ─────────────────────────────────────
select public.t_check('A1 default mode is cash', app_private.invite_reward_mode_for('00000000-0000-4000-8000-000000000001') = 'cash');
select public.t_repay(n) from generate_series(5, 11) n;
select public.t_check('A2 seven cash rows', public.t_cash('cash') = 7 and public.t_cash('bonus') = 0);
select public.t_check('A3 no Pandesal rows', public.t_rows('invite_friend') + public.t_rows('invite_card') = 0);
select public.t_as('00000000-0000-4000-8000-000000000001');
select public.t_check('A4 cash JSON has no new keys', not (public.get_my_interest_refunds() ?| array['inviteReward', 'rewardPandesal', 'bonusPandesal', 'pandesalWaiting']));
select public.t_as(null);
update public.telegram_bot_settings set value = 'pandesal' where key = 'invite_reward';
select public.t_check('A6 switch on but pandesal_spend off → still cash', app_private.invite_reward_mode_for('00000000-0000-4000-8000-000000000001') = 'cash');

-- ── B. switch to Pandesal: the next friends earn Pandesal, never cash ───────────────────────────────────
update public.telegram_bot_settings set value = 'on' where key = 'pandesal_spend';
select public.t_check('B1 mode pandesal', app_private.invite_reward_mode_for('00000000-0000-4000-8000-000000000001') = 'pandesal');
select public.t_repay(n) from generate_series(12, 15) n;
select public.t_check('B2 no new cash or bonus row', public.t_cash('cash') = 7 and public.t_cash('bonus') = 0);
select public.t_check('B3 four friend rewards of 30', public.t_rows('invite_friend') = 4
  and (select bool_and(amount = 30000000) from public.pandesal_rewards where kind = 'invite_friend'));
select public.t_check('B4 11 stamps across both → one card of 150', public.t_rows('invite_card') = 1
  and (select amount from public.pandesal_rewards where kind = 'invite_card') = 150000000
  and (select ref from public.pandesal_rewards where kind = 'invite_card') = '1');
select app_private.queue_interest_refunds('00000000-0000-4000-8000-000000000001') as queue_again_1;
select app_private.queue_interest_refunds('00000000-0000-4000-8000-000000000001') as queue_again_2;
select public.t_check('B5 queue twice: nothing new', public.t_rows('invite_friend') = 4 and public.t_rows('invite_card') = 1 and public.t_cash('cash') = 7);
select public.t_check('B6 the friend refs are the referral ids', (select bool_and(ref in (select id::text from public.friend_referrals where referred_user_id::text between '00000000-0000-4000-8000-000000000012' and '00000000-0000-4000-8000-000000000015')) from public.pandesal_rewards where kind = 'invite_friend'));
-- the team's money lists: only the 7 pre-switch cash rows ($14), nothing from after the switch
select public.t_check('B7 owed items = the 7 old cash rows', (select count(*) from jsonb_array_elements(app_private.affiliate_owed_items('00000000-0000-4000-8000-000000000001'))) = 7
  and (select sum((x->>'amount')::numeric) from jsonb_array_elements(app_private.affiliate_owed_items('00000000-0000-4000-8000-000000000001')) x) = 14);
select public.t_check('B8 bills digest owes I $14', (select (a->>'owed')::numeric from jsonb_array_elements(app_private.bills_due(7)->'affiliates') a where a->>'user_id' = '00000000-0000-4000-8000-000000000001') = 14);
select public.t_check('B9 pending interest_refunds rows (what Admin -> Affiliates lists) = 7', (select count(*) from public.interest_refunds where user_id = '00000000-0000-4000-8000-000000000001' and status = 'pending') = 7);
-- what I sees
select public.t_as('00000000-0000-4000-8000-000000000001');
select public.get_my_interest_refunds() - 'friends' as mine_pandesal;
select public.t_check('B10 stamps 11, one card, mode, amounts, 5 waiting', (select v->>'stamps' = '11' and v->>'bonusesEarned' = '1' and v->>'inviteReward' = 'pandesal'
  and v->>'rewardPandesal' = '30' and v->>'bonusPandesal' = '150' and jsonb_array_length(v->'pandesalWaiting') = 5 and (v->>'owedUsd')::numeric = 14
  from (select public.get_my_interest_refunds() v) x));
select public.t_check('B11 my_pandesal lists the invite claims', (select count(*) from jsonb_array_elements(public.my_pandesal()->'claims') c where c->>'kind' in ('invite_friend', 'invite_card')) = 5);
-- claim them all, then once more
select public.claim_pandesal((c->>'id')::uuid)->>'claimed' as claimed from jsonb_array_elements(public.get_my_interest_refunds()->'pandesalWaiting') c;
select public.t_check('B12 nothing waits; claimed 4×30 + 150 into "to spend"', jsonb_array_length(public.get_my_interest_refunds()->'pandesalWaiting') = 0
  and (select sum(delta) from public.pandesal_ledger where user_id = '00000000-0000-4000-8000-000000000001' and kind = 'claim') = 270000000);
select public.t_check('B13 a second claim adds nothing', (select bool_and((public.claim_pandesal(w.id)->>'already')::boolean) from public.pandesal_rewards w where w.kind like 'invite%'));
select public.t_as(null);
-- the /affiliate rows: Pandesal on the four friends, none on the cash ones
select public.t_check('B14 dashboard: 4 personal rows carry pandesal 30, claimed', (select count(*) from jsonb_array_elements(app_private.affiliate_dashboard_for('00000000-0000-4000-8000-000000000001')->'referrals') r
  where r->>'pandesal' = '30' and r->>'pandesal_claimed' = 'true') = 4);
select public.t_check('B15 dashboard: cash rows have no pandesal key', (select count(*) from jsonb_array_elements(app_private.affiliate_dashboard_for('00000000-0000-4000-8000-000000000001')->'referrals') r
  where r ? 'pandesal') = 4);

-- ── C. overdue inviter in Pandesal mode: nothing until they are back on track (same rule as cash) ──────
insert into public.loans (id, tracking_id, borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, reason, due_date, coin, loan_status, funded_at)
values ('aaaaaaaa-0000-4000-8000-000000000009', 'LOAN-i-9', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 10, 11, 'x', now() - interval '20 days', 'USDC', 'Lent', now() - interval '40 days');
select public.t_repay(16);
select public.t_check('C1 overdue: friend 16 earns nothing yet', public.t_rows('invite_friend') = 4 and public.t_cash('cash') = 7);
update public.loans set repayment_status = 'Paid', repaid_amount = 11, repaid_at = now() where id = 'aaaaaaaa-0000-4000-8000-000000000009';
select app_private.queue_interest_refunds('00000000-0000-4000-8000-000000000001') as after_repaying;
select public.t_check('C2 back on track: friend 16 → Pandesal', public.t_rows('invite_friend') = 5 and public.t_cash('cash') = 7);

-- ── D. rollback to cash: nobody paid twice, the card count carries over ────────────────────────────────
update public.telegram_bot_settings set value = 'cash' where key = 'invite_reward';
select app_private.queue_interest_refunds('00000000-0000-4000-8000-000000000001') as rollback_1;
select app_private.queue_interest_refunds('00000000-0000-4000-8000-000000000001') as rollback_2;
select public.t_check('D1 no cash for friends already paid in Pandesal', public.t_cash('cash') = 7 and public.t_cash('bonus') = 0);
select public.t_as('00000000-0000-4000-8000-000000000001');
select public.t_check('D2 cash mode still counts Pandesal stamps (12) and the card', (select v->>'stamps' = '12' and v->>'bonusesEarned' = '1' and v->>'inviteReward' = 'cash'
  from (select public.get_my_interest_refunds() v) x));
select public.t_as(null);
-- a new friend after the rollback is paid in cash; 13 stamps, still one card (no double card)
-- (person ...17 exists in the fixture, with no loan and no inviter yet)
insert into public.friend_referrals (id, referrer_user_id, referred_user_id, code, created_at) values ('cccccccc-0000-4000-8000-000000000017', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000017', 'TESTCODE001', '2026-10-02');
insert into public.loans (id, tracking_id, borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, reason, due_date, coin, loan_status, funded_at)
values ('bbbbbbbb-0000-4000-8000-000000000017', 'LOAN-f-17', '00000000-0000-4000-8000-000000000017', '00000000-0000-4000-8000-000000000002', 10, 11, 'x', '2026-11-20 12:00+08', 'USDC', 'Lent', '2026-11-01 12:00+08');
select public.t_repay(17);
select public.t_check('D3 new friend after rollback → one $2 cash row, no second card', public.t_cash('cash') = 8 and public.t_cash('bonus') = 0 and public.t_rows('invite_card') = 1);

-- ── E. partner codes keep paying money in every mode ───────────────────────────────────────────────────
update public.telegram_bot_settings set value = 'pandesal' where key = 'invite_reward';
select public.t_repay(4);
select public.t_check('E1 PART5 friend repaid → $5 payout row for P', (select count(*) from public.referral_code_payouts where code = 'PART5' and amount = 5) = 1);
select public.t_check('E2 P never gets Pandesal', not exists (select 1 from public.pandesal_rewards where user_id = '00000000-0000-4000-8000-000000000003'));

-- ── F. test mode + Indonesia ───────────────────────────────────────────────────────────────────────────
update public.telegram_bot_settings set value = 'test' where key = 'invite_reward';
select public.t_check('F1 test mode, not listed → cash', app_private.invite_reward_mode_for('00000000-0000-4000-8000-000000000001') = 'cash');
update public.telegram_bot_settings set value = ' 00000000-0000-4000-8000-000000000001 ' where key = 'invite_reward_test_user_ids';
select public.t_check('F2 test mode, listed → pandesal', app_private.invite_reward_mode_for('00000000-0000-4000-8000-000000000001') = 'pandesal');
update public.users set market = 'ID' where id = '00000000-0000-4000-8000-000000000001';
select public.t_check('F3 Indonesia → cash', app_private.invite_reward_mode_for('00000000-0000-4000-8000-000000000001') = 'cash');
update public.users set market = null where id = '00000000-0000-4000-8000-000000000001';
update public.telegram_bot_settings set value = 'garbage' where key = 'invite_reward';
select public.t_check('F4 unreadable switch → cash', app_private.invite_reward_mode_for('00000000-0000-4000-8000-000000000001') = 'cash');
update public.telegram_bot_settings set value = '{"rewards": {"invite_friend": 40, "invite_card": 9999}}' where key = 'pandesal_economy';
select public.t_check('F5 amounts from pandesal_economy.rewards, clamped', app_private.invite_pandesal_amount('invite_friend') = 40 and app_private.invite_pandesal_amount('invite_card') = 500);
update public.telegram_bot_settings set value = '{}' where key = 'pandesal_economy';

-- ── G. share wins switch ───────────────────────────────────────────────────────────────────────────────
select public.t_as('00000000-0000-4000-8000-000000000001');
select public.t_check('G1 off by default', public.my_share_wins() = '{"ok": true, "on": false}'::jsonb);
update public.telegram_bot_settings set value = 'on' where key = 'share_wins';
select public.t_check('G2 on', (public.my_share_wins()->>'on')::boolean);
update public.telegram_bot_settings set value = 'test' where key = 'share_wins';
select public.t_check('G3 test, not listed → off', not (public.my_share_wins()->>'on')::boolean);
update public.telegram_bot_settings set value = '00000000-0000-4000-8000-000000000001' where key = 'share_wins_test_user_ids';
select public.t_check('G4 test, listed → on', (public.my_share_wins()->>'on')::boolean);
update public.users set market = 'ID' where id = '00000000-0000-4000-8000-000000000001';
select public.t_check('G5 Indonesia → off', not (public.my_share_wins()->>'on')::boolean);
update public.users set market = null where id = '00000000-0000-4000-8000-000000000001';
select public.t_as(null);
select public.t_check('G6 signed out → off', not (public.my_share_wins()->>'on')::boolean);

-- ── H. grants ──────────────────────────────────────────────────────────────────────────────────────────
select public.t_check('H1 borrowers can run the two RPCs', has_function_privilege('authenticated', 'public.get_my_interest_refunds()', 'execute')
  and has_function_privilege('authenticated', 'public.my_share_wins()', 'execute'));
select public.t_check('H2 the base body and helpers are private', not has_function_privilege('authenticated', 'app_private.interest_refunds_base()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.queue_invite_pandesal(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.my_share_wins()', 'execute'));
select public.t_check('H3 pandesal_rewards still closed to borrowers', not has_table_privilege('authenticated', 'public.pandesal_rewards', 'select'));
