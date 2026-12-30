-- Checks for 20261231030000_history_window_app (run by history_window_app.sh). Made-up people and papers only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000b01'::uuid $$;
create function pg_temp.d(n int) returns text language sql stable as $$ select ((now() at time zone 'Asia/Manila')::date - n)::text $$;
insert into public.users (id, market) values (pg_temp.u(), 'PH');
select set_config('t.uid', pg_temp.u()::text, false) \g /dev/null
create function pg_temp.fresh() returns void language sql as $$
  delete from public.income_documents; delete from public.document_scans; delete from public.borrower_statements; delete from public.rule;
  insert into public.rule values (pg_temp.u(), false, '[{"id": "papers_history", "label": "One month", "done": false}, {"id": "papers_payslips", "label": "Payslips for the whole month", "done": false}]', null) $$;
create function pg_temp.send(p_type text, p_read jsonb default '{}', p_flags jsonb default null, p_from int default 29, p_to int default 10) returns void language sql as $$
  insert into public.income_documents (user_id, doc_type, status, extracted, flags, created_at) values (pg_temp.u(), p_type, 'done', jsonb_build_object('readable', true, 'period_start', pg_temp.d(p_from), 'period_end', pg_temp.d(p_to)) || p_read, p_flags, now() - interval '2 days') $$;
create function pg_temp.window_() returns jsonb language sql stable as $$ select x -> 'window' from jsonb_array_elements(public.my_papers_for('', 10) -> 'papers') x where x ->> 'id' = 'papers_history' $$;
create function pg_temp.same() returns boolean language sql stable as $$
  select coalesce((select jsonb_agg(case when x ? 'window' then jsonb_set(x, '{window}', (x -> 'window') - 'app') else x end order by o) from jsonb_array_elements(public.my_papers_for('', 10) -> 'papers') with ordinality t(x, o)), '[]') = public.my_papers_for_before('', 10) -> 'papers' $$;
create function pg_temp.app(p_type text, p_read jsonb default '{}', p_flags jsonb default null) returns text language plpgsql as $$
begin
  perform pg_temp.fresh(); perform pg_temp.send(p_type, p_read, p_flags);
  if pg_temp.window_() is null then return 'no window'; end if;
  if not pg_temp.same() then raise exception 'FAILED: something else changed for % %', p_type, p_read; end if;
  return coalesce(pg_temp.window_() ->> 'app', '-');
end $$;

select pg_temp.is_(concat_ws(' ', pg_temp.app('gcash_history'), pg_temp.app('maya_history')), 'gcash maya', 'the two wallets');
select pg_temp.is_((select string_agg(pg_temp.app('bank_statement', jsonb_build_object('institution', b)), ' ' order by o)
  from unnest(array['GoTyme Bank', 'BDO Unibank, Inc.', 'MariBank', 'SeaBank Philippines', 'Metrobank', 'UnionBank of the Philippines', 'BPI', 'CIMB Bank', 'Land Bank of the Philippines', 'Security Bank']) with ordinality t(b, o)),
  'gotyme bdo maribank maribank metrobank unionbank bpi cimb landbank securitybank', 'the banks we have a name for');
select pg_temp.is_(pg_temp.app('bank_statement', '{"institution": "Sample Rural Bank"}'), '-', 'another bank: its days, and no name');
select pg_temp.ok(pg_temp.window_()::text !~* 'rural|sample', 'nothing of what the page prints comes out');
select pg_temp.is_(pg_temp.app('gcash_history', '{}', '[{"code": "name_mismatch"}]'), '-', 'in another name: no name');
select pg_temp.is_(pg_temp.app('bank_statement', '{"institution_guess": "BDO"}'), '-', 'a bank the page only looks like is never said');
select pg_temp.send('bank_statement', '{"institution": "BDO"}', null, 29, 25);
select pg_temp.is_(pg_temp.window_() ->> 'app', 'bdo', 'until another page of theirs prints it');
select pg_temp.fresh(); select pg_temp.send('bank_statement', '{"institution_guess": "BDO"}'); select pg_temp.send('gcash_history', '{"accounts": [{"doc_type": "bank_statement", "institution": "BDO Unibank"}]}', null, 29, 27);
select pg_temp.is_(pg_temp.window_() ->> 'app', 'bdo', 'also as the second account of a send');
select pg_temp.is_(pg_temp.app('gcash_history', '{"currency": "USD"}'), 'gcash', 'whatever the money');
select pg_temp.fresh(); select pg_temp.send('gcash_history', '{}', null, 29, 12); select pg_temp.send('bank_statement', '{"institution": "BPI"}', null, 9, 4);
select pg_temp.is_(pg_temp.window_() ->> 'app', 'gcash', 'two accounts: the one whose days are shown');
select pg_temp.fresh(); select pg_temp.ok(pg_temp.window_() is null and pg_temp.same(), 'nothing held: no window, as before');
select pg_temp.fresh(); select pg_temp.send('gcash_history', '{}', null, 29, 0); select pg_temp.ok(pg_temp.window_() is null and pg_temp.same(), 'the month is there: no window, as before');
select set_config('t.two', 'yes', false) \g /dev/null
select pg_temp.fresh(); select pg_temp.send('gcash_history');
select pg_temp.ok(pg_temp.window_() is not null and not pg_temp.window_() ? 'app' and public.my_papers_for('', 10) = public.my_papers_for_before('', 10), 'two months: the same answer, letter for letter');
select set_config('t.two', '', false) \g /dev/null
select pg_temp.is_(concat_ws(' ', coalesce(app_private.history_app(pg_temp.u(), null), '-'), coalesce(app_private.history_app(pg_temp.u(), ''), '-'), coalesce(app_private.history_app(pg_temp.u(), 'bank bdo PHP'), '-')), '- - -', 'no account, or one we can not name: nothing');
insert into public.borrower_statements (user_id, status, days_covered, source_app) values (pg_temp.u(), 'complete', 30, 'gotyme');
select pg_temp.is_(app_private.history_app(pg_temp.u(), 'gotyme PHP'), 'gotyme', 'the bank they picked themselves at sign-up');
select pg_temp.ok(not has_function_privilege('authenticated', 'app_private.history_app(uuid, text)', 'execute'), 'only the server');
\endif
