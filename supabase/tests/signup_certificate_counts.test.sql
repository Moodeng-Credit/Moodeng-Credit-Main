-- Tests for 20261228001000_signup_certificate_counts.sql (a certificate from sign-up counts, pay must be seen arriving).
-- Run with supabase/tests/signup_certificate_counts.sh. Expected last line "N/N passed". Made-up people only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
-- "clean", or "no: why" with "(check)" when only our own check has to run.
create function pg_temp.look(n int) returns text language sql as $$
  select case when (j ->> 'clean')::boolean then 'clean' else 'no: ' || (j ->> 'why') || case when j ? 'needs_check' then ' (check)' else '' end end
    from (select public.clean_for_loan(pg_temp.u(n)) as j) x $$;
create function pg_temp.line(n int, k text) returns text language sql as $$
  select (x ->> 'state') || ': ' || (x ->> 'text') from jsonb_array_elements(public.admin_person_checklist(pg_temp.u(n)) -> 'lines') x where x ->> 'key' = k $$;
-- Somebody with everything in and our check run after it.
create function pg_temp.good(n int, p_papers text[] default array['history=done', 'payslips=done']) returns void language sql as $$
  insert into public.users (id, username, loan_access_status, messenger_verified_at, about_you_at, household_pledge_at, created_at, prescreen_path)
  values (pg_temp.u(n), 'sample' || n, 'none', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', true);
  insert into public.pre_screenings (id, user_id, name, status, sent_at, graded_at, created_at, grade, score, intake, intake_result, auto_check, team_card)
  values (pg_temp.u(1000 + n), pg_temp.u(n), 'Sample ' || n, 'graded', now() - interval '2 days', now() - interval '2 days', now() - interval '3 days', '{}', 90,
          '{"purpose": {"v": "school"}}', '{"holds": []}', jsonb_build_object('flags', '[]'::jsonb, 'at', now() - interval '1 hour'), '{"chat": 1, "msg": 2}');
  insert into public.test_papers (user_id, papers)
  select pg_temp.u(n), jsonb_agg(jsonb_build_object('id', 'papers_' || split_part(p, '=', 1), 'state', split_part(p, '=', 2), 'label', split_part(p, '=', 1)) order by o)
    from unnest(p_papers) with ordinality t(p, o);
  insert into public.test_facts values (pg_temp.u(n), '{"errors": []}') $$;
-- Somebody whose payslip row is done by a certificate from sign-up with 24,000 a month on it.
create function pg_temp.cert(n int) returns void language sql as $$
  select pg_temp.good(n);
  update public.test_papers set papers = (select jsonb_agg(case when x ->> 'id' = 'papers_payslips' then x || '{"by": "letter"}' else x end) from jsonb_array_elements(papers) x) where user_id = pg_temp.u(n);
  update public.pre_screenings set coe_read = '{"doc": "a/coe-1.jpg"}' where user_id = pg_temp.u(n);
  insert into public.test_coe values (pg_temp.u(n), 24000) $$;
create function pg_temp.route(n int, s text, amount_ok boolean, monthly numeric, seen date) returns void language sql as $$
  insert into public.pay_route_checks (user_id, status, amount_ok, monthly, seen_on) values (pg_temp.u(n), s, amount_ok, monthly, seen) $$;
create function pg_temp.letter(n int) returns text language sql as $$ select app_private.pay_letter(pg_temp.u(n))::text $$;

-- ── Pay seen arriving ──
select pg_temp.cert(1);
select pg_temp.is('1 the certificate counts', pg_temp.letter(1), '{"php": 24000, "sent": "signup"}');
select pg_temp.is('1 pay never seen: open', pg_temp.line(1, 'pay'), 'person: only a work certificate shows their pay, it is not seen arriving yet');
select pg_temp.is('1 never without a call', pg_temp.look(1), 'no: Pay: only a work certificate shows their pay, it is not seen arriving yet');
select pg_temp.cert(2); select pg_temp.route(2, 'matched', true, 25000, current_date - 9);
select pg_temp.is('2 seen and fits', pg_temp.line(2, 'pay'), 'done: a work certificate with the pay on it, no payslip; their pay is seen arriving in their account');
select pg_temp.is('2 clean', pg_temp.look(2), 'clean');
select pg_temp.cert(3); select pg_temp.route(3, 'matched', true, 60000, current_date - 9);
select pg_temp.is('3 far more than on the certificate', pg_temp.look(3), 'no: Pay: their money history does not fit the pay on their work certificate');
select pg_temp.cert(4); select pg_temp.route(4, 'matched', true, 9000, current_date - 9);
select pg_temp.is('4 far less', app_private.letter_pay_seen(pg_temp.u(4)), 'not_fit');
select pg_temp.cert(5); select pg_temp.route(5, 'not_found', null, null, null);
select pg_temp.is('5 looked for, not found', app_private.letter_pay_seen(pg_temp.u(5)), 'not_fit');
select pg_temp.cert(6); select pg_temp.route(6, 'matched', true, 24000, current_date - 80);
select pg_temp.is('6 the last pay is old: maybe an old job', app_private.letter_pay_seen(pg_temp.u(6)), 'not_seen');
select pg_temp.cert(7); select pg_temp.route(7, 'cash', null, null, null);
select pg_temp.is('7 paid in cash: a person asks', app_private.letter_pay_seen(pg_temp.u(7)), 'not_seen');
select pg_temp.cert(8); insert into public.pay_landings (user_id, status) values (pg_temp.u(8), 'landed');
select pg_temp.is('8 seen by their payslips', pg_temp.look(8), 'clean');
select pg_temp.cert(9); select pg_temp.route(9, 'matched', true, 24000, current_date - 9);
insert into public.pay_landings (user_id, status) values (pg_temp.u(9), 'not_landed');
select pg_temp.is('9 the two checks disagree: a person looks', app_private.letter_pay_seen(pg_temp.u(9)), 'not_fit');
select pg_temp.cert(10);
update public.pre_screenings set team_decision = 'good', team_decided_by = 'George', team_decided_at = now() where user_id = pg_temp.u(10);
select pg_temp.is('10 a yes for a call does not settle it', pg_temp.line(10, 'pay'), 'person: only a work certificate shows their pay, it is not seen arriving yet');
select pg_temp.cert(12); select pg_temp.route(12, 'matched', true, 25000, current_date - 9);
update public.pre_screenings set intake_result = '{"holds": ["unproven"]}' where user_id = pg_temp.u(12);
select pg_temp.is('12 another worry: "no payslip" stays in sight', pg_temp.line(12, 'pay'), 'person: a work certificate with the pay on it, no payslip; said far more income than the proof shows');
select pg_temp.cert(13); select pg_temp.route(13, 'matched', true, 25000, current_date - 9);
update public.pre_screenings set intake_result = '{"holds": ["no_read"]}' where user_id = pg_temp.u(13);
select pg_temp.is('13 a proof we could not read: the certificate does not settle it', pg_temp.line(13, 'pay'), 'person: a work certificate with the pay on it, no payslip; a proof of income we could not read');
select pg_temp.good(11);
select pg_temp.is('11 real payslips: as before', pg_temp.line(11, 'pay'), 'done: payslips: here');
select pg_temp.is('11 clean as before', pg_temp.look(11), 'clean');

-- ── Payslips win over the certificate ──
select pg_temp.cert(20); update public.pre_screenings set payslip_month = '{"agreed": true, "gross": 12000, "months": 0.5, "status": "part"}' where user_id = pg_temp.u(20);
select pg_temp.is('20 half a month that fits: enough together', pg_temp.letter(20), '{"php": 24000, "sent": "signup"}');
select pg_temp.cert(21); update public.pre_screenings set payslip_month = '{"agreed": true, "gross": 21000, "months": 0.5, "status": "part"}' where user_id = pg_temp.u(21);
select pg_temp.is('21 payslips say far more', pg_temp.letter(21), null);
select pg_temp.cert(22); update public.pre_screenings set payslip_month = '{"agreed": false}' where user_id = pg_temp.u(22);
select pg_temp.is('22 payslips we cannot compare', pg_temp.letter(22), null);
select pg_temp.cert(23); update public.pre_screenings set intake = intake || '{"slip": true}' where user_id = pg_temp.u(23);
select pg_temp.is('23 a payslip with no month worked out', pg_temp.letter(23), null);
select pg_temp.cert(24); insert into public.income_documents (user_id, doc_type, status, created_at) values (pg_temp.u(24), 'payslip', 'done', now());
select pg_temp.is('24 a payslip sent later that is not a month', pg_temp.letter(24), null);
select pg_temp.cert(25); update public.pre_screenings set coe_read = '{"doc": "held/coe.jpg"}' where user_id = pg_temp.u(25);
select pg_temp.is('25 a person must look at the file', pg_temp.letter(25), null);
select pg_temp.cert(27); update public.pre_screenings set intake = intake || '{"slip": "held/slip.jpg"}', payslip_month = '{"agreed": true, "gross": 12000, "months": 0.5}' where user_id = pg_temp.u(27);
select pg_temp.is('27 the payslip next to it failed our file check', pg_temp.letter(27), null);
select pg_temp.cert(28); insert into public.test_link values (pg_temp.u(28), '{"state": "waiting_team"}');
select pg_temp.is('28 payslips on a link wait for the team', pg_temp.letter(28), null);
select pg_temp.cert(29); insert into public.test_again values (pg_temp.u(29), now());
select pg_temp.is('29 the team asked for payslips again', pg_temp.letter(29), null);
select pg_temp.cert(33); insert into public.test_again values (pg_temp.u(33), now() - interval '20 days');
select pg_temp.is('33 asked again before this interview: over', pg_temp.letter(33), '{"php": 24000, "sent": "signup"}');
select pg_temp.cert(34); insert into public.income_documents (user_id, doc_type, status, created_at, decision) values (pg_temp.u(34), 'payslip', 'done', now(), 'declined');
select pg_temp.is('34 the team said no to a payslip', pg_temp.letter(34), null);
select pg_temp.good(26);
select pg_temp.is('26 no certificate', coalesce(pg_temp.letter(26), app_private.letter_pay_seen(pg_temp.u(26))), null);

-- ── Sent later: as it was, and the pay must be seen too ──
select pg_temp.good(30);
insert into public.income_documents (user_id, doc_type, status, created_at, metrics)
values (pg_temp.u(30), 'other', 'done', now(), '{"pay_papers": [{"kind": "coe", "agreed": true, "name_matches": true, "amount": 24000, "per": "month"}]}');
select pg_temp.is('30 counts', pg_temp.letter(30), '{"php": 24000, "sent": "later"}');
select pg_temp.good(31);
insert into public.income_documents (user_id, doc_type, status, created_at, metrics)
values (pg_temp.u(31), 'other', 'done', now(), '{"pay_papers": [{"kind": "contract", "agreed": true, "name_matches": true, "amount": 700, "per": "month"}]}');
select pg_temp.route(31, 'matched', true, 40000, current_date - 9);
select pg_temp.is('31 a client contract still counts', pg_temp.letter(31), '{"php": null, "sent": "later"}');
select pg_temp.is('31 but nothing to compare its pay with: a person looks', app_private.letter_pay_seen(pg_temp.u(31)), 'not_seen');
select pg_temp.good(32);
insert into public.income_documents (user_id, doc_type, status, created_at, metrics)
values (pg_temp.u(32), 'other', 'done', now(), '{"pay_papers": [{"kind": "coe", "agreed": true, "name_matches": false, "amount": 24000}]}');
select pg_temp.is('32 another name', pg_temp.letter(32), null);

select pg_temp.is('70 nobody outside calls them', (select string_agg(has_function_privilege(r, f, 'execute')::text, ' ')
  from unnest(array['anon', 'authenticated']) r, unnest(array['app_private.pay_letter(uuid)', 'app_private.letter_pay_seen(uuid)']) f), 'false false false false');

select name || '  ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- ── Stand-ins, on top of those of the checklist's tests ──
create table public.test_coe (user_id uuid, php numeric);
alter table public.borrower_statements add column if not exists used_by text;
alter table public.pre_screenings add column if not exists coe_read jsonb, add column if not exists payslip_month jsonb, add column if not exists intake_reads jsonb, add column if not exists draft_intake jsonb;
alter table public.income_documents add column if not exists metrics jsonb, add column if not exists extracted jsonb, add column if not exists doc_checks jsonb, add column if not exists decision text,
  add column if not exists decided_by text, add column if not exists verdict text, add column if not exists doc_type text, add column if not exists status text;
create table if not exists public.pay_landings (user_id uuid, status text);
create table if not exists public.pay_route_checks (user_id uuid, status text, amount_ok boolean, monthly numeric, seen_on date);
create or replace function app_private.safe_num(t text) returns numeric language sql immutable as $$ select case when t ~ '^-?[0-9.]+$' then t::numeric end $$;
create function app_private.limit_coe_evidence(p uuid) returns jsonb language sql stable as $$ select jsonb_build_object('monthly_php', php) from public.test_coe where user_id = p $$;
create function app_private.prescreen_coe_monthly_php(r jsonb, d date) returns numeric language sql immutable as $$ select case when r ->> 'kind' = 'coe' and r ->> 'readable' = 'true' then (r ->> 'amount')::numeric end $$;
create table public.test_link (user_id uuid, j jsonb);
create table public.test_again (user_id uuid, at timestamptz);
create function app_private.paper_link_state(p uuid, k text) returns jsonb language sql stable as $$ select j from public.test_link where user_id = p $$;
create function app_private.paper_asked_again(p uuid, x jsonb) returns timestamptz language sql stable as $$ select coalesce((select max(at) from public.test_again where user_id = p), '-infinity') $$;
create function app_private.paper_file_held(p text) returns boolean language sql stable as $$ select coalesce(p, '') like 'held/%' $$;
create function app_private.paper_held(c jsonb, d text, b text) returns boolean language sql stable as $$ select false $$;
create function app_private.evidence_intake_read(i jsonb, r jsonb, k text) returns jsonb language sql stable as $$ select case when i ? 'slip' then jsonb_build_object('doc_type', 'payslip', 'path', i ->> 'slip') end $$;
\endif
