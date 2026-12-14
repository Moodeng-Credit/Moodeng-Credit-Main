-- Behaviour tests for 20261214100000_borrower_scorecards_income, on ONE throwaway LOCAL database:
-- borrower_scorecards.test.sql (its stand-ins), 20261213180000_borrower_scorecards, then this migration twice (it must
-- be safe to re-run), then this file with -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.try(p_as uuid, p_sql text) returns text language plpgsql as $$
declare r text := 'ok';
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute (case when p_as is null then 'set role anon' else 'set role authenticated' end);
  begin
    execute p_sql;
  exception when others then
    r := sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
  return r;
end $$;

-- u(1): a borrower. u(8): signed in, not an admin. u(9): an admin.
insert into public.users (id) values (pg_temp.u(1)), (pg_temp.u(8)), (pg_temp.u(9)) on conflict do nothing;
insert into public.admin_users (user_id) values (pg_temp.u(9)) on conflict do nothing;
delete from public.borrower_scorecards;

select pg_temp.check('income column is jsonb and nullable',
  (select data_type = 'jsonb' and is_nullable = 'YES' from information_schema.columns
    where table_schema = 'public' and table_name = 'borrower_scorecards' and column_name = 'income'));
select pg_temp.check('one income check, after running the migration twice',
  (select count(*) from pg_constraint where conname = 'borrower_scorecards_income_object') = 1);
select pg_temp.check('still one policy', (select count(*) from pg_policies where tablename = 'borrower_scorecards') = 1);

select pg_temp.check('an old-style save (no income) still works',
  pg_temp.try(pg_temp.u(9), format('insert into public.borrower_scorecards (user_id, seen, rules_version) values (%L, 0, 3)', pg_temp.u(1))) = 'ok');
select pg_temp.check('income is null until saved', (select income is null from public.borrower_scorecards where user_id = pg_temp.u(1)));
select pg_temp.check('admin upserts the income numbers',
  pg_temp.try(pg_temp.u(9), format(
    'insert into public.borrower_scorecards (user_id, seen, rules_version, income) values (%L, 1, 4, %L)
     on conflict (user_id) do update set seen = excluded.seen, rules_version = excluded.rules_version, income = excluded.income',
    pg_temp.u(1), '{"v":1,"gross":20000,"left":70,"loans":18,"missing":["history"]}')) = 'ok');
select pg_temp.check('numbers read back',
  (select (income->>'left')::int = 70 and income->'missing' = '["history"]'::jsonb from public.borrower_scorecards where user_id = pg_temp.u(1)));
select pg_temp.check('income that is not an object is rejected',
  pg_temp.try(pg_temp.u(9), format('update public.borrower_scorecards set income = %L where user_id = %L', '[1,2]', pg_temp.u(1))) = '23514');
select pg_temp.check('income can be cleared',
  pg_temp.try(pg_temp.u(9), format('update public.borrower_scorecards set income = null where user_id = %L', pg_temp.u(1))) = 'ok');
select pg_temp.try(pg_temp.u(8), format('update public.borrower_scorecards set income = %L', '{"v":1}'));
select pg_temp.check('a non-admin cannot write it', (select income is null from public.borrower_scorecards where user_id = pg_temp.u(1)));
select pg_temp.check('anon cannot write it',
  pg_temp.try(null, format('update public.borrower_scorecards set income = %L', '{"v":1}')) = '42501');

select name, detail from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\endif
