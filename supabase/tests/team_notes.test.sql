-- Stand-ins first (psql -f), then the migration twice, then again with -v run_tests=1. See 20261223220000_team_notes.sql.
\set ON_ERROR_STOP on
\if :{?run_tests}
begin;
create temp table results (name text, ok boolean);
insert into public.users (id, username, loan_access_status) select ('00000000-0000-0000-0000-00000000000' || n)::uuid, 'u' || n, 'none' from generate_series(1, 7) n;
update public.users set is_test = true where username = 'u6';
insert into public.pay_landings select id, 'not_landed', '2026-11-15', 9120.25, now() from public.users where username in ('u1', 'u4', 'u6', 'u7');
insert into public.paid_in_cash_says select id, now() from public.users where username = 'u1';
insert into public.income_documents (user_id, doc_type, flags, metrics) select id, 'bank_statement',
  '[{"code":"no_regular_income","severity":"orange","detail":"x"}]', '{"total_in":13494,"not_income":[{"kind":"in_and_out","total":7000}]}' from public.users where username in ('u1', 'u2');
insert into public.income_documents (user_id, doc_type, flags) select id, 'payslip', '[{"code":"ai_label","detail":"x.jpg"},{"code":"ai_generator","detail":"y"}]' from public.users where username = 'u1';

