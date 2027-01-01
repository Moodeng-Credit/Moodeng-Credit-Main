-- Checks for 20261231050000_history_ask_follows_rule (run by history_ask_follows_rule.sh). Made-up people and papers only.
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

-- ── the month turns: the newest day still ends the month when it is at most 14 days before the send ──
create function pg_temp.on_(p_today date, a date, z date, p_sent date default null) returns text language plpgsql as $$ begin perform pg_temp.fresh(p_today); perform pg_temp.send(a, z, p_sent); return pg_temp.look(); end $$;
select pg_temp.fresh('2027-01-01'); select pg_temp.send('2026-12-02', '2026-12-23', '2026-12-31');
select pg_temp.is_(pg_temp.words(pg_temp.need() -> 'missing'), '24 Nov-01 Dec', 'A on 1 January: the days we named on 31 December');
select pg_temp.send('2026-11-24', '2026-12-01');
select pg_temp.ok(app_private.papers_history_ok(pg_temp.u()), 'and they finish it');
select pg_temp.is_(split_part(pg_temp.on_('2027-01-05', '2026-12-02', '2026-12-23', '2026-12-31'), ' | ', 3) || ' ' || split_part(pg_temp.on_('2027-01-06', '2026-12-02', '2026-12-23', '2026-12-31'), ' | ', 3), '24 Nov-01 Dec 24 Nov-01 Dec', 'A on 5 and 6 January, 13 and 14 days after: the same');
select pg_temp.is_(split_part(pg_temp.on_('2027-01-07', '2026-12-02', '2026-12-23', '2026-12-31'), ' | ', 3), '24 Dec-07 Jan', 'on the 7th, 15 days after: newer days, as before');
select pg_temp.is_(split_part(pg_temp.on_('2027-01-20', '2026-12-02', '2026-12-23', '2026-12-31'), ' | ', 3), '24 Dec-20 Jan', 'on 20 January: newer days, as before');
-- A list that stops 13, 14, 15 days before it is sent, with 28 days on two files; what the rule says, before and now
create function pg_temp.rule_(p_sent date, p_days int) returns text language plpgsql as $$
declare z date := p_sent - p_days; b int; n int;
begin
  perform pg_temp.fresh(p_sent); perform pg_temp.send(z - 29, z - 15, p_sent); perform pg_temp.send(z - 14, z, p_sent);
  select count(*) into b from app_private.history_days_list_before(pg_temp.u()) l where l.day > l.until - 30; select count(*) into n from app_private.history_days_list(pg_temp.u()) l where l.day > l.until - 30;
  return b || '>' || n || case when app_private.papers_history_ok(pg_temp.u()) then ' done' else ' not' end; end $$;
select pg_temp.is_(concat_ws(', ', pg_temp.rule_('2027-01-05', 13), pg_temp.rule_('2027-01-05', 14), pg_temp.rule_('2027-01-05', 15)), '17>30 done, 16>30 done, 15>15 not', '5 January: up to 14 days it is a month now, 15 is not');
select pg_temp.is_(concat_ws(', ', pg_temp.rule_('2027-01-20', 13), pg_temp.rule_('2027-01-20', 14), pg_temp.rule_('2027-01-20', 15), pg_temp.rule_('2027-01-20', 20), pg_temp.rule_('2027-01-20', 21)), '30>30 done, 30>30 done, 30>30 done, 30>30 done, 9>9 not', '20 January: the end of last month decides, as before');
select pg_temp.is_(concat_ws(', ', pg_temp.rule_('2026-12-31', 13), pg_temp.rule_('2026-12-31', 14), pg_temp.rule_('2026-12-31', 15), pg_temp.rule_('2026-12-31', 31)), '30>30 done, 30>30 done, 30>30 done, 30>30 done', '31 December: as before');
select pg_temp.fresh('2027-01-05'); select pg_temp.send('2026-11-01', '2026-11-30', '2027-01-05');
select pg_temp.ok(app_private.papers_history_ok(pg_temp.u()), 'F sent on 5 January: one file with a month, done as before');
select pg_temp.is_((select string_agg(app_private.history_until(s, t)::text, ' ') from (values (date '2026-12-22', date '2027-01-05'), ('2026-12-21', '2027-01-05'), ('2026-12-31', '2027-01-31'), ('2026-12-30', '2027-01-31'), ('2027-01-05', '2027-01-05')) v(s, t)),
  '2026-12-22 2027-01-05 2026-12-31 2027-01-31 2027-01-05', 'the day the month ends on');
-- two months end by the same day
select set_config('t.two', 'yes', false) \g /dev/null
select pg_temp.fresh('2027-01-05'); select pg_temp.send('2026-10-24', '2026-12-23', '2027-01-05');
select pg_temp.ok(app_private.papers_history_ok(pg_temp.u()) and (select count(*) from app_private.history_days_list_before(pg_temp.u())) < 56, 'two months up to the 23rd, sent on 5 January: enough now, it was not');
select set_config('t.two', '', false) \g /dev/null

