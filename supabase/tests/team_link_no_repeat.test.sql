-- Checks for 20261230070000_team_link_no_repeat (run by team_link_no_repeat.sh). Made-up people and papers only.
-- The one list itself is a stand-in here: its answers come from the table "list".
\if :{?stand_ins}
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema auth; create schema app_private;
grant usage on schema app_private to authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select coalesce(current_setting('t.admin', true), '') = 'yes' $$;
create table public.users (id uuid primary key);
create table public.admin_users (user_id uuid, display_name text, active boolean default true);
create table public.proof_requests (id uuid primary key default gen_random_uuid(), token text default md5(random()::text), user_id uuid, items jsonb, message text,
  status text default 'open', created_by text, created_at timestamptz default now(), expires_at timestamptz default now() + interval '14 days',
  declined_at timestamptz, submitted_at timestamptz);
create function app_private.clean_payment_list(jsonb) returns jsonb language sql immutable as $$ select null::jsonb $$;
create table public.calls (what text, id uuid);
create function app_private.proof_request_call(p_what text, p_id uuid) returns void language sql as $$ insert into public.calls values (p_what, p_id) $$;
-- As live on 2026-12-29 (the same text as in still_needed.test.sql).
create function app_private.paper_of_item(i jsonb) returns text language sql immutable set search_path = '' as $$
  select case
           when i->>'id' in ('papers_history', 'cf_bank', 'wallet') then 'papers_history'
           when i->>'id' in ('papers_payslips', 'cf_payslips') then 'papers_payslips'
           when i->>'id' = 'papers_bill' and (i->>'paper_kind' = 'medical' or i->>'kind' = 'medical'
                                              or i->>'label' = 'The prescription or hospital bill') then 'papers_bill_medical'
           when i->>'id' in ('papers_bill', 'cf_bills') then 'papers_bill'
           when i->>'id' = 'papers_electric' then 'papers_electric'
           when i->>'id' in ('papers_gscore', 'cf_gscore') then 'papers_gscore'
           when i->>'id' = 'papers_pay_lands' then 'papers_pay_lands' end;
$$;
create table public.list (user_id uuid, papers jsonb, broken boolean default false);
create function app_private.still_needed(p uuid) returns jsonb language plpgsql stable as $$
begin
  if (select l.broken from public.list l where l.user_id = p) then raise exception 'the list is broken'; end if;
  return jsonb_build_object('papers', coalesce((select l.papers from public.list l where l.user_id = p), '[]'::jsonb));
end $$;
-- The function as it is before, so the migration has something to replace.
create function public.create_proof_request(p_user_id uuid, p_items jsonb, p_message text default null, p_send boolean default true)
returns jsonb language sql as $$ select null::jsonb $$;
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.row_of(id text, label text, kind text default 'proof') returns jsonb language sql immutable as $$
  select jsonb_build_object('id', id, 'kind', kind, 'label', label, 'hint', null) $$;
-- What the call says: 'made', or the words of the refusal.
create function pg_temp.try(p_user int, p_items jsonb, p_why text default null, p_send boolean default false) returns text language plpgsql as $$
declare r jsonb;
begin
  r := public.create_proof_request(p_user_id => pg_temp.u(p_user), p_items => p_items, p_message => null, p_send => p_send, p_why => p_why);
  return case when r ->> 'id' is not null and r ->> 'token' is not null then 'made' else 'nothing' end;
exception when others then return sqlerrm; end $$;
create function pg_temp.links(n int) returns bigint language sql stable as $$ select count(*) from public.proof_requests q where q.user_id = pg_temp.u(n) $$;
insert into public.users select pg_temp.u(n) from generate_series(1, 20) n;
insert into public.admin_users values (pg_temp.u(99), 'Tess');
select set_config('t.uid', pg_temp.u(99)::text, false) \g /dev/null

-- who
select pg_temp.ok(pg_temp.try(1, jsonb_build_array(pg_temp.row_of('work', 'Work'))) = 'admins only', 'not an admin: refused');
select set_config('t.admin', 'yes', false) \g /dev/null
select pg_temp.ok(pg_temp.try(77, jsonb_build_array(pg_temp.row_of('work', 'Work'))) = 'user not found', 'nobody we know: refused');
select pg_temp.ok(pg_temp.try(1, '[]') = 'ask for 1 to 10 things', 'nothing asked for: refused');

