-- Tests for 20261225210410_loan_payout_wallet_is_saved_wallet.sql. On a throwaway local Postgres, never on a real one:
--   createdb scratch && psql -qX -d scratch -f supabase/tests/loan_payout_wallet.test.sql; dropdb scratch
-- It makes small stand-ins, runs the migration twice, then the tests. Made-up people only. Last line: "N/N passed".
\set ON_ERROR_STOP 1
set client_min_messages = warning;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
grant usage on schema public to anon, authenticated, service_role;
create schema private;
create table public.users (id uuid primary key, wallet_address text);
create table public.loans (tracking_id text primary key, borrower_user_id uuid, borrower_wallet text);
grant select on public.users, public.loans to authenticated, service_role;
grant insert on public.loans to authenticated, service_role;
grant update (wallet_address) on public.users to authenticated; -- as on live: the row lock needs it
grant update on public.loans to service_role;

begin; \i supabase/migrations/20261225210410_loan_payout_wallet_is_saved_wallet.sql
commit;
begin; \i supabase/migrations/20261225210410_loan_payout_wallet_is_saved_wallet.sql
commit;

create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
insert into public.users values (pg_temp.u(1), '0xAbC0000000000000000000000000000000000001'), (pg_temp.u(2), null), (pg_temp.u(3), '  ');
-- The address on the row after somebody with this role sends the request, or the refusal.
create function pg_temp.send(p_role text, p_id text, p_user uuid, p_wallet text) returns text language plpgsql as $$
begin
  execute format('set local role %I', p_role);
  begin
    insert into public.loans values (p_id, p_user, p_wallet);
  exception when raise_exception then
    reset role;
    return sqlerrm || case when exists (select 1 from public.loans where tracking_id = p_id) then ' (but saved)' else '' end;
  end;
  reset role;
  return (select borrower_wallet from public.loans where tracking_id = p_id);
end $$;

select pg_temp.check('another address: the saved wallet is used', v = '0xAbC0000000000000000000000000000000000001', v)
  from pg_temp.send('authenticated', 'made-up-1', pg_temp.u(1), '0xdead000000000000000000000000000000000002') v;
select pg_temp.check('no address: the saved wallet is used', v = '0xAbC0000000000000000000000000000000000001', v)
  from pg_temp.send('authenticated', 'made-up-2', pg_temp.u(1), null) v;
select pg_temp.check('same address in other letters: left as sent', v = '0xabc0000000000000000000000000000000000001', v)
  from pg_temp.send('authenticated', 'made-up-3', pg_temp.u(1), '0xabc0000000000000000000000000000000000001') v;
select pg_temp.check('nothing saved: refused', v = 'loans: save your wallet first', v)
  from pg_temp.send('authenticated', 'made-up-4', pg_temp.u(2), '0xdead000000000000000000000000000000000002') v;
select pg_temp.check('blank saved: refused', v = 'loans: save your wallet first', v)
  from pg_temp.send('authenticated', 'made-up-5', pg_temp.u(3), '0xdead000000000000000000000000000000000002') v;
select pg_temp.check('nothing saved, sent by the server: kept', v = '0xdead000000000000000000000000000000000002', v)
  from pg_temp.send('service_role', 'made-up-7', pg_temp.u(2), '0xdead000000000000000000000000000000000002') v;
select pg_temp.check('the server keeps what it sends', v = '0xdead000000000000000000000000000000000002', v)
  from pg_temp.send('service_role', 'made-up-6', pg_temp.u(1), '0xdead000000000000000000000000000000000002') v;

\pset tuples_only on
select 'FAILED: ' || name || coalesce(' -- ' || detail, '') from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
