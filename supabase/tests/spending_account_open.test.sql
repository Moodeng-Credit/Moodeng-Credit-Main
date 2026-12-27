-- Tests for 20261228010000_spending_account_open.sql. Run with supabase/tests/spending_account_open.sh. Expected last line
-- "N/N passed". Made-up people only.
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.sent(n int, p_code text, p_decision text default null, p_ago interval default '2 hours') returns void language sql as $$
  insert into public.income_documents (user_id, doc_type, flags, metrics, created_at, decision)
  values (pg_temp.u(n), 'bank_statement', jsonb_build_array(jsonb_build_object('code', p_code, 'detail', 'We can’t see where their money goes')), '{"total_in":20000}', now() - p_ago, p_decision) $$;
create function pg_temp.open(n int, p_name text, p_want boolean) returns void language sql as $$
  insert into results (name, ok, detail)
  select n || ' ' || p_name, (j @> '[{"key":"spending_account"}]') = p_want, j::text from (select app_private.open_issues(pg_temp.u(n), false) as j) x $$;
select pg_temp.sent(1, 'spending_account_not_sent'); select pg_temp.open(1, 'still missing', true);
select pg_temp.sent(2, 'spending_account_not_sent', 'approved'); select pg_temp.open(2, 'the team said yes', false);
select pg_temp.sent(3, 'name_not_checked'); select pg_temp.open(3, 'another flag', false);
select pg_temp.sent(4, 'spending_account_not_sent', null, '100 days'); select pg_temp.open(4, 'an old one', false);
select pg_temp.open(5, 'no paper at all', false);
select name || '  ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
