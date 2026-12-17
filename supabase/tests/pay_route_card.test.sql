-- Tests for 20261216130000_pay_route_card.sql ("How do you get paid?"). Run on a throwaway local Postgres:
--   1. this file (stand-ins, the \else block)
--   2. the real pay_history_covers, pay_lands_from, say_paid_in_cash, papers_check and paper_states out of
--      20261215250000_papers_gaps.sql (supabase/tests/pay_route_card.sh cuts them out)
--   3. 20261216130000_pay_route_card.sql TWICE (it must be safe to re-run)
--   4. this file with -v run_tests=1. Expected last line "N/N passed".
-- Made-up people only.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values ('pay_route_card', p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false) $$;
create or replace function pg_temp.ans(p_patch jsonb default '{}') returns jsonb language sql as $$
  select '{"where": "bank", "account": " BPI ", "when": "once", "days": [30], "amount": 18000, "who": "employer", "from": "Sample  Trading"}'::jsonb || p_patch $$;
create or replace function pg_temp.refused(p_patch jsonb) returns boolean language plpgsql as $$
begin perform public.save_pay_route(pg_temp.ans(p_patch)); return false; exception when sqlstate '22023' then return true; end $$;
-- The check's row for u(1), for the answer on file. ask_from = days ago.
create or replace function pg_temp.chk(p_status text, p_days int default 10, p_old boolean default false) returns void language sql as $$
  insert into public.pay_route_checks (user_id, status, ask_from, route_at)
  select id, p_status, (now() at time zone 'Asia/Manila')::date - p_days, case when p_old then pay_route_at - interval '1 hour' else pay_route_at end from public.users where id = pg_temp.u(1)
  on conflict (user_id) do update set status = excluded.status, ask_from = excluded.ask_from, route_at = excluded.route_at $$;
create or replace function pg_temp.landing(p_status text, p_payday date default null, p_detail text default '') returns void language sql as $$
  insert into public.pay_landings (user_id, status, payday, checked_at, detail) values (pg_temp.u(1), p_status, p_payday, now(), p_detail)
  on conflict (user_id) do update set status = excluded.status, payday = excluded.payday, checked_at = excluded.checked_at, detail = excluded.detail $$;
create or replace function pg_temp.row() returns jsonb language sql as $$
  select x from jsonb_array_elements(app_private.paper_states(pg_temp.u(1), 'food')) x where x->>'id' = 'papers_pay_lands' $$;

-- The card's own state
select pg_temp.as_user(1);
select pg_temp.check('switch missing: not shown', public.pay_route_state()->>'show' = 'false');
select pg_temp.sw('on');
select pg_temp.check('on: shown, with what they said lands', public.pay_route_state()->>'show' = 'true' and public.pay_route_state()->>'net' = '18000', public.pay_route_state()::text);
select pg_temp.as_user(2);
select pg_temp.check('Indonesia: never', public.pay_route_state()->>'show' = 'false');
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check('signed out: not shown', public.pay_route_state()->>'show' = 'false');
do $$ begin perform public.save_pay_route(pg_temp.ans()); perform pg_temp.check('signed out: cannot save', false);
exception when sqlstate '42501' then perform pg_temp.check('signed out: cannot save', true); end $$;

-- What is refused
select pg_temp.as_user(1);
select pg_temp.check('refused: ' || p::text, pg_temp.refused(p)) from (values
  ('{"where": "paypal"}'::jsonb), ('{"where": null}'), ('{"when": "daily"}'), ('{"who": "me"}'), ('{"amount": 0}'), ('{"amount": 1.5}'), ('{"amount": "18000"}'), ('{"amount": 2000001}'),
  ('{"days": []}'), ('{"days": [15, 30]}'), ('{"days": [0]}'), ('{"days": [32]}'), ('{"days": ["30"]}'), ('{"days": null}'), ('{"when": "twice", "days": [15]}'), ('{"when": "twice", "days": [15, 15]}'),
  ('{"when": "changes"}'), ('{"account": ""}'), ('{"account": "1"}'), ('{"account": null}'), ('{"from": "okay"}'), ('{"from": "ok"}'), ('{"from": null}'), ('{"who": "family", "from": "wala"}')) t(p);
