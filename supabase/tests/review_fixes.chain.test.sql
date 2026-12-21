-- The independent review of 2026-11-30, its scenarios as permanent checks, on the FULL chain: every staging
-- migration, then the release's files in DEPLOY_ORDER_FINAL order (each once, or each twice).
--
-- Run against a THROWAWAY database only (never production), one that has every migration of staging applied
-- and then the release's 20 files in the deploy order, with every switch as the files leave it:
--   psql -d chaintest -v run_tests=1 -f supabase/tests/review_fixes.chain.test.sql
-- (The release's own runner builds that database in memory with PGlite and the Supabase stand-ins.)
-- Expected final line: "N/N passed". Everyone here is made up (numbered ids, example.test addresses).
--
-- What each block is (the reviewer's file in brackets):
--   A [s6, s8]   the ladder gate CLOSED = staging: approval keeps $15, the request / fund / repay path records
--                what staging records, and the growth step writes nothing (no hold), also for Indonesia and a
--                legacy joiner
--   B [s4, s10]  a borrower cannot relabel themselves Indonesia; after the gate opens the tier rules hold
--   C            an account the SERVER put on the Indonesia track after a PH loan is not exempt
--   D [s5]       the rolled-back borrower loan insert with the switches on; the paced limit is not on loans
--   E [s13]      "I can't do any of these" covers ONE loan request
--   F [s12]      Indonesia gets no lucky try (and nothing from the game on the limit)

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create temp table seen (k text, v jsonb);
grant all on seen to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', case when p is null then '' else json_build_object('sub', p, 'role', 'authenticated')::text end, false),
         set_config('request.jwt.claim.sub', coalesce(p::text, ''), false) $$;
create or replace function pg_temp.cs(p uuid) returns numeric language sql as $$ select cs::numeric from public.users where id = p $$;

-- made-up people: b1 a PH borrower (joined 2026-11-10, said 10-14k: tier 2, no proof), a lender, an Indonesian
-- borrower (on the track from the start, no loan), a legacy joiner, a second PH borrower for the start amount
insert into auth.users (id, email, created_at) values
  ('11111111-1111-4111-8111-111111111111', 'b1@example.test', '2026-11-10'), ('22222222-2222-4222-8222-222222222222', 'lender@example.test', '2026-06-01'),
  ('33333333-3333-4333-8333-333333333333', 'id@example.test', '2026-11-12'), ('44444444-4444-4444-8444-444444444444', 'legacy@example.test', '2026-07-01'),
  ('55555555-5555-4555-8555-555555555555', 'b5@example.test', '2026-11-10');
insert into public.users (id, email, username) values
  ('11111111-1111-4111-8111-111111111111', 'b1@example.test', 'test_b1'), ('22222222-2222-4222-8222-222222222222', 'lender@example.test', 'test_lender'),
  ('33333333-3333-4333-8333-333333333333', 'id@example.test', 'test_id'), ('44444444-4444-4444-8444-444444444444', 'legacy@example.test', 'test_legacy'),
  ('55555555-5555-4555-8555-555555555555', 'b5@example.test', 'test_b5')
on conflict (id) do nothing;
update public.users set created_at = '2026-11-10', loan_access_status = 'approved', is_didit = 'ACTIVE', cs = 15, monthly_income = '10_14k', income_type = 'full-time',
  messenger_psid = 'psid-test-1', messenger_verified_at = now(), whatsapp_number = '+630000000001', whatsapp_verified_at = now(), profession = 'cashier',
  video_call_outcome = 'attended', video_call_outcome_at = now() - interval '20 days'
 where id = '11111111-1111-4111-8111-111111111111';
update public.users set created_at = '2026-11-12', market = 'ID', market_set_at = '2026-11-12', loan_access_status = 'approved', is_didit = 'ACTIVE', cs = 15
 where id = '33333333-3333-4333-8333-333333333333';
update public.users set created_at = '2026-07-01', loan_access_status = 'approved', is_didit = 'ACTIVE', cs = 40 where id = '44444444-4444-4444-8444-444444444444';
update public.users set created_at = '2026-11-10', cs = 15, monthly_income = '10_14k', income_type = 'full-time', is_didit = 'ACTIVE', loan_access_status = 'none' where id = '55555555-5555-4555-8555-555555555555';

-- ════ A. the gate closed (DEPLOY_ORDER_FINAL: from the ladder migration until G1) = staging ═════════════════
select pg_temp.check('A0: the gate is closed after the migrations (nobody ran ladder_mark_functions_deployed)',
  (select functions_deployed_at is null from public.ladder_deploy_state) and not app_private.ladder_live());
select pg_temp.check('A1 [s6]: approved while the gate is closed: a never-funded tier 2 borrower keeps $15 (staging''s start)',
  pg_temp.cs('11111111-1111-4111-8111-111111111111') = 15);
select pg_temp.check('A2 [s6]: limit_ceiling_for answers staging''s ceiling ($60 for 10-14k, the legacy function) with "group": null',
  public.limit_ceiling_for('11111111-1111-4111-8111-111111111111') = app_private.limit_ceiling_legacy('11111111-1111-4111-8111-111111111111') || '{"group": null}'::jsonb
  and (public.limit_ceiling_for('11111111-1111-4111-8111-111111111111')->>'ceiling')::numeric = 60,
  public.limit_ceiling_for('11111111-1111-4111-8111-111111111111')::text);
-- the borrower's own request, funding, a part and the rest of the repayment (the s6 parity path)
select pg_temp.as_user('11111111-1111-4111-8111-111111111111');
set role authenticated;
with x as (insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, total_repayment_amount, reason, due_date, coin)
  values ('bbbbbbbb-0000-4000-8000-000000000001', 'LOAN-p-1', '11111111-1111-4111-8111-111111111111', 10, 11, 'parity', now() + interval '30 days', 'USDC')
  returning loan_status, total_repayment_amount, market) insert into seen select 'A request', to_jsonb(x) from x;
reset role;
select pg_temp.as_user(null);
select public.record_loan_payment('bbbbbbbb-0000-4000-8000-000000000001', 'fund', '22222222-2222-4222-8222-222222222222', array['0x'||repeat('1',64)], '0x'||repeat('1',64), 10000000, '0x' || repeat('b', 40));
select public.record_loan_payment('bbbbbbbb-0000-4000-8000-000000000001', 'repay', '11111111-1111-4111-8111-111111111111', array['0x'||repeat('2',64)], '0x'||repeat('2',64), 5000000, '0x' || repeat('c', 40));
select public.record_loan_payment('bbbbbbbb-0000-4000-8000-000000000001', 'repay', '11111111-1111-4111-8111-111111111111', array['0x'||repeat('3',64)], '0x'||repeat('3',64), 6000000, '0x' || repeat('c', 40));
select pg_temp.check('A3 [s6]: request / fund / repay record exactly what staging records (Requested, Lent, Paid 11, limit at repayment $15, the limit $15)',
  (select v = '{"loan_status": "Requested", "total_repayment_amount": 11.000000, "market": null}'::jsonb from seen where k = 'A request')
  and (select loan_status::text = 'Lent' and repayment_status::text = 'Paid' and repaid_amount = 11 and credit_limit_at_repayment = 15 and repaid_at is not null
       from public.loans where id = 'bbbbbbbb-0000-4000-8000-000000000001')
  and pg_temp.cs('11111111-1111-4111-8111-111111111111') = 15,
  (select v::text from seen where k = 'A request'));
-- [s8] an Indonesian borrower and a legacy joiner repay while the gate is closed
alter table public.loans disable trigger trg_enforce_id_first_loan_small;
insert into public.loans (id, tracking_id, borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, reason, due_date, coin, loan_status, funded_at, market)
values ('cccccccc-0000-4000-8000-000000000001', 'LOAN-id-1', '33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', 15, 16.5, 'x', now() + interval '2 days', 'USDC', 'Lent', now() - interval '10 days', 'ID'),
       ('cccccccc-0000-4000-8000-000000000002', 'LOAN-lg-1', '44444444-4444-4444-8444-444444444444', '22222222-2222-4222-8222-222222222222', 40, 44, 'x', now() + interval '2 days', 'USDC', 'Lent', now() - interval '20 days', null);
alter table public.loans enable trigger trg_enforce_id_first_loan_small;
update public.loans set limit_when_requested = case when id = 'cccccccc-0000-4000-8000-000000000001' then 15 else 40 end
 where id in ('cccccccc-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000002');
update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount, repaid_at = now() - interval '1 hour'
 where id in ('cccccccc-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000002');
insert into seen select 'A ID', public.apply_loan_progression('cccccccc-0000-4000-8000-000000000001', 'step', 15, 25, null);
insert into seen select 'A legacy', public.apply_loan_progression('cccccccc-0000-4000-8000-000000000002', 'step', 40, 50, null);
insert into seen select 'A b1', public.apply_loan_progression('bbbbbbbb-0000-4000-8000-000000000001', 'step', 15, 25, null);
select pg_temp.check('A4 [s8]: the growth step answers not_deployed and writes NOTHING, for Indonesia, a legacy joiner and a tiered borrower alike (no hold, no marker, no alert claim; the edge code then runs staging''s growth code)',
  (select bool_and(v = '{"status": "skip", "reason": "not_deployed"}'::jsonb) and count(*) = 3 from seen where k in ('A ID', 'A legacy', 'A b1'))
  and not exists (select 1 from public.loan_growth_holds) and not exists (select 1 from public.loan_progressions)
  and (select not_deployed_alerted_at is null from public.ladder_deploy_state)
  and pg_temp.cs('33333333-3333-4333-8333-333333333333') = 15 and pg_temp.cs('44444444-4444-4444-8444-444444444444') = 40,
  (select jsonb_agg(v)::text from seen where k like 'A %'));

-- ════ the gate opens (G1, G2) ═══════════════════════════════════════════════════════════════════════════════
select app_private.ladder_mark_functions_deployed(now() - interval '1 minute');
select app_private.backfill_window_progressions();
update public.users set loan_access_status = 'approved' where id = '55555555-5555-4555-8555-555555555555';
select pg_temp.check('A5 [s6]: with the gate open the same kind of borrower approved starts at $10 (tier 2, cap 25), and the loans repaid before G1 stay the old code''s (before_deploy)',
  pg_temp.cs('55555555-5555-4555-8555-555555555555') = 10
  and (public.limit_ceiling_for('55555555-5555-4555-8555-555555555555')->>'ceiling')::numeric = 25
  and public.apply_loan_progression('cccccccc-0000-4000-8000-000000000002', 'step', 40, 50, null)->>'reason' = 'before_deploy'
  and not exists (select 1 from public.loan_growth_holds where reason = 'not_deployed'));

-- ════ B. [s4, s10] a borrower cannot relabel themselves Indonesia ═════════════════════════════════════════════
update public.telegram_bot_settings set value = 'on' where key = 'limit_claims';
update public.users set cs = 25 where id = '11111111-1111-4111-8111-111111111111';
-- (rolled back, as the deploy check does it)
begin;
select pg_temp.as_user('11111111-1111-4111-8111-111111111111');
set local role authenticated;
with x as (update public.users set market = 'ID', market_set_at = now() where id = auth.uid() returning market, market_set_at) insert into seen select 'B flip rolled back', to_jsonb(x) from x;
create temp table b_keep as select * from seen where k = 'B flip rolled back';
commit;
select pg_temp.as_user('11111111-1111-4111-8111-111111111111');
set role authenticated;
with x as (update public.users set market = 'ID', market_set_at = now(), profession = 'cashier' where id = auth.uid() returning market, market_set_at, profession) insert into seen select 'B flip', to_jsonb(x) from x;
with x as (insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, total_repayment_amount, reason, due_date, coin)
  values ('dddddddd-0000-4000-8000-000000000001', 'LOAN-m-1', '11111111-1111-4111-8111-111111111111', 25, 27.5, 'x', now() + interval '30 days', 'USDC')
  returning loan_status, market, limit_when_requested) insert into seen select 'B request', to_jsonb(x) from x;
