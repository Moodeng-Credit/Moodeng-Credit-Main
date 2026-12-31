-- Checks for 20261231120000_month_end_leftovers (run by month_end_leftovers.sh). Made-up people and papers only.
\if :{?stand_ins}
alter table public.income_documents add column if not exists file_hashes text[];
alter table public.borrower_statements add column if not exists id uuid default gen_random_uuid(), add column if not exists files_count int default 1, add column if not exists alternative text,
  add column if not exists that_is_all boolean default false, add column if not exists income_in_php int, add column if not exists bet_total_php int, add column if not exists bet_names text[];
create table if not exists public.borrower_statement_drafts (statement_id uuid);
create function app_private.statement_setting_int(text, integer, integer, integer) returns integer language sql stable as $$ select $2 $$;
create function app_private.statement_intake_person(public.borrower_statements) returns void language sql as $$ select $$;
\endif
\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000c01'::uuid $$;
insert into public.users (id, market) values (pg_temp.u(), 'PH');
select set_config('t.uid', pg_temp.u()::text, false) \g /dev/null
create function pg_temp.day(p date) returns void language sql as $$ select set_config('t.today', p::text, false) $$;
create function pg_temp.fresh(p_today date) returns void language plpgsql as $$
begin
  delete from public.income_documents; delete from public.paper_sends; delete from public.rule; perform pg_temp.day(p_today);
  insert into public.rule values (pg_temp.u(), false, '[{"id": "papers_history", "label": "One month", "done": false}]', null);
end $$;
create function pg_temp.send(a date, z date, p_type text default 'gcash_history') returns void language sql as $$
  insert into public.income_documents (user_id, doc_type, status, extracted, created_at) values (pg_temp.u(), p_type, 'done', jsonb_build_object('readable', true, 'period_start', a, 'period_end', z), (public.t_today() + time '10:00') at time zone 'Asia/Manila') $$;
create function pg_temp.need() returns jsonb language sql stable as $$ select x from jsonb_array_elements(app_private.still_needed(pg_temp.u()) -> 'papers') x where x ->> 'id' = 'papers_history' $$;
create function pg_temp.words(p jsonb) returns text language sql immutable as $$ select coalesce(string_agg(to_char((x ->> 'from')::date, 'DD Mon') || '-' || to_char((x ->> 'to')::date, 'DD Mon'), ', ' order by o), '-') from jsonb_array_elements(p) with ordinality t(x, o) $$;
create function pg_temp.answer(p jsonb) returns void language plpgsql as $$ declare x jsonb; begin
  for x in select * from jsonb_array_elements(p -> 'missing') loop perform pg_temp.send((x ->> 'from')::date, (x ->> 'to')::date, (p ->> 'account') || '_history'); end loop; end $$;
create function pg_temp.says() returns text language sql stable as $$ select case when app_private.papers_history_ok_before(pg_temp.u()) then 'done' else 'not' end || ' > ' || case when app_private.papers_history_ok(pg_temp.u()) then 'done' else 'not' end $$;

-- ── 1 ── what we named stays good for 3 days
-- rows to 22 December: 14 days before 5 January. Asked on the 5th, sent `p_after` days later.
create function pg_temp.late(p_asked date, a date, z date, p_after int) returns text language plpgsql as $$
declare n jsonb; begin
  perform pg_temp.fresh(p_asked); perform pg_temp.send(a, z); n := pg_temp.need();
  perform pg_temp.day(p_asked + p_after); perform pg_temp.answer(n); return pg_temp.words(n -> 'missing') || ': ' || pg_temp.says(); end $$;
