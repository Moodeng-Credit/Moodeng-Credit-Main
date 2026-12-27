-- Tests for 20261227230000_wrong_paper_still_missing.sql (another paper than we asked for = still missing, their turn).
-- Run with supabase/tests/wrong_paper.sh. Expected last line "N/N passed". Made-up people only.
\if :{?stand_ins}
-- what the three other stand-ins do not have
create table public.document_scans (user_id uuid, origin text, slot text, paths text[], doc_type text, readable boolean, extracted jsonb, created_at timestamptz default now());
create table public.paper_cant_says (user_id uuid, paper text, why text, said_at timestamptz);
create table if not exists public.old_loan_plans (id uuid primary key, user_id uuid, status text, owed numeric);
alter table public.proof_requests add column if not exists files jsonb, add column if not exists answers jsonb, add column if not exists review text,
  add column if not exists review_note text, add column if not exists token text default replace(gen_random_uuid()::text, '-', ''),
  add column if not exists papers jsonb, add column if not exists told_papers text[] default '{}';
alter table public.loans add column if not exists offplatform_settled_at timestamptz;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create or replace function app_private.old_loan_plan_sums(p uuid) returns table (attached numeric, paid numeric) language sql stable as $$ select 0::numeric, 0::numeric $$;
create or replace function app_private.loan_past_due_at(l public.loans) returns timestamptz language sql stable as $$ select l.due_date + interval '1 day' $$;
create or replace function public.needs_pre_kyc_gate(p uuid) returns boolean language sql stable as $$ select false $$;
create or replace function public.my_info_needed() returns jsonb language sql stable as $$ select '{"items": []}'::jsonb $$;
create or replace function app_private.evidence_try_date(t text) returns date language sql stable as $$ select t::date $$;
create or replace function app_private.paper_span_days(j jsonb, at timestamptz) returns integer language sql stable as $$ select (j ->> 'period_end')::date - (j ->> 'period_start')::date + 1 $$;
create or replace function app_private.paper_span_days(j jsonb) returns integer language sql stable as $$ select (j ->> 'period_end')::date - (j ->> 'period_start')::date + 1 $$;
insert into public.telegram_bot_settings (key, value) values ('next_step_card', 'on') on conflict (key) do update set value = 'on';
\elif :{?before}
-- The form's own check: asked for a history and payslips, and what their links say about them.
create or replace function app_private.paper_states(p uuid, r text) returns jsonb language sql stable as $$
  select jsonb_agg(jsonb_build_object('id', id, 'label', label, 'hint', 'x', 'state', 'missing') || coalesce(app_private.paper_link_state(p, id) - 'sent', '{}') order by o)
    from (values (1, 'papers_history', 'One month of GCash or bank history'), (2, 'papers_payslips', 'Payslips for the whole month')) v(o, id, label) $$;
