-- Checks for 20261231040000_history_ask_follows_rule (run by history_ask_follows_rule.sh). Made-up people and papers only.
\if :{?stand_ins}
create function public.t_today() returns date language sql stable as $$ select coalesce(nullif(current_setting('t.today', true), ''), '2026-12-31')::date $$;
create function public.t_now() returns timestamptz language sql stable as $$ select (public.t_today() + time '12:00') at time zone 'Asia/Manila' $$;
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
create function pg_temp.fresh(p_today date default '2026-12-31') returns void language plpgsql as $$
begin
  delete from public.income_documents; delete from public.document_scans; delete from public.rule;
  insert into public.rule values (pg_temp.u(), false, '[{"id": "papers_history", "label": "One month", "done": false}]', null);
  perform set_config('t.today', p_today::text, false);
end $$;
-- a history with rows from a to z, sent on p_sent
create function pg_temp.send(a date, z date, p_sent date default null, p_type text default 'gcash_history', p_more jsonb default '{}') returns void language sql as $$
  insert into public.income_documents (user_id, doc_type, status, extracted, created_at) values (pg_temp.u(), p_type, 'done', jsonb_build_object('readable', true, 'period_start', a, 'period_end', z) || p_more, (coalesce(p_sent, public.t_today()) + time '10:00') at time zone 'Asia/Manila') $$;
create function pg_temp.words(p jsonb) returns text language sql immutable as $$ select coalesce(string_agg(to_char((x ->> 'from')::date, 'DD Mon') || '-' || to_char((x ->> 'to')::date, 'DD Mon'), ', ' order by o), '-') from jsonb_array_elements(p) with ordinality t(x, o) $$;
create function pg_temp.need() returns jsonb language sql stable as $$ select x from jsonb_array_elements(app_private.still_needed(pg_temp.u()) -> 'papers') x where x ->> 'id' = 'papers_history' $$;
create function pg_temp.need_before() returns jsonb language sql stable as $$ select x from jsonb_array_elements(app_private.still_needed_before(pg_temp.u()) -> 'papers') x where x ->> 'id' = 'papers_history' $$;
-- done? | asked before | asked now | done after sending exactly that (the rows of a list, each stretch a send of its own)
create function pg_temp.look() returns text language plpgsql as $$
declare d boolean := app_private.papers_history_ok(pg_temp.u()); b text := pg_temp.words(pg_temp.need_before() -> 'missing'); n jsonb := pg_temp.need() -> 'missing'; x jsonb;
begin
  for x in select * from jsonb_array_elements(n) loop perform pg_temp.send((x ->> 'from')::date, (x ->> 'to')::date); end loop;
  return concat_ws(' | ', case when d then 'done' else 'not done' end, b, pg_temp.words(n), case when app_private.papers_history_ok(pg_temp.u()) then 'done' else 'NOT DONE' end);
end $$;

-- ── the people of the table ──
select pg_temp.fresh(); select pg_temp.send('2026-12-02', '2026-12-23');
select pg_temp.ok(public.my_papers_for('', 10) -> 'papers' -> 0 -> 'window' = '{"to": "2026-12-23", "app": "gcash", "from": "2026-11-24", "seen": [{"to": "2026-12-23", "from": "2026-12-02"}]}', 'A: the loan form gets the month up to the 23rd');
select pg_temp.is_(pg_temp.look(), 'not done | 24 Dec-31 Dec | 24 Nov-01 Dec | done', 'A, nothing since the 23rd: the days before, and they finish it');
select pg_temp.fresh(); select pg_temp.send('2026-12-02', '2026-12-23', '2026-12-23');
select pg_temp.is_(pg_temp.look(), 'not done | 24 Dec-31 Dec | 24 Nov-01 Dec | done', 'B, sent a week ago: the same');
select pg_temp.fresh(); select pg_temp.send('2026-12-02', '2026-12-23', '2026-12-23'); select pg_temp.send('2026-12-24', '2026-12-31');
select pg_temp.ok(app_private.papers_history_ok(pg_temp.u()), 'B sends the newer days instead: done too, as before');
select pg_temp.fresh(); select pg_temp.send('2026-11-01', '2026-11-30');
select pg_temp.is_(pg_temp.look(), 'done | - | - | done', 'C, all of November: done');
select pg_temp.fresh(); select pg_temp.send('2026-12-05', '2026-12-12', '2026-12-20'); select pg_temp.send('2026-12-20', '2026-12-31');
select pg_temp.is_(pg_temp.look(), 'not done | 02 Dec-04 Dec, 13 Dec-19 Dec | 02 Dec-04 Dec, 13 Dec-19 Dec | done', 'D, two stretches up to today: as before');
select pg_temp.fresh(); select pg_temp.send('2026-11-20', '2026-12-10');
select pg_temp.is_(pg_temp.look(), 'not done | 11 Dec-31 Dec | 11 Nov-19 Nov | done', 'E, quiet for three weeks: the days before');
select pg_temp.fresh(); select pg_temp.send('2026-11-01', '2026-11-30', '2026-12-20');
select pg_temp.is_(pg_temp.look(), 'done | - | - | done', 'F, the November statement: done');
-- what the old card brought A when the list has nothing newer
select pg_temp.fresh(); select pg_temp.send('2026-12-02', '2026-12-23'); select pg_temp.send('2026-12-20', '2026-12-23');
select pg_temp.ok(not app_private.papers_history_ok(pg_temp.u()), 'A sends the newest screens again, as the old words said: not done');