reset role;
select pg_temp.as_user(null);
select pg_temp.check('B1 [s4]: the borrower''s own update of users.market / market_set_at comes back unchanged (null), no error, the rest of the save goes through',
  (select v = '{"market": null, "market_set_at": null, "profession": "cashier"}'::jsonb from seen where k = 'B flip')
  and (select v = '{"market": null, "market_set_at": null}'::jsonb from seen where k = 'B flip rolled back')
  and (select market is null and market_set_at is null from public.users where id = '11111111-1111-4111-8111-111111111111'),
  (select jsonb_agg(v)::text from seen where k like 'B flip%'));
select public.record_loan_payment('dddddddd-0000-4000-8000-000000000001', 'fund', '22222222-2222-4222-8222-222222222222', array['0x'||repeat('4',64)], '0x'||repeat('4',64), 25000000, '0x'||repeat('b',40));
update public.loans set funded_at = now() - interval '20 days', due_date = now() + interval '10 days' where id = 'dddddddd-0000-4000-8000-000000000001';
select public.record_loan_payment('dddddddd-0000-4000-8000-000000000001', 'repay', '11111111-1111-4111-8111-111111111111', array['0x'||repeat('5',64)], '0x'||repeat('5',64), 27500000, '0x'||repeat('c',40));
insert into seen select 'B growth', public.apply_loan_progression('dddddddd-0000-4000-8000-000000000001', 'step', 25, 35, null);
select pg_temp.check('B2 [s10]: the request was asked as PH; the tier rules hold: tier 2, cap 25 (not the old $60), the +$10 step gives nothing (at the tier''s cap), the limit stays 25, no claim',
  (select v->>'market' is null and v->>'loan_status' = 'Requested' from seen where k = 'B request')
  and public.limit_ceiling_for('11111111-1111-4111-8111-111111111111')->>'group' = 'g2'
  and (public.limit_ceiling_for('11111111-1111-4111-8111-111111111111')->>'ceiling')::numeric = 25
  and (select v->>'status' in ('changed', 'none') and v->>'status' <> 'applied' from seen where k = 'B growth')
  and pg_temp.cs('11111111-1111-4111-8111-111111111111') = 25 and not exists (select 1 from public.limit_claims),
  (select jsonb_agg(v)::text from seen where k in ('B request', 'B growth')));