-- the first link
select pg_temp.ok(pg_temp.try(1, jsonb_build_array(pg_temp.row_of('wallet', 'GCash or Maya history'), pg_temp.row_of('address', 'Proof of address')), null, true) = 'made', 'a first link is made');
select pg_temp.ok((select q.why_again is null and q.created_by = 'Tess' from public.proof_requests q where q.user_id = pg_temp.u(1)), 'no reason on it, and who made it');
select pg_temp.ok((select count(*) from public.calls) = 1, 'p_send: it goes to them once');
select pg_temp.ok(pg_temp.try(2, jsonb_build_array(pg_temp.row_of('work', 'Work'))) = 'made', 'a link without p_send');
select pg_temp.ok((select count(*) from public.calls) = 1, 'nothing goes out for it');

-- an open link asks for it already
select pg_temp.ok(pg_temp.try(1, jsonb_build_array(pg_temp.row_of('wallet', 'GCash or Maya history'), pg_temp.row_of('address', 'Proof of address')), null, true)
  = 'They already have a link that asks for: GCash or Maya history, Proof of address. Send that link again.', 'the same rows again: refused, by name');
select pg_temp.ok(pg_temp.links(1) = 1 and (select count(*) from public.calls) = 1, 'no second link, nothing sent');
select pg_temp.ok(pg_temp.try(1, jsonb_build_array(pg_temp.row_of('cf_bank', 'Your bank statement'))) like 'They already have a link that asks for: Your bank statement.%', 'the same paper under another id: refused');
select pg_temp.ok(pg_temp.try(1, jsonb_build_array(pg_temp.row_of('cf_bank', 'Your bank statement')), 'a very good reason') like 'They already have a link%', 'a reason does not open it');
select pg_temp.ok(pg_temp.try(1, jsonb_build_array(pg_temp.row_of('address', 'Proof of address'), pg_temp.row_of('visa', 'Your work visa')))
  = 'They already have a link that asks for: Proof of address. Send that link again.', 'one row repeated, one new: only the repeated one is named');
select pg_temp.ok(pg_temp.try(1, jsonb_build_array(pg_temp.row_of('visa', 'Your work visa'))) = 'made', 'other rows are made');
select pg_temp.ok(pg_temp.links(1) = 2, 'on a second link');
select pg_temp.ok(pg_temp.try(3, jsonb_build_array(pg_temp.row_of('address', 'Proof of address'))) = 'made', 'the link of somebody else does not count');

-- links they can not use any more
insert into public.proof_requests (user_id, items, status, expires_at, declined_at) values
 (pg_temp.u(4), jsonb_build_array(pg_temp.row_of('address', 'Proof of address')), 'submitted', now() + interval '1 day', null),
 (pg_temp.u(5), jsonb_build_array(pg_temp.row_of('address', 'Proof of address')), 'open', now() - interval '1 day', null),
 (pg_temp.u(6), jsonb_build_array(pg_temp.row_of('address', 'Proof of address')), 'open', now() + interval '1 day', now()),
 (pg_temp.u(7), '{"not": "a list"}', 'open', now() + interval '1 day', null);
select pg_temp.ok((select bool_and(pg_temp.try(n, jsonb_build_array(pg_temp.row_of('address', 'Proof of address'))) = 'made') from generate_series(4, 7) n),
  'an answered, expired, turned-down or broken link does not block');

-- "as well as the bank history" is its own ask
select pg_temp.ok(pg_temp.try(8, jsonb_build_array(pg_temp.row_of('papers_history', 'The account your pay goes into'))) = 'made', 'the pay account');
select pg_temp.ok(pg_temp.try(8, jsonb_build_array(pg_temp.row_of('wallet', 'Your GCash or Maya, last 30 days'))) = 'made', 'their GCash or Maya as well: made');
select pg_temp.ok(pg_temp.try(8, jsonb_build_array(pg_temp.row_of('wallet', 'Your GCash or Maya, last 30 days'))) like 'They already have a link%', 'a second one of itself: refused');

