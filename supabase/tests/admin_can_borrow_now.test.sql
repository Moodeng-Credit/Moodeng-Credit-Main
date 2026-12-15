-- Behaviour tests for 20261215152000_admin_can_borrow_now.sql, on a throwaway database:
--   1. this file (its stand-ins, the \else block)   2. the migration (twice)
--   3. this file with -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.
-- The rules themselves (pace, ceilings, proofs) are small stand-ins: what is tested is how they are put together.

\if :{?run_tests}
\set ON_ERROR_STOP 1
begin; -- one transaction, so now() stands still
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.ask(n int) returns jsonb language sql as $$ select public.admin_can_borrow_now(pg_temp.u(n)) $$;
-- a good borrower: approved, verified, connected, met on a call
create or replace function pg_temp.person(n int, p_cs int default 20) returns void language sql as $$
  insert into public.users (id, cs, mal, loan_access_status, is_didit, messenger_psid, messenger_verified_at, whatsapp_verified_at, video_call_outcome)
  values (pg_temp.u(n), p_cs, 3, 'approved', 'ACTIVE', 'made-up', now(), now(), 'attended') $$;
create or replace function pg_temp.paid(n int, p_amount numeric, p_funded interval, p_repaid interval) returns void language sql as $$
  insert into public.loans (borrower_user_id, loan_amount, loan_status, repayment_status, created_at, funded_at, repaid_at, due_date)
  values (pg_temp.u(n), p_amount, 'Lent', 'Paid', now() - p_funded, now() - p_funded, now() - p_repaid, now() - p_funded + interval '30 days') $$;
create or replace function pg_temp.open_loan(n int, p_amount numeric, p_due interval default interval '10 days') returns void language sql as $$
  insert into public.loans (borrower_user_id, loan_amount, loan_status, repayment_status, created_at, funded_at, due_date)
  values (pg_temp.u(n), p_amount, 'Lent', 'Unpaid', now() - interval '20 days', now() - interval '20 days', now() + p_due) $$;
create or replace function pg_temp.codes(j jsonb) returns text language sql as $$
  select coalesce(string_agg(r ->> 'code', ',' order by o), '') from jsonb_array_elements(j -> 'reasons') with ordinality x(r, o) $$;
-- what the call answers, with one change to the person
create or replace function pg_temp.main(n int, p_set text) returns text language plpgsql as $$
declare j jsonb;
begin
  perform pg_temp.person(n);
  execute format('update public.users set %s where id = %L', p_set, pg_temp.u(n));
  j := pg_temp.ask(n);
  return concat_ws('|', j ->> 'main_reason', j ->> 'can_borrow_now', j ->> 'can_request',
                   coalesce((select r ->> 'enforced_by' from jsonb_array_elements(j -> 'reasons') r limit 1), '-'));
end $$;

-- who may call it
insert into public.admin_stub values (false);
do $$ begin
  perform public.admin_can_borrow_now(pg_temp.u(1));
  perform pg_temp.check('not an admin: refused', false);
exception when insufficient_privilege then perform pg_temp.check('not an admin: refused', true);
end $$;
update public.admin_stub set is_admin = true;
select pg_temp.check('signed-out people cannot call it', not has_function_privilege('anon', 'public.admin_can_borrow_now(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.admin_can_borrow_now(uuid)', 'execute'));
select pg_temp.check('read only', (select p.provolatile = 's' and p.prosrc !~* '\m(insert|update|delete)\M\s+(into|from|public)' and p.prosrc !~ 'pace_refresh_at'
  from pg_proc p where p.oid = 'public.admin_can_borrow_now(uuid)'::regprocedure));
select pg_temp.check('nobody with that id: null, no error', pg_temp.ask(999) is null);

