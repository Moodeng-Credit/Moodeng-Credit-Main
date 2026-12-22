-- Tests for 20261223040000_agency_flow.sql (the agency flow: a company confirms staff and their pay day, staff agree
-- that the repayment comes out of pay, the pay day list, moved pay days, the late-pay log). Run with
-- supabase/tests/agency_flow.sh:
--   1. reminder_answers.test.sql + move_due_date_base.sql (stand-ins), 20261220110000, 130000, 200000, 210000, 20261221220000
--   2. this file (the \else block: what the agency flow reads on top, and the made-up people)
--   3. 20261223040000 and 20261223050000 (a company limit, lists in pesos) TWICE, then this file with -v run_tests=1. Expected last line "N/N passed".
-- Made-up companies, people and numbers only. Dates are relative to today in Manila.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$ select ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.u(n)::text, ''), false) $$;
create or replace function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Manila')::date $$;
create or replace function pg_temp.d(n int) returns timestamptz language sql as $$ select ((pg_temp.today() + n)::timestamp at time zone 'UTC') $$;
-- The day of the month n days from today: a company's pay day that falls exactly there.
create or replace function pg_temp.dom(n int) returns int language sql as $$ select extract(day from pg_temp.today() + n)::int $$;
create or replace function pg_temp.keys(j jsonb) returns text language sql as $$ select string_agg(k, ',' order by k) from jsonb_object_keys(j) k $$;
-- 'ok' or the SQLSTATE a statement stops with.
create or replace function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlstate; end $$;
-- What a statement answers when the app's own database role runs it: its first value, or 'ERR ' + the SQLSTATE.
create or replace function pg_temp.as_role(p_role text, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute format('set local role %I', p_role);
  begin execute p_sql into v; exception when others then v := 'ERR ' || sqlstate; end;
  execute 'reset role';
  return v;
end $$;
-- A funded loan: asked 3 days ago, funded 2 days ago (p_funded_ago), due in p_due_in days.
create or replace function pg_temp.loan(n int, p_user int, p_total numeric, p_due_in int, p_funded_ago int default 2) returns void language sql as $$
  insert into public.loans (id, borrower_user_id, loan_status, repayment_status, total_repayment_amount, repaid_amount, due_date, due_timezone,
                            repayment_schedule, is_test, market, funded_at, created_at, tracking_id, reason)
  values (pg_temp.l(n), pg_temp.u(p_user), 'Lent', 'Unpaid', p_total, 0, pg_temp.d(p_due_in), null, null,
          (select coalesce(u.is_test, false) from public.users u where u.id = pg_temp.u(p_user)), 'PH',
          now() - make_interval(days => p_funded_ago), now() - make_interval(days => p_funded_ago + 1), 'TRK-' || n, 'SECRET-REASON-' || n) $$;
-- The loan's due day, in days from today.
create or replace function pg_temp.due_in(n int) returns int language sql as $$
  select app_private.agency_due_day(l) - pg_temp.today() from public.loans l where l.id = pg_temp.l(n) $$;
-- The company page as one link sees it, and parts of it.
create or replace function pg_temp.staff_key(p_tok text, p_name text) returns text language sql as $$
  select e->>'key' from jsonb_array_elements(public.agency_page(p_tok)->'staff') e where e->>'name' = p_name limit 1 $$;
create or replace function pg_temp.pd(p_tok text, p_in int) returns jsonb language sql as $$
  select e from jsonb_array_elements(public.agency_page(p_tok)->'paydays') e where (e->>'pay_on')::date = pg_temp.today() + p_in limit 1 $$;
create or replace function pg_temp.pd_row(p_tok text, p_in int, p_name text) returns jsonb language sql as $$
  select r from jsonb_array_elements(pg_temp.pd(p_tok, p_in)->'rows') r where r->>'name' = p_name limit 1 $$;
create or replace function pg_temp.team_lines() returns text language sql as $$
  select coalesce(string_agg(body->>'text', ' || '), '') from net.calls where url = 'telegram:team' $$;
-- Does a text carry anything a company must never see? (ids, usernames, emails, reasons, tracking ids)
create or replace function pg_temp.leaks(p_text text) returns text language sql as $$
  select string_agg(f, ', ') from (
    select id::text as f from public.users union all select username from public.users where username like 'u1%'
    union all select email from public.users where username like 'u1%' and email is not null
    union all select id::text from public.loans union all select 'SECRET' union all select 'TRK-') x
   where position(lower(f) in lower(p_text)) > 0 $$;

-- ── Applied twice; the switch is there and off ──────────────────────────────────────────────────────────────────
select pg_temp.check('switch: created off', app_private.agency_mode() = 'off' and (select value from public.telegram_bot_settings where key = 'agency_flow') = 'off');
select pg_temp.check('no trigger added anywhere', not exists (
  select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid where not t.tgisinternal and p.proname like '%agency%'));

-- ── Who may call what ───────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('tables: nobody from the app reads or writes them', not exists (
  select 1 from unnest(array['employers', 'employer_contacts', 'employer_workers', 'employer_pay_consents', 'employer_paydays',
                             'employer_loans', 'employer_due_moves', 'employer_events']) t, unnest(array['anon', 'authenticated']) r,
                unnest(array['select', 'insert', 'update', 'delete']) p
   where has_table_privilege(r, 'app_private.' || t, p)));
select pg_temp.check('tables: row rules on, no policy', (select count(*) = 8 and bool_and(c.relrowsecurity) from pg_class c
  join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app_private' and c.relname like 'employer%' and c.relkind = 'r')
  and not exists (select 1 from pg_policies where schemaname = 'app_private' and tablename like 'employer%'));
select pg_temp.check('the company page needs no sign-in', (select bool_and(has_function_privilege('anon', p.oid, 'execute')) and count(*) = 6
  from pg_proc p where p.pronamespace = 'public'::regnamespace
   and p.proname in ('agency_page', 'agency_confirm_staff', 'agency_staff_left', 'agency_row_state', 'agency_pay_late', 'agency_mark_sent')));
select pg_temp.check('signed out: no worker or team function', not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
   and (p.proname in ('my_agency', 'agency_code_check', 'agency_join', 'agency_leave') or p.proname like 'admin_agency%')
   and has_function_privilege('anon', p.oid, 'execute')));
select pg_temp.check('inner functions: not callable from the app', not exists (select 1 from pg_proc p, unnest(array['anon', 'authenticated']) r
   where p.pronamespace = 'app_private'::regnamespace and p.proname like 'agency%' and has_function_privilege(r, p.oid, 'execute')));
select pg_temp.check('as the app''s roles: tables and inner functions refused', (select bool_and(pg_temp.as_role(r, q) = 'ERR 42501')
  from unnest(array['anon', 'authenticated']) r, unnest(array['select count(*) from app_private.employers', 'select count(*) from app_private.employer_loans',
    'select count(*) from app_private.employer_pay_consents', 'select app_private.agency_sync(null, null)', 'select app_private.agency_person_name(gen_random_uuid())']) q));
select pg_temp.check('as the anon role: the page answers (closed), the team board refuses',
  pg_temp.as_role('anon', 'select public.agency_page(''not-a-real-link-not-a-real-link-0000'')') = '{"ok": false}'
  and pg_temp.as_role('anon', 'select public.admin_agency_board()') = 'ERR 42501' and pg_temp.as_role('anon', 'select public.my_agency()') = 'ERR 42501');

-- ── The team sets companies up while the switch is off ──────────────────────────────────────────────────────────
select pg_temp.as_user(101);
select pg_temp.check('team functions: refused for anyone else', (select bool_and(pg_temp.err(q) = '42501') from unnest(array[
  'select public.admin_agency_board()',
  'select public.admin_agency_save_employer(null, ''Nope Inc'', ''bank'', null, false, true, null)',
  'select public.admin_agency_new_link(gen_random_uuid(), null, ''x'', null)',
  'select public.admin_agency_revoke_link(gen_random_uuid())',
  'select public.admin_agency_decide_worker(gen_random_uuid(), ''confirmed'', array[15])',
  'select public.admin_agency_move_payday(gen_random_uuid(), current_date + 1, null)',
  'select public.admin_agency_landed(gen_random_uuid(), current_date, 1, null)',
  'select public.admin_agency_no_pay(gen_random_uuid(), null)']) q));
select pg_temp.as_user(null);
select pg_temp.check('team functions: refused signed out', pg_temp.err('select public.admin_agency_board()') = '42501');
select pg_temp.as_user(7);
select r->>'id' as a_id, r->>'staff_code' as a_code from public.admin_agency_save_employer(null, '  Northwind   Staffing ', 'bank', array[15, 31], false, true, 'made-up', ' Wise to   Moodeng (details by email) ') r \gset
select r->>'id' as b_id, r->>'staff_code' as b_code from public.admin_agency_save_employer(null, 'Blue Harbor BPO', 'usdc', null, false, true, null) r \gset
select r->>'id' as t_id, r->>'staff_code' as t_code from public.admin_agency_save_employer(null, 'Sandbox Co', 'bank', null, true, true, null) r \gset
select pg_temp.check('company added: name tidied, a staff code of 8', (select name = 'Northwind Staffing' and staff_code ~ '^[2-9A-HJ-NP-Z]{8}$' and payday_days = '{15,31}'
  from app_private.employers where id = :'a_id'), :'a_code');
select pg_temp.check('company: bad input refused', pg_temp.err('select public.admin_agency_save_employer(null, ''X'', ''bank'', null, false, true, null)') = '22023'
  and pg_temp.err('select public.admin_agency_save_employer(null, ''Good Name'', ''cash'', null, false, true, null)') = '22023'
  and pg_temp.err('select public.admin_agency_save_employer(null, ''Good Name'', ''bank'', array[0], false, true, null)') = '22023'
  and pg_temp.err('select public.admin_agency_save_employer(null, ''Good Name'', ''bank'', array[1, 2, 3], false, true, null)') = '22023');
select r->>'token' as tok_a, r->>'contact_id' as ca_id from public.admin_agency_new_link(:'a_id', null, 'Dana Reyes', 'Dana@Northwind.test') r \gset
select r->>'token' as tok_b from public.admin_agency_new_link(:'b_id', null, 'Ben Ong', null) r \gset
select r->>'token' as tok_t from public.admin_agency_new_link(:'t_id', null, 'Tess Lim', null) r \gset
select pg_temp.check('link: a long secret, only its hash is kept', char_length(:'tok_a') = 64
  and (select token_hash = encode(sha256(convert_to(:'tok_a', 'UTF8')), 'hex') and token_hash <> :'tok_a' and expires_at > now() + interval '179 days'
         from app_private.employer_contacts where id = :'ca_id')
  and not exists (select 1 from app_private.employer_contacts c where to_jsonb(c)::text like '%' || :'tok_a' || '%'));

-- ── Switch off: nothing opens ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('off: the company link is closed', public.agency_page(:'tok_a') = '{"ok": false}'::jsonb);
select pg_temp.check('off: a company action is closed', public.agency_confirm_staff(:'tok_a', 'kx', true, array[15])->>'status' = 'closed'
  and public.agency_pay_late(:'tok_a', 'kx', current_date + 1)->>'status' = 'closed'
  and public.agency_mark_sent(:'tok_a', 'kx', pg_temp.today(), 1)->>'status' = 'closed');
select pg_temp.as_user(101);
select pg_temp.check('off: nothing for the person', public.my_agency() = '{"on": false}'::jsonb
  and public.agency_code_check(:'a_code') = '{"ok": false, "off": true}'::jsonb
  and public.agency_join(:'a_code', '2026-12-22 limit')->>'status' = 'off');
select pg_temp.check('off: nothing saved', not exists (select 1 from app_private.employer_workers) and not exists (select 1 from app_private.employer_events where kind = 'asked'));
select pg_temp.as_user(7);
select pg_temp.check('off: the team board still opens', public.admin_agency_board()->>'mode' = 'off'
  and jsonb_array_length(public.admin_agency_board()->'employers') = 3);

-- ── Switch on test: test companies and test people only ─────────────────────────────────────────────────────────
select pg_temp.sw('agency_flow', 'test');
select pg_temp.as_user(101);
select pg_temp.check('test: a normal person is off', public.my_agency() = '{"on": false}'::jsonb and public.agency_join(:'a_code', '2026-12-22 limit')->>'status' = 'off');
select pg_temp.check('test: a normal company''s link is closed', public.agency_page(:'tok_a')->>'ok' = 'false');
select pg_temp.as_user(105);
select pg_temp.check('test: a test person is on', public.my_agency()->>'on' = 'true' and public.my_agency()->>'state' = 'none');
select pg_temp.check('test: a normal company''s code does nothing', public.agency_join(:'a_code', '2026-12-22 limit')->>'status' = 'wrong_code');
select pg_temp.check('test: the test company works', public.agency_join(:'t_code', '2026-12-22 limit')->>'status' = 'asked'
  and public.agency_page(:'tok_t')->>'ok' = 'true' and jsonb_array_length(public.agency_page(:'tok_t')->'staff') = 1);
select pg_temp.sw('agency_flow', 'garbage');
select pg_temp.check('anything unexpected = off', app_private.agency_mode() = 'off' and public.agency_page(:'tok_t')->>'ok' = 'false');

-- ── Switch on ───────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.sw('agency_flow', 'on');
select pg_temp.as_user(null);
select pg_temp.check('signed out: the person''s functions refuse', public.my_agency() = '{"on": false}'::jsonb
  and pg_temp.err('select public.agency_join(''ABCDEFGH'', ''2026-12-22'')') = '42501'
  and pg_temp.err('select public.agency_code_check(''ABCDEFGH'')') = '42501' and pg_temp.err('select public.agency_leave()') = '42501');
-- A guest session: a real row in users, but no email yet. Pia (104) as a guest, then with her account again.
select pg_temp.as_user(104);
select set_config('request.jwt.claim.is_anonymous', 'true', false) \g /dev/null
select pg_temp.check('a guest session: no card, no company name for a code, nothing stored', public.my_agency() = '{"on": false}'::jsonb
  and public.agency_code_check(:'a_code') = '{"ok": false, "off": true}'::jsonb
  and public.agency_join(:'a_code', '2026-12-22 limit')->>'status' = 'off'
  and not exists (select 1 from app_private.employer_workers w where w.user_id = pg_temp.u(104))
  and not exists (select 1 from app_private.employer_pay_consents c where c.user_id = pg_temp.u(104)));
select set_config('request.jwt.claim.is_anonymous', '', false) \g /dev/null
select pg_temp.check('the same person with an account: the card is there', public.my_agency()->>'on' = 'true' and public.agency_code_check(:'a_code')->>'ok' = 'true');
-- With no company she could join, the card is not there (a card that leads nowhere helps nobody). Tried inside a
-- transaction that is undone, so the companies stay as they are.
begin;
update app_private.employers set active = false;
select (public.my_agency() = '{"on": false}'::jsonb) as no_company_no_card \gset
rollback;
begin;
update app_private.employers set active = false where not is_test;
select (public.my_agency() = '{"on": false}'::jsonb) as only_test_company_no_card \gset
rollback;
select pg_temp.check('no company to join yet: no card', :'no_company_no_card'::boolean);
select pg_temp.check('only a test company exists: a normal person still gets no card', :'only_test_company_no_card'::boolean
  and public.my_agency()->>'state' = 'none');
select pg_temp.as_user(107);
select pg_temp.check('a lender cannot join', public.agency_join(:'a_code', '2026-12-22 limit')->>'status' = 'off');
select pg_temp.as_user(108);
select pg_temp.check('Indonesia: off', public.my_agency() = '{"on": false}'::jsonb and public.agency_join(:'a_code', '2026-12-22 limit')->>'status' = 'off');
select pg_temp.as_user(104);
select pg_temp.check('a test company takes test people only', public.agency_join(:'t_code', '2026-12-22 limit')->>'status' = 'wrong_code');
-- Five wrong codes in an hour, then even the right one is refused
select pg_temp.as_user(109);
select public.agency_code_check('WRONG' || g) from generate_series(1, 5) g \g /dev/null
select pg_temp.check('5 wrong codes: locked for an hour', public.agency_code_check(:'a_code')->>'ok' = 'false'
  and public.agency_join(:'a_code', '2026-12-22 limit')->>'status' = 'wrong_code');
select pg_temp.check('5 wrong codes: nothing saved', not exists (select 1 from app_private.employer_workers where user_id = pg_temp.u(109)));

-- The words, and the yes
select pg_temp.as_user(101);
select public.agency_code_check(lower(substr(:'a_code', 1, 4)) || ' - ' || substr(:'a_code', 5)) as cc \gset
select pg_temp.check('code check: the company and the exact words', (:'cc'::jsonb)->>'ok' = 'true' and (:'cc'::jsonb)->>'company' = 'Northwind Staffing'
  and (:'cc'::jsonb)->>'version' = '2026-12-22 limit' and (:'cc'::jsonb)->>'auto' = 'false'
  and (:'cc'::jsonb)->>'wording' = 'I agree that Northwind Staffing takes each Moodeng repayment from my pay on pay day and sends it to Moodeng. '
     || 'If Northwind Staffing limits how much comes out on one pay day, I pay the rest myself. '
     || 'Northwind Staffing sees my name, the amount and the date. It never sees why I borrow, my papers or my record. '
     || 'If my pay is late or not enough, I still pay Moodeng myself. I can turn this off at any time.', :'cc');
select pg_temp.check('code check: only these keys', pg_temp.keys(:'cc'::jsonb) = 'auto,company,ok,version,wording', pg_temp.keys(:'cc'::jsonb));
select public.agency_join(:'a_code', '2026-01-01') as old_words \gset
select pg_temp.check('a yes to older words is not saved', (:'old_words'::jsonb)->>'status' = 'changed' and (:'old_words'::jsonb)->>'version' = '2026-12-22 limit'
  and (:'old_words'::jsonb)->>'wording' like 'I agree that Northwind Staffing%'
  and not exists (select 1 from app_private.employer_workers where user_id = pg_temp.u(101))
  and not exists (select 1 from app_private.employer_pay_consents where user_id = pg_temp.u(101)), :'old_words');
delete from net.calls;
select pg_temp.check('join: asked', public.agency_join(:'a_code', '2026-12-22 limit')->>'status' = 'asked');
select pg_temp.check('consent stored: when, the exact words, which wording', (select c.wording = (:'cc'::jsonb)->>'wording' and c.wording_version = '2026-12-22 limit'
     and c.agreed_at > now() - interval '1 minute' and c.withdrawn_at is null and w.status = 'asked' and w.employer_id = :'a_id'
   from app_private.employer_pay_consents c join app_private.employer_workers w on w.id = c.worker_id where c.user_id = pg_temp.u(101)));
select pg_temp.check('join: the team is told', pg_temp.team_lines() like '%Mara Dela Cruz asked Northwind Staffing%', pg_temp.team_lines());
select pg_temp.check('join twice: already', public.agency_join(:'a_code', '2026-12-22 limit')->>'status' = 'already'
  and public.agency_join(:'b_code', '2026-12-22 limit')->>'status' = 'already');
select pg_temp.check('join twice: still one link, one consent', (select count(*) from app_private.employer_workers where user_id = pg_temp.u(101)) = 1
  and (select count(*) from app_private.employer_pay_consents where user_id = pg_temp.u(101)) = 1);
select pg_temp.check('my_agency: asked, with my words', public.my_agency()->>'state' = 'asked' and public.my_agency()->>'company' = 'Northwind Staffing'
  and public.my_agency()->'consent'->>'wording' like 'I agree that Northwind Staffing%' and public.my_agency()->'loans' = '[]'::jsonb);
-- The others join
select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false), public.agency_join(:'a_code', '2026-12-22 limit')
  from unnest(array[102, 106, 110, 111, 112, 113, 114, 115, 116]) n \g /dev/null
select pg_temp.as_user(103);
-- A company that pays in USDC takes nothing and sends nothing, so its people agree to other words
select public.agency_code_check(:'b_code') as cu, public.agency_join(:'b_code', '2026-12-22 limit') as bank_words \gset
select pg_temp.check('USDC company: its own words', (:'cu'::jsonb)->>'auto' = 'true' and (:'cu'::jsonb)->>'version' = '2026-12-22 usdc'
  and (:'cu'::jsonb)->>'wording' = 'I agree that each Moodeng repayment comes out of my Moodeng wallet by itself when Blue Harbor BPO pays me on pay day. '
     || 'Blue Harbor BPO sees my name, the amount and the date. It never sees why I borrow, my papers or my record. '
     || 'If my pay is late or not enough, I still pay Moodeng myself. I can turn this off at any time.', :'cu');
select pg_temp.check('USDC company: a yes to the other words is not saved', (:'bank_words'::jsonb)->>'status' = 'changed'
  and (:'bank_words'::jsonb)->>'wording' = (:'cu'::jsonb)->>'wording' and (:'bank_words'::jsonb)->>'version' = '2026-12-22 usdc'
  and not exists (select 1 from app_private.employer_pay_consents where user_id = pg_temp.u(103)), :'bank_words');
select public.agency_join(:'b_code', '2026-12-22 usdc') \g /dev/null
select pg_temp.check('USDC company: the agreement keeps those words', (select c.wording = (:'cu'::jsonb)->>'wording' and c.wording_version = '2026-12-22 usdc'
  from app_private.employer_pay_consents c where c.user_id = pg_temp.u(103)) and public.my_agency()->>'version' = '2026-12-22 usdc');
-- How a company pays cannot turn those words untrue later
select pg_temp.as_user(7);
select pg_temp.check('to or from USDC: refused once someone agreed', pg_temp.err(format('select public.admin_agency_save_employer(%L, ''Blue Harbor BPO'', ''wise'', null, false, true, null)', :'b_id')) = '22023'
  and pg_temp.err(format('select public.admin_agency_save_employer(%L, ''Northwind Staffing'', ''usdc'', array[15, 31], false, true, null)', :'a_id')) = '22023'
  and (select string_agg(pay_rail, ',' order by name) from app_private.employers where id in (:'a_id', :'b_id')) = 'usdc,bank');
select pg_temp.check('from USDC: fine while nobody agreed', (select (public.admin_agency_save_employer((r->>'id')::uuid, 'Empty Co', 'bank', null, false, false, null)->>'id') = r->>'id'
  from public.admin_agency_save_employer(null, 'Empty Co', 'usdc', null, false, false, null) r));
delete from app_private.employer_events where employer_id in (select id from app_private.employers where name = 'Empty Co');
delete from app_private.employers where name = 'Empty Co';
select pg_temp.as_user(103);
-- They all agreed 20 days ago (so loans asked for 3 days ago came after the yes)
update app_private.employer_pay_consents set agreed_at = now() - interval '20 days';
update app_private.employer_workers set asked_at = now() - interval '20 days';
select pg_temp.check('everyone who asked is there once', (select count(*) = 12 and count(distinct user_id) = 12 from app_private.employer_workers)
  and (select count(*) from app_private.employer_pay_consents) = 12, (select count(*)::text from app_private.employer_workers));

-- ── What the company sees: staff ────────────────────────────────────────────────────────────────────────────────
select public.agency_page(:'tok_a') as pa \gset
select pg_temp.check('page: only these keys', pg_temp.keys(:'pa'::jsonb) = 'activity,company,contact,ok,paydays,rules,staff,today'
  and pg_temp.keys((:'pa'::jsonb)->'company') = 'currency,limit,name,pay_note,pay_rail,payday_days,staff_code' and pg_temp.keys((:'pa'::jsonb)->'contact') = 'name'
  and (:'pa'::jsonb)->'company'->>'pay_note' = 'Wise to Moodeng (details by email)'
  and pg_temp.keys((:'pa'::jsonb)->'rules') = 'move_max_days,sent_days', pg_temp.keys(:'pa'::jsonb));
select pg_temp.check('page: a staff row is key, name, status, when asked, pay day', (select bool_and(pg_temp.keys(e) = 'asked_on,key,name,payday_days,status' and e->>'key' ~ '^k[0-9a-f]{32}$')
  from jsonb_array_elements((:'pa'::jsonb)->'staff') e));
select pg_temp.check('page: its own people only, by the name on their ID', (select string_agg(e->>'name', ', ' order by e->>'name') from jsonb_array_elements((:'pa'::jsonb)->'staff') e)
  = 'Abe Cruz, Bea Lopez, Mara Dela Cruz, Noel Santos, Rico Valdez, Vic Mendoza, Wen Castro, Xia Perez, Yan Gomez, Zed Bautista',
  (select string_agg(e->>'name', ', ' order by e->>'name') from jsonb_array_elements((:'pa'::jsonb)->'staff') e));
select pg_temp.check('page: no id, username, email, reason or tracking id', pg_temp.leaks(:'pa') is null, pg_temp.leaks(:'pa'));
select pg_temp.check('the other company sees only its own person', (select string_agg(e->>'name', ', ') from jsonb_array_elements(public.agency_page(:'tok_b')->'staff') e) = 'Olive Tan');
select pg_temp.check('a key from one company means nothing to another',
  public.agency_confirm_staff(:'tok_b', pg_temp.staff_key(:'tok_a', 'Noel Santos'), true, array[15])->>'status' = 'not_found'
  and public.agency_staff_left(:'tok_b', pg_temp.staff_key(:'tok_a', 'Noel Santos'))->>'status' = 'not_found');
select pg_temp.check('the other company changed nothing', (select status from app_private.employer_workers where user_id = pg_temp.u(102)) = 'asked');
select pg_temp.check('two links of one company: different keys', pg_temp.staff_key(:'tok_a', 'Noel Santos') is not null
  and pg_temp.staff_key(:'tok_a', 'Noel Santos') <> pg_temp.staff_key(:'tok_b', 'Olive Tan'));

-- Confirm
select pg_temp.check('confirm: bad pay days refused, nothing saved', pg_temp.err(format('select public.agency_confirm_staff(%L, %L, true, null)', :'tok_b', pg_temp.staff_key(:'tok_b', 'Olive Tan'))) = '22023'
  and pg_temp.err(format('select public.agency_confirm_staff(%L, %L, true, array[32])', :'tok_a', pg_temp.staff_key(:'tok_a', 'Mara Dela Cruz'))) = '22023'
  and pg_temp.err(format('select public.agency_confirm_staff(%L, %L, true, array[1, 2, 3])', :'tok_a', pg_temp.staff_key(:'tok_a', 'Mara Dela Cruz'))) = '22023');
select pg_temp.check('confirm: a refused answer changed nothing', (select string_agg(status, ',') from app_private.employer_workers where user_id in (pg_temp.u(101), pg_temp.u(103))) = 'asked,asked'
  and (select payday_days from public.users where id = pg_temp.u(101)) = '{10,25}');
delete from net.calls;
select pg_temp.staff_key(:'tok_a', 'Mara Dela Cruz') as mara_key \gset
select pg_temp.check('confirm: works with us + pay day', public.agency_confirm_staff(:'tok_a', :'mara_key', true, array[pg_temp.dom(5)])->>'status' = 'confirmed');
select pg_temp.check('confirm: saved with who and when', (select w.status = 'confirmed' and w.decided_by_contact = :'ca_id' and w.decided_at > now() - interval '1 minute'
     and w.payday_days = array[pg_temp.dom(5)]::smallint[] and w.worker_payday_days = '{10,25}' from app_private.employer_workers w where w.user_id = pg_temp.u(101)));
select pg_temp.check('confirm: the one pay day follows the company''s answer', (select payday_days = array[pg_temp.dom(5)]::smallint[] and payday_days_at > now() - interval '1 minute'
  from public.users where id = pg_temp.u(101)));
select pg_temp.check('confirm: the team is told, with what they had said and that checks stay',
  pg_temp.team_lines() like '%Northwind Staffing confirmed Mara Dela Cruz%' and pg_temp.team_lines() like '%They had told us 10th & 25th%'
  and pg_temp.team_lines() like '%Their papers and video are checked as always.%', pg_temp.team_lines());
select public.agency_confirm_staff(:'tok_a', :'mara_key', false) as again \gset
select pg_temp.check('confirm twice: already, still confirmed', :'again'::jsonb = '{"status": "already", "now": "confirmed"}'::jsonb
  and (select status from app_private.employer_workers where user_id = pg_temp.u(101)) = 'confirmed', :'again');
select public.agency_confirm_staff(:'tok_a', pg_temp.staff_key(:'tok_a', n), true, array[pg_temp.dom(5)])
  from unnest(array['Noel Santos', 'Rico Valdez', 'Xia Perez', 'Yan Gomez', 'Zed Bautista']) n \g /dev/null
select public.agency_confirm_staff(:'tok_a', pg_temp.staff_key(:'tok_a', 'Vic Mendoza'), true, array[pg_temp.dom(-3)]) \g /dev/null
select public.agency_confirm_staff(:'tok_b', pg_temp.staff_key(:'tok_b', 'Olive Tan'), true, array[pg_temp.dom(5)]) \g /dev/null
-- One tap: no pay days given = the company's own (the 15th and the last day, set by the team)
select public.agency_confirm_staff(:'tok_a', pg_temp.staff_key(:'tok_a', 'Bea Lopez'), true)->>'status' as one_tap \gset
select pg_temp.check('confirm in one tap: the company''s own pay days', :'one_tap' = 'confirmed'
  and (select w.payday_days = '{15,31}' and w.worker_payday_days is null from app_private.employer_workers w where w.user_id = pg_temp.u(116))
  and (select payday_days = '{15,31}' from public.users where id = pg_temp.u(116)));
delete from net.calls;
select public.agency_confirm_staff(:'tok_a', pg_temp.staff_key(:'tok_a', 'Wen Castro'), false)->>'status' as not_with_us \gset
select pg_temp.check('not with us: declined, the consent ends, the team is told', :'not_with_us' = 'declined'
  and (select w.status = 'declined' and c.withdrawn_at is not null from app_private.employer_workers w
         join app_private.employer_pay_consents c on c.worker_id = w.id where w.user_id = pg_temp.u(111))
  and pg_temp.team_lines() like '%Wen Castro is NOT with them%', pg_temp.team_lines());
select pg_temp.as_user(111);
select pg_temp.check('declined: the person sees it and may ask another company', public.my_agency()->>'state' = 'declined'
  and public.agency_join(:'b_code', '2026-12-22 usdc')->>'status' = 'asked');

-- ── Which loans go on the list ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.loan(201, 101, 55, 7);                      -- Mara: pay day in 5 days, due in 7
select pg_temp.loan(202, 102, 33, 6);                      -- Noel: paid 10 of it, and a $1 fee discount attached
update public.loans set repaid_amount = 10, repayment_status = 'Partial' where id = pg_temp.l(202);
insert into public.loan_fee_discounts values (pg_temp.l(202), 1, 'attached');
select pg_temp.loan(203, 104, 44, 7);                      -- Pia never agreed
select pg_temp.loan(204, 106, 44, 7);                      -- Rico asked for it BEFORE he agreed
update public.loans set created_at = now() - interval '30 days' where id = pg_temp.l(204);
select pg_temp.loan(205, 101, 100, 20);                    -- Mara's two-payment loan
update public.loans set repayment_schedule = jsonb_build_array(jsonb_build_object('due', (pg_temp.today() + 6)::text, 'amount', 50),
  jsonb_build_object('due', (pg_temp.today() + 20)::text, 'amount', 50)) where id = pg_temp.l(205);
select pg_temp.loan(206, 101, 20, 2);                      -- Mara: due before the pay day
select pg_temp.loan(207, 103, 22, 7);                      -- Olive, at the company that pays in USDC
select pg_temp.loan(208, 110, 25, -1, 10);                 -- Vic: pay day 3 days ago, due yesterday: already late
select pg_temp.loan(209, 113, 30, 7);                      -- Yan: the team already gave this loan 12 days
insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason, created_at)
  values (pg_temp.l(209), pg_temp.u(7), pg_temp.d(-5), pg_temp.d(7), 12, 'asked early', now() - interval '8 days');
select pg_temp.loan(210, 114, 40, 6);                      -- Zed
select pg_temp.loan(211, 112, 20, 7);                      -- Xia
select pg_temp.loan(212, 101, 20, 7);                      -- an Indonesia loan
update public.loans set market = 'ID' where id = pg_temp.l(212);
select pg_temp.loan(213, 101, 20, 7);                      -- asked for, not funded
update public.loans set loan_status = 'Requested', funded_at = null where id = pg_temp.l(213);
select pg_temp.loan(214, 101, 20, 7);                      -- paid off outside the app
update public.loans set offplatform_settled_at = now() where id = pg_temp.l(214);

select public.agency_page(:'tok_a') as pa \gset
select pg_temp.check('not agency loans: no consent, asked before the yes, two payments, Indonesia, not funded, settled outside',
  not exists (select 1 from app_private.employer_loans where loan_id in (pg_temp.l(203), pg_temp.l(204), pg_temp.l(205), pg_temp.l(212), pg_temp.l(213), pg_temp.l(214))),
  (select string_agg(loan_id::text, ' ') from app_private.employer_loans where loan_id in (pg_temp.l(203), pg_temp.l(204), pg_temp.l(205), pg_temp.l(212), pg_temp.l(213), pg_temp.l(214))));
select pg_temp.check('due before the pay day: they pay it themselves, on no list', (select state = 'self' and state_reason = 'before_payday' and payday_id is null
  from app_private.employer_loans where loan_id = pg_temp.l(206)));
select pg_temp.check('the list: one per pay day', (select string_agg(((e->>'pay_on')::date - pg_temp.today())::text, ',' order by (e->>'pay_on')::date)
  from jsonb_array_elements((:'pa'::jsonb)->'paydays') e) = '-3,5', ((:'pa'::jsonb)->'paydays')::text);
select pg_temp.pd(:'tok_a', 5) as p5 \gset
select pg_temp.check('the list: only these keys', pg_temp.keys(:'p5'::jsonb) = 'auto,can_move,can_send,currency,key,landed_on,new_pay_on,pay_on,rate,rows,sent_on,sent_ref,status,total,waiting'
  and (select bool_and(pg_temp.keys(r) = 'amount,key,name,reason,status,usd') from jsonb_array_elements((:'p5'::jsonb)->'rows') r), pg_temp.keys(:'p5'::jsonb));
select pg_temp.check('the list: name and what is left to pay', (select string_agg(r->>'name' || ' ' || (r->>'amount') || ' ' || (r->>'status'), ', ' order by r->>'name')
  from jsonb_array_elements((:'p5'::jsonb)->'rows') r) = 'Mara Dela Cruz 55.00 take, Noel Santos 22.00 take, Xia Perez 20.00 take, Yan Gomez 30.00 take, Zed Bautista 40.00 take',
  ((:'p5'::jsonb)->'rows')::text);
select pg_temp.check('the list: the total to send', ((:'p5'::jsonb)->>'total')::numeric = 167 and (:'p5'::jsonb)->>'status' = 'open'
  and ((:'p5'::jsonb)->>'can_move')::boolean and ((:'p5'::jsonb)->>'can_send')::boolean and not ((:'p5'::jsonb)->>'auto')::boolean, :'p5');
select pg_temp.check('the list: no id, username, email, reason or tracking id', pg_temp.leaks(:'pa') is null, pg_temp.leaks(:'pa'));
select pg_temp.check('USDC company: its own list, comes out by itself, nothing to send by hand', (select (e->>'auto')::boolean and not (e->>'can_send')::boolean
     and (e->>'total')::numeric = 22 and jsonb_array_length(e->'rows') = 1 and e->'rows'->0->>'name' = 'Olive Tan'
  from jsonb_array_elements(public.agency_page(:'tok_b')->'paydays') e) and jsonb_array_length(public.agency_page(:'tok_b')->'paydays') = 1,
  (public.agency_page(:'tok_b')->'paydays')::text);
select pg_temp.check('a list key from one company means nothing to another',
  public.agency_pay_late(:'tok_b', (:'p5'::jsonb)->>'key', pg_temp.today() + 6)->>'status' = 'not_found'
  and public.agency_mark_sent(:'tok_b', (:'p5'::jsonb)->>'key', pg_temp.today(), 167)->>'status' = 'auto'
  and public.agency_row_state(:'tok_b', pg_temp.pd_row(:'tok_a', 5, 'Noel Santos')->>'key', false, 'no_pay')->>'status' = 'not_found');
select pg_temp.check('the other company changed nothing on the list', not exists (select 1 from app_private.employer_due_moves)
  and not exists (select 1 from app_private.employer_loans where state <> 'listed' and payday_id is not null)
  and not exists (select 1 from app_private.employer_paydays where sent_at is not null or moved_to is not null));
select pg_temp.as_user(102);
select public.my_agency() as mn \gset
select pg_temp.check('the person: their own loan and its pay day', pg_temp.keys(:'mn'::jsonb) = 'asked_on,auto,company,consent,loans,on,payday_days,state,version'
  and (:'mn'::jsonb)->>'state' = 'confirmed' and jsonb_array_length((:'mn'::jsonb)->'loans') = 1
  and ((:'mn'::jsonb)->'loans'->0->>'pay_on')::date = pg_temp.today() + 5 and ((:'mn'::jsonb)->'loans'->0->>'amount')::numeric = 22
  and (:'mn'::jsonb)->'loans'->0->>'loan_id' = pg_temp.l(202)::text and (:'mn'::jsonb)->'loans'->0->>'state' = 'listed', :'mn');

-- Zed moves his own date by a week (his paid week), after the list was made
insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason, source)
  select id, borrower_user_id, due_date, due_date + interval '7 days', 7, 'own move', 'borrower' from public.loans where id = pg_temp.l(210);
update public.loans set due_date = due_date + interval '7 days', due_moved_days = 7 where id = pg_temp.l(210);

-- ── Could not take (one row) ────────────────────────────────────────────────────────────────────────────────────
delete from net.calls;
select pg_temp.check('could not take: needs a reason', pg_temp.err(format('select public.agency_row_state(%L, %L, false, null)', :'tok_a', pg_temp.pd_row(:'tok_a', 5, 'Xia Perez')->>'key')) = '22023'
  and pg_temp.err(format('select public.agency_row_state(%L, %L, false, %L)', :'tok_a', pg_temp.pd_row(:'tok_a', 5, 'Xia Perez')->>'key', 'fired')) = '22023');
select pg_temp.check('could not take: saved', public.agency_row_state(:'tok_a', pg_temp.pd_row(:'tok_a', 5, 'Xia Perez')->>'key', false, 'no_pay')->>'status' = 'not_taken');
select pg_temp.check('could not take: off the total, the team is told, the date stays', pg_temp.pd_row(:'tok_a', 5, 'Xia Perez')->>'status' = 'not_taken'
  and pg_temp.pd_row(:'tok_a', 5, 'Xia Perez')->>'amount' is null and pg_temp.pd_row(:'tok_a', 5, 'Xia Perez')->>'reason' = 'no_pay'
  and (pg_temp.pd(:'tok_a', 5)->>'total')::numeric = 147 and pg_temp.due_in(211) = 7
  and pg_temp.team_lines() like '%could not take Xia Perez''s repayment%no pay this time%', pg_temp.team_lines());
select pg_temp.check('could not take: and back', public.agency_row_state(:'tok_a', pg_temp.pd_row(:'tok_a', 5, 'Xia Perez')->>'key', true)->>'status' = 'listed'
  and (pg_temp.pd(:'tok_a', 5)->>'total')::numeric = 167);

-- ── Pay will be late: told before the due date ──────────────────────────────────────────────────────────────────
select pg_temp.check('pay late: only later, and at most 7 days', public.agency_pay_late(:'tok_a', (:'p5'::jsonb)->>'key', pg_temp.today() + 5)->>'status' = 'too_far'
  and public.agency_pay_late(:'tok_a', (:'p5'::jsonb)->>'key', pg_temp.today() + 13) = jsonb_build_object('status', 'too_far', 'from', pg_temp.today() + 6, 'to', pg_temp.today() + 12));
select pg_temp.check('pay late: a refused date moved nothing', not exists (select 1 from app_private.employer_due_moves) and pg_temp.due_in(201) = 7
  and (select moved_to is null and agency_moves = 0 from app_private.employer_paydays where employer_id = :'a_id' and pay_on = pg_temp.today() + 5));
delete from net.calls;
select public.agency_pay_late(:'tok_a', (:'p5'::jsonb)->>'key', pg_temp.today() + 8) as late1 \gset
select pg_temp.check('pay late: 3 days later, 4 dates moved', (:'late1'::jsonb)->>'status' = 'moved' and ((:'late1'::jsonb)->>'moved')::int = 4
  and ((:'late1'::jsonb)->>'late')::int = 0 and ((:'late1'::jsonb)->>'capped')::int = 0, :'late1');
select pg_temp.check('moved: the due day follows the pay day', pg_temp.due_in(201) = 10 and pg_temp.due_in(202) = 9 and pg_temp.due_in(211) = 10,
  format('%s %s %s', pg_temp.due_in(201), pg_temp.due_in(202), pg_temp.due_in(211)));
select pg_temp.check('moved: recorded as the team''s extension is (old date, new date, days), no company name in it',
  (select count(*) = 1 and bool_and(e.previous_due_date = pg_temp.d(7) and e.new_due_date = pg_temp.d(10) and e.days_extended = 3 and e.source = 'team'
          and e.reason = 'Pay day moved' and e.extended_by is null and not e.borrower_warning)
     from public.loan_extensions e where e.loan_id = pg_temp.l(201)));
select pg_temp.check('moved: who, when, old date, new date', (select m.kind = 'pay_late' and m.days = 3 and m.by_contact = :'ca_id' and m.by_admin is null
     and m.previous_due_date = pg_temp.d(7) and m.new_due_date = pg_temp.d(10) and m.created_at > now() - interval '1 minute' and m.employer_id = :'a_id'
   from app_private.employer_due_moves m where m.loan_id = pg_temp.l(201)));
select pg_temp.check('moved: reward windows still count from the first date', (select due_moved_days = 3 and app_private.loan_reward_due_date(l) = pg_temp.d(7)
  from public.loans l where id = pg_temp.l(201)));
select pg_temp.check('moved: a loan the team already gave 12 days gets 2, not 3 (14 in all)', pg_temp.due_in(209) = 9
  and (select days from app_private.employer_due_moves where loan_id = pg_temp.l(209)) = 2);
select pg_temp.check('moved: a loan its owner already moved further needs nothing', pg_temp.due_in(210) = 13
  and not exists (select 1 from app_private.employer_due_moves where loan_id = pg_temp.l(210)));
select pg_temp.check('moved: other loans untouched', pg_temp.due_in(203) = 7 and pg_temp.due_in(206) = 2 and pg_temp.due_in(207) = 7 and pg_temp.due_in(205) = 20
  and (select count(*) from app_private.employer_due_moves) = 4);
select pg_temp.check('moved: the list shows the new pay day, and the company cannot move it again', (pg_temp.pd(:'tok_a', 5)->>'new_pay_on')::date = pg_temp.today() + 8
  and not (pg_temp.pd(:'tok_a', 5)->>'can_move')::boolean
  and public.agency_pay_late(:'tok_a', (:'p5'::jsonb)->>'key', pg_temp.today() + 9) = jsonb_build_object('status', 'used_up', 'pay_on', pg_temp.today() + 8));
select pg_temp.check('moved: the second try moved nothing', (select count(*) from app_private.employer_due_moves) = 4 and pg_temp.due_in(201) = 10);
select pg_temp.check('moved: the team is told', pg_temp.team_lines() like '%Northwind Staffing says pay is late%(+3). 4 due dates moved%'
  and pg_temp.team_lines() not like '%Told after%', pg_temp.team_lines());
select pg_temp.check('moved: the pay day keeps who and whether it was told in time', (select moved_to = pg_temp.today() + 8 and moved_by_contact = :'ca_id' and moved_in_time and agency_moves = 1
  from app_private.employer_paydays where employer_id = :'a_id' and pay_on = pg_temp.today() + 5));
select pg_temp.as_user(102);
select pg_temp.check('moved: the person sees the new pay day', (public.my_agency()->'loans'->0->>'pay_on')::date = pg_temp.today() + 8
  and (public.my_agency()->'loans'->0->>'moved')::boolean and (public.my_agency()->'loans'->0->>'due_on')::date = pg_temp.today() + 9);

-- The on-time rule, untouched, picks it up by itself: paid one day after the OLD due day.
update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount,
       repaid_at = app_private.loan_day_end(pg_temp.today() + 7, null) + interval '1 day'
 where id in (pg_temp.l(201), pg_temp.l(203));
select pg_temp.check('moved before the due date + paid by the new date = on time', (select app_private.is_loan_repaid_on_time(l) from public.loans l where id = pg_temp.l(201)));
select pg_temp.check('not moved (no agency) + paid at the same moment = late', (select not app_private.is_loan_repaid_on_time(l) from public.loans l where id = pg_temp.l(203)));

-- Told too late: Vic's pay day was 3 days ago and his loan was due yesterday
delete from net.calls;
select public.agency_pay_late(:'tok_a', pg_temp.pd(:'tok_a', -3)->>'key', pg_temp.today() + 2) as late2 \gset
select pg_temp.check('told after the due date: nothing moves', (:'late2'::jsonb)->>'status' = 'moved' and ((:'late2'::jsonb)->>'moved')::int = 0 and ((:'late2'::jsonb)->>'late')::int = 1
  and pg_temp.due_in(208) = -1 and not exists (select 1 from public.loan_extensions where loan_id = pg_temp.l(208)), :'late2');
select pg_temp.check('told after the due date: logged as not in time, the team is told',
  (select not moved_in_time from app_private.employer_paydays where employer_id = :'a_id' and pay_on = pg_temp.today() - 3)
  and pg_temp.team_lines() like '%1 already late and NOT moved%Told after the pay day%', pg_temp.team_lines());
update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount, repaid_at = now() where id = pg_temp.l(208);
select pg_temp.check('told after the due date: the loan stays late', (select not app_private.is_loan_repaid_on_time(l) from public.loans l where id = pg_temp.l(208)));
update public.loans set repayment_status = 'Unpaid', repaid_amount = 0, repaid_at = null where id = pg_temp.l(208);

-- A loan that lands on a pay day the company already moved gets the move too
select pg_temp.loan(216, 106, 35, 7);
select public.agency_page(:'tok_a') \g /dev/null
select pg_temp.check('a new loan on an already-moved pay day moves with it', pg_temp.due_in(216) = 10
  and (select kind = 'pay_late' and days = 3 and by_contact = :'ca_id' from app_private.employer_due_moves where loan_id = pg_temp.l(216))
  and pg_temp.pd_row(:'tok_a', 5, 'Rico Valdez')->>'status' = 'take' and pg_temp.due_in(202) = 9 and pg_temp.due_in(211) = 10);

-- ── The person turns it off; the company says someone left ──────────────────────────────────────────────────────
delete from net.calls;
select pg_temp.as_user(112);
select pg_temp.check('turn off: done', public.agency_leave()->>'status' = 'off' and public.agency_leave()->>'status' = 'none');
select pg_temp.check('turn off: the consent ends, the company is told not to take it, the date stays', (select w.status = 'withdrawn' and c.withdrawn_at is not null
     from app_private.employer_workers w join app_private.employer_pay_consents c on c.worker_id = w.id where w.user_id = pg_temp.u(112))
  and (select state = 'self' and state_reason = 'consent_off' from app_private.employer_loans where loan_id = pg_temp.l(211))
  and pg_temp.pd_row(:'tok_a', 5, 'Xia Perez')->>'status' = 'do_not_take' and pg_temp.pd_row(:'tok_a', 5, 'Xia Perez')->>'amount' is null
  and pg_temp.due_in(211) = 10 and public.my_agency()->>'state' = 'withdrawn' and public.my_agency()->'loans'->0->>'state' = 'self'
  and pg_temp.team_lines() like '%Xia Perez turned off pay-day repayments with Northwind Staffing%', pg_temp.team_lines());
select pg_temp.loan(215, 112, 20, 7);
select public.agency_page(:'tok_a') \g /dev/null
select pg_temp.check('turn off: a later loan is a normal loan', not exists (select 1 from app_private.employer_loans where loan_id = pg_temp.l(215)));
select pg_temp.check('could not take after turning off: closed', public.agency_row_state(:'tok_a', pg_temp.pd_row(:'tok_a', 5, 'Xia Perez')->>'key', true)->>'status' = 'closed');
delete from net.calls;
select pg_temp.check('no longer with us: done once', public.agency_staff_left(:'tok_a', pg_temp.staff_key(:'tok_a', 'Rico Valdez'))->>'status' = 'left'
  and public.agency_staff_left(:'tok_a', pg_temp.staff_key(:'tok_a', 'Rico Valdez'))->>'status' = 'already');
select pg_temp.check('no longer with us: off the list, they pay us themselves, same date', pg_temp.pd_row(:'tok_a', 5, 'Rico Valdez')->>'status' = 'do_not_take'
  and (select w.status = 'left' and w.decided_by_contact = :'ca_id' from app_private.employer_workers w where w.user_id = pg_temp.u(106))
  and pg_temp.due_in(216) = 10 and pg_temp.team_lines() like '%Rico Valdez no longer works there. 1 open loan off the pay day list%', pg_temp.team_lines());
select pg_temp.check('the total follows: 22 + 30 + 40', (pg_temp.pd(:'tok_a', 5)->>'total')::numeric = 92
  and pg_temp.pd_row(:'tok_a', 5, 'Mara Dela Cruz')->>'status' = 'done' and pg_temp.pd_row(:'tok_a', 5, 'Mara Dela Cruz')->>'amount' is null, pg_temp.pd(:'tok_a', 5)::text);

-- ── Sent ────────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('sent: a day in the future or long ago is refused', pg_temp.err(format('select public.agency_mark_sent(%L, %L, %L, 92)', :'tok_a', (:'p5'::jsonb)->>'key', pg_temp.today() + 1)) = '22023'
  and pg_temp.err(format('select public.agency_mark_sent(%L, %L, %L, 92)', :'tok_a', (:'p5'::jsonb)->>'key', pg_temp.today() - 11)) = '22023');
select public.agency_mark_sent(:'tok_a', (:'p5'::jsonb)->>'key', pg_temp.today(), 167) as stale \gset
select pg_temp.check('sent: the list changed since the page was opened = nothing saved', :'stale'::jsonb = '{"status": "changed", "total": 92.00}'::jsonb
  and (select sent_at is null from app_private.employer_paydays where employer_id = :'a_id' and pay_on = pg_temp.today() + 5)
  and not exists (select 1 from app_private.employer_due_moves where kind = 'in_transit') and pg_temp.due_in(202) = 9, :'stale');
delete from net.calls;
select public.agency_mark_sent(:'tok_a', (:'p5'::jsonb)->>'key', pg_temp.today(), 92, '  WISE   88421 ') as sent1 \gset
select pg_temp.check('sent: saved with the total; 3 more days while it is on the way', (:'sent1'::jsonb)->>'status' = 'sent' and ((:'sent1'::jsonb)->>'amount')::numeric = 92
  and ((:'sent1'::jsonb)->>'moved')::int = 2 and ((:'sent1'::jsonb)->>'capped')::int = 1, :'sent1');
select pg_temp.check('sent: +3 for the open loans on the list, none past 14 days, none for the others', pg_temp.due_in(202) = 12 and pg_temp.due_in(210) = 16
  and pg_temp.due_in(209) = 9 and pg_temp.due_in(211) = 10 and pg_temp.due_in(216) = 10 and pg_temp.due_in(201) = 10,
  format('%s %s %s %s %s', pg_temp.due_in(202), pg_temp.due_in(210), pg_temp.due_in(209), pg_temp.due_in(211), pg_temp.due_in(216)));
select pg_temp.check('sent: recorded', (select count(*) = 2 and bool_and(days = 3 and by_contact = :'ca_id') from app_private.employer_due_moves where kind = 'in_transit')
  and (select sent_on = pg_temp.today() and sent_ref = 'WISE 88421' and sent_amount = 92 and sent_by_contact = :'ca_id'
         from app_private.employer_paydays where employer_id = :'a_id' and pay_on = pg_temp.today() + 5)
  and pg_temp.team_lines() like '%says it sent $92.00%ref WISE 88421%2 due dates +3%', pg_temp.team_lines());
select pg_temp.check('sent: once', public.agency_mark_sent(:'tok_a', (:'p5'::jsonb)->>'key', pg_temp.today(), 92)->>'status' = 'already'
  and public.agency_pay_late(:'tok_a', (:'p5'::jsonb)->>'key', pg_temp.today() + 9)->>'status' = 'closed');
select pg_temp.check('sent: the second try moved nothing', (select count(*) from app_private.employer_due_moves where kind = 'in_transit') = 2
  and pg_temp.due_in(202) = 12 and pg_temp.due_in(210) = 16);
select pg_temp.check('sent: the list says so', pg_temp.pd(:'tok_a', 5)->>'status' = 'sent' and not (pg_temp.pd(:'tok_a', 5)->>'can_send')::boolean
  and not (pg_temp.pd(:'tok_a', 5)->>'can_move')::boolean and pg_temp.pd(:'tok_a', 5)->>'sent_ref' = 'WISE 88421');
select public.agency_page(:'tok_a')->'activity' as act \gset
select pg_temp.check('activity: fixed keys, the company''s own actions, newest first', (select bool_and(pg_temp.keys(e) = 'at,by,info,kind,name') from jsonb_array_elements(:'act'::jsonb) e)
  and (:'act'::jsonb)->0->>'kind' = 'sent' and (:'act'::jsonb)->0->>'by' = 'You' and ((:'act'::jsonb)->0->'info'->>'amount')::numeric = 92
  and exists (select 1 from jsonb_array_elements(:'act'::jsonb) e where e->>'kind' = 'pay_late' and (e->'info'->>'to')::date = pg_temp.today() + 8 and (e->'info'->>'moved')::int = 4)
  and exists (select 1 from jsonb_array_elements(:'act'::jsonb) e where e->>'kind' = 'withdrawn' and e->>'name' = 'Xia Perez' and e->>'by' = 'Staff')
  and exists (select 1 from jsonb_array_elements(:'act'::jsonb) e where e->>'kind' = 'confirmed' and e->>'name' = 'Mara Dela Cruz' and e->'info' = '{}'::jsonb)
  and not exists (select 1 from jsonb_array_elements(:'act'::jsonb) e where e->>'kind' in ('code_miss', 'link_made', 'employer_added')), :'act');
select pg_temp.check('activity: no id, username, email, reason or tracking id; nothing of the other company', pg_temp.leaks(:'act') is null
  and :'act' not like '%Olive%' and :'act' not like '%WISE%' and (public.agency_page(:'tok_b')->'activity')::text not like '%Northwind%'
  and (public.agency_page(:'tok_b')->'activity')::text not like '%Mara%', pg_temp.leaks(:'act'));
select pg_temp.loan(217, 102, 15, 7);
select public.agency_page(:'tok_a') \g /dev/null
select pg_temp.check('a loan that shows up after the list was sent: they pay it themselves, not moved', (select state = 'self' and state_reason = 'list_closed' from app_private.employer_loans where loan_id = pg_temp.l(217))
  and pg_temp.due_in(217) = 7 and (pg_temp.pd(:'tok_a', 5)->>'total')::numeric = 92);
select pg_temp.as_user(102);
select pg_temp.check('sent: the person sees it', (select bool_or((e->>'sent')::boolean and (e->>'amount')::numeric = 22 and e->>'state' = 'listed')
  from jsonb_array_elements(public.my_agency()->'loans') e));

-- ── The team ────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(7);
select public.admin_agency_board() as bd \gset
select pg_temp.check('board: its parts', pg_temp.keys(:'bd'::jsonb) = 'employers,events,mode,moves,paydays,rules,self_loans,today,workers' and (:'bd'::jsonb)->>'mode' = 'on'
  and (:'bd'::jsonb)->'rules' = '{"move_max_days": 7, "sent_days": 3, "max_total_days": 14, "team_max_total_days": 30}'::jsonb, pg_temp.keys(:'bd'::jsonb));
select pg_temp.check('board: a company with its counts and links (never the link itself)', (select (e->>'confirmed')::int = 6 and (e->>'asked')::int = 1 and e->'contacts'->0->>'link' = 'live'
     and e->'contacts'->0->>'name' = 'Dana Reyes' and e->'contacts'->0->>'email' = 'dana@northwind.test'
   from jsonb_array_elements((:'bd'::jsonb)->'employers') e where e->>'id' = :'a_id')
  and position(:'tok_a' in :'bd') = 0 and :'bd' not like '%token%', (select e::text from jsonb_array_elements((:'bd'::jsonb)->'employers') e where e->>'id' = :'a_id'));
select pg_temp.check('board: a confirmation whose pay day differs from what the person said is flagged', (select (e->>'payday_differs')::boolean and e->>'decided_by' = 'Dana Reyes'
     and e->'said_before' = '[10, 25]'::jsonb and e->>'consent_at' is not null
   from jsonb_array_elements((:'bd'::jsonb)->'workers') e where e->>'user_id' = pg_temp.u(101)::text)
  and (select not (e->>'payday_differs')::boolean from jsonb_array_elements((:'bd'::jsonb)->'workers') e where e->>'user_id' = pg_temp.u(102)::text));
select pg_temp.check('board: moved dates with who moved them', jsonb_array_length((:'bd'::jsonb)->'moves') = 7
  and (select bool_and(e->>'moved_by' = 'Dana Reyes' and e->>'employer' = 'Northwind Staffing') from jsonb_array_elements((:'bd'::jsonb)->'moves') e), ((:'bd'::jsonb)->'moves')::text);
select pg_temp.check('board: loans people pay themselves', (select string_agg(e->>'name' || ':' || (e->>'reason'), ', ' order by e->>'name')
  from jsonb_array_elements((:'bd'::jsonb)->'self_loans') e) = 'Mara Dela Cruz:before_payday, Noel Santos:list_closed, Rico Valdez:left, Xia Perez:consent_off',
  ((:'bd'::jsonb)->'self_loans')::text);
select e->>'id' as pd5_id from jsonb_array_elements((:'bd'::jsonb)->'paydays') e where e->>'employer_id' = :'a_id' and (e->>'pay_on')::date = pg_temp.today() + 5 \gset
select e->>'id' as pdm3_id from jsonb_array_elements((:'bd'::jsonb)->'paydays') e where e->>'employer_id' = :'a_id' and (e->>'pay_on')::date = pg_temp.today() - 3 \gset
select e->>'id' as pdb_id from jsonb_array_elements((:'bd'::jsonb)->'paydays') e where e->>'employer_id' = :'b_id' \gset
select pg_temp.check('board: a pay day with what was sent and what is still to take', (select (e->>'to_take')::numeric = 92 and (e->>'sent_amount')::numeric = 92 and e->>'moved_by' = 'Dana Reyes'
     and (e->>'moved_in_time')::boolean and e->>'landed' = 'not yet' and e->>'days_late' is null and jsonb_array_length(e->'rows') = 7
   from jsonb_array_elements((:'bd'::jsonb)->'paydays') e where e->>'id' = :'pd5_id'), (select e::text from jsonb_array_elements((:'bd'::jsonb)->'paydays') e where e->>'id' = :'pd5_id'));
select pg_temp.check('late-pay log: 3 days late so far, not landed', (select (e->>'days_late')::int = 3 and e->>'landed' = 'not yet' and not (e->>'moved_in_time')::boolean
   from jsonb_array_elements((:'bd'::jsonb)->'paydays') e where e->>'id' = :'pdm3_id'));

-- Landed: what arrived against the list
select pg_temp.check('landed: a day in the future or odd money is refused', pg_temp.err(format('select public.admin_agency_landed(%L, %L, 25, null)', :'pdm3_id', pg_temp.today() + 1)) = '22023'
  and pg_temp.err(format('select public.admin_agency_landed(%L, %L, -1, null)', :'pdm3_id', pg_temp.today())) = '22023'
  and pg_temp.err(format('select public.admin_agency_landed(%L, %L, 1.234, null)', :'pdm3_id', pg_temp.today())) = '22023');
select pg_temp.check('landed: short', public.admin_agency_landed(:'pdm3_id', pg_temp.today(), 20, 'bank fee?')
  = jsonb_build_object('status', 'landed', 'expected', 25.00, 'received', 20, 'diff', -5.00, 'match', 'short', 'days_late', 3, 'currency', 'USD'));
select pg_temp.check('landed: over', public.admin_agency_landed(:'pdm3_id', pg_temp.today(), 30)->>'match' = 'over');
select pg_temp.check('landed: matched, 3 days after the planned pay day', public.admin_agency_landed(:'pdm3_id', pg_temp.today(), 25)
  = jsonb_build_object('status', 'landed', 'expected', 25.00, 'received', 25, 'diff', 0.00, 'match', 'matched', 'days_late', 3, 'currency', 'USD'));
select pg_temp.check('landed: no loan is marked paid by it, the last answer is the one kept', (select repayment_status = 'Unpaid' and repaid_amount = 0 from public.loans where id = pg_temp.l(208))
  and (select landed_on = pg_temp.today() and landed_amount = 25 and expected_amount = 25 and landed_by = pg_temp.u(7) from app_private.employer_paydays where id = :'pdm3_id'));
select pg_temp.check('late-pay log: landed, 3 days late', (select (e->>'days_late')::int = 3 and e->>'landed' = 'yes' and (e->>'landed_amount')::numeric = 25
   from jsonb_array_elements(public.admin_agency_board()->'paydays') e where e->>'id' = :'pdm3_id'));
select pg_temp.check('landed: the company sees it and can change nothing', pg_temp.pd(:'tok_a', -3)->>'status' = 'landed'
  and public.agency_row_state(:'tok_a', pg_temp.pd_row(:'tok_a', -3, 'Vic Mendoza')->>'key', false, 'no_pay')->>'status' = 'closed'
  and public.agency_pay_late(:'tok_a', pg_temp.pd(:'tok_a', -3)->>'key', pg_temp.today() + 4)->>'status' = 'closed'
  and public.admin_agency_no_pay(:'pdm3_id')->>'status' = 'closed');
select pg_temp.check('landed against a sent list: compared with what the company said it sent', public.admin_agency_landed(:'pd5_id', pg_temp.today(), 92)->>'match' = 'matched'
  and (public.admin_agency_landed(:'pd5_id', pg_temp.today(), 90)->>'expected')::numeric = 92);

-- The team moves a pay day (more than a company may)
select public.admin_agency_move_payday(:'pdb_id', pg_temp.today() + 20, 'they called') as tm \gset
select pg_temp.check('team move: 15 days, recorded as the team''s', (:'tm'::jsonb)->>'status' = 'moved' and ((:'tm'::jsonb)->>'moved')::int = 1 and pg_temp.due_in(207) = 22
  and (select m.kind = 'team' and m.days = 15 and m.by_admin = pg_temp.u(7) and m.by_contact is null from app_private.employer_due_moves m where m.loan_id = pg_temp.l(207))
  and (select e.extended_by = pg_temp.u(7) and e.source = 'team' from public.loan_extensions e where e.loan_id = pg_temp.l(207)), :'tm');
select pg_temp.check('team move: never more than 30 days from the planned pay day', public.admin_agency_move_payday(:'pdb_id', pg_temp.today() + 36)->>'status' = 'too_far'
  and public.admin_agency_move_payday(:'pdb_id', pg_temp.today() + 19)->>'status' = 'too_far' and pg_temp.due_in(207) = 22);
select pg_temp.check('team move: a loan never goes past 30 days from its first due day', (public.admin_agency_move_payday(:'pdb_id', pg_temp.today() + 35)->>'moved')::int = 1
  and pg_temp.due_in(207) = 37);
select pg_temp.check('no pay: closed for the company, the date stays', public.admin_agency_no_pay(:'pdb_id', 'company closed')->>'status' = 'no_pay'
  and jsonb_array_length(public.agency_page(:'tok_b')->'paydays') = 1 and public.agency_page(:'tok_b')->'paydays'->0->>'status' = 'closed'
  and pg_temp.due_in(207) = 37
  and (select e->>'landed' = 'no' from jsonb_array_elements(public.admin_agency_board()->'paydays') e where e->>'id' = :'pdb_id'));
select pg_temp.as_user(103);
select pg_temp.check('no pay: the person is told at once that they pay it themselves', (select bool_and(e->>'state' = 'not_taken' and e->>'reason' = 'no_pay')
  from jsonb_array_elements(public.my_agency()->'loans') e), (public.my_agency()->'loans')::text);
select pg_temp.as_user(7);
select pg_temp.check('no pay: on the team''s list of people who pay by themselves, with the company''s own "could not take"', (select string_agg(e->>'name' || ':' || (e->>'state') || ':' || (e->>'reason'), ', ' order by e->>'name')
  from jsonb_array_elements(public.admin_agency_board()->'self_loans') e where e->>'state' = 'not_taken') like '%Olive Tan:not_taken:no_pay%',
  (public.admin_agency_board()->'self_loans')::text);
select public.admin_agency_landed(:'pdb_id', pg_temp.today())->>'status' as came \gset
select pg_temp.check('no pay, then the pay came after all: they are on the list again', :'came' = 'landed'
  and (select el.state = 'listed' and el.state_reason is null from app_private.employer_loans el where el.loan_id = pg_temp.l(207))
  and (select e->>'landed' = 'yes' and e->>'no_pay_at' is null from jsonb_array_elements(public.admin_agency_board()->'paydays') e where e->>'id' = :'pdb_id')
  and public.admin_agency_no_pay(:'pdb_id')->>'status' = 'closed',
  :'came' || ' ' || (select el.state || ':' || coalesce(el.state_reason, '-') from app_private.employer_loans el where el.loan_id = pg_temp.l(207))
  || ' ' || (select e::text from jsonb_array_elements(public.admin_agency_board()->'paydays') e where e->>'id' = :'pdb_id'));

-- The team answers for a company
select w.id as w115 from app_private.employer_workers w where w.user_id = pg_temp.u(115) \gset
select w.id as w111 from app_private.employer_workers w where w.user_id = pg_temp.u(111) and w.status = 'asked' \gset
select pg_temp.check('team confirms: needs pay days', pg_temp.err(format('select public.admin_agency_decide_worker(%L, ''confirmed'', null)', :'w115')) = '22023'
  and pg_temp.err(format('select public.admin_agency_decide_worker(%L, ''maybe'', null)', :'w115')) = '22023');
select public.admin_agency_decide_worker(:'w115', 'confirmed', array[15, 31])->>'status' as team_yes \gset
select pg_temp.check('team confirms', :'team_yes' = 'confirmed'
  and (select status = 'confirmed' and decided_by_admin = pg_temp.u(7) and decided_by_contact is null and payday_days = '{15,31}' from app_private.employer_workers where id = :'w115')
  and (select payday_days = '{15,31}' from public.users where id = pg_temp.u(115))
  and public.admin_agency_decide_worker(:'w115', 'confirmed', array[15])->>'status' = 'already');
select public.admin_agency_decide_worker(:'w115', 'left')->>'status' || ',' || (public.admin_agency_decide_worker(:'w111', 'declined')->>'status') as team_no \gset
select pg_temp.check('team: left and declined', :'team_no' = 'left,declined'
  and (select string_agg(status, ',' order by user_id desc) from app_private.employer_workers where id in (:'w115', :'w111')) = 'left,declined'
  and not exists (select 1 from app_private.employer_pay_consents where worker_id in (:'w115', :'w111') and withdrawn_at is null));

-- ── The numbers ─────────────────────────────────────────────────────────────────────────────────────────────────
-- A test company's own list, to try the settings on: Quinn, pay day in 5 days, due in 7
select public.agency_confirm_staff(:'tok_t', pg_temp.staff_key(:'tok_t', 'Quinn Test'), true, array[pg_temp.dom(5)]) \g /dev/null
select pg_temp.loan(218, 105, 20, 7);
select pg_temp.pd(:'tok_t', 5)->>'key' as pt_key \gset
select pg_temp.check('a test person''s loan is on the test company''s list', (pg_temp.pd(:'tok_t', 5)->>'total')::numeric = 20);
select pg_temp.sw('agency_flow_move_max_days', '0');
select pg_temp.check('a setting of 0: refused, nothing moves', public.agency_pay_late(:'tok_t', :'pt_key', pg_temp.today() + 6)->>'status' = 'off'
  and not (pg_temp.pd(:'tok_t', 5)->>'can_move')::boolean and pg_temp.due_in(218) = 7);
select pg_temp.sw('agency_flow_move_max_days', 'soon');
select pg_temp.check('a setting that is not a number: refused', public.agency_pay_late(:'tok_t', :'pt_key', pg_temp.today() + 6)->>'status' = 'off');
select pg_temp.sw('agency_flow_move_max_days', '99');
select pg_temp.check('a setting above its ceiling: the ceiling', (public.agency_page(:'tok_t')->'rules'->>'move_max_days')::int = 14
  and public.agency_pay_late(:'tok_t', :'pt_key', pg_temp.today() + 20)->>'status' = 'too_far');
delete from public.telegram_bot_settings where key = 'agency_flow_move_max_days';
select pg_temp.sw('agency_flow_sent_days', '');
select pg_temp.check('an empty setting: refused', public.agency_mark_sent(:'tok_t', :'pt_key', pg_temp.today(), 20)->>'status' = 'off'
  and not (pg_temp.pd(:'tok_t', 5)->>'can_send')::boolean);
delete from public.telegram_bot_settings where key = 'agency_flow_sent_days';
select pg_temp.check('no setting rows: the defaults', public.agency_page(:'tok_t')->'rules' = '{"move_max_days": 7, "sent_days": 3}'::jsonb);
-- "on" + a test company: still test people only; "test" again: the normal company closes, its rows stay
select pg_temp.sw('agency_flow', 'test');
select pg_temp.check('back to test: normal companies and people close, nothing is lost', public.agency_page(:'tok_a')->>'ok' = 'false'
  and public.agency_page(:'tok_t')->>'ok' = 'true' and (select count(*) from app_private.employer_loans where employer_id = :'a_id') = 9,
  (select count(*)::text from app_private.employer_loans where employer_id = :'a_id'));
select pg_temp.sw('agency_flow', 'on');

-- ── Links ───────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(7);
select r->>'token' as tok_a2 from public.admin_agency_new_link(null, :'ca_id', null, null) r \gset
select pg_temp.check('a new link: the old one stops, the new one opens, same person', public.agency_page(:'tok_a')->>'ok' = 'false' and public.agency_page(:'tok_a2')->>'ok' = 'true'
  and public.agency_page(:'tok_a2')->'contact'->>'name' = 'Dana Reyes' and (select count(*) from app_private.employer_contacts where employer_id = :'a_id') = 1);
select pg_temp.check('a new link: its keys are its own', pg_temp.staff_key(:'tok_a2', 'Noel Santos') ~ '^k[0-9a-f]{32}$');
update app_private.employer_contacts set expires_at = now() - interval '1 minute' where id = :'ca_id';
select pg_temp.check('an expired link is closed', public.agency_page(:'tok_a2')->>'ok' = 'false'
  and (select e->'contacts'->0->>'link' from jsonb_array_elements(public.admin_agency_board()->'employers') e where e->>'id' = :'a_id') = 'expired');
update app_private.employer_contacts set expires_at = now() + interval '30 days' where id = :'ca_id';
select pg_temp.check('link off: closed at once, once', public.admin_agency_revoke_link(:'ca_id') and not public.admin_agency_revoke_link(:'ca_id')
  and public.agency_page(:'tok_a2')->>'ok' = 'false' and public.agency_staff_left(:'tok_a2', 'kx')->>'status' = 'closed');
select r->>'token' as tok_a3 from public.admin_agency_new_link(null, :'ca_id', 'Dana R. Cruz', null) r \gset
select pg_temp.check('a link can be made again', public.agency_page(:'tok_a3')->'contact'->>'name' = 'Dana R. Cruz');
select public.admin_agency_save_employer(:'a_id', 'Northwind Staffing', 'bank', array[15, 31], false, false, null, null) \g /dev/null
select pg_temp.as_user(104);
select pg_temp.check('a company switched off: link closed, code dead, staff code kept', public.agency_page(:'tok_a3')->>'ok' = 'false'
  and public.agency_join(:'a_code', '2026-12-22 limit')->>'status' = 'wrong_code'
  and (select staff_code = :'a_code' and not active from app_private.employers where id = :'a_id'));

-- ── Switch off again: everything stops, nothing new is tagged or moved ──────────────────────────────────────────
select pg_temp.sw('agency_flow', 'off');
select pg_temp.loan(219, 105, 20, 7);
select pg_temp.as_user(7);
select public.admin_agency_board() \g /dev/null
select pg_temp.as_user(105);
select pg_temp.check('off again: closed for all, no new loan tagged, rows kept', public.my_agency() = '{"on": false}'::jsonb and public.agency_page(:'tok_t')->>'ok' = 'false'
  and public.agency_pay_late(:'tok_t', :'pt_key', pg_temp.today() + 6)->>'status' = 'closed'
  and not exists (select 1 from app_private.employer_loans where loan_id = pg_temp.l(219))
  and (select count(*) from app_private.employer_loans) = 11 and pg_temp.due_in(218) = 7, (select count(*)::text from app_private.employer_loans));
select pg_temp.check('every move left a team extension row and nothing else changed a date', (select count(*) from app_private.employer_due_moves) = 9
  and (select count(*) from public.loan_extensions e where e.reason = 'Pay day moved') = 9
  and not exists (select 1 from app_private.employer_due_moves m join public.loan_extensions e on e.id = m.extension_id
                   where e.previous_due_date <> m.previous_due_date or e.new_due_date <> m.new_due_date or e.days_extended <> m.days),
  (select count(*)::text from app_private.employer_due_moves));

-- ── 20261223050000: a company limit, and lists in pesos ─────────────────────────────────────────────────────────
select pg_temp.sw('agency_flow', 'on');
insert into public.users (id, username, display_name, market, is_test, user_role)
  select pg_temp.u(n), 'u' || n || '_x', name, 'PH', false, 'borrower'
    from (values (120, 'Ana Reyes'), (121, 'Bong Tan'), (122, 'Cora Diaz'), (123, 'Dino Uy'), (124, 'Ella Go'), (125, 'Faye Lim')) v (n, name);
select pg_temp.as_user(7);
select pg_temp.check('save company: the old call is gone, the new one takes the old arguments', to_regprocedure('public.admin_agency_save_employer(uuid,text,text,integer[],boolean,boolean,text,text)') is null
  and has_function_privilege('authenticated', 'public.admin_agency_save_employer(uuid,text,text,integer[],boolean,boolean,text,text,text,numeric)', 'execute')
  and not has_function_privilege('anon', 'public.admin_agency_save_employer(uuid,text,text,integer[],boolean,boolean,text,text,text,numeric)', 'execute'));
select pg_temp.check('the limit call: open to a link holder, who needs no account', has_function_privilege('anon', 'public.agency_set_limit(text,numeric,text)', 'execute'));
select r->>'id' as p_id, r->>'staff_code' as p_code from public.admin_agency_save_employer(null, 'Lakeside Support', 'bank', array[15, 31], false, true, null, null, 'PHP', null) r \gset
select r->>'id' as d_id, r->>'staff_code' as d_code from public.admin_agency_save_employer(null, 'Dollar Desk', 'wise', array[15, 31], false, true, null, null, 'USD', 20) r \gset
select r->>'token' as tok_p from public.admin_agency_new_link(:'p_id', null, 'Lea Cruz', null) r \gset
select r->>'token' as tok_d from public.admin_agency_new_link(:'d_id', null, 'Dan Yu', null) r \gset
select pg_temp.check('new company: pesos, and dollars with a limit', (select string_agg(list_currency || ' ' || coalesce(max_per_payday::text, '-'), ', ' order by name) from app_private.employers where id in (:'p_id', :'d_id')) = 'USD 20.00, PHP -',
  (select string_agg(list_currency || ' ' || coalesce(max_per_payday::text, '-'), ', ' order by name) from app_private.employers where id in (:'p_id', :'d_id')));
select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false), public.agency_join(:'p_code', '2026-12-22 limit') from unnest(array[120, 121, 122]) n \g /dev/null
select set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false), public.agency_join(:'d_code', '2026-12-22 limit') from unnest(array[123, 124]) n \g /dev/null
update app_private.employer_pay_consents set agreed_at = now() - interval '20 days' where user_id = any (array[pg_temp.u(120), pg_temp.u(121), pg_temp.u(122), pg_temp.u(123), pg_temp.u(124)]);
select public.agency_confirm_staff(:'tok_p', pg_temp.staff_key(:'tok_p', n), true, array[pg_temp.dom(5)]) from unnest(array['Ana Reyes', 'Bong Tan', 'Cora Diaz']) n \g /dev/null
select public.agency_confirm_staff(:'tok_d', pg_temp.staff_key(:'tok_d', n), true, array[pg_temp.dom(5)]) from unnest(array['Dino Uy', 'Ella Go']) n \g /dev/null
select pg_temp.loan(230, 120, 16.5, 7);
select pg_temp.loan(231, 121, 27.5, 7);
select pg_temp.loan(232, 122, 22, 6);                       -- Cora: two loans on one pay day, this one is due first
select pg_temp.loan(233, 122, 11, 8);
select pg_temp.loan(234, 123, 33, 7);
select pg_temp.loan(235, 124, 11, 7);

-- The rate: only ours, only fresh, only when two sources agree
select pg_temp.check('rate: none saved, none made up', not exists (select 1 from app_private.agency_php_rate()));
insert into public.fx_daily_snapshots (snapshot_date, currency, venue, mid) values (pg_temp.today(), 'IDR', 'ecb', 16000), (pg_temp.today(), 'PHP', 'ecb', 64.279);
select pg_temp.check('rate: one source is not enough', not exists (select 1 from app_private.agency_php_rate()));
insert into public.fx_daily_snapshots (snapshot_date, currency, venue, mid) values (pg_temp.today(), 'PHP', 'coins_ph', 71);
select pg_temp.check('rate: two sources that do not agree are not used', not exists (select 1 from app_private.agency_php_rate()));
insert into public.fx_daily_snapshots (snapshot_date, currency, venue, mid) values (pg_temp.today() - 8, 'PHP', 'ecb', 64), (pg_temp.today() - 8, 'PHP', 'coinbase', 64);
select pg_temp.check('rate: older than a week is not used', not exists (select 1 from app_private.agency_php_rate()));

select pg_temp.pd(:'tok_p', 5) as w5 \gset
select pg_temp.check('no rate: the list waits, nothing to send', (:'w5'::jsonb->>'waiting')::boolean and not (:'w5'::jsonb->>'can_send')::boolean and :'w5'::jsonb->>'rate' is null
  and public.agency_mark_sent(:'tok_p', :'w5'::jsonb->>'key', pg_temp.today(), 77)->>'status' = 'waiting'
  and not exists (select 1 from app_private.employer_paydays where employer_id = :'p_id' and (fx_rate is not null or sent_at is not null)), :'w5');
select pg_temp.as_user(120);
select pg_temp.check('no rate: the person''s card waits too', (public.my_agency()->'loans'->0->>'waiting')::boolean and (public.my_agency()->'loans'->0->>'amount')::numeric = 16.5);
select pg_temp.check('no rate: a dollar list does not wait', not (pg_temp.pd(:'tok_d', 5)->>'waiting')::boolean and (pg_temp.pd(:'tok_d', 5)->>'can_send')::boolean);

insert into public.fx_daily_snapshots (snapshot_date, currency, venue, mid) values (pg_temp.today() - 1, 'PHP', 'ecb', 64.279), (pg_temp.today() - 1, 'PHP', 'coins_ph', 64.24), (pg_temp.today() - 1, 'PHP', 'coinbase', 64.2267);
select pg_temp.check('rate: the middle one, from the newest good day', (select rate = 64.24 and rate_on = pg_temp.today() - 1 from app_private.agency_php_rate()), (select rate::text from app_private.agency_php_rate()));
select pg_temp.pd(:'tok_p', 5) as q5 \gset
select pg_temp.check('pesos: whole pesos per person, the total is their sum', :'q5'::jsonb->>'currency' = 'PHP' and (:'q5'::jsonb->>'rate')::numeric = 64.24 and not (:'q5'::jsonb->>'waiting')::boolean
  and (select string_agg(r->>'name' || ' ' || (r->>'amount') || ' ' || (r->>'usd'), ', ' order by r->>'name', (r->>'amount')::numeric desc) from jsonb_array_elements(:'q5'::jsonb->'rows') r)
      = 'Ana Reyes 1060 16.50, Bong Tan 1767 27.50, Cora Diaz 1413 22.00, Cora Diaz 707 11.00' and (:'q5'::jsonb->>'total')::numeric = 4947, :'q5');
update public.fx_daily_snapshots set mid = 60 where currency = 'PHP';
select pg_temp.check('pesos: a new rate does not touch a list that has one', (pg_temp.pd(:'tok_p', 5)->>'total')::numeric = 4947 and (pg_temp.pd(:'tok_p', 5)->>'rate')::numeric = 64.24
  and (select rate from app_private.agency_php_rate()) = 60);
select pg_temp.check('pesos: loans stay in dollars', (select total_repayment_amount = 16.5 and repaid_amount = 0 from public.loans where id = pg_temp.l(230)));

-- The limit
select pg_temp.check('limit: bad ones refused', (select bool_and(pg_temp.err(format('select public.agency_set_limit(%L, %s, %L)', :'tok_p', v, 'PHP')) = '22023') from unnest(array['0', '-5', '49', '1500.5', '500001', '''NaN''']) v)
  and pg_temp.err(format('select public.agency_set_limit(%L, 0.5, %L)', :'tok_d', 'USD')) = '22023' and pg_temp.err(format('select public.agency_set_limit(%L, 10.555, %L)', :'tok_d', 'USD')) = '22023');
select pg_temp.check('limit: typed in the wrong money, closed link, USDC: nothing saved', public.agency_set_limit(:'tok_p', 1500, 'USD')->>'status' = 'changed'
  and public.agency_set_limit(:'tok_p', 1500, null)->>'status' = 'changed' and public.agency_set_limit('nope', 1500, 'PHP')->>'status' = 'closed'
  and public.agency_set_limit(:'tok_b', 1500, 'USD')->>'status' = 'auto'
  and (select count(*) from app_private.employers where max_per_payday is not null) = 1);
delete from net.calls;
select pg_temp.check('limit: saved', public.agency_set_limit(:'tok_p', 1500, 'PHP') = '{"status": "saved", "limit": 1500}'::jsonb);
select pg_temp.check('limit: the team is told', pg_temp.team_lines() like '%Lakeside Support set a limit: at most ₱1,500 from one person''s pay each pay day.%', pg_temp.team_lines());
select pg_temp.pd(:'tok_p', 5) as l5 \gset
-- Cora: 1,413 for the loan due first, then only 87 of the 707
select pg_temp.check('limit: per person, the loan due first goes first', (select string_agg(r->>'name' || ' ' || (r->>'amount') || ' ' || (r->>'usd'), ', ' order by r->>'name', (r->>'amount')::numeric desc) from jsonb_array_elements(:'l5'::jsonb->'rows') r)
      = 'Ana Reyes 1060 16.50, Bong Tan 1500 23.35, Cora Diaz 1413 22.00, Cora Diaz 87 1.35' and (:'l5'::jsonb->>'total')::numeric = 4060, :'l5');
select pg_temp.check('limit: the company is not told that someone owes more', pg_temp.keys(:'l5'::jsonb->'rows'->0) = 'amount,key,name,reason,status,usd'
  and position('27.5' in :'l5') = 0 and position('1767' in :'l5') = 0 and pg_temp.leaks(public.agency_page(:'tok_p')::text) is null);
select pg_temp.as_user(121);
select public.my_agency()->'loans'->0 as bl \gset
select pg_temp.check('limit: the person sees what comes off and what they pay', (:'bl'::jsonb->>'take')::numeric = 1500 and (:'bl'::jsonb->>'take_usd')::numeric = 23.35 and (:'bl'::jsonb->>'rest')::numeric = 4.15
  and :'bl'::jsonb->>'currency' = 'PHP' and (:'bl'::jsonb->>'amount')::numeric = 27.5 and (:'bl'::jsonb->>'due_on')::date = pg_temp.today() + 7, :'bl');
select pg_temp.check('limit: 1,413 uses it up, the other loan leaves the company''s list', public.agency_set_limit(:'tok_p', 1413, 'PHP')->>'status' = 'saved'
  and jsonb_array_length(pg_temp.pd(:'tok_p', 5)->'rows') = 3 and (pg_temp.pd(:'tok_p', 5)->>'total')::numeric = 1060 + 1413 + 1413, pg_temp.pd(:'tok_p', 5)::text);
select pg_temp.as_user(122);
select pg_temp.check('limit: that person pays the other one', (select string_agg((l->>'take') || '/' || (l->>'rest'), ', ' order by l->>'due_on') from jsonb_array_elements(public.my_agency()->'loans') l) = '1413/0.00, 0/11.00',
  (select string_agg((l->>'take') || '/' || (l->>'rest'), ', ' order by l->>'due_on') from jsonb_array_elements(public.my_agency()->'loans') l));
select pg_temp.check('limit: could not take the first one, so the second gets the room', public.agency_row_state(:'tok_p', (select r->>'key' from jsonb_array_elements(pg_temp.pd(:'tok_p', 5)->'rows') r where r->>'name' = 'Cora Diaz'), false, 'no_pay')->>'status' = 'not_taken'
  and (select string_agg((r->>'status') || ' ' || coalesce(r->>'amount', '-'), ', ' order by r->>'status') from jsonb_array_elements(pg_temp.pd(:'tok_p', 5)->'rows') r where r->>'name' = 'Cora Diaz') = 'not_taken -, take 707');
select public.agency_row_state(:'tok_p', (select r->>'key' from jsonb_array_elements(pg_temp.pd(:'tok_p', 5)->'rows') r where r->>'status' = 'not_taken'), true) \g /dev/null
select pg_temp.check('limit off: the full amounts again', public.agency_set_limit(:'tok_p', null, 'PHP') = '{"status": "saved", "limit": null}'::jsonb and (pg_temp.pd(:'tok_p', 5)->>'total')::numeric = 4947
  and pg_temp.team_lines() like '%Lakeside Support took its limit off.%');
select public.agency_set_limit(:'tok_p', 1500, 'PHP')->>'status' as again1 \gset
select public.agency_set_limit(:'tok_p', 1500, 'PHP')->>'status' as again2 \gset
select pg_temp.check('limit: the same one again is not logged twice', :'again1' = 'saved' and :'again2' = 'saved'
  and (select count(*) from app_private.employer_events where employer_id = :'p_id' and kind = 'limit_set') = 4,
  (select count(*)::text from app_private.employer_events where employer_id = :'p_id' and kind = 'limit_set'));