-- betting rows, and words
select pg_temp.ok((select bool_and(pg_temp.try(9, jsonb_build_array(pg_temp.row_of('bet_business', 'Receipts'), pg_temp.row_of('agent_page', 'Your page'))) = 'made') from generate_series(1, 2)),
  'betting and agent rows are never compared');
select pg_temp.ok(pg_temp.try(10, jsonb_build_array(pg_temp.row_of('q_a1', 'Who sent the ₱500?', 'question'))) = 'made', 'a question');
select pg_temp.ok(pg_temp.try(10, jsonb_build_array(pg_temp.row_of('q_b2', ' who  SENT the ₱500? ', 'question'))) like 'They already have a link%', 'the same question in other case and spacing: refused');
select pg_temp.ok(pg_temp.try(10, jsonb_build_array(pg_temp.row_of('q_c3', 'Who sent the ₱900?', 'question'))) = 'made', 'another question');

-- a paper we hold
insert into public.list values
 (pg_temp.u(11), '[{"id": "papers_history", "label": "One month", "done": true}, {"id": "papers_payslips", "label": "Payslips", "done": false}]', false),
 (pg_temp.u(12), '[{"id": "papers_bill", "kind": "medical", "label": "The prescription or hospital bill", "done": true}]', false),
 (pg_temp.u(13), '[]', true);
select pg_temp.ok(pg_temp.try(11, jsonb_build_array(pg_temp.row_of('papers_history', 'The account your pay goes into'), pg_temp.row_of('cf_payslips', 'Payslips')))
  = 'We already have: The account your pay goes into. Say why it is needed again (10 letters or more).', 'held: refused without a reason, only the held one is named');
select pg_temp.ok(pg_temp.try(11, jsonb_build_array(pg_temp.row_of('cf_bank', 'Your bank statement')), '  123456789   ') like 'We already have:%', '9 letters are no reason');
select pg_temp.ok(pg_temp.links(11) = 0, 'no link was made');
select pg_temp.ok(pg_temp.try(11, jsonb_build_array(pg_temp.row_of('wallet', 'Your GCash or Maya, last 30 days'))) = 'made', 'the "as well" row needs no reason');
select pg_temp.ok(pg_temp.try(11, jsonb_build_array(pg_temp.row_of('cf_payslips', 'Payslips'))) = 'made', 'a paper that is not complete needs no reason');
select pg_temp.ok(pg_temp.try(11, jsonb_build_array(pg_temp.row_of('papers_history', 'The account your pay goes into')), '  The file stops too early.  ') = 'made', 'with a reason it is made');
select pg_temp.ok((select array_agg(q.why_again) from public.proof_requests q where q.user_id = pg_temp.u(11) and q.why_again is not null) = array['The file stops too early.'], 'the reason is kept, trimmed');
select pg_temp.ok(pg_temp.try(12, jsonb_build_array(pg_temp.row_of('cf_bills', 'The bill you want the loan for'))) = 'made', 'a complete medical bill does not hold back the ordinary bill');
select pg_temp.ok(pg_temp.try(12, jsonb_build_array(pg_temp.row_of('papers_bill', 'The prescription or hospital bill'))) like 'We already have:%', 'the medical bill itself is held');
set client_min_messages = error;
select pg_temp.ok(pg_temp.try(13, jsonb_build_array(pg_temp.row_of('papers_history', 'The account your pay goes into'))) = 'made', 'the list can not be read: the link is still made');
reset client_min_messages;

-- one function, the old way to call it, and who may
select pg_temp.ok((select count(*) from pg_proc p where p.proname = 'create_proof_request') = 1, 'one create_proof_request');
select pg_temp.ok(public.create_proof_request(p_user_id => pg_temp.u(14), p_items => jsonb_build_array(pg_temp.row_of('work', 'Work')), p_message => ' Hi ', p_send => false) ->> 'token' is not null, 'the website''s call of before, with four names, still works');
select pg_temp.ok((select q.message from public.proof_requests q where q.user_id = pg_temp.u(14)) = 'Hi', 'and keeps the note');
select pg_temp.ok(not has_function_privilege('anon', 'public.create_proof_request(uuid, jsonb, text, boolean, text)', 'execute')
  and has_function_privilege('authenticated', 'public.create_proof_request(uuid, jsonb, text, boolean, text)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.ask_key(jsonb)', 'execute'), 'who may run it');
\endif