-- pass: every line, in order
insert into public.paper_passes (user_id, given_by, reason) values ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000005', 'paid on time');
insert into results select 'pass writes one note with reason and who', count(*) = 1 and min(reason) = 'paid on time' and min(made_by::text) like '%5' from public.team_notes where user_id::text like '%1';
insert into results select 'its lines', (select array_agg(l->>'key' order by n) from jsonb_array_elements(lines) with ordinality x(l, n)) = '{pay_not_found,papers,passing,ai_label}' from public.team_notes where user_id::text like '%1';
insert into results select 'cash is said', lines->0->>'text' = 'Pay not proven: ₱9,120 from payday 15 Nov is not in the history they sent. They say they are paid in cash.' from public.team_notes where user_id::text like '%1';
insert into results select 'papers in words', lines->1->>'text' = 'Papers not finished: electric bill, Where their pay goes.' from public.team_notes where user_id::text like '%1';
-- same tap: a held request let go = still one note
insert into public.request_declines (user_id) values ('00000000-0000-0000-0000-000000000001');
update public.request_declines set approved_at = now(), approved_note = 'again';
insert into results select 'one tap is one note', count(*) = 1 from public.team_notes where user_id::text like '%1';
-- a later approval replaces the old automatic note, never a typed one
insert into public.team_notes (user_id, source, lines) values ('00000000-0000-0000-0000-000000000001', 'person', '[{"key":"typed","text":"t"}]');
update public.team_notes set created_at = now() - interval '1 day';
insert into public.paper_passes (user_id, reason) values ('00000000-0000-0000-0000-000000000001', 'second');
insert into results select 'later approval replaces', count(*) filter (where source = 'approved') = 1 and count(*) filter (where source = 'person') = 1 from public.team_notes where user_id::text like '%1' and done_at is null;
-- account approved: no loan papers asked, no note when nothing is open
update public.users set loan_access_status = 'approved' where username in ('u2', 'u3', 'u6');
insert into results select 'account: no pay seen + passing, no papers', (select array_agg(l->>'key') from jsonb_array_elements(lines) l) = '{passing,no_pay_seen}' from public.team_notes where user_id::text like '%2';
insert into results select 'nothing open = no note', not exists (select 1 from public.team_notes where user_id::text like '%3');
insert into results select 'test account = no note', not exists (select 1 from public.team_notes where user_id::text like '%6');
update public.users set username = 'u2b', loan_access_status = 'approved' where username = 'u2';
insert into results select 'saved again while approved = no new note', count(*) = 1 from public.team_notes where user_id::text like '%2';
-- a link's Looks good counts only while a request waits
insert into public.proof_requests (user_id) values ('00000000-0000-0000-0000-000000000004'), ('00000000-0000-0000-0000-000000000007');
insert into public.loans (borrower_user_id, loan_status) values ('00000000-0000-0000-0000-000000000004', 'Requested');
update public.proof_requests set review = 'ok', review_note = 'fine';
insert into results select 'link with a request', exists (select 1 from public.team_notes where user_id::text like '%4' and reason = 'fine');
insert into results select 'link without a request', not exists (select 1 from public.team_notes where user_id::text like '%7');
-- a broken check never stops the approval
alter function app_private.betting_finds(uuid, timestamptz) rename to betting_finds_gone;
insert into public.paper_passes (user_id, reason) values ('00000000-0000-0000-0000-000000000007', 'still saved');
insert into results select 'a failure never stops the approval', exists (select 1 from public.paper_passes where reason = 'still saved');
alter function app_private.betting_finds_gone(uuid, timestamptz) rename to betting_finds;
-- the admin functions
set local test.admin = 'no';
do $$ begin perform public.admin_team_notes('00000000-0000-0000-0000-000000000001'); insert into results values ('admins only', false);
exception when insufficient_privilege then insert into results values ('admins only', true); end $$;
set local test.admin = 'yes';
insert into results select 'two lines typed = two lines', jsonb_array_length(public.admin_team_note_add('00000000-0000-0000-0000-000000000003', E'one\n\n  two ')->0->'lines') = 2;
insert into results select 'done hides it', jsonb_array_length(public.admin_team_note_done((select id from public.team_notes where user_id::text like '%3'))) = 0;
do $$ begin perform public.admin_team_note_add('00000000-0000-0000-0000-000000000003', E' \n '); insert into results values ('empty refused', false);
exception when raise_exception then insert into results values ('empty refused', true); end $$;
insert into results select 'nobody signed in can read the table', not has_table_privilege('authenticated', 'public.team_notes', 'select') and not has_function_privilege('anon', 'public.admin_team_notes(uuid)', 'execute');
select name from results where ok is not true;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
rollback;
\else
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; create role authenticated; create role service_role; end if;
end $$;
create schema app_private; create schema private; create schema auth;
create type access_status as enum ('none', 'approved', 'rejected');
create function auth.uid() returns uuid language sql stable as 'select null::uuid';
create function private.current_user_is_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), '') = 'yes' $$;
create table public.users (id uuid primary key, username text, display_name text, is_test boolean, loan_access_status access_status);
create table public.pay_landings (user_id uuid, status text, payday date, payslip_net numeric, checked_at timestamptz);
create table public.paid_in_cash_says (user_id uuid, said_at timestamptz);
create table public.income_documents (user_id uuid, doc_type text, status text default 'done', decision text, flags jsonb, metrics jsonb, created_at timestamptz default now());
create table public.loans (borrower_user_id uuid, loan_status text, reason text, created_at timestamptz default now());
create table public.loan_request_drafts (user_id uuid, reason text);
create table public.paper_passes (user_id uuid, given_by uuid, reason text);
create table public.request_declines (user_id uuid, approved_at timestamptz, approved_by uuid, approved_note text);
create table public.proof_requests (user_id uuid, review text, review_note text);
create function app_private.papers_rule_on() returns boolean language sql as 'select true';
create function app_private.paper_states(uuid, text) returns jsonb language sql as $$ select '[{"id":"papers_history","label":"One month","state":"done"},{"id":"papers_electric","label":"Your electric bill","state":"ask"},{"id":"x","label":"Where your pay goes","state":"waiting_team"},{"id":"papers_pay_lands","label":"Where your pay arrives","state":"ask"}]'::jsonb $$;
create function app_private.betting_finds(uuid, timestamptz) returns table (src text, at timestamptz, php numeric, open integer, names text[]) language sql as 'select null::text, null::timestamptz, null::numeric, null::int, null::text[] where false';
\endif