select pg_temp.check('nothing was saved by a refused answer', (select pay_route is null and pay_route_at is null and payday_days is null from public.users where id = pg_temp.u(1)));
select pg_temp.check('names ok: ' || n, app_private.pay_route_name_ok(n)) from jsonb_array_elements_text(:'names'::jsonb -> 'ok') n;
select pg_temp.check('names refused: ' || n, not app_private.pay_route_name_ok(n)) from jsonb_array_elements_text(:'names'::jsonb -> 'bad') n;

-- Switched off, or Indonesia: nothing is saved
select pg_temp.sw('off');
select pg_temp.check('switch off: not saved', not public.save_pay_route(pg_temp.ans()) and (select pay_route is null from public.users where id = pg_temp.u(1)));
select pg_temp.sw('on');
select pg_temp.as_user(2);
select pg_temp.check('Indonesia: not saved', not public.save_pay_route(pg_temp.ans()) and (select pay_route is null from public.users where id = pg_temp.u(2)));
select pg_temp.as_user(1);

-- The app can't write the answer into users itself
grant select, insert, update on public.users to authenticated;
set role authenticated;
update public.users set pay_route = '{"from": "x"}', pay_route_at = now(), income_type = 'job' where id = '00000000-0000-0000-0000-000000000001';
insert into public.users (id, username, pay_route, pay_route_at) values ('00000000-0000-0000-0000-000000000003', 'three', '{"from": "x"}', now());
reset role;
select pg_temp.check('the app cannot write the answer itself, the rest of its update goes on', (select pay_route is null and pay_route_at is null and income_type = 'job' from public.users where id = pg_temp.u(1))
  and (select pay_route is null and pay_route_at is null from public.users where id = pg_temp.u(3)));
update public.users set income_type = 'none' where id = pg_temp.u(1);

-- "I'm paid in cash" was said on the papers screen; now they say a bank
insert into public.paid_in_cash_says (user_id, said_at) values (pg_temp.u(1), now());

-- Saved as they said it, only these keys
select pg_temp.check('saved', public.save_pay_route(pg_temp.ans('{"hack": true}')));
select pg_temp.check('the answer, cleaned', (select pay_route from public.users where id = pg_temp.u(1)) =
  '{"where": "bank", "account": "BPI", "when": "once", "days": [30], "amount": 18000, "who": "employer", "from": "Sample Trading"}'::jsonb, (select pay_route::text from public.users where id = pg_temp.u(1)));
select pg_temp.check('the due date follows this payday', (select payday_days = '{30}' and payday_days_at is not null from public.users where id = pg_temp.u(1)));
select pg_temp.check('asked once', public.pay_route_state()->>'show' = 'false');
select pg_temp.check('nobody else changed', (select pay_route is null from public.users where id = pg_temp.u(2)));
select pg_temp.check('not cash: what they said about cash before is gone', not exists (select 1 from public.paid_in_cash_says));

-- The paper
select pg_temp.check('not checked yet: not asked', pg_temp.row() is null);
select pg_temp.chk('no_history');
select pg_temp.check('no history of that account: asked, with its name and the payday',
  pg_temp.row()->>'state' = 'missing' and pg_temp.row()->>'hint' = 'The history of your BPI, from ' || to_char((now() at time zone 'Asia/Manila')::date - 10, 'FMDD Mon') || ' to today'
  and (pg_temp.row()->>'from')::date = (now() at time zone 'Asia/Manila')::date - 10 and pg_temp.row()->>'cash' = 'offer', pg_temp.row()::text);