-- ════ C. the server puts an account with a PH loan on the Indonesia track: not exempt ══════════════════════════
update public.users set market = 'ID', market_set_at = now() where id = '11111111-1111-4111-8111-111111111111';
update public.telegram_bot_settings set value = 'on' where key = 'statement_required';
select pg_temp.check('C1: market ID set AFTER their PH loans: not exempt: still tier 2 (cap 25), still asked for the statement, still told "paid late" when it applies; a real Indonesian borrower is exempt',
  not app_private.is_id_exempt('11111111-1111-4111-8111-111111111111') and app_private.is_id_exempt('33333333-3333-4333-8333-333333333333')
  and app_private.limit_ceiling('11111111-1111-4111-8111-111111111111')->>'group' = 'g2'
  and app_private.statement_required_for('11111111-1111-4111-8111-111111111111')
  and not app_private.statement_required_for('33333333-3333-4333-8333-333333333333')
  and app_private.limit_ceiling('33333333-3333-4333-8333-333333333333')->>'group' is null);
update public.users set market = null, market_set_at = null where id = '11111111-1111-4111-8111-111111111111';

-- ════ D. [s5] the rolled-back borrower loan insert, every new switch ON; the paced limit is not on loans ═════════
update public.pace_settings set mode = 'all';
insert into public.telegram_bot_settings (key, value) values ('fee_discount', 'on'), ('repeat_autofund', 'observe'), ('why_now_card', 'always'), ('income_ask', 'on'),
  ('pandesal_spend', 'on'), ('bakery', 'on'), ('hub', 'on'), ('games', 'on'), ('caps', 'on'), ('voucher_rewards', 'pandesal')
