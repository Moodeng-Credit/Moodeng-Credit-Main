-- Tests for 20261228002000_pay_seen_elsewhere.sql. Run with supabase/tests/pay_seen_elsewhere.sh. Expected last line
-- "N/N passed". Made-up people only.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Their newest history: GCash, 30 days, no regular pay in it, sent two hours ago.
create function pg_temp.sent(n int, p_read jsonb default '{}') returns void language sql as $$
  insert into public.income_documents (user_id, doc_type, flags, metrics, created_at, extracted)
  values (pg_temp.u(n), 'gcash_history', '[{"code":"no_regular_income"}]', '{"total_in":20000}', now() - interval '2 hours',
          jsonb_build_object('institution', 'GCash', 'period_start', current_date - 30, 'period_end', current_date) || p_read) $$;
-- Our check found the pay in Metrobank ten days ago, an hour after that send.
create function pg_temp.route(n int, p jsonb default '{}') returns void language sql as $$
  insert into public.pay_route_checks
  select * from jsonb_populate_record(null::public.pay_route_checks, jsonb_build_object('user_id', pg_temp.u(n), 'status', 'matched', 'amount_ok', true,
    'seen_on', current_date - 10, 'seen_in', 'Metrobank', 'checked_at', now() - interval '1 hour') || p) $$;
create function pg_temp.warned(n int, p_name text, p_want boolean) returns void language sql as $$
  insert into results (name, ok, detail)
  select n || ' ' || p_name, (j @> '[{"key":"no_pay_seen"}]') = p_want, j::text from (select app_private.open_issues(pg_temp.u(n), false) as j) x $$;

select pg_temp.sent(1); select pg_temp.warned(1, 'nothing about their pay: still said', true);
select pg_temp.sent(2); select pg_temp.route(2); select pg_temp.warned(2, 'the pay is in the bank, the newest file is GCash', false);
select pg_temp.sent(3); select pg_temp.route(3, '{"status": "mismatch"}'); select pg_temp.warned(3, 'another day or amount than they said', true);
select pg_temp.sent(4); select pg_temp.route(4, '{"amount_ok": null}'); select pg_temp.warned(4, 'the amount could not be compared', true);
select pg_temp.sent(5); select pg_temp.route(5, jsonb_build_object('seen_on', current_date - 60)); select pg_temp.warned(5, 'the last pay is old', true);
select pg_temp.sent(6); select pg_temp.route(6, '{"seen_on": null}'); select pg_temp.warned(6, 'only a total for the month, no payday seen', true);
select pg_temp.sent(7); select pg_temp.route(7, jsonb_build_object('checked_at', now() - interval '3 hours')); select pg_temp.warned(7, 'our check ran before this history came', true);
select pg_temp.sent(8); select pg_temp.route(8, '{"seen_sender": "0900 000 0000"}'); select pg_temp.warned(8, 'a number stands on the payment', true);
select pg_temp.sent(9); select pg_temp.route(9, '{"seen_sender": "ACME INC", "sender_ok": true}'); select pg_temp.warned(9, 'the name is their employer', false);
select pg_temp.sent(10, '{"institution": "Metrobank"}'); select pg_temp.route(10); select pg_temp.warned(10, 'a month of the same bank shows it once', false);
select pg_temp.sent(11, jsonb_build_object('institution', 'METROBANK ', 'period_start', current_date - 90)); select pg_temp.route(11);
select pg_temp.warned(11, 'three months of the same bank and no regular pay', true);
select pg_temp.sent(12, jsonb_build_object('period_start', current_date - 90)); select pg_temp.route(12); select pg_temp.warned(12, 'three months of another account', false);
select pg_temp.sent(13, jsonb_build_object('institution', null, 'period_start', current_date - 90)); select pg_temp.route(13); select pg_temp.warned(13, 'a long file with no bank name', true);
select pg_temp.sent(14, '{"institution": "Metrobank", "period_start": null}'); select pg_temp.route(14); select pg_temp.warned(14, 'no dates on a file of the same bank', true);
select pg_temp.sent(15); select pg_temp.route(15); insert into public.pay_landings values (pg_temp.u(15), 'not_landed', current_date - 9, 9000, now());
insert into results (name, ok, detail) select '15 the pay on their payslip is not there: that is still said', j @> '[{"key":"pay_not_found"}]', j::text from (select app_private.open_issues(pg_temp.u(15), false) as j) x;
update public.income_documents set metrics = '{"total_in":20000,"not_income":[{"kind":"in_and_out","total":9000}]}' where user_id = pg_temp.u(12);
insert into results (name, ok, detail) select '12 money passing through is still said', j @> '[{"key":"passing"}]', j::text from (select app_private.open_issues(pg_temp.u(12), false) as j) x;
insert into results (name, ok, detail) select 'nobody outside calls it', not bool_or(has_function_privilege(r, 'app_private.pay_seen_on_route(uuid,timestamptz,jsonb)', 'execute')), '' from unnest(array['anon', 'authenticated']) r;

select name || '  ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
alter table public.income_documents add column if not exists extracted jsonb;
alter table public.pay_landings add column if not exists currency text;
create table public.pay_route_checks (user_id uuid, status text, amount_ok boolean, sender_ok boolean, seen_on date, seen_in text, seen_sender text, checked_at timestamptz);
create or replace function app_private.money_text(n numeric, c text) returns text language sql immutable as $$ select '₱' || to_char(round(n), 'FM999,999,990') $$;
create or replace function app_private.evidence_try_date(t text) returns date language sql immutable as $$ select case when t ~ '^\d{4}-\d\d-\d\d' then left(t, 10)::date end $$;
\endif