select pg_temp.landing(s), pg_temp.check('asked whatever the payslip says: ' || s, pg_temp.row()->>'state' = 'missing') from (values ('no_payslip'), ('no_history'), ('unclear')) t(s);
select pg_temp.landing('landed');
select pg_temp.check('the payslip''s pay was seen landing: not asked', pg_temp.row() is null);
select pg_temp.landing('not_landed');
select pg_temp.check('the payslip rule keeps its own words', pg_temp.row()->>'hint' = 'The history of the account your pay goes into, showing your last payday', pg_temp.row()::text);
select pg_temp.landing('unclear', (now() at time zone 'Asia/Manila')::date - 12);
select pg_temp.check('the payslip rule''s payday comes first', pg_temp.row()->>'hint' like 'The history of the account your pay goes into, from %' and (pg_temp.row()->>'from')::date = (now() at time zone 'Asia/Manila')::date - 12, pg_temp.row()::text);
delete from public.pay_landings;
select pg_temp.chk(s), pg_temp.check('not asked when ' || s, pg_temp.row() is null) from (values ('matched'), ('mismatch'), ('not_found'), ('cash')) t(s);
select pg_temp.chk('no_history', 2);
select pg_temp.check('payday was 2 days ago: too early', pg_temp.row() is null);
select pg_temp.chk('no_history', 61);
select pg_temp.check('a payday two months ago: no', pg_temp.row() is null);
select pg_temp.chk('no_history', 10, true);
select pg_temp.check('a check of an older answer: no', pg_temp.row() is null);
select pg_temp.chk('no_history');
select pg_temp.sw('off');
select pg_temp.check('switch off: not asked', pg_temp.row() is null);
select pg_temp.sw('on');
update public.users set market = 'ID' where id = pg_temp.u(1);
select pg_temp.check('Indonesia: not asked', pg_temp.row() is null);
update public.users set market = null where id = pg_temp.u(1);

-- "Not BPI? Change it" (20261217200000)
create or replace function pg_temp.route() returns jsonb language sql as $$ select pay_route from public.users where id = pg_temp.u(1) $$;
create temp table before_change as select pay_route, payday_days from public.users where id = pg_temp.u(1);
insert into public.paid_in_cash_says (user_id, said_at) values (pg_temp.u(1), now());
select pg_temp.check('the same account again: nothing', public.change_pay_account('bank', ' bpi ')->>'reason' = 'same');
select pg_temp.check('changed to GCash', public.change_pay_account('gcash', 'x')->>'ok' = 'true');
select pg_temp.check('only the account changed, and the team sees the first one',
  pg_temp.route() = (select pay_route from before_change) || '{"where": "gcash", "account": null, "was": "BPI"}'
  and (select u.payday_days = b.payday_days from public.users u, before_change b where u.id = pg_temp.u(1)), pg_temp.route()::text);