-- ── the month turns: the rule itself changes its month (not changed here) ──
select pg_temp.fresh('2027-01-01'); select pg_temp.send('2026-12-02', '2026-12-23', '2026-12-31');
select pg_temp.is_(pg_temp.words(pg_temp.need() -> 'missing'), '24 Dec-01 Jan', 'A on 1 January: a send of today is judged up to today, so that is what is asked');
select pg_temp.send('2026-11-24', '2026-12-01');
select pg_temp.ok(not app_private.papers_history_ok(pg_temp.u()), 'and the days asked for on 31 December no longer finish it: a dead end of the rule, as before');
select pg_temp.fresh('2027-01-01'); select pg_temp.send('2026-12-02', '2026-12-23', '2026-12-31'); select pg_temp.send('2026-12-24', '2026-12-31');
select pg_temp.ok(app_private.papers_history_ok(pg_temp.u()), 'a statement up to 31 December does');

-- ── which account ──
select pg_temp.fresh(); select pg_temp.send('2026-12-01', '2026-12-12'); select pg_temp.send('2026-12-24', '2026-12-31', null, 'maya_history');
select pg_temp.is_(pg_temp.need() ->> 'account' || ' ' || pg_temp.words(pg_temp.need() -> 'missing'), 'gcash 13 Nov-30 Nov', 'each account has its own month, the one with the most days of it is asked for');
select pg_temp.fresh(); select pg_temp.send('2026-12-10', '2026-12-31', null, 'gcash_history', '{"unseen": [{"from": "2026-12-28", "to": "2026-12-31"}]}');
select pg_temp.is_(pg_temp.look(), 'not done | 02 Dec-09 Dec, 28 Dec-31 Dec | 02 Dec-09 Dec, 28 Dec-31 Dec | done', 'pages missing at the end: they are asked for');
select pg_temp.fresh(); select pg_temp.ok(app_private.history_month_seen(pg_temp.u()) is null, 'nothing held: nothing');

-- ── many made-up people ──
create function pg_temp.many(p_rounds int) returns table (n int, wrong_list int, not_finished int, moved int, asks int) language plpgsql as $$
declare i int; k int; a date; z date; s date; w jsonb; x jsonb; was jsonb;
begin
  n := 0; wrong_list := 0; not_finished := 0; moved := 0; asks := 0;
  perform setseed(0.31);
  for i in 1 .. p_rounds loop
    perform pg_temp.fresh(date '2026-12-01' + (random() * 70)::int);
    for k in 1 .. 1 + i % 3 loop
      s := public.t_today() - (random() * 25)::int; z := s - (random() * random() * 45)::int; a := z - (random() * 34)::int;
      perform pg_temp.send(a, z, s, (array['gcash_history', 'gcash_history', 'maya_history'])[1 + floor(random() * 3)::int]);
    end loop;
    n := n + 1;
    if exists ((select * from app_private.history_days_list(pg_temp.u()) except select * from app_private.history_days_list_before(pg_temp.u())) union all (select * from app_private.history_days_list_before(pg_temp.u()) except select * from app_private.history_days_list(pg_temp.u()))) then wrong_list := wrong_list + 1; end if;
    continue when app_private.papers_history_ok(pg_temp.u());
    w := pg_temp.need(); was := pg_temp.need_before();
    continue when w -> 'missing' = '[]';
    asks := asks + 1;
    if w -> 'missing' is distinct from was -> 'missing' then moved := moved + 1; end if;
    for x in select * from jsonb_array_elements(w -> 'missing') loop perform pg_temp.send((x ->> 'from')::date, (x ->> 'to')::date, null, (w ->> 'account') || '_history'); end loop;
    if not app_private.papers_history_ok(pg_temp.u()) then not_finished := not_finished + 1; raise warning 'today %, asked %', public.t_today(), w; end if;
  end loop;
  return next;
end $$;
create temp table many as select * from pg_temp.many(1500);
select pg_temp.ok(wrong_list = 0, 'the list the rule counts is the same as before, in ' || n || ' cases') from many;
select pg_temp.ok(not_finished = 0 and asks > 300, 'sending exactly what is asked, the same day, finishes the month: ' || asks || ' of ' || asks) from many;
select pg_temp.ok(moved > 50, moved || ' of those asks were for other days before') from many;
select pg_temp.ok(not has_function_privilege('authenticated', 'app_private.history_until(date, date)', 'execute') and not has_function_privilege('authenticated', 'app_private.history_month_seen(uuid)', 'execute'), 'only the server');
\endif
