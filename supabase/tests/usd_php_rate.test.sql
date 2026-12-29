-- Behaviour tests for 20261224170000_usd_php_rate on a throwaway database: this file's stand-ins (the \else block), then
-- the migration twice (it must be safe to re-run), then this file with -v run_tests=1. Expected last line "N/N passed".

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Manila')::date $$;
create or replace function pg_temp.save(p_ago int, p_venue text, p_mid numeric, p_currency text default 'PHP') returns void language sql as $$
  insert into public.fx_daily_snapshots (snapshot_date, currency, venue, mid) values (pg_temp.today() - p_ago, p_currency, p_venue, p_mid) $$;
create or replace function pg_temp.answer() returns text language sql as $$
  select (r->>'rate') || ' ' || (pg_temp.today() - (r->>'rateOn')::date) from (select public.get_usd_php_rate() r) x $$;

select pg_temp.check('nothing saved: both null', public.get_usd_php_rate() = '{"rate": null, "rateOn": null}'::jsonb);

select pg_temp.save(40, 'coinbase', 63.10); select pg_temp.save(40, 'coins_ph', 63.20);
select pg_temp.check('an old good day still answers, and says how old', pg_temp.answer() = '63.15 40', pg_temp.answer());

select pg_temp.save(1, 'coinbase', 64.13186240159142); select pg_temp.save(1, 'coins_ph', 64.025); select pg_temp.save(1, 'ecb', 64.236);
select pg_temp.check('the newest day wins, middle of the three', pg_temp.answer() = '64.13 1', pg_temp.answer());

select pg_temp.save(0, 'coinbase', 58.5);
select pg_temp.check('one source alone is not enough', pg_temp.answer() = '64.13 1', pg_temp.answer());
select pg_temp.save(0, 'coins_ph', 64.1);
select pg_temp.check('sources far apart are not used', pg_temp.answer() = '64.13 1', pg_temp.answer());
update public.fx_daily_snapshots set mid = 64.2 where snapshot_date = pg_temp.today() and venue = 'coinbase';
select pg_temp.check('today is used once two sources agree', pg_temp.answer() = '64.15 0', pg_temp.answer());

select pg_temp.save(0, 'ecb', 640);
select pg_temp.check('a number that cannot be right is left out', pg_temp.answer() = '64.15 0', pg_temp.answer());
select pg_temp.save(-1, 'coinbase', 70); select pg_temp.save(-1, 'coins_ph', 70);
select pg_temp.check('tomorrow is not used', pg_temp.answer() = '64.15 0', pg_temp.answer());
select pg_temp.save(0, 'indodax', 60, 'IDR'); select pg_temp.save(0, 'tokocrypto', 60, 'IDR');
select pg_temp.check('rupiah rows never count', pg_temp.answer() = '64.15 0', pg_temp.answer());

set role anon;
select public.get_usd_php_rate() as anon_answer \gset
reset role;
select pg_temp.check('signed-out people get it', (:'anon_answer'::jsonb->>'rate')::numeric = 64.15);
set role authenticated;
select public.get_usd_php_rate() as signed_in_answer \gset
select count(*) as rows_seen from public.fx_daily_snapshots \gset
reset role;
select pg_temp.check('signed-in people get it', (:'signed_in_answer'::jsonb->>'rate')::numeric = 64.15);
select pg_temp.check('the table itself stays closed to them', :rows_seen = 0);

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as result from results;
\else
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create table public.fx_daily_snapshots (
  snapshot_date date not null, currency text not null, venue text not null, mid numeric, bid numeric, ask numeric,
  captured_at timestamptz not null default now(), primary key (snapshot_date, currency, venue));
alter table public.fx_daily_snapshots enable row level security;
grant select on public.fx_daily_snapshots to authenticated;
\endif