select pg_temp.check('no check of it yet: still asked, now for GCash', pg_temp.row()->>'state' = 'missing' and pg_temp.row()->>'hint' like 'The history of your GCash, from %', pg_temp.row()::text);
select pg_temp.check('"paid in cash" said before is gone', not exists (select 1 from public.paid_in_cash_says));
select pg_temp.check('a third account: the first one is kept', public.change_pay_account('bank', ' Sample   Bank ')->>'ok' = 'true' and pg_temp.route()->>'account' = 'Sample Bank' and pg_temp.route()->>'was' = 'BPI', pg_temp.route()::text);
select pg_temp.check('back to the first one: nothing to say', public.change_pay_account('bank', 'BPI')->>'ok' = 'true' and pg_temp.route() = (select pay_route from before_change), pg_temp.route()::text);
select pg_temp.chk(s), pg_temp.check('checked already (' || s || '): stays as said', public.change_pay_account('gcash')->>'reason' = 'not_needed') from (values ('matched'), ('mismatch'), ('not_found')) t(s);
select pg_temp.chk('no_history', 10, true);
select pg_temp.check('a check of an older answer: not now', public.change_pay_account('gcash')->>'reason' = 'not_needed');
select pg_temp.chk('no_history');
create or replace function pg_temp.bad_place(w text, a text) returns boolean language plpgsql as $$
begin perform public.change_pay_account(w, a); return false; exception when sqlstate '22023' then return true; end $$;
select pg_temp.check('refused: ' || coalesce(w, 'null') || ' ' || coalesce(a, 'null'), pg_temp.bad_place(w, a)) from (values ('cash', null), (null, null), ('paypal', null), ('bank', null), ('bank', '1'), ('bank', '12 34')) t(w, a);
select pg_temp.sw('off');
select pg_temp.check('switch off: nothing', public.change_pay_account('gcash')->>'reason' = 'off');
select pg_temp.sw('on');
select pg_temp.as_user(2);
select pg_temp.check('somebody with no answer: nothing', public.change_pay_account('gcash')->>'reason' = 'not_needed');
select pg_temp.as_user(1);
select pg_temp.check('visitors cannot call it', not has_function_privilege('anon', 'public.change_pay_account(text, text)', 'execute') and has_function_privilege('authenticated', 'public.change_pay_account(text, text)', 'execute'));

-- Paid in cash
select pg_temp.check('"I''m paid in cash" works for this ask too', public.say_paid_in_cash()->>'ok' = 'true' and pg_temp.row()->>'state' = 'waiting_team' and pg_temp.row()->>'cash' = 'said', pg_temp.row()::text);
delete from public.paid_in_cash_says;
select pg_temp.chk('matched');
select pg_temp.check('and only when asked', public.say_paid_in_cash()->>'reason' = 'not_needed');
select pg_temp.check('cash on the card', public.save_pay_route(pg_temp.ans('{"where": "cash", "account": "BPI", "when": "twice", "days": [31, 15]}')));
select pg_temp.check('cash: no account kept, said once, days in order', (select pay_route->>'account' is null and payday_days = '{15,31}' from public.users where id = pg_temp.u(1))
  and (select count(*) = 1 from public.paid_in_cash_says where user_id = pg_temp.u(1)));
select pg_temp.chk('no_history');
select pg_temp.check('cash: no history asked', pg_temp.row() is null);
select pg_temp.check('customers: saved', public.save_pay_route(pg_temp.ans('{"who": "customers", "from": "x", "when": "changes", "days": [], "where": "gcash"}')));
select pg_temp.check('customers: no name needed, "it changes" has no days', (select pay_route->'from' = 'null'::jsonb and payday_days = '{}' from public.users where id = pg_temp.u(1)));

-- The team's page
select pg_temp.check('the team sees the answer and the check', (public.admin_user_dossier(pg_temp.u(1))->'pay_route'->>'where') = 'gcash'
  and (public.admin_user_dossier(pg_temp.u(1))->'pay_route_check'->>'status') = 'no_history' and not (public.admin_user_dossier(pg_temp.u(1))->'pay_route_check' ? 'user_id'));

-- Who may call what
select pg_temp.check('borrowers cannot read or write the checks', not has_table_privilege('authenticated', 'public.pay_route_checks', 'select') and not has_table_privilege('anon', 'public.pay_route_checks', 'insert')
  and (select relrowsecurity from pg_class where oid = 'public.pay_route_checks'::regclass));
select pg_temp.check('visitors cannot call the card', not has_function_privilege('anon', 'public.save_pay_route(jsonb)', 'execute') and not has_function_privilege('anon', 'public.pay_route_state()', 'execute')
  and has_function_privilege('authenticated', 'public.save_pay_route(jsonb)', 'execute'));