-- ── which account ──
select pg_temp.fresh(); select pg_temp.send('2026-12-01', '2026-12-12'); select pg_temp.send('2026-12-24', '2026-12-31', null, 'maya_history');
select pg_temp.is_(pg_temp.need() ->> 'account' || ' ' || pg_temp.words(pg_temp.need() -> 'missing'), 'gcash 13 Nov-30 Nov', 'each account has its own month, the one with the most days of it is asked for');
select pg_temp.fresh(); select pg_temp.send('2026-12-10', '2026-12-31', null, 'gcash_history', '{"unseen": [{"from": "2026-12-28", "to": "2026-12-31"}]}');
select pg_temp.is_(pg_temp.look(), 'not done | 02 Dec-09 Dec, 28 Dec-31 Dec | 02 Dec-09 Dec, 28 Dec-31 Dec | done', 'pages missing at the end: they are asked for');
select pg_temp.fresh(); select pg_temp.ok(app_private.history_month_seen(pg_temp.u()) is null, 'nothing held: nothing');

-- ── many made-up people ──
-- p_day = the clock, null = any day from 1 December to 8 February. p_next = they send it one day after we named it.
create function pg_temp.many(p_rounds int, p_day date, p_next boolean default false) returns table (n int, lost int, looser int, not_finished int, moved int, asks int, far int) language plpgsql as $$
declare i int; k int; a date; z date; s date; w jsonb; x jsonb; was jsonb; v_old boolean; v_near boolean;
begin
  n := 0; lost := 0; looser := 0; not_finished := 0; moved := 0; asks := 0; far := 0;
  perform setseed(0.31);
  for i in 1 .. p_rounds loop
    perform pg_temp.fresh(coalesce(p_day, date '2026-12-01' + (random() * 70)::int));
    for k in 1 .. 1 + i % 3 loop
      s := public.t_today() - (random() * 25)::int; z := s - (random() * random() * 45)::int; a := z - (random() * 34)::int;
      perform pg_temp.send(a, z, s, (array['gcash_history', 'gcash_history', 'maya_history'])[1 + floor(random() * 3)::int]);
    end loop;
    n := n + 1;
    -- never a day less for the rule
    if exists (select l.kind, l.day from app_private.history_days_list_before(pg_temp.u()) l except select l.kind, l.day from app_private.history_days_list(pg_temp.u()) l) then lost := lost + 1; end if;
    v_old := exists (select 1 from app_private.history_accounts(pg_temp.u()) h cross join lateral (select count(*) as c from app_private.history_days_list_before(pg_temp.u(), h) l where l.day > l.until - 30 group by l.kind) q where q.c >= 28);
    if v_old and not app_private.history_month_ok(pg_temp.u()) then lost := lost + 1; end if;
    if app_private.history_month_ok(pg_temp.u()) and not v_old then looser := looser + 1; end if;
    continue when app_private.papers_history_ok(pg_temp.u());
    w := pg_temp.need(); was := pg_temp.need_before();
    continue when w -> 'missing' = '[]';
    asks := asks + 1;
    if w -> 'missing' is distinct from was -> 'missing' then moved := moved + 1; end if;
    if p_next then
      v_near := (app_private.history_month_seen(pg_temp.u()) ->> 'to')::date between public.t_today() - 13 and public.t_today() - 1;
      if not v_near then far := far + 1; continue; end if;
      perform set_config('t.today', (public.t_today() + 1)::text, false);
    end if;
    for x in select * from jsonb_array_elements(w -> 'missing') loop perform pg_temp.send((x ->> 'from')::date, (x ->> 'to')::date, null, (w ->> 'account') || '_history'); end loop;
    if not app_private.papers_history_ok(pg_temp.u()) then not_finished := not_finished + 1; end if;
  end loop;
  return next;
end $$;
create temp table many as select 'any day' as what, * from pg_temp.many(1500, null) union all select '1 January', * from pg_temp.many(1000, '2027-01-01') union all select '31 December, sent on 1 January', * from pg_temp.many(1000, '2026-12-31', true);
select pg_temp.ok(lost = 0, what || ': nobody loses a day or a month, ' || looser || ' of ' || n || ' have a month now that had none') from many;
select pg_temp.ok(not_finished = 0 and asks - far > 100, what || ': sending exactly what is asked finishes it: ' || asks - far || ' of ' || asks - far || case when far > 0 then ' (' || far || ' more: their list goes up to today, or stopped 14 days ago or more)' else '' end) from many;
select pg_temp.ok(moved > 50, what || ': ' || moved || ' of ' || asks || ' asks were for other days before') from many;
select pg_temp.ok(not has_function_privilege('authenticated', 'app_private.history_until(date, date)', 'execute') and not has_function_privilege('authenticated', 'app_private.history_month_seen(uuid)', 'execute'), 'only the server');
\endif
