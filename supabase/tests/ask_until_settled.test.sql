-- Checks for 20261224220000_ask_until_settled (run by ask_until_settled.sh). Made-up people and papers only.
\if :{?stand_ins}
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema auth; create schema app_private; create schema private;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to authenticated, anon, service_role;
create table public.users (id uuid primary key, preferred_locale text, market text, loan_access_status text default 'approved', messenger_psid text, is_test boolean,
  account_status text, blocked_for_good_at timestamptz);
create table public.admin_users (user_id uuid, active boolean);
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, loan_status text, repayment_status text, funded_at timestamptz, created_at timestamptz default now(), due_at timestamptz);
create table public.loan_request_drafts (user_id uuid, amount numeric, stopped_at text, sent_at timestamptz, updated_at timestamptz default now());
create table public.telegram_bot_settings (key text primary key, value text);
create table public.paper_sends (doc_id uuid, paper text, created_at timestamptz default now());
create table public.ai_brain_lessons (id uuid primary key default gen_random_uuid(), area text, lesson text, constraint ai_brain_lessons_area_check check (area = any (array['lending', 'tier'])));
create table public.income_documents (id uuid primary key, user_id uuid, status text default 'done', doc_type text default 'payslip', extracted jsonb, questions jsonb, answers jsonb, answers_reviewed_at timestamptz,
  verdict text, decision text, decided_by text, created_at timestamptz default now() - interval '1 hour', messenger_asked_at timestamptz, questions_told_at timestamptz, questions_tried_at timestamptz);
create function app_private.loan_past_due_at(p public.loans) returns timestamptz language sql stable as $$ select coalesce(p.due_at, now() + interval '20 days') $$;
create function app_private.send_link_for(uuid, text, text) returns text language sql as $$ select 'token' $$;
create function public.income_doc_question_text(q jsonb, text, text) returns text language sql immutable as $$ select q->>'en' $$;
create function app_private.paper_form_questions(jsonb, jsonb) returns setof jsonb language sql immutable as $$ select jsonb_array_elements($1) $$;
-- Only the end of the real one (20261223220000_team_notes.sql) matters here.
create function app_private.open_issues(p_user uuid, p_for_loan boolean) returns jsonb language plpgsql stable as $$
declare
  out jsonb := '[{"key": "papers", "text": "x"}]'::jsonb;
begin
  return out;
end;
$$;
-- As live on 2026-12-24.
CREATE OR REPLACE FUNCTION app_private.evidence_try_date(p text)
 RETURNS date
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}' then
    return null;
  end if;
  return left(p, 10)::date;
exception when others then
  return null;
end;
$function$;
CREATE OR REPLACE FUNCTION private.current_user_is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
   select exists (
      select 1 from public.admin_users where user_id = auth.uid() and active = true
   );
$function$;
CREATE OR REPLACE FUNCTION app_private.my_income_doc_questions()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with me as (
    -- Somebody we turned down is asked nothing.
    select u.id, u.preferred_locale, u.market from public.users u
    where u.id = auth.uid() and coalesce(u.loan_access_status::text, '') <> 'rejected'
      and not exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status = 'Lent' and l.repayment_status = 'Unpaid')
  ), newest as (
    -- The newest send for each paper of the loan form, and the newest one from anywhere else.
    select distinct on (coalesce(s.paper, '')) d.*, s.paper
    from public.income_documents d
    join me on me.id = d.user_id
    left join lateral (select p.paper from public.paper_sends p where p.doc_id = d.id order by p.created_at desc limit 1) s on true
    where d.created_at > now() - interval '14 days'
    order by coalesce(s.paper, ''), d.created_at desc
  ), asks as (
    select n.id, n.created_at, n.paper, jsonb_array_length(n.questions) as total,
           (select jsonb_agg(jsonb_build_object('id', q->>'id', 'q', public.income_doc_question_text(q, me.preferred_locale, me.market),
                                                'kind', coalesce(q->>'kind', 'text')) order by o)
            from jsonb_array_elements(n.questions) with ordinality t(q, o)
            where not exists (select 1 from jsonb_array_elements(coalesce(n.answers, '[]'::jsonb)) a where a->>'id' = q->>'id')
              -- the ones the loan form asks with a row of their own (paper_form_questions)
              and (n.paper is null or q->>'id' not in ('p0', 'p3', 'p4'))) as open
    from newest n cross join me
    where n.status = 'done' and n.verdict is distinct from 'resend' and jsonb_typeof(n.questions) = 'array'
      and (n.decision is null or (n.decision = 'approved' and coalesce(n.decided_by, '') like 'auto%'))
  )
  select jsonb_build_object('doc', a.id, 'sent_at', a.created_at, 'paper', a.paper, 'open', a.open,
                            'total', case when a.paper is not null then (select count(*) from public.income_documents d cross join lateral app_private.paper_form_questions(d.questions, d.answers) where d.id = a.id)
                                          else a.total end)
  from asks a where a.open is not null
  order by a.created_at desc limit 1