select pg_temp.check('the helpers are not callable from outside', not has_function_privilege('authenticated', 'app_private.pay_route_from(uuid)', 'execute') and not has_function_privilege('authenticated', 'app_private.pay_route_account(uuid)', 'execute'));
select pg_temp.check('the patched functions kept their rights', has_function_privilege('authenticated', 'public.say_paid_in_cash()', 'execute') and not has_function_privilege('anon', 'public.say_paid_in_cash()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.papers_check(uuid, text)', 'execute'));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema app_private; create schema auth;
grant usage on schema app_private, public, auth to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.telegram_bot_settings (key text primary key, value text);
create table public.users (id uuid primary key, username text, market text, is_test boolean, income_type text, pay_answers jsonb, pay_answers_at timestamptz, payday_days smallint[], payday_days_at timestamptz);
insert into public.users (id, username, market, pay_answers, income_type) values
  ('00000000-0000-0000-0000-000000000001', 'one', null, '{"net": 18000}', 'none'), ('00000000-0000-0000-0000-000000000002', 'two', 'ID', null, 'none');
create table public.pay_landings (user_id uuid primary key, status text, payday date, checked_at timestamptz, detail text);
create table public.paid_in_cash_says (user_id uuid primary key, said_at timestamptz);
create table public.pre_screenings (id uuid, user_id uuid, intake jsonb, draft_intake jsonb, intake_reads jsonb, payslip_month jsonb, created_at timestamptz);
create table public.income_documents (id uuid default gen_random_uuid(), user_id uuid, status text default 'done', doc_type text, verdict text, resend_reason text, decision text, extracted jsonb, metrics jsonb, password_at timestamptz, created_at timestamptz default now());
create table public.document_scans (user_id uuid, origin text, pre_screening_id uuid, slot text, doc_type text, extracted jsonb, created_at timestamptz);
create table public.borrower_statements (user_id uuid, date_from date, date_to date, submitted_at timestamptz, created_at timestamptz);
create table public.borrower_evidence (user_id uuid, key text, value jsonb, updated_at timestamptz);
create table public.paper_sends (doc_id uuid, user_id uuid, paper text, created_at timestamptz default now());
create table public.proof_requests (user_id uuid, status text, review text, files jsonb, submitted_at timestamptz, created_at timestamptz);
create table public.evidence_card_attempts (user_id uuid, card text, path text, readable boolean, created_at timestamptz);
-- Helpers of the papers rule that these tests do not exercise.
create function app_private.evidence_try_date(t text) returns date language sql immutable as $$ select case when t ~ '^\d{4}-\d{2}-\d{2}$' then t::date end $$;
create function app_private.raise_proof_parts(p uuid) returns jsonb language sql stable as $$ select '{}'::jsonb $$;
create function app_private.paper_link_ok(p uuid) returns text[] language sql stable as $$ select '{}'::text[] $$;
create function app_private.papers_history_ok(p uuid) returns boolean language sql stable as $$ select true $$;
create function app_private.papers_reason_is_medical(t text) returns boolean language sql immutable as $$ select false $$;
create function app_private.papers_reason_is_bill(t text) returns boolean language sql immutable as $$ select false $$;
create function app_private.lending_apps_seen(p uuid) returns text[] language sql stable as $$ select '{}'::text[] $$;
create function app_private.paper_link_state(p uuid, t text, m boolean default false) returns jsonb language sql stable as $$ select null::jsonb $$;
create function app_private.paper_link_scans(p uuid) returns table (s_type text, s_created timestamptz) language sql stable as $$ select null::text, null::timestamptz where false $$;
create function app_private.paper_span_days(x jsonb, t timestamptz) returns int language sql stable as $$ select null::int $$;
create function public.admin_user_dossier(p_user uuid) returns jsonb language plpgsql stable security definer as $$
declare r jsonb;
begin
  select jsonb_build_object('id', u.id) || jsonb_build_object('pay_answers', u.pay_answers, 'pay_answers_at', u.pay_answers_at) into r from public.users u where u.id = p_user;
  return r;
end $$;
\endif