-- 1: nothing in the way
select pg_temp.person(1);
select pg_temp.check('1 clean: all of the limit', pg_temp.ask(1) @> '{"can_borrow_now": 20, "limit": 20, "usable_limit": 20, "in_use": 0, "open_loans": 0, "max_open_loans": 3,
  "can_request": true, "main_reason": "none", "reasons": [], "would_be_held": null, "cap": null, "overdue_since": null, "changes_at": null, "changes_to": null,
  "pace": {"level": 0, "early_repayments": [], "ends_at": null}}'::jsonb, pg_temp.ask(1)::text);
insert into public.users (id) values (pg_temp.u(2));
select pg_temp.check('2 an empty account: no error, stopped', pg_temp.ask(2) @> '{"can_borrow_now": 0, "main_reason": "not_verified", "can_request": false, "max_open_loans": null}'::jsonb, pg_temp.ask(2)::text);

-- 3: paced by two early repayments (the second 5 days ago)
select pg_temp.person(3);
select pg_temp.paid(3, 15, '12 days', '10 days'), pg_temp.paid(3, 19, '6 days', '5 days');
select pg_temp.check('3 paced: the last loan, not the limit', pg_temp.ask(3) @> '{"can_borrow_now": 19, "limit": 20, "usable_limit": 19, "main_reason": "pace", "can_request": true, "changes_to": 20}'::jsonb
  and jsonb_array_length(pg_temp.ask(3) #> '{pace,early_repayments}') = 2, pg_temp.ask(3)::text);
-- (10 days ago leaves first: one early repayment is left, and nobody asked within its 24 hours)
select pg_temp.check('3 the first moment the whole limit is back', (pg_temp.ask(3) ->> 'changes_at')::timestamptz = now() + interval '20 days 1 second'
  and pg_temp.ask(3) #>> '{pace,ends_at}' = pg_temp.ask(3) ->> 'changes_at', pg_temp.ask(3) ->> 'changes_at');
select pg_temp.person(4);
select pg_temp.paid(4, 15, '2 days', '3 hours');
select pg_temp.check('4 one early repayment: over 24 hours after it', (pg_temp.ask(4) ->> 'changes_at')::timestamptz = now() + interval '21 hours 1 second'
  and pg_temp.ask(4) @> '{"can_borrow_now": 15, "main_reason": "pace"}'::jsonb, pg_temp.ask(4)::text);

-- 5: what they owe counts first
select pg_temp.person(5); select pg_temp.open_loan(5, 12);
select pg_temp.check('5 an open loan uses its part', pg_temp.ask(5) @> '{"can_borrow_now": 8, "in_use": 12, "open_loans": 1, "open_requests": 0, "main_reason": "open_loan", "changes_at": null}'::jsonb, pg_temp.ask(5)::text);
insert into public.loans (borrower_user_id, loan_amount, loan_status, repayment_status, created_at) values
  (pg_temp.u(5), 8, 'Requested', 'Unpaid', now() - interval '1 day'), (pg_temp.u(5), 5, 'Requested', 'Unpaid', now() - interval '8 days');
select pg_temp.check('5 a live request counts, an old one does not', pg_temp.ask(5) @> '{"can_borrow_now": 0, "in_use": 20, "open_loans": 2, "open_requests": 1, "can_request": false}'::jsonb, pg_temp.ask(5)::text);
select pg_temp.person(6); update public.users set mal = 1 where id = pg_temp.u(6); select pg_temp.open_loan(6, 5);
select pg_temp.check('6 too many open loans', pg_temp.ask(6) @> '{"can_borrow_now": 0, "main_reason": "open_loan_limit", "max_open_loans": 1}'::jsonb and pg_temp.codes(pg_temp.ask(6)) = 'open_loan_limit,open_loan');
select pg_temp.person(7); select pg_temp.open_loan(7, 5, '-3 days');
select pg_temp.check('7 late: the app stops them, since the day it was due', pg_temp.ask(7) @> '{"can_borrow_now": 0, "main_reason": "overdue", "can_request": false}'::jsonb
  and (pg_temp.ask(7) ->> 'overdue_since')::timestamptz = now() - interval '3 days'
  and pg_temp.ask(7) #>> '{reasons,0,enforced_by}' = 'app', pg_temp.ask(7)::text);

-- 10 on: one stop at a time: reason | can borrow | can a request go in | who enforces it
select pg_temp.check(x.want, pg_temp.main(x.n, x.change) = x.want, pg_temp.ask(x.n)::text) from (values
  (10, 'account_status = ''banned''', 'banned|0|false|app'),
  (11, 'account_status = ''blocked''', 'blocked|0|false|app'),
  (12, 'loan_access_status = ''rejected''', 'rejected|0|false|database'),
  (13, 'loan_requests_blocked = true', 'requests_blocked|0|false|database'),
  (14, 'is_didit = ''INACTIVE''', 'not_verified|0|false|database'),
  (15, 'loan_access_status = ''none''', 'not_approved|0|true|-'),
  (16, 'user_role = ''lender''', 'lender_role|0|false|database'),
  (17, 'whatsapp_verified_at = null', 'contact_lines|0|false|database'),
  (18, 'is_didit = null, is_world_id = ''ACTIVE''', 'none|20|true|-'),
  (19, 'account_status = ''banned'', loan_access_status = ''rejected''', 'banned|0|false|app')) x(n, change, want);
select pg_temp.sw('loan_flow', 'call');
select pg_temp.check('15 not approved, flow closed: the database refuses', pg_temp.ask(15) @> '{"main_reason": "not_approved", "can_request": false, "loan_flow": "call"}'::jsonb
  and pg_temp.ask(15) #>> '{reasons,0,enforced_by}' = 'database');
select pg_temp.sw('loan_flow', 'open');
select pg_temp.sw('borrower_whatsapp_card_enabled', 'false');
select pg_temp.check('17 WhatsApp is not asked while its switch is off', pg_temp.ask(17) ->> 'main_reason' = 'none');
select pg_temp.sw('borrower_whatsapp_card_enabled', 'true');

select pg_temp.person(20);
insert into public.kyc_identities values (pg_temp.u(20), 'VNM');
select pg_temp.check('20 an ID from somewhere else', pg_temp.ask(20) @> '{"can_borrow_now": 0, "main_reason": "id_country"}'::jsonb);
insert into public.kyc_identities values (pg_temp.u(20), ' phl ');
select pg_temp.check('20 and one from here: fine', pg_temp.ask(20) ->> 'main_reason' = 'none');
select pg_temp.person(21);
insert into public.loan_request_delete_events (borrower_user_id, deleted_at) select pg_temp.u(21), now() - make_interval(mins => 10 * g) from generate_series(1, 4) g;
select pg_temp.check('21 four deletes: fine', pg_temp.ask(21) ->> 'main_reason' = 'none');
insert into public.loan_request_delete_events (borrower_user_id, deleted_at) values (pg_temp.u(21), now() - interval '20 hours');
select pg_temp.check('21 five: wait 30 minutes from the last one', pg_temp.ask(21) @> '{"can_borrow_now": 0, "main_reason": "delete_cooldown", "changes_to": 20}'::jsonb
  and (pg_temp.ask(21) ->> 'changes_at')::timestamptz = now() + interval '20 minutes', pg_temp.ask(21)::text);

-- 25: Indonesia
select pg_temp.person(25); update public.users set market = 'ID', walt_address = 'made-up' where id = pg_temp.u(25);
select pg_temp.check('25 the first loan is small', pg_temp.ask(25) @> '{"can_borrow_now": 5, "main_reason": "indonesia_first_loan", "can_request": true}'::jsonb, pg_temp.ask(25)::text);
update public.users set loan_access_status = 'none' where id = pg_temp.u(25);
select pg_temp.check('25 not approved: refused there in every flow', pg_temp.ask(25) @> '{"main_reason": "not_approved", "can_request": false}'::jsonb);

-- 30: held for the team, which never lowers the number
select pg_temp.person(30); select pg_temp.person(31);
insert into public.borrower_loan_caps values (pg_temp.u(30), 15, false), (pg_temp.u(31), 15, true);
select pg_temp.check('30 over a hard cap: held, not lowered', pg_temp.ask(30) @> '{"can_borrow_now": 20, "would_be_held": "over_cap", "cap": {"usd": 15, "soft": false, "left": 15}}'::jsonb, pg_temp.ask(30)::text);
select pg_temp.check('31 a soft cap never holds', pg_temp.ask(31) @> '{"can_borrow_now": 20, "would_be_held": null, "cap": {"usd": 15, "soft": true, "left": 15}}'::jsonb);
select pg_temp.person(32); update public.users set video_call_outcome = null where id = pg_temp.u(32);
select pg_temp.check('32 no call yet', pg_temp.ask(32) ->> 'would_be_held' = 'awaiting_call');
update public.users set redeemed_referral_code_id = gen_random_uuid() where id = pg_temp.u(32);
select pg_temp.check('32 came with a code: not held', pg_temp.ask(32) -> 'would_be_held' = 'null'::jsonb);
insert into public.video_call_no_shows values (pg_temp.u(32), 'no_show', now(), true);
select pg_temp.check('32 missed the call', pg_temp.ask(32) ->> 'would_be_held' = 'no_show');

-- 40: raises
select pg_temp.check('1 nothing stops a raise', pg_temp.ask(1) #> '{raise}' @> '{"blocked": false, "reasons": [], "proof_state": "ok", "proof_missing": [], "month_cap": 3, "month_used": 0, "month_left": 3, "month_frees_at": null, "ceiling": 35, "waiting_usd": 0}'::jsonb, pg_temp.ask(1)::text);
select pg_temp.person(40);
insert into public.raise_stub (user_id, proof_state, parts) values (pg_temp.u(40), 'send', '{"income": true, "history": false, "bill": false, "history_days": 17}');
-- 5 of 3 used: the first $1 leaving still frees nothing, the $4 after it does
insert into public.limit_budget_extras values (pg_temp.u(40), 1, now() - interval '20 days'), (pg_temp.u(40), 4, now() - interval '10 days');
select pg_temp.check('40 the month and the proofs', pg_temp.ask(40) -> 'raise' @> '{"blocked": true, "reasons": ["month_used", "proof_missing"], "proof_missing": ["history", "bill"], "history_days": 17, "month_cap": 3, "month_used": 5, "month_left": 0}'::jsonb
  and not (pg_temp.ask(40) #> '{raise,proof_missing}') ? 'income', pg_temp.ask(40) ->> 'raise');
select pg_temp.check('40 opens when a whole dollar is free', (pg_temp.ask(40) #>> '{raise,month_frees_at}')::timestamptz = now() + interval '20 days 1 second', pg_temp.ask(40) #>> '{raise,month_frees_at}');
select pg_temp.sw('raise_proof_need', 'one');
select pg_temp.check('40 when one proof is enough, only that one is asked', pg_temp.ask(40) #> '{raise,proof_missing}' = '["income"]'::jsonb);
select pg_temp.sw('raise_proof_need', 'three');
select pg_temp.person(41, 35); update public.users set credit_progression_paused = true where id = pg_temp.u(41);
select pg_temp.check('41 at their top, and paused by us', pg_temp.ask(41) #> '{raise,reasons}' = '["paused", "at_ceiling"]'::jsonb, pg_temp.ask(41) ->> 'raise');
select pg_temp.person(42); insert into public.raise_stub (user_id, grp) values (pg_temp.u(42), null);
select pg_temp.check('42 no tier (old steps): still grows', pg_temp.ask(42) -> 'raise' @> '{"blocked": false, "frozen": false, "reasons": ["no_tier"], "month_cap": null, "ceiling": 60}'::jsonb, pg_temp.ask(42) ->> 'raise');
select pg_temp.person(43); insert into public.raise_stub (user_id, grp) values (pg_temp.u(43), 'g1');
select pg_temp.check('43 tier 1: never grows', pg_temp.ask(43) -> 'raise' @> '{"blocked": true, "frozen": true}'::jsonb, pg_temp.ask(43) ->> 'raise');
select pg_temp.person(44); update public.users set ghosted_at = now() where id = pg_temp.u(44);
select pg_temp.check('44 ghosted: no raises', pg_temp.ask(44) #> '{raise,reasons}' = '["account_not_active"]'::jsonb);

select name, detail from results where not ok;
select (count(*) filter (where ok)) || '/' || count(*) || ' passed' from results;
rollback;

\else
\set ON_ERROR_STOP 1
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema app_private;
create type public.loan_status as enum ('Requested', 'Lent');
create type public.repayment_status as enum ('Unpaid', 'Partial', 'Paid');
create table public.admin_stub (is_admin boolean);
create table public.users (
  id uuid primary key, cs integer, mal integer, market text, user_role text default 'borrower',
  account_status text default 'active', loan_access_status text default 'none', is_didit text default 'INACTIVE', is_world_id text default 'INACTIVE',
  loan_requests_blocked boolean default false, credit_progression_paused boolean default false, is_test boolean default false,
  messenger_psid text, messenger_verified_at timestamptz, whatsapp_verified_at timestamptz,
  walt_address text, walt_ready_at timestamptz, telegram_username text,
  video_call_outcome text, video_call_outcome_at timestamptz, redeemed_referral_code_id uuid,
  blocked_for_good_at timestamptz, ghosted_at timestamptz);
create table public.loans (
  id uuid primary key default gen_random_uuid(), borrower_user_id uuid, loan_amount numeric, loan_status public.loan_status,
  repayment_status public.repayment_status, created_at timestamptz default now(), funded_at timestamptz, repaid_at timestamptz,
  refunded_at timestamptz, due_date timestamptz, is_test boolean default false);
create table public.telegram_bot_settings (key text primary key, value text);
insert into public.telegram_bot_settings values ('loan_flow', 'open'), ('borrower_whatsapp_card_enabled', 'true'), ('raise_proof_need', 'three');
create table public.kyc_identities (user_id uuid, issuing_state text);
create table public.loan_request_delete_events (borrower_user_id uuid, deleted_at timestamptz);
create table public.borrower_loan_caps (user_id uuid primary key, cap_usd numeric, soft boolean);
create table public.video_call_no_shows (user_id uuid, kind text, recorded_at timestamptz, active boolean);
create table public.limit_budget_extras (user_id uuid, amount numeric, created_at timestamptz);
-- stand-in answers of the ladder and the proof check, per person
create table public.raise_stub (user_id uuid primary key, grp text default 'g3', proof_state text default 'ok',
  parts jsonb default '{"income": true, "history": true, "bill": true}');

create function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select is_admin from public.admin_stub $$;
create function public.get_loan_flow() returns text language sql stable as $$ select value from public.telegram_bot_settings where key = 'loan_flow' $$;
create function public.get_whatsapp_reminders_enabled() returns boolean language sql stable as $$
  select value = 'true' from public.telegram_bot_settings where key = 'borrower_whatsapp_card_enabled' $$;
create function public.get_id_loan_rules() returns jsonb language sql stable as $$ select '{"amounts": [5, 10]}'::jsonb $$;
create function app_private.safe_num(p text) returns numeric language sql immutable as $$ select p::numeric $$;
create function app_private.effective_limit(p_cs numeric) returns numeric language sql immutable as $$
  select case when p_cs is null or p_cs <= 0 then 15::numeric else least(greatest(p_cs, 10), 135) end $$;
create function app_private.id_first_loan_cap(p uuid) returns numeric language sql stable as $$
  select case when not exists (select 1 from public.loans where borrower_user_id = p and repayment_status = 'Paid') then 5::numeric end $$;
create function app_private.loan_past_due_at(l public.loans) returns timestamptz language sql stable as $$ select l.due_date $$;
create function app_private.loan_reward_from_at(l public.loans) returns timestamptz language sql stable as $$ select l.funded_at + (l.due_date - l.funded_at) / 2 $$;
create function app_private.overdue_at(p uuid, t timestamptz) returns boolean language sql stable as $$
  select exists (select 1 from public.loans l where l.borrower_user_id = p and l.loan_status = 'Lent' and l.repayment_status <> 'Paid' and t >= l.due_date) $$;
create function app_private.borrower_cap_in_use(p uuid, x uuid) returns numeric language sql stable as $$
  select coalesce(sum(l.loan_amount), 0) from public.loans l where l.borrower_user_id = p
    and ((l.loan_status = 'Requested' and l.created_at > now() - interval '7 days') or (l.loan_status = 'Lent' and l.repayment_status <> 'Paid')) $$;
create function app_private.pace_rules() returns jsonb language sql stable as $$ select '{"window_days": 30, "rerequest_hours": 24}'::jsonb $$;
-- two early repayments in the window, or one and asking again within 24 hours
create function app_private.pace_level_at(p uuid, t timestamptz, asking boolean default false) returns integer language sql stable as $$
  select case when count(*) >= 2 then 2 when count(*) = 1 and asking and t <= max(l.repaid_at) + interval '24 hours' then 1 else 0 end
    from public.loans l where l.borrower_user_id = p and l.repayment_status = 'Paid' and l.repaid_at < app_private.loan_reward_from_at(l)
     and l.repaid_at >= t - interval '30 days' and l.repaid_at <= t $$;
create function app_private.paced_limit_at(p uuid, t timestamptz, asking boolean default false) returns numeric language sql stable as $$
  select case when app_private.pace_level_at(p, t, asking) = 0 then app_private.effective_limit(u.cs)
              else least(app_private.effective_limit(u.cs), (select l.loan_amount from public.loans l where l.borrower_user_id = p and l.repaid_at <= t order by l.repaid_at desc limit 1)) end
    from public.users u where u.id = p $$;
create function app_private.pending_claims(p uuid) returns numeric language sql stable as $$ select 0::numeric $$;
create function app_private.raise_proof_state(p uuid) returns text language sql stable as $$ select coalesce((select proof_state from public.raise_stub where user_id = p), 'ok') $$;
create function app_private.raise_proof_parts(p uuid) returns jsonb language sql stable as $$
  select coalesce((select parts from public.raise_stub where user_id = p), '{"income": true, "history": true, "bill": true}'::jsonb) $$;
create function app_private.limit_ceiling(p uuid) returns jsonb language sql stable as $$
  select case when s.grp = 'g1' then '{"group": "g1", "ceiling": 20}'::jsonb else '{"group": null, "ceiling": 60}'::jsonb end from public.raise_stub s where s.user_id = p $$;
create function app_private.spin_budget_used(p uuid, t timestamptz, x uuid, w boolean) returns numeric language sql stable as $$
  select coalesce(sum(e.amount), 0) from public.limit_budget_extras e where e.user_id = p and e.created_at >= t - interval '30 days' $$;
create function app_private.budget_frees_at(p uuid, t timestamptz) returns timestamptz language sql stable as $$
  select min(e.created_at) + interval '30 days 1 second' from public.limit_budget_extras e where e.user_id = p and e.created_at >= t - interval '30 days' $$;
create function app_private.repay_plus_one_room(p uuid, t timestamptz, x uuid default null) returns jsonb language sql stable as $$
  select case when exists (select 1 from public.raise_stub s where s.user_id = p and s.grp is distinct from 'g3') then '{"reason": "no_tier"}'::jsonb
    else jsonb_build_object('reason', null, 'group', 'g3', 'budget', 3, 'used', app_private.spin_budget_used(p, t, null, true),
                            'left', greatest(3 - app_private.spin_budget_used(p, t, null, true), 0), 'ceiling', 35) end $$;
\endif