select pg_temp.is_(pg_temp.late('2027-01-05', '2026-12-01', '2026-12-22', 0), '23 Nov-30 Nov: done > done', 'day 14, sent the same day: done, as before');
select pg_temp.is_(pg_temp.late('2027-01-05', '2026-12-01', '2026-12-22', n), '23 Nov-30 Nov: not > done', 'sent ' || n || ' day(s) later: done now') from generate_series(1, 3) n;
select pg_temp.is_(pg_temp.late('2027-01-05', '2026-12-01', '2026-12-22', 4), '23 Nov-30 Nov: not > not', 'sent 4 days later: not any more');
select pg_temp.is_(pg_temp.late('2027-01-31', '2026-12-10', '2026-12-31', 3), '02 Dec-09 Dec: not > done', 'the month turns (31 January to 3 February): the days of December stay good');
-- something else came in between: what we named before it still counts
select pg_temp.fresh('2027-01-05'); select pg_temp.send('2026-12-01', '2026-12-22'); create temp table n as select pg_temp.need() as j;
select pg_temp.day('2027-01-06'); select pg_temp.send('2027-01-06', '2027-01-06'); select pg_temp.day('2027-01-07'); select pg_temp.answer(j) from n;
select pg_temp.is_(pg_temp.says(), 'not > done', 'a screenshot of one new day in between does not undo it');
-- no ask before it: no 3 days
select pg_temp.fresh('2027-01-06'); select pg_temp.send('2026-11-23', '2026-12-07'); select pg_temp.send('2026-12-08', '2026-12-22');
select pg_temp.is_(pg_temp.says(), 'not > not', 'a first send that stops 15 days ago: nothing was asked before it, as before');
select pg_temp.is_(pg_temp.words(pg_temp.need() -> 'missing'), '23 Dec-06 Jan', 'and what we ask for follows today, as before');
-- two months
select set_config('t.two', 'yes', false) \g /dev/null
select pg_temp.fresh('2027-01-05'); select pg_temp.send('2026-11-20', '2026-12-22'); select pg_temp.day('2027-01-08'); select pg_temp.send('2026-10-22', '2026-11-19');
select pg_temp.is_(pg_temp.says(), 'not > done', 'two months: the same');
select set_config('t.two', '', false) \g /dev/null
-- many made-up people: never less than before, and what was named on a day finishes it on each of the next 3
create function pg_temp.many(p_rounds int) returns table (n int, less int, list int, asks int, unfinished int, was_unfinished int) language plpgsql as $$
declare i int; k int; a date; z date; w jsonb; t date; begin
  n := 0; less := 0; list := 0; asks := 0; unfinished := 0; was_unfinished := 0; perform setseed(0.7);
  for i in 1 .. p_rounds loop
    t := date '2026-12-05' + (random() * 70)::int; perform pg_temp.fresh(t);
    for k in 1 .. 1 + i % 3 loop
      perform pg_temp.day(t - case when k = 1 then 0 else (random() * 12)::int end); z := public.t_today() - (random() * random() * 40)::int; a := z - (random() * 34)::int;
      perform pg_temp.send(a, z, (array['gcash_history', 'gcash_history', 'maya_history'])[1 + floor(random() * 3)::int]);
    end loop;
    perform pg_temp.day(t); n := n + 1;
    if app_private.papers_history_ok_before(pg_temp.u()) and not app_private.papers_history_ok(pg_temp.u()) then less := less + 1; end if;
    if (select array_agg(l order by l) from app_private.history_days_list_before(pg_temp.u()) l) is distinct from (select array_agg(l order by l) from app_private.history_days_list(pg_temp.u()) l) then list := list + 1; end if;
    continue when app_private.papers_history_ok(pg_temp.u());
    w := pg_temp.need(); continue when w -> 'missing' = '[]'; asks := asks + 1;
    perform pg_temp.day(t + i % 4); perform pg_temp.answer(w);
    if not app_private.papers_history_ok_before(pg_temp.u()) then was_unfinished := was_unfinished + 1; end if;
    if not app_private.papers_history_ok(pg_temp.u()) then unfinished := unfinished + 1; end if;
  end loop; return next; end $$;
create temp table many as select * from pg_temp.many(1500);
select pg_temp.ok(less = 0 and list = 0, n || ' made-up people: nobody who was done is not, and the list of days is the same') from many;
select pg_temp.ok(unfinished = 0 and asks > 200 and was_unfinished > 0, asks || ' were asked for days and sent exactly those 0 to 3 days later: all done (' || was_unfinished || ' were not, before)') from many;

-- ── 2 ── the sign-up's statement step
select pg_temp.is_((select count(*) || ' ' || count(*) filter (where app_private.history_quiet_until(shown::date, today::date)::text = until) from public.reader where shown <> 'good'), '25986 25986', 'the reader and the database end the step''s month on the same day, for every day of a year');
select pg_temp.is_((select count(*) || ' ' || count(*) filter (where app_private.history_until(t - k, t) is distinct from app_private.history_until_before(t - k, t)) from (select date '2026-01-01' + i as t from generate_series(0, 1100) i) d, generate_series(-5, 95) k), '111201 0', 'the loan form''s month ends on the day it did: three years, every newest day up to 95 days back');
select pg_temp.ok(app_private.history_until(null, '2027-01-05') is not distinct from app_private.history_until_before(null, '2027-01-05') and app_private.history_until('2027-01-05', null) is not distinct from app_private.history_until_before('2027-01-05', null), 'also with a day missing');
select pg_temp.is_((select until from public.reader where shown = 'good'), app_private.history_ask_good_days()::text, 'and keep an ask good for as many days');
create function pg_temp.step(p_today date, p_to date, p_days int, p_all boolean default false, p_mime text default 'image/png') returns text language plpgsql as $$
declare v uuid; begin
  perform pg_temp.day(p_today); delete from public.borrower_statements;
  insert into public.borrower_statements (user_id, status, days_covered, date_from, date_to, files, submitted_at, that_is_all) values (pg_temp.u(), 'open', p_days, p_to - 29, p_to, jsonb_build_array(jsonb_build_object('mime', p_mime, 'from', p_to - 29, 'to', p_to)), null, p_all) returning id into v;
  return public.statement_submit(v) ->> 'status'; exception when others then return sqlerrm; end $$;