create table public.before_after (n int primary key, was text);
create or replace function public.t_u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- A graded new user who sent back one link: files as {"item": [[type, readable], …]}, a type of null = nobody read it.
create or replace function public.t_person(n int, p_files jsonb, p_answers jsonb default '{}') returns void language plpgsql as $$
declare f record; v_files jsonb := '[]';
begin
  insert into public.users (id, username, loan_access_status, messenger_verified_at, about_you_at, household_pledge_at, created_at, prescreen_path)
  values (t_u(n), 'sample' || n, 'none', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', now() - interval '9 days', true);
  insert into public.pre_screenings (user_id, status, sent_at, graded_at, created_at, grade, score, intake, intake_result, auto_check)
  values (t_u(n), 'graded', now() - interval '2 days', now() - interval '2 days', now() - interval '3 days', '{}', 90, '{}', '{"holds": []}', '{"flags": []}');
  for f in select k as item, e, row_number() over () as i from jsonb_each(p_files) t(k, v), jsonb_array_elements(v) e loop
    v_files := v_files || jsonb_build_object('item', f.item, 'path', 'file' || f.i);
    if f.e ->> 0 is not null then
      insert into public.document_scans (user_id, origin, slot, paths, doc_type, readable, extracted)
      values (t_u(n), 'proof_request', t_u(2000 + n)::text, array['file' || f.i], f.e ->> 0, (f.e ->> 1)::boolean, jsonb_build_object('doc_type', f.e ->> 0));
    end if;
  end loop;
  insert into public.proof_requests (id, user_id, status, items, files, answers, created_by, created_at, sent_at, submitted_at, expires_at)
  values (t_u(2000 + n), t_u(n), 'submitted', (select jsonb_agg(jsonb_build_object('id', k, 'label', k)) from jsonb_object_keys(p_files) k), v_files, p_answers,
          'Papers rule', now() - interval '6 hours', now() - interval '6 hours', now() - interval '3 hours', now() + interval '9 days');
end $$;
create or replace function public.t_step(n int) returns jsonb language plpgsql as $$
begin perform set_config('test.uid', t_u(n)::text, true); return public.my_next_step(); end $$;
-- "answer / whose move / the history line / the pay line / the Home card and what it names"
create or replace function public.t_all(n int) returns text language sql as $$
  select (c ->> 'answer') || ' / ' || (app_private.person_stage(t_u(n)) ->> 'whose') || ' / '
      || (select x ->> 'state' from jsonb_array_elements(c -> 'lines') x where x ->> 'key' = 'history') || ' / '
      || (select x ->> 'state' from jsonb_array_elements(c -> 'lines') x where x ->> 'key' = 'pay') || ' / '
      || (s ->> 'step') || coalesce(': ' || (select string_agg(i ->> 'label', ', ') from jsonb_array_elements(s -> 'items') i), '')
    from (select public.admin_person_checklist(t_u(n)) as c, t_step(n) as s) v $$;

select t_person(1, '{"papers_history": [["payslip", true], ["payslip", true]], "papers_gscore": [["other", false]]}');
select t_person(2, '{"papers_history": [["gcash_history", true]]}');
select t_person(3, '{"papers_history": [["payslip", true], [null, null]]}');
select t_person(4, '{"papers_history": [["payslip", false]]}');
select t_person(5, '{"papers_history": [["other", true]]}');
select t_person(6, '{"papers_history": [["payslip", true]]}', '{"papers_history": {"text": "I only have this"}}');
select t_person(7, '{"papers_history": [["payslip", true]]}', '{"papers_history": {"missing": true}}');
select t_person(8, '{"papers_history": [["payslip", true]], "papers_payslips": [["bank_statement", true]]}');
select t_person(9, '{"papers_payslips": [["bank_statement", true]]}');
select t_person(10, '{"papers_history": [["payslip", true], ["maya_history", true]]}');
select t_person(11, '{"papers_payslips": [["gig_earnings", true]]}');
select t_person(12, '{"papers_history": [["payslip", true]]}');
select t_person(13, '{"papers_history": [["payslip", true]]}');
select t_person(14, '{"papers_history": [["payslip", true]]}');
insert into public.before_after select n, t_all(n) from generate_series(1, 14) n;
\elif :{?run_tests}
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
create function pg_temp.has(p_name text, p_got text, p_part text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(strpos(p_got, p_part) > 0, false), 'got ' || coalesce(p_got, 'null') || ', must say ' || p_part) $$;
create function pg_temp.line(n int, k text) returns text language sql as $$
  select (x ->> 'state') || ': ' || (x ->> 'text') from jsonb_array_elements(public.admin_person_checklist(t_u(n)) -> 'lines') x where x ->> 'key' = k $$;

-- ── Payslips where we asked for a history ──
select pg_temp.is('1 before: we waited for ourselves', (select was from public.before_after where n = 1), 'us / us / person / missing / reading');
select pg_temp.is('1 now: missing, their turn, and the Home card names it', t_all(1), 'them / them / missing / missing / answer: One month of GCash or bank history');
select pg_temp.has('1 the checklist says why', pg_temp.line(1, 'history'), 'not the paper we asked for');
select pg_temp.is('1 one button to send it', t_step(1) ->> 'link', '/papers');
select pg_temp.is('1 the step', (app_private.person_stage(t_u(1)) ->> 'stage') || '/' || (app_private.person_stage(t_u(1)) ->> 'blocker'), 'asked/wrong_paper');
select pg_temp.has('1 the line for the team', app_private.stage_team_line(app_private.person_stage(t_u(1))), 'They sent another paper than we asked for');
select pg_temp.has('1 ...names what is missing', app_private.stage_team_line(app_private.person_stage(t_u(1))), 'one month of GCash or bank history');

-- ── Not sure = nothing changes, a person of the team looks ──
select pg_temp.is(what, t_all(n), (select was from public.before_after b where b.n = v.n))
  from (values (2, '2 the right paper'), (3, '3 one file nobody read'), (4, '4 a file we cannot read'), (5, '5 "other": the AI does not know what it is'),
               (6, '6 they wrote something with it'), (7, '7 they say they cannot get it'), (10, '10 the right paper is among them'), (11, '11 earnings instead of a payslip')) v(n, what);
select pg_temp.is(n || ' stays ours', split_part(t_all(n), ' / ', 2), 'us') from unnest(array[3, 4, 5, 6, 7, 11]) n;

-- ── A history in the payslip box, and the other way round ──
select pg_temp.is('8 swapped: both papers are on the link, a person looks', split_part(t_all(8), ' / ', 2), 'us');
select pg_temp.is('9 a bank history where we asked for payslips', t_all(9), 'them / them / missing / missing / answer: Payslips for the whole month');

-- ── What comes after ──
-- They open the link the Home card makes: the open link is the step, as for every link.
insert into public.proof_requests (id, user_id, status, items, created_by, created_at, sent_at, expires_at)
values (t_u(3012), t_u(12), 'open', '[{"id": "papers_history", "label": "One month of GCash or bank history"}]', 'Papers rule', now(), now(), now() + interval '9 days');
select pg_temp.is('12 a new link is open', app_private.person_stage(t_u(12)) ->> 'blocker', 'team_question_open');
-- The right paper comes on it: ours to look at, the old mistake is over.
update public.proof_requests set status = 'submitted', submitted_at = now(), files = '[{"item": "papers_history", "path": "new"}]' where id = t_u(3012);
insert into public.document_scans (user_id, origin, slot, paths, doc_type, readable, extracted) values (t_u(12), 'proof_request', t_u(3012)::text, array['new'], 'gcash_history', true, '{"doc_type": "gcash_history"}');
select pg_temp.is('12 the right one came', t_all(12), 'us / us / person / missing / reading');
-- They told us they cannot get it (Messenger, or the button): a person decides, not asked again.
insert into public.paper_cant_says values (t_u(13), 'papers_history', 'no account', now());
select pg_temp.is('13 they cannot get it', split_part(t_all(13), ' / ', 2) || ' ' || split_part(t_all(13), ' / ', 5), 'us reading');
-- Our team looked at the link and said ok: that look counts, not the AI.
update public.proof_requests set status = 'reviewed', review = 'ok', reviewed_at = now() where user_id = t_u(14);
select pg_temp.is('14 a person said ok', app_private.link_paper_is_another(t_u(2014), 'papers_history')::text, 'false');
select pg_temp.is('a paper we have no kinds for', app_private.link_paper_is_another(t_u(2001), 'papers_gscore')::text, 'false');
select pg_temp.is('a link that is not there', app_private.link_paper_is_another(t_u(9999), 'papers_history')::text, 'false');
select pg_temp.is('nobody outside can call them', bool_or(has_function_privilege('authenticated', p.oid, 'execute'))::text, 'false')
  from pg_proc p where p.proname in ('link_paper_is_another', 'link_wrong_papers', 'owed_papers');

select 'FAIL ' || name || ' | ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif
