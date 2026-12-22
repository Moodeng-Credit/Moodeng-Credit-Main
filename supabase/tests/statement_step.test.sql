-- Behaviour tests for migration 20261130160500_statement_step.sql.
--
-- Run against a THROWAWAY Postgres database only (never production):
--
--   createdb statementtest
--   psql -d statementtest -f supabase/tests/statement_step.test.sql                       -- part 1 creates stand-ins
--   psql -d statementtest -f supabase/migrations/20261130160500_statement_step.sql
--   psql -d statementtest -f supabase/migrations/20261130160500_statement_step.sql        -- again: safe twice
--   psql -d statementtest -f supabase/migrations/20261130180500_statement_read_failed.sql
--   psql -d statementtest -f supabase/migrations/20261223160000_last_month_statement.sql
--   psql -d statementtest -v run_tests=1 -f supabase/tests/statement_step.test.sql
--
-- Expected final line: "N/N passed". Everyone here is made up (numbered ids, no names).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create temp table ids (id uuid); create temp table ids2 (id uuid); create temp table ids3 (id uuid); create temp table ids4 (id uuid);
grant all on ids, ids2, ids3, ids4 to authenticated, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.raises(p_name text, p_sql text, p_err text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    insert into results values (p_name, position(p_err in sqlerrm) > 0, sqlerrm);
    return;
  end;
  insert into results values (p_name, false, 'no error');
end $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', case when n = 0 then '' else pg_temp.u(n)::text end, false) $$;
create or replace function pg_temp.mode(p text, p_list text default '[]') returns void language sql as $$
  update public.telegram_bot_settings set value = p where key = 'statement_required';
  update public.telegram_bot_settings set value = p_list where key = 'statement_test_users' $$;

-- Made-up people: 1–3 borrowers in the Philippines, 4 in Indonesia, 9 an admin.
insert into public.users (id, market) values (pg_temp.u(1), 'PH'), (pg_temp.u(2), 'PH'), (pg_temp.u(3), null), (pg_temp.u(4), 'ID'), (pg_temp.u(5), 'PH'), (pg_temp.u(9), 'PH')
  on conflict (id) do update set market = excluded.market;
insert into public.test_admins values (pg_temp.u(9)) on conflict do nothing;
insert into public.pre_screenings (id, user_id, token, status) values (pg_temp.u(101), pg_temp.u(1), repeat('a', 32), 'open') on conflict do nothing;

-- 1. Defaults: off, 30 days, 28 of 35.
select pg_temp.check('settings are seeded (off, [], 30, 28)',
  (select array_agg(key || '=' || value order by key) from public.telegram_bot_settings where key in ('statement_required', 'statement_test_users', 'history_refresh_days', 'statement_min_days_covered'))
  = array['history_refresh_days=30', 'statement_min_days_covered=28', 'statement_required=off', 'statement_test_users=[]']);
select pg_temp.as_user(1);
set role authenticated;
select pg_temp.check('off: required false (today''s behaviour)', (public.my_statement_state()->>'required')::boolean = false and (public.my_statement_state()->>'stale')::boolean = false);
select pg_temp.raises('off: statement_open is refused', $$select public.statement_open('loan_request', null)$$, 'not_required');
reset role;

-- 2. Test mode: only listed ids.
select pg_temp.mode('test', format('["%s"]', pg_temp.u(1)));
select pg_temp.as_user(1);
set role authenticated;
select pg_temp.check('test: a listed borrower is asked, never asked before', (select (s->>'required')::boolean and (s->>'stale')::boolean and s->>'reason' = 'never' and (s->>'test')::boolean and (s->>'min_days')::int = 28 from (select public.my_statement_state() s) x));
reset role;
select pg_temp.as_user(2);
set role authenticated;
select pg_temp.check('test: someone not on the list is not asked', (public.my_statement_state()->>'required')::boolean = false);
reset role;
select pg_temp.mode('test', 'not json');
select pg_temp.as_user(1);
set role authenticated;
select pg_temp.check('test: a broken list asks nobody', (public.my_statement_state()->>'required')::boolean = false);
reset role;

-- 3. On: everyone but Indonesia; signed out → not asked.
select pg_temp.mode('on');
select pg_temp.as_user(4);
set role authenticated;
select pg_temp.check('on: Indonesia is never asked', (public.my_statement_state()->>'required')::boolean = false);
reset role;
select pg_temp.as_user(3);
set role authenticated;
select pg_temp.check('on: market unknown (pre-September legacy) is asked', (public.my_statement_state()->>'required')::boolean);
reset role;
select pg_temp.as_user(0);
set role authenticated;
select pg_temp.check('signed out: not asked', (public.my_statement_state()->>'required')::boolean = false);
select pg_temp.raises('signed out: open refused', $$select public.statement_open('loan_request', null)$$, 'sign_in');
reset role;

-- 4. Open / mark / validation / ownership.
select pg_temp.as_user(1);
set role authenticated;
insert into ids select (public.statement_open('registration', 'gcash')->>'id')::uuid as id;
select pg_temp.check('open: a second open reuses the same row', (public.statement_open('loan_request', null)->>'id')::uuid = (select id from ids));
select pg_temp.raises('open: a bad context is refused', $$select public.statement_open('hack', null)$$, 'bad_context');
select pg_temp.raises('open: a bad app id is refused', $$select public.statement_open('loan_request', 'G Cash!')$$, 'bad_source_app');
select pg_temp.raises('mark: a value outside the list is refused', format($$select public.statement_mark(%L, 'problem', 'lying')$$, (select id from ids)), 'bad_value');
select pg_temp.raises('mark: an unknown action is refused', format($$select public.statement_mark(%L, 'status', 'complete')$$, (select id from ids)), 'bad_what');
select pg_temp.check('mark: problems are kept once each', (public.statement_mark((select id from ids), 'problem', 'blank')->>'ok')::boolean and (public.statement_mark((select id from ids), 'problem', 'blank')->>'ok')::boolean);
-- fix round 2026-11-30 (20261130180500_statement_read_failed.sql): could-not-check is a problem of its own
select pg_temp.check('mark: read_failed (our read failed, they went on) is kept',
  (public.statement_mark((select id from ids), 'problem', 'read_failed')->>'ok')::boolean);
select pg_temp.check('mark: how-to, route', (public.statement_mark((select id from ids), 'howto', 'idle_60s')->>'ok')::boolean and (public.statement_mark((select id from ids), 'route', 'screenshots')->>'ok')::boolean);
select pg_temp.raises('submit with nothing read is refused', format($$select public.statement_submit(%L)$$, (select id from ids)), 'not_enough');
select pg_temp.raises('as a borrower: the table is not readable', $$select count(*) from public.borrower_statements$$, 'permission denied');
select pg_temp.raises('as a borrower: drafts are not readable', $$select count(*) from public.borrower_statement_drafts$$, 'permission denied');
select pg_temp.raises('as a borrower: no direct writes', $$update public.borrower_statements set status = 'complete'$$, 'permission denied');
select pg_temp.raises('as a borrower: saving a read is refused', format($$select public.statement_save_read(%L, '[]', '{"days_covered": 30}')$$, (select id from ids)), 'permission denied');
select pg_temp.raises('as a borrower: linking a loan is refused', format($$select public.statement_link_loan(%L, %L)$$, pg_temp.u(1), pg_temp.u(501)), 'permission denied');
select pg_temp.raises('as a borrower: the admin read is refused', format($$select public.admin_user_statements(%L)$$, pg_temp.u(1)), 'Admins only');
reset role;
select pg_temp.check('opened at registration: tied to their open pre-screening (kept when reopened from the loan form, which wins the context), app remembered, problems once',
  (select context = 'loan_request' and pre_screening_id = pg_temp.u(101) and source_app = 'gcash' and problems = array['blank', 'read_failed'] and howto = 'idle_60s' and route = 'screenshots'
     from public.borrower_statements where id = (select id from ids)));
select pg_temp.as_user(2);
update public.telegram_bot_settings set value = 'on' where key = 'statement_required';
set role authenticated;
select pg_temp.raises('someone else''s statement: mark refused', format($$select public.statement_mark(%L, 'that_is_all')$$, (select id from ids)), 'not_found');
select pg_temp.raises('someone else''s statement: submit refused', format($$select public.statement_submit(%L)$$, (select id from ids)), 'not_found');
reset role;

-- 5. The service role saves reads; enough days → complete; the state turns fresh.
set role service_role;
select pg_temp.check('first file: 17 days', public.statement_save_read((select id from ids),
  '[{"path": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/intake-gcash-1.jpg", "mime": "image/jpeg", "pages": 1, "from": "2026-11-12", "to": "2026-11-28"}]',
  '{"days_covered": 17, "income_in_php": 6200, "date_from": "2026-11-12", "date_to": "2026-11-28", "holder_match": true, "problems": ["old"], "source_app": "maya"}'));
select pg_temp.check('second file: 29 days, betting and other lenders, another name on it',
  public.statement_save_read((select id from ids),
  '[{"path": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/intake-gcash-2.jpg", "mime": "image/jpeg", "pages": 1, "from": "2026-11-01", "to": "2026-11-11"}]',
  '{"days_covered": 29, "income_in_php": 11800, "date_from": "2026-11-01", "date_to": "2026-11-28", "bet_total_php": 3200, "bet_days": 9, "bet_names": ["BingoPlus"], "bet_hold": true, "lender_out_php": 1200, "lender_names": ["Tala"], "holder_match": false, "problems": ["other_name", "made_up"]}'));
insert into public.borrower_statement_drafts (statement_id, rows) values ((select id from ids), '[{"date": "2026-11-02"}]');
reset role;
select pg_temp.check('saved: totals, first-try coverage kept, a false name match sticks, unknown problems dropped, first app kept',
  (select files_count = 2 and days_covered = 29 and first_try_days_covered = 17 and income_in_php = 11800 and bet_total_php = 3200 and bet_days = 9 and bet_hold
          and bet_names = array['BingoPlus'] and lender_out_php = 1200 and holder_match = false and problems @> array['blank', 'old', 'other_name'] and not ('made_up' = any (problems))
          and source_app = 'gcash'
     from public.borrower_statements where id = (select id from ids)));
-- The most recent week all missing: 29 days are not enough (the statement step's recent-week rule).
update public.borrower_statements set date_to = (now() at time zone 'Asia/Manila')::date - 8 where id = (select id from ids);
select pg_temp.as_user(1);
set role authenticated;
select pg_temp.raises('29 days but nothing in the last 7: refused', format($$select public.statement_submit(%L)$$, (select id from ids)), 'not_enough');
reset role;
-- Migration 20261223160000: one PDF of the whole of last month is enough; screenshots of it, or a day short, are not.
create or replace function pg_temp.month_file(p_mime text, p_cut int) returns jsonb language sql stable as $$
  select jsonb_build_array(jsonb_build_object('path', 'x', 'mime', p_mime, 'from', to_char(date_trunc('month', d) - interval '1 month', 'YYYY-MM-DD'),
    'to', to_char(date_trunc('month', d) - interval '1 day' - make_interval(days => p_cut), 'YYYY-MM-DD'))) from (select now() at time zone 'Asia/Manila' d) t $$;
create temp table keep as select * from public.borrower_statements where id = (select id from ids);
update public.borrower_statements set files = pg_temp.month_file('image/png', 0) where id = (select id from ids);
set role authenticated;
select pg_temp.raises('screenshots of last month: refused', format($$select public.statement_submit(%L)$$, (select id from ids)), 'not_enough');
reset role;
update public.borrower_statements set files = pg_temp.month_file('application/pdf', 1) where id = (select id from ids);
set role authenticated;
select pg_temp.raises('last month''s PDF one day short: refused', format($$select public.statement_submit(%L)$$, (select id from ids)), 'not_enough');
reset role;
update public.borrower_statements set files = pg_temp.month_file('application/pdf', 0) where id = (select id from ids);
begin;
set local role authenticated;
select public.statement_submit((select id from ids))->>'status' as month_status \gset
rollback;
select pg_temp.check('last month''s full PDF: complete', :'month_status' = 'complete', :'month_status');
update public.borrower_statements s set files = k.files from keep k where s.id = k.id;
update public.borrower_statements set date_to = (now() at time zone 'Asia/Manila')::date - 2 where id = (select id from ids);
select pg_temp.as_user(1);
set role authenticated;
select pg_temp.check('submit: complete, with the figures for "I see about ₱…"', (select s->>'status' = 'complete' and (s->>'income_in_php')::int = 11800 and s->>'bet_name' = 'BingoPlus' from (select public.statement_submit((select id from ids)) s) x));
select pg_temp.check('submit twice: same answer, no error', public.statement_submit((select id from ids))->>'status' = 'complete');
select pg_temp.check('after submit: fresh (stale false), last_at set, app remembered', (select not (s->>'stale')::boolean and s->>'last_at' is not null and s->>'source_hint' = 'gcash' and s->>'open_id' is null from (select public.my_statement_state() s) x));
select pg_temp.raises('after submit: nothing else can be marked', format($$select public.statement_mark(%L, 'problem', 'blank')$$, (select id from ids)), 'closed');
select pg_temp.check('the follow-up answer is kept after Send', (public.statement_mark((select id from ids), 'followup', 'bet_less')->>'ok')::boolean);
select pg_temp.raises('a follow-up answer outside the list is refused', format($$select public.statement_mark(%L, 'followup', 'maybe')$$, (select id from ids)), 'bad_value');
reset role;
select pg_temp.check('the draft rows are gone after submit', not exists (select 1 from public.borrower_statement_drafts where statement_id = (select id from ids)));
set role service_role;
select pg_temp.check('a closed statement takes no more reads', public.statement_save_read((select id from ids), '[]', '{"days_covered": 1}') = false);
reset role;

-- 6. Stale after history_refresh_days.
update public.borrower_statements set submitted_at = now() - interval '31 days' where id = (select id from ids);
select pg_temp.as_user(1);
set role authenticated;
select pg_temp.check('older than 30 days: stale, reason older_than', (select (s->>'stale')::boolean and s->>'reason' = 'older_than' from (select public.my_statement_state() s) x));
reset role;
update public.telegram_bot_settings set value = '45' where key = 'history_refresh_days';
set role authenticated;
select pg_temp.check('history_refresh_days 45: the same one is fresh again', (public.my_statement_state()->>'stale')::boolean = false);
reset role;
update public.telegram_bot_settings set value = 'abc' where key = 'history_refresh_days';
set role authenticated;
select pg_temp.check('a broken refresh setting falls back to 30', (public.my_statement_state()->>'refresh_days')::int = 30);
reset role;
update public.telegram_bot_settings set value = '30' where key = 'history_refresh_days';

-- 7. Partial, no statement, alternative.
select pg_temp.as_user(2);
set role authenticated;
insert into ids2 select (public.statement_open('loan_request', null)->>'id')::uuid as id;
reset role;
set role service_role;
select public.statement_save_read((select id from ids2), '[{"path": "x/statement-1.pdf", "from": "2026-11-14", "to": "2026-11-30"}]', '{"days_covered": 17, "unlock": "standard", "unlock_surname_match": true}');
select public.statement_save_read((select id from ids2), '[]', '{"unlock": "failed"}');
select public.statement_save_read((select id from ids2), '[{"path": "x/statement-2.pdf", "problem": "locked"}]', '{"unlock": "failed"}');
select pg_temp.check('a locked file counts for nothing', (select files_count = 1 and jsonb_array_length(files) = 2 from public.borrower_statements where id = (select id from ids2)));
select public.statement_save_read((select id from ids2), '[{"path": "x/statement-2.pdf", "from": "2026-11-20", "to": "2026-11-25"}]', '{"days_covered": 17}');
select pg_temp.check('read again once opened: replaces its first entry, now counts', (select files_count = 2 and jsonb_array_length(files) = 2 and files->1->>'problem' is null from public.borrower_statements where id = (select id from ids2)));
reset role;
set role authenticated;
select pg_temp.raises('17 days without "That is all I have": refused', format($$select public.statement_submit(%L)$$, (select id from ids2)), 'not_enough');
select public.statement_mark((select id from ids2), 'that_is_all');
select pg_temp.check('"That is all I have": partial', public.statement_submit((select id from ids2))->>'status' = 'partial');
select pg_temp.check('partial and fresh: not stale, reason partial', (select not (s->>'stale')::boolean and s->>'reason' = 'partial' from (select public.my_statement_state() s) x));
reset role;
select pg_temp.check('unlock keeps the most telling result (standard over a later failed file)', (select unlock = 'standard' and unlock_surname_match from public.borrower_statements where id = (select id from ids2)));
update public.borrower_statements set submitted_at = now() - interval '40 days' where id = (select id from ids2);
set role authenticated;
insert into ids3 select (public.statement_open('loan_request', null)->>'id')::uuid as id;
select public.statement_mark((select id from ids3), 'alternative', 'passbook');
select pg_temp.raises('alternative chosen but nothing attached: refused', format($$select public.statement_submit(%L)$$, (select id from ids3)), 'not_enough');
reset role;
set role service_role;
select public.statement_save_read((select id from ids3), '[{"path": "x/statement-alt-1.jpg"}]', '{}');
reset role;
set role authenticated;
select pg_temp.check('passbook photo attached: alternative', public.statement_submit((select id from ids3))->>'status' = 'alternative');
insert into ids4 select (public.statement_open('loan_request', null)->>'id')::uuid as id;
select pg_temp.check('"I can''t do any of these": no statement, closed', public.statement_mark((select id from ids4), 'no_statement')->>'status' = 'no_statement');
reset role;
select pg_temp.check('rows: partial, alternative passbook, no_statement none', (select array_agg(status || ':' || coalesce(alternative, '-') order by status) from public.borrower_statements where user_id = pg_temp.u(2))
  = array['alternative:passbook', 'no_statement:none', 'partial:-']);

-- 7b. Registration: "I can't do any of these" marks the income questions' GCash read for a person (never asked again).
insert into public.pre_screenings (id, user_id, token, status) values (pg_temp.u(102), pg_temp.u(5), repeat('c', 32), 'open') on conflict do nothing;
select pg_temp.as_user(5);
set role authenticated;
select public.statement_mark((public.statement_open('registration', null)->>'id')::uuid, 'no_statement');
reset role;
select pg_temp.check('registration, no statement: intake_reads.gcash.statement = none on their pre-screening',
  (select intake_reads->'gcash'->>'statement' = 'none' and (intake_reads->'gcash'->>'readable')::boolean = false from public.pre_screenings where id = pg_temp.u(102)));
select pg_temp.check('a loan-request "no statement" touches no pre-screening', (select intake_reads is null from public.pre_screenings where id = pg_temp.u(101)));

-- 8. Six a day.
select pg_temp.as_user(3);
set role authenticated;
do $$ declare i int; v uuid; begin
  for i in 1..6 loop
    v := (public.statement_open('loan_request', null)->>'id')::uuid;
    perform public.statement_mark(v, 'no_statement');
  end loop;
end $$;
select pg_temp.raises('a seventh statement in a day is refused', $$select public.statement_open('loan_request', null)$$, 'too_many');
reset role;

-- 9. Linking a request (service role, from the team-card function). Old app = no fresh one: not rejected.
-- (requests come after the statements above; one transaction here, so they are stamped a moment later)
insert into public.loans (id, borrower_user_id, created_at) select x, b, clock_timestamp() + interval '1 second' from (values (pg_temp.u(501), pg_temp.u(2)), (pg_temp.u(502), pg_temp.u(1)), (pg_temp.u(503), pg_temp.u(4)), (pg_temp.u(504), pg_temp.u(2)), (pg_temp.u(505), pg_temp.u(2))) v(x, b);
select pg_temp.check('no trigger on loans reads statements (the request is never blocked by this step)',
  not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid where t.tgrelid = 'public.loans'::regclass and (t.tgname ilike '%statement%' or p.prosrc ilike '%borrower_statements%')));
set role service_role;
select pg_temp.check('link: a fresh one is tied to the request (not the 40-day-old partial; no file paths returned)', (select (r->>'fresh')::boolean and r->'statement'->>'status' in ('no_statement', 'alternative') and not (r->'statement' ? 'files') from (select public.statement_link_loan(pg_temp.u(2), pg_temp.u(501)) r) x));
select pg_temp.check('link again: the same one, still fresh', (public.statement_link_loan(pg_temp.u(2), pg_temp.u(501))->'statement'->>'loan_id')::uuid = pg_temp.u(501));
select pg_temp.check('a second request: still fresh, through the passbook alternative (the "no statement" mark covered only the first request after it: fix round 2026-11-30)',
  (select (r->>'fresh')::boolean and r->'statement'->>'status' = 'alternative' from (select public.statement_link_loan(pg_temp.u(2), pg_temp.u(504)) r) x));
select pg_temp.check('a third request inside the refresh window, every fresh one already linked: still fresh (never "old app"), nothing re-linked',
  (select (r->>'fresh')::boolean and (r->'statement'->>'loan_id')::uuid in (pg_temp.u(501), pg_temp.u(504)) from (select public.statement_link_loan(pg_temp.u(2), pg_temp.u(505)) r) x));
select pg_temp.check('old app (stale statement only): required, not fresh, nothing linked', (select (r->>'required')::boolean and not (r->>'fresh')::boolean and r->'statement' = 'null'::jsonb from (select public.statement_link_loan(pg_temp.u(1), pg_temp.u(502)) r) x));
select pg_temp.check('Indonesia: not required', (public.statement_link_loan(pg_temp.u(4), pg_temp.u(503))->>'required')::boolean = false);
reset role;
select pg_temp.check('linked in the table (once)', (select count(*) = 1 from public.borrower_statements where loan_id = pg_temp.u(501)) and not exists (select 1 from public.borrower_statements where loan_id = pg_temp.u(505)));

-- 9b. Fix round 2026-11-30 (review s13): "I can't do any of these" covers ONE request; the next one asks again.
select pg_temp.mode('on');
insert into public.users (id, market) values (pg_temp.u(6), 'PH') on conflict do nothing;
select pg_temp.as_user(6);
set role authenticated;
select public.statement_mark((public.statement_open('loan_request', null)->>'id')::uuid, 'no_statement');
create temp table nost (step text, v jsonb);
grant all on nost to authenticated, service_role;
insert into nost select 'after mark', public.my_statement_state();
reset role;
insert into public.loans (id, borrower_user_id, created_at) values (pg_temp.u(601), pg_temp.u(6), clock_timestamp() + interval '1 second');
set role authenticated;
insert into nost select 'after one request', public.my_statement_state();
reset role;
set role service_role;
insert into nost select 'link the request', public.statement_link_loan(pg_temp.u(6), pg_temp.u(601));
reset role;
insert into public.loans (id, borrower_user_id, created_at) values (pg_temp.u(602), pg_temp.u(6), clock_timestamp() + interval '2 seconds');
set role service_role;
insert into nost select 'link the next request', public.statement_link_loan(pg_temp.u(6), pg_temp.u(602));
insert into nost select 'the first again', public.statement_link_loan(pg_temp.u(6), pg_temp.u(601));
reset role;
select pg_temp.check('no statement: right after the mark the step is satisfied (not stale), for the next request',
  (select v->>'stale' = 'false' from nost where step = 'after mark'), (select v::text from nost where step = 'after mark'));
select pg_temp.check('no statement: once one request was made after it, the step asks again (stale, reason older_than), not for 30 days',
  (select v->>'stale' = 'true' from nost where step = 'after one request'), (select v::text from nost where step = 'after one request'));
select pg_temp.check('no statement: the request it covers is linked to it (fresh, no_statement: "marked for a person" on the team card); the next request is not covered (not fresh) and the first stays linked',
  (select (v->>'fresh')::boolean and v->'statement'->>'status' = 'no_statement' and (v->'statement'->>'loan_id')::uuid = pg_temp.u(601) from nost where step = 'link the request')
  and (select (v->>'required')::boolean and not (v->>'fresh')::boolean from nost where step = 'link the next request')
  and (select (v->>'fresh')::boolean from nost where step = 'the first again'),
  (select jsonb_agg(v)::text from nost where step like '%link%' or step = 'the first again'));

-- 10. Team reads.
select pg_temp.as_user(9);
set role authenticated;
select pg_temp.check('admin: every statement of a borrower', (select jsonb_array_length(r) = 3 from (select public.admin_user_statements(pg_temp.u(2)) r) x));
select pg_temp.check('admin: the behaviour companion by date', jsonb_array_length(public.admin_loan_statement_behaviour(current_date - 1, current_date + 1)) = 7);
select pg_temp.raises('the behaviour view is not readable directly', $$select count(*) from public.loan_statement_behaviour$$, 'permission denied');
reset role;
select pg_temp.check('behaviour companion: ids and counts only (no names, files or free text)',
  (select array_agg(column_name::text order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'loan_statement_behaviour')
  = array['loan_id', 'requested_at', 'source_app', 'route', 'files_count', 'seconds_to_complete', 'first_try_days_covered', 'days_covered', 'status', 'problems', 'unlock', 'bet_total_php', 'bet_days', 'lender_out_php', 'howto', 'context']);
select pg_temp.check('behaviour companion: the linked loan carries its statement, others are empty',
  (select status in ('no_statement', 'alternative') and context = 'loan_request' from public.loan_statement_behaviour where loan_id = pg_temp.u(501))
  and (select status is null from public.loan_statement_behaviour where loan_id = pg_temp.u(502)));
select pg_temp.check('every function is SECURITY DEFINER with an empty search_path (or app_private, not callable by borrowers)',
  (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) and count(*) = 8
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('my_statement_state', 'statement_open', 'statement_mark', 'statement_submit', 'statement_save_read', 'statement_link_loan', 'admin_user_statements', 'admin_loan_statement_behaviour'))
  and not has_function_privilege('authenticated', 'app_private.statement_required_for(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.my_statement_state()', 'execute')
  and not has_function_privilege('anon', 'public.statement_open(text, text)', 'execute'));
select pg_temp.check('RLS on, no policies', (select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('public.borrower_statements'::regclass, 'public.borrower_statement_drafts'::regclass))
  and not exists (select 1 from pg_policies where tablename in ('borrower_statements', 'borrower_statement_drafts')));

select * from results where not ok;
select format('%s/%s passed', count(*) filter (where ok), count(*)) as summary from results;
\else
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
alter role service_role bypassrls; -- as on Supabase
create schema if not exists app_private;
create schema if not exists auth;
grant usage on schema public, auth to anon, authenticated, service_role;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
create table if not exists public.users (id uuid primary key);
alter table public.users add column if not exists market text;
create table if not exists public.pre_screenings (
  id uuid primary key default gen_random_uuid(), user_id uuid, created_at timestamptz not null default now(),
  token text not null unique default replace(gen_random_uuid()::text, '-', ''), status text not null default 'open');
alter table public.pre_screenings add column if not exists intake_reads jsonb;
create table if not exists public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, created_at timestamptz not null default now());
create table if not exists public.telegram_bot_settings (key text primary key, value text);
create table if not exists public.test_admins (id uuid primary key);
-- (the ladder file's app_private.is_id_exempt, when this file runs alone: market ID = exempt)
create or replace function app_private.is_id_exempt(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.users u where u.id = p_user and u.market = 'ID') $$;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.test_admins a where a.id = auth.uid()) $$;
grant execute on function app_private.is_moodeng_admin() to authenticated;
revoke all on public.pre_screenings, public.telegram_bot_settings, public.loans, public.users, public.test_admins from anon, authenticated;
\endif