$function$;

-- Statements saved before the migration runs.
insert into public.users (id) values ('00000000-0000-0000-0000-000000000009');
create function pg_temp.stmt(p int, p_open text, p_close text, p_rows text, p_more jsonb default '{}') returns void language sql as $$
  insert into public.income_documents (id, user_id, doc_type, extracted) values (('00000000-0000-0000-0001-' || lpad(p::text, 12, '0'))::uuid, '00000000-0000-0000-0000-000000000009', 'bank_statement',
    jsonb_build_object('period_start', '2026-11-01', 'period_end', '2026-11-30', 'opening_balance', p_open::jsonb, 'closing_balance', p_close::jsonb, 'transactions', p_rows::jsonb) || p_more) $$;
select pg_temp.stmt(1, '1000', '250', '[{"date": "2026-11-02", "amount": 5000, "balance": 6000}, {"date": "2026-11-12", "amount": -1000, "balance": 5000}]');
select pg_temp.stmt(2, '1000', '5000', '[{"date": "2026-11-02", "amount": 5000, "balance": 6000}, {"date": "2026-11-12", "amount": -1000, "balance": 5000}]');
select pg_temp.stmt(3, 'null', '250', '[{"date": "2026-11-02", "amount": 5000, "balance": 6000}]');
select pg_temp.stmt(4, '1000', '250', '[{"date": "2026-11-28", "amount": 5000, "balance": 6000}]');
select pg_temp.stmt(5, '1000', '250', '[{"date": "2026-11-02", "amount": 5000, "balance": 6000}]', '{"unseen": [{"from": "2026-10-01", "to": "2026-10-09"}]}');
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, coalesce(p_got, 'null')) $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$ begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.as_user(p int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', case when p is null then '' else '00000000-0000-0000-0000-' || lpad(p::text, 12, '0') end, false) $$;

-- ── part of a statement ──
create function pg_temp.unseen(p int) returns text language sql as $$ select extracted ->> 'unseen' from public.income_documents where id = ('00000000-0000-0000-0001-' || lpad(p::text, 12, '0'))::uuid $$;
select pg_temp.check('the end is missing: marked once, also after a second run', pg_temp.unseen(1), '[{"to": "2026-11-30", "from": "2026-11-13", "tail": true}]');
select pg_temp.check('the last row has the closing balance: a quiet end', pg_temp.unseen(2), null);
select pg_temp.check('no opening balance: not known', pg_temp.unseen(3), null);
select pg_temp.check('two days short: nothing', pg_temp.unseen(4), null);
select pg_temp.check('gaps marked before stay', (select count(*)::text from jsonb_array_elements(pg_temp.unseen(5)::jsonb)), '2');

-- ── when a question was asked ──
insert into public.users (id, preferred_locale, market, messenger_psid) values ('00000000-0000-0000-0000-000000000001', 'en', 'PH', 'psid1');
insert into public.income_documents (id, user_id, created_at) values ('00000000-0000-0000-0002-000000000001', '00000000-0000-0000-0000-000000000001', now() - interval '20 days');
create function pg_temp.ask(p text) returns void language sql as $$ update public.income_documents set questions = p::jsonb where id = '00000000-0000-0000-0002-000000000001' $$;
create function pg_temp.asked() returns text language sql as $$ select coalesce((questions_asked_at > now() - interval '1 minute')::text, 'never') from public.income_documents where id = '00000000-0000-0000-0002-000000000001' $$;
create function pg_temp.back(p interval) returns void language sql as $$ update public.income_documents set questions_asked_at = now() - p where id = '00000000-0000-0000-0002-000000000001' $$;
create function pg_temp.tell() returns jsonb language sql as $$ select public.paper_questions_to_tell(true) -> 'items' $$;
select pg_temp.check('nothing asked yet', pg_temp.asked(), 'never');
select pg_temp.ask('[{"id": "q1", "en": "Who sent it?"}]');
select pg_temp.check('a new question sets the time', pg_temp.asked(), 'true');
select pg_temp.back('1 hour');
select pg_temp.ask('[{"id": "q1", "en": "Who sent the 5,000?"}]');
select pg_temp.check('other words, not a new question', pg_temp.asked(), 'false');
select pg_temp.as_user(1);
select pg_temp.check('an old paper asked about today shows on home', app_private.my_income_doc_questions() -> 'open' -> 0 ->> 'q', 'Who sent the 5,000?');
select pg_temp.back('15 days');
select pg_temp.check('two weeks after asking: gone', app_private.my_income_doc_questions()::text, null);

-- ── the Messenger message ──
select pg_temp.back('1 hour');
select pg_temp.check('one person to tell, about papers', (select jsonb_array_length(pg_temp.tell()) || (pg_temp.tell() -> 0 ->> 'request')), '1false');
insert into public.loans (borrower_user_id, loan_status) values ('00000000-0000-0000-0000-000000000001', 'Requested');
select pg_temp.check('a request waits on it: the message says so', pg_temp.tell() -> 0 ->> 'request', 'true');
update public.loans set created_at = now() - interval '8 days';
select pg_temp.check('a request from last week does not', pg_temp.tell() -> 0 ->> 'request', 'false');
delete from public.loans;
insert into public.loan_request_drafts (user_id, amount, stopped_at) values ('00000000-0000-0000-0000-000000000001', 20, 'papers');
select pg_temp.check('stopped at the papers: it is a request too', pg_temp.tell() -> 0 ->> 'request', 'true');
select pg_temp.back('5 minutes');
select pg_temp.check('just asked: they may still be in the app', jsonb_array_length(pg_temp.tell())::text, '0');
select pg_temp.back('1 hour');
update public.income_documents set questions_told_at = now() - interval '30 minutes' where user_id = '00000000-0000-0000-0000-000000000001';
select pg_temp.check('told: not again', jsonb_array_length(pg_temp.tell())::text, '0');
update public.income_documents set questions_told_at = now() - interval '26 hours' where user_id = '00000000-0000-0000-0000-000000000001';
select pg_temp.check('a newer question a day later: told again', jsonb_array_length(pg_temp.tell())::text, '1');
select pg_temp.back('27 hours');
select pg_temp.check('no newer question: never twice', jsonb_array_length(pg_temp.tell())::text, '0');
select pg_temp.back('1 hour');
update public.income_documents set answers = '[{"id": "q1", "a": "My sister"}]' where user_id = '00000000-0000-0000-0000-000000000001';
select pg_temp.check('answered: nobody to tell', jsonb_array_length(pg_temp.tell())::text, '0');
update public.income_documents set answers = null, decision = 'approved', decided_by = 'Emma' where user_id = '00000000-0000-0000-0000-000000000001';
select pg_temp.check('a person decided: nobody to tell', jsonb_array_length(pg_temp.tell())::text, '0');
update public.income_documents set decision = null where user_id = '00000000-0000-0000-0000-000000000001';
select pg_temp.check('switch off: a real run sends nothing', public.paper_questions_to_tell(false)::text, '{"on": false, "items": []}');
update public.users set is_test = true where id = '00000000-0000-0000-0000-000000000001';
select pg_temp.check('a test account: never', jsonb_array_length(pg_temp.tell())::text, '0');
update public.users set is_test = null;

-- ── the note when somebody is approved ──
create function pg_temp.keys() returns text language sql as $$ select string_agg(l ->> 'key', ',') from jsonb_array_elements(app_private.open_issues('00000000-0000-0000-0000-000000000001', true)) l $$;
select pg_temp.check('a first question about a paper: no line', pg_temp.keys(), 'papers');
select pg_temp.ask('[{"id": "q1", "en": "Who sent it?"}, {"id": "d_debts_payslip", "en": "How much is left on Demo Loan?"}, {"id": "r2_q1", "en": "Which bank?"}]');
select pg_temp.check('asked at the request: one line', pg_temp.keys(), 'papers,unanswered');
select pg_temp.check('its words', app_private.open_issues('00000000-0000-0000-0000-000000000001', true) -> 1 ->> 'text', 'Asked in the app, not answered yet: How much is left on Demo Loan? Which bank?');
update public.income_documents set answers = '[{"id": "d_debts_payslip", "a": "2 months"}, {"id": "r2_q1", "a": "BDO"}]' where user_id = '00000000-0000-0000-0000-000000000001';
select pg_temp.check('answered: no line', pg_temp.keys(), 'papers');

-- ── what we missed ──
insert into public.admin_users values ('00000000-0000-0000-0000-000000000002', true);
select pg_temp.as_user(1);
select pg_temp.check('a borrower cannot write one', pg_temp.err($$select public.record_check_miss('00000000-0000-0000-0000-000000000001', 'made up note')$$), 'Admins only');
select pg_temp.as_user(2);
select pg_temp.check('too short', pg_temp.err($$select public.record_check_miss('00000000-0000-0000-0000-000000000001', '  ab ')$$), 'Say in a few words what was missed');
select public.record_check_miss('00000000-0000-0000-0000-000000000001', 'The   statement was page 1 of 7');
select public.record_check_miss('00000000-0000-0000-0000-000000000001', 'The statement was page 1 of 7');
select pg_temp.check('saved once, who wrote it kept', (select count(*) || min(note) || (min(created_by::text) like '%2')::text from public.check_misses), '1The statement was page 1 of 7true');
insert into public.check_misses (user_id, kind, found_by) values ('00000000-0000-0000-0000-000000000001', 'debts_payslip', 'code');
insert into public.check_misses (user_id, kind, found_by) values ('00000000-0000-0000-0000-000000000001', 'debts_payslip', 'code') on conflict (user_id, loan_id, kind, note) do nothing;
select pg_temp.check('our code finds the same thing twice: one row', (select count(*)::text from public.check_misses where found_by = 'code'), '1');
select pg_temp.check('nobody reads the table from a browser', (has_table_privilege('anon', 'public.check_misses', 'select') or has_table_privilege('authenticated', 'public.check_misses', 'select'))::text, 'false');
select pg_temp.check('nobody signed out writes one', has_function_privilege('anon', 'public.record_check_miss(uuid,text,uuid)', 'execute')::text, 'false');
select pg_temp.check('the message list is the server''s only', has_function_privilege('authenticated', 'public.paper_questions_to_tell(boolean)', 'execute')::text, 'false');
select pg_temp.check('lessons about papers', pg_temp.err($$insert into public.ai_brain_lessons (area, lesson) values ('papers', 'Look at every page.')$$), 'ok');

select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else '  got: ' || detail end from results order by n;
select count(*) filter (where ok) || ' of ' || count(*) || ' ok' from results;
\endif