on conflict (key) do update set value = excluded.value;
do $$
declare v_err text;
begin
  begin
    perform set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
    perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
    perform set_config('role', 'authenticated', true);
    insert into public.loans (tracking_id, borrower_user_id, loan_amount, total_repayment_amount, reason, due_date, coin)
    values ('LOAN-test-d', '11111111-1111-4111-8111-111111111111', 10, 11, 'deploy test', now() + interval '30 days', 'USDC');
    raise exception 'rolled back on purpose';
  exception when others then
    v_err := sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);
  insert into results values ('D1 [s5]: the borrower''s own loan insert with pace all, fee discount, claims, statement, income ask and the Pandesal switches on goes through (rolled back on purpose), never 42501',
    v_err = 'P0001 rolled back on purpose', v_err);
end $$;
reset role;
select pg_temp.check('D2: the paced limit is not a column of public.loans ("Anyone can read loans"); its team-only table is closed to anon and borrowers',
  not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'loans' and column_name like '%pace%')
  and not has_table_privilege('anon', 'public.loan_pace_requests', 'select') and not has_table_privilege('authenticated', 'public.loan_pace_requests', 'select'));
update public.pace_settings set mode = 'off';
update public.telegram_bot_settings set value = 'off' where key in ('fee_discount', 'repeat_autofund', 'why_now_card', 'income_ask', 'pandesal_spend', 'bakery', 'hub', 'games', 'caps');
update public.telegram_bot_settings set value = 'vouchers' where key = 'voucher_rewards';