select pg_temp.check('limit: on the page and in its activity', public.agency_page(:'tok_p')->'company'->>'limit' = '1500' and public.agency_page(:'tok_p')->'company'->>'currency' = 'PHP'
  and public.agency_page(:'tok_p')->'activity'->0 @> '{"kind": "limit_set", "by": "You", "info": {"amount": 1500, "currency": "PHP"}}', (public.agency_page(:'tok_p')->'activity'->0)::text);
select pg_temp.check('limit in dollars: 20 of 33, the rest is theirs', (pg_temp.pd(:'tok_d', 5)->>'total')::numeric = 31 and pg_temp.pd(:'tok_d', 5)->>'currency' = 'USD' and pg_temp.pd_row(:'tok_d', 5, 'Dino Uy')->>'usd' is null
  and (pg_temp.pd_row(:'tok_d', 5, 'Dino Uy')->>'amount')::numeric = 20, pg_temp.pd(:'tok_d', 5)::text);

-- Sent, then nothing about it changes
delete from net.calls;
select pg_temp.check('sent: an old total is refused, with the right one', public.agency_mark_sent(:'tok_p', :'l5'::jsonb->>'key', pg_temp.today(), 4947) = '{"status": "changed", "total": 4060}'::jsonb);
select public.agency_mark_sent(:'tok_p', :'l5'::jsonb->>'key', pg_temp.today(), 4060, 'BDO 1') as s1 \gset
select pg_temp.check('sent: in pesos', :'s1'::jsonb->>'status' = 'sent' and (:'s1'::jsonb->>'amount')::numeric = 4060
  and (select sent_amount = 4060 and fx_rate = 64.24 from app_private.employer_paydays where employer_id = :'p_id' and pay_on = pg_temp.today() + 5), :'s1');
select pg_temp.check('sent: the team sees pesos, dollars and the rate', pg_temp.team_lines() like '%sent ₱4,060 ($63.20 at ₱64.24)%2 loans are over the company limit: the person pays the rest.%', pg_temp.team_lines());
select public.agency_set_limit(:'tok_p', 500, 'PHP') \g /dev/null
select pg_temp.check('sent: a later limit does not change it', (pg_temp.pd(:'tok_p', 5)->>'total')::numeric = 4060 and pg_temp.pd(:'tok_p', 5)->>'status' = 'sent' and (pg_temp.pd_row(:'tok_p', 5, 'Bong Tan')->>'amount')::numeric = 1500);
select pg_temp.as_user(121);
select pg_temp.check('sent: the person still pays their part', (public.my_agency()->'loans'->0->>'rest')::numeric = 4.15 and (public.my_agency()->'loans'->0->>'take')::numeric = 1500);
update public.loans set repaid_amount = 4.15, repayment_status = 'Partial' where id = pg_temp.l(231);
select pg_temp.check('they paid their part first: nothing left for them', (public.my_agency()->'loans'->0->>'rest')::numeric = 0, (public.my_agency()->'loans'->0)::text);
update public.loans set repaid_amount = 23.35 where id = pg_temp.l(231);
select pg_temp.check('the company''s part is on the loan: only theirs is left', (public.my_agency()->'loans'->0->>'rest')::numeric = 4.15, (public.my_agency()->'loans'->0)::text);
update public.loans set repaid_amount = 27.5, repayment_status = 'Paid', repaid_at = now() where id = pg_temp.l(231);
select pg_temp.check('sent: the total stays when a loan is paid', (pg_temp.pd(:'tok_p', 5)->>'total')::numeric = 4060 and pg_temp.pd_row(:'tok_p', 5, 'Bong Tan')->>'status' = 'done');

-- The team
select pg_temp.as_user(7);
select e as pb from jsonb_array_elements(public.admin_agency_board()->'paydays') e where e->>'employer_id' = :'p_id' and (e->>'pay_on')::date = pg_temp.today() + 5 \gset
select pg_temp.check('board: the list''s money, rate and parts', :'pb'::jsonb->>'currency' = 'PHP' and (:'pb'::jsonb->>'rate')::numeric = 64.24 and (:'pb'::jsonb->>'sent_amount')::numeric = 4060
  and exists (select 1 from jsonb_array_elements(:'pb'::jsonb->'rows') r where r->>'name' = 'Cora Diaz' and (r->>'take')::numeric = 87 and (r->>'take_usd')::numeric = 1.35 and (r->>'rest')::numeric = 9.65)
  and (select (e->>'limit')::numeric = 500 and e->>'currency' = 'PHP' from jsonb_array_elements(public.admin_agency_board()->'employers') e where e->>'id' = :'p_id'), :'pb');
select public.admin_agency_landed((:'pb'::jsonb->>'id')::uuid, pg_temp.today(), 4050) as ld \gset
select pg_temp.check('landed: compared in pesos', :'ld'::jsonb @> '{"expected": 4060, "received": 4050, "diff": -10.00, "match": "short", "currency": "PHP"}', :'ld');
select e as db from jsonb_array_elements(public.admin_agency_board()->'paydays') e where e->>'employer_id' = :'d_id' and (e->>'pay_on')::date = pg_temp.today() + 5 \gset
select public.admin_agency_landed((:'db'::jsonb->>'id')::uuid, pg_temp.today(), 31) as ld2 \gset
select pg_temp.check('landed without "sent": compared with the list, limit counted, amounts kept', :'ld2'::jsonb @> '{"expected": 31, "match": "matched", "currency": "USD"}'
  and (select sent_take = 20 and sent_owed = 33 from app_private.employer_loans where loan_id = pg_temp.l(234)));
-- An app from before this change saves a company without the two new answers
select public.admin_agency_save_employer(p_id => :'p_id', p_name => 'Lakeside Support', p_pay_rail => 'bank', p_payday_days => array[15, 31], p_is_test => false, p_active => true, p_note => null, p_pay_note => 'BDO') \g /dev/null
select pg_temp.check('an older app: pesos and the limit stay', (select list_currency = 'PHP' and max_per_payday = 500 and pay_note = 'BDO' from app_private.employers where id = :'p_id'));
insert into public.fx_daily_snapshots (snapshot_date, currency, venue, mid) values (pg_temp.today(), 'PHP', 'coinbase', 60) on conflict do nothing;
select pg_temp.as_user(125);
select public.agency_join(:'p_code', '2026-12-22 limit') \g /dev/null
update app_private.employer_pay_consents set agreed_at = now() - interval '20 days' where user_id = pg_temp.u(125);
select public.agency_confirm_staff(:'tok_p', pg_temp.staff_key(:'tok_p', 'Faye Lim'), true, array[pg_temp.dom(6)]) \g /dev/null
select pg_temp.loan(236, 125, 10, 8);
select pg_temp.check('the next list: its own rate', (pg_temp.pd(:'tok_p', 6)->>'rate')::numeric = 60 and (pg_temp.pd(:'tok_p', 6)->>'total')::numeric = 500, pg_temp.pd(:'tok_p', 6)::text);
select pg_temp.as_user(7);
select public.admin_agency_save_employer(:'p_id', 'Lakeside Support', 'bank', array[15, 31], false, true, null, null, 'USD', 5) \g /dev/null
select pg_temp.check('to dollars: open lists follow, the landed one keeps its pesos', pg_temp.pd(:'tok_p', 6)->>'currency' = 'USD' and (pg_temp.pd(:'tok_p', 6)->>'total')::numeric = 5
  and pg_temp.pd(:'tok_p', 5)->>'currency' = 'PHP' and (pg_temp.pd(:'tok_p', 5)->>'total')::numeric = 4060, (public.agency_page(:'tok_p')->'paydays')::text);
select pg_temp.check('the team''s limit is in the activity as Moodeng''s', public.agency_page(:'tok_p')->'activity'->0 @> '{"kind": "limit_set", "by": "Moodeng", "info": {"amount": 5, "currency": "USD"}}');
select public.admin_agency_save_employer(null, 'Coin Co', 'usdc', null, false, true, null, null, 'PHP', 900)->>'id' as coin_id \gset
select pg_temp.check('USDC: no limit, no pesos', (select list_currency = 'USD' and max_per_payday is null from app_private.employers where id = :'coin_id')
  and pg_temp.err('update app_private.employers set max_per_payday = 5 where pay_rail = ''usdc''') = '23514');
select pg_temp.check('save company: other money or a bad limit refused', pg_temp.err('select public.admin_agency_save_employer(null, ''Good Name'', ''bank'', null, false, true, null, null, ''EUR'', null)') = '22023'
  and pg_temp.err('select public.admin_agency_save_employer(null, ''Good Name'', ''bank'', null, false, true, null, null, ''PHP'', 20)') = '22023');
select pg_temp.sw('agency_flow', 'off');
select pg_temp.check('off: the limit call is closed too', public.agency_set_limit(:'tok_p', 100, 'USD')->>'status' = 'closed');

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- What the agency flow reads on top of the stand-ins before it, and the made-up people.
-- Live's own guest check (20261016160000) reads the session's is_anonymous claim; this stand-in reads the same claim.
create function public.current_user_is_guest() returns boolean language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claim.is_anonymous', true), '')::boolean, false) $$;
alter table public.users add column payday_days_at timestamptz, add column user_role text;
alter table public.loans add column reason text;
create table public.kyc_identities (
  session_id uuid primary key default gen_random_uuid(), user_id uuid references public.users (id) on delete set null,
  session_status text, session_created_at timestamptz, fetched_at timestamptz not null default now(), first_name text, last_name text);
insert into public.users (id, username, display_name, facebook_name, market, is_test, email, user_role) values
  ('00000000-0000-0000-0000-000000000101', 'u101_mara', 'Mara D', null, 'PH', false, 'mara101@example.test', 'borrower'),
  ('00000000-0000-0000-0000-000000000102', 'u102_noel', 'Noel Santos', null, 'PH', false, 'noel102@example.test', 'borrower'),
  ('00000000-0000-0000-0000-000000000103', 'u103_olive', null, 'Olive Tan', 'PH', false, null, 'borrower'),
  ('00000000-0000-0000-0000-000000000104', 'u104_pia', 'Pia Ramos', null, 'PH', false, null, 'borrower'),
  ('00000000-0000-0000-0000-000000000105', 'u105_quinn', 'Quinn Test', null, 'PH', true, null, 'borrower'),
  ('00000000-0000-0000-0000-000000000106', 'u106_rico', 'Rico Valdez', null, 'PH', false, null, 'borrower'),
  ('00000000-0000-0000-0000-000000000107', 'u107_sam', 'Sam Lender', null, 'PH', false, null, 'lender'),
  ('00000000-0000-0000-0000-000000000108', 'u108_tuti', 'Tuti Wijaya', null, 'ID', false, null, 'borrower'),
  ('00000000-0000-0000-0000-000000000109', 'u109_uma', 'Uma Katigbak', null, 'PH', false, null, 'borrower'),
  ('00000000-0000-0000-0000-000000000110', 'u110_vic', 'Vic Mendoza', null, 'PH', false, null, 'borrower'),
  ('00000000-0000-0000-0000-000000000111', 'u111_wen', 'Wen Castro', null, 'PH', false, null, 'borrower'),
  ('00000000-0000-0000-0000-000000000112', 'u112_xia', 'Xia Perez', null, 'PH', false, null, 'borrower'),
  ('00000000-0000-0000-0000-000000000113', 'u113_yan', 'Yan Gomez', null, 'PH', false, null, 'borrower'),
  ('00000000-0000-0000-0000-000000000114', 'u114_zed', 'Zed Bautista', null, 'PH', false, null, 'borrower'),
  ('00000000-0000-0000-0000-000000000115', 'u115_abe', 'Abe Cruz', null, 'PH', false, null, 'borrower'),
  ('00000000-0000-0000-0000-000000000116', 'u116_bea', 'Bea Lopez', null, 'PH', false, null, 'borrower');
-- Mara's ID says MARA DELA CRUZ (the name the company knows her by); she had told us her pay days are the 10th and 25th.
insert into public.kyc_identities (user_id, session_status, session_created_at, first_name, last_name) values
  ('00000000-0000-0000-0000-000000000101', 'Declined', now() - interval '9 days', 'WRONG', 'NAME'),
  ('00000000-0000-0000-0000-000000000101', 'Approved', now() - interval '10 days', 'MARA', 'DELA  CRUZ');
update public.users set payday_days = '{10,25}' where id = '00000000-0000-0000-0000-000000000101';
\endif