select pg_temp.is_(concat_ws(', ', pg_temp.step('2026-12-31', '2026-12-23', 30), pg_temp.step('2027-01-05', '2026-12-23', 30), pg_temp.step('2027-01-08', '2026-12-22', 30), pg_temp.step('2027-01-09', '2026-12-22', 30), pg_temp.step('2027-01-20', '2026-12-23', 30)),
  'complete, complete, complete, not_enough, not_enough', 'a quiet account finishes: up to 14 days, and 3 more for what was asked');
select pg_temp.is_(concat_ws(', ', pg_temp.step('2026-12-31', '2026-12-23', 27), pg_temp.step('2026-12-31', '2026-12-31', 30), pg_temp.step('2026-12-31', '2026-12-25', 28), pg_temp.step('2026-12-31', '2026-12-23', 27, true)), 'not_enough, complete, complete, partial', 'too few days, today, the last week, "that is all I have": as before');
select pg_temp.is_(concat_ws(', ', pg_temp.step('2026-12-31', '2026-11-30', 30), pg_temp.step('2026-12-31', '2026-12-10', 30), pg_temp.step('2026-12-31', '2026-11-30', 30, false, 'application/pdf'), pg_temp.step('2027-01-05', '2026-11-30', 30, false, 'application/pdf')),
  'not_enough, not_enough, complete, not_enough', 'all of last month: a PDF is enough, screenshots are not (2026-12-23), as before; nor is a list that stops three weeks ago');

-- ── 3 ── a list that stops on the same old day twice
create function pg_temp.old(p_n int, p_z date, p_hash text, p_ago interval, p_reason text default 'old_document', p_last4 text default null) returns void language sql as $$
  insert into public.income_documents (id, user_id, doc_type, status, verdict, resend_reason, file_hashes, extracted, created_at)
  values (('00000000-0000-4000-8000-00000000f00' || p_n)::uuid, pg_temp.u(), 'gcash_history', 'done', 'resend', p_reason, array[p_hash], jsonb_build_object('readable', true, 'period_start', p_z - 28, 'period_end', p_z)
    || case when p_last4 is null then '{}'::jsonb else jsonb_build_object('fields', jsonb_build_array(jsonb_build_object('key', 'account_last4', 'value', p_last4))) end, public.t_now() - p_ago) $$;
create function pg_temp.quiet(p_n int default 2) returns text language sql stable as $$ select coalesce(app_private.paper_saw(pg_temp.u(), 'papers_history', 'old_history', ('00000000-0000-4000-8000-00000000f00' || p_n)::uuid) ->> 'quiet_since', '-') $$;
select pg_temp.fresh('2026-12-31'); select pg_temp.old(2, '2026-10-12', 'b', '0');
select pg_temp.is_(pg_temp.quiet(), '-', 'one old list: it may be an old file, so nothing is said');
select pg_temp.old(1, '2026-10-12', 'a', '1 day'); select pg_temp.is_(pg_temp.quiet(), '2026-10-12', 'a second one that stops on the same day: quiet since then');
select pg_temp.is_(pg_temp.quiet(1), '-', 'not on the first one');
update public.income_documents set file_hashes = '{b}'; select pg_temp.is_(pg_temp.quiet(), '-', 'the same file again says nothing');
update public.income_documents set file_hashes = null where id::text like '%1'; select pg_temp.is_(pg_temp.quiet(), '-', 'nor one we can''t compare');
select pg_temp.fresh('2026-12-31'); select pg_temp.old(2, '2026-10-12', 'b', '0'); select pg_temp.old(1, '2026-10-05', 'a', '1 day'); select pg_temp.is_(pg_temp.quiet(), '-', 'it stops on another day: no');
select pg_temp.fresh('2026-12-31'); select pg_temp.old(2, '2026-10-12', 'b', '0'); select pg_temp.old(1, '2026-10-12', 'a', '2 minutes'); select pg_temp.is_(pg_temp.quiet(), '-', 'two parts of one send: no');
select pg_temp.fresh('2026-12-31'); select pg_temp.old(2, '2026-10-12', 'b', '0', 'old_document', '1111'); select pg_temp.old(1, '2026-10-12', 'a', '1 day', 'old_document', '2222'); select pg_temp.is_(pg_temp.quiet(), '-', 'another number: another account');
select pg_temp.fresh('2026-12-31'); select pg_temp.old(2, '2026-10-12', 'b', '0'); select pg_temp.old(1, '2026-10-12', 'a', '1 day', 'unreadable'); select pg_temp.is_(pg_temp.quiet(), '-', 'sent back for something else: we never asked for a newer one');
select pg_temp.ok(not has_function_privilege('authenticated', 'app_private.history_days_list_on(uuid, text, integer)', 'execute') and not has_function_privilege('authenticated', 'app_private.history_days_list(uuid, text)', 'execute'), 'only the server');
\endif