-- ════ E. [s13] "I can't do any of these" covers ONE loan request ═════════════════════════════════════════════
select pg_temp.as_user('11111111-1111-4111-8111-111111111111');
set role authenticated;
select public.statement_mark((public.statement_open('loan_request', null)->>'id')::uuid, 'no_statement');
insert into seen select 'E after mark', public.my_statement_state();
-- (this file runs in one transaction, so now() does not move: the request is stamped a moment later, as it would be)
insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, total_repayment_amount, reason, due_date, coin, created_at)
values ('eeeeeeee-1111-4000-8000-000000000001', 'LOAN-e-1', '11111111-1111-4111-8111-111111111111', 10, 11, 'x', now() + interval '30 days', 'USDC', clock_timestamp() + interval '1 second');
insert into seen select 'E after one request', public.my_statement_state();
reset role;
select pg_temp.as_user(null);
select pg_temp.check('E1 [s13]: a "no statement" mark satisfies the step for the next request only; once a request was made after it the step asks again (not for 30 days)',
  (select v->>'stale' = 'false' from seen where k = 'E after mark') and (select v->>'stale' = 'true' from seen where k = 'E after one request'),
  (select jsonb_agg(v)::text from seen where k like 'E %'));
select pg_temp.check('E2: the request it covers carries it to the team card (no_statement: marked for a person)',
  (select (r->>'fresh')::boolean and r->'statement'->>'status' = 'no_statement' from (select public.statement_link_loan('11111111-1111-4111-8111-111111111111', 'eeeeeeee-1111-4000-8000-000000000001') r) x));
delete from public.loans where id = 'eeeeeeee-1111-4000-8000-000000000001';
update public.telegram_bot_settings set value = 'off' where key = 'statement_required';

-- ════ F. [s12] Indonesia: no lucky try, nothing from the game on the limit ═══════════════════════════════════
create or replace function app_private.random_unit() returns numeric language sql as $$ select 0::numeric $$;   -- TEST ONLY: every roll wins
update public.users set account_status = 'active' where id = '33333333-3333-4333-8333-333333333333';
insert into public.chomp_sessions (id, user_id, started_at, last_level, last_level_at)
values ('eeeeeeee-0000-4000-8000-000000000003', '33333333-3333-4333-8333-333333333333', now() - interval '1 minute', 2, now() - interval '30 seconds');
select pg_temp.as_user('33333333-3333-4333-8333-333333333333');
set role authenticated;
insert into seen select 'F chomp', public.chomp_level_reward(3, 'eeeeeeee-0000-4000-8000-000000000003');
reset role;
select pg_temp.as_user(null);
select pg_temp.check('F1 [s12]: an Indonesian borrower with no loan clears level 3 with a winning roll: the plain answer (points 0, no bonus, nothing banked, no "lucky"), the limit stays 15, no try recorded, no claim',
  (select v = '{"points": 0, "bonus": false, "banked": false}'::jsonb from seen where k = 'F chomp')
  and pg_temp.cs('33333333-3333-4333-8333-333333333333') = 15
  and not exists (select 1 from public.game_lucky_tries where user_id = '33333333-3333-4333-8333-333333333333')
  and not exists (select 1 from public.limit_claims where user_id = '33333333-3333-4333-8333-333333333333'),
  (select v::text from seen where k = 'F chomp'));
select pg_temp.check('F2: the try itself answers nothing for market ID',
  app_private.game_lucky_try_at('33333333-3333-4333-8333-333333333333', null, now() + interval '1 day', 0) is null);

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- No stand-ins: this file runs on a database with the whole migration chain (see the top).
select 1;
\endif
