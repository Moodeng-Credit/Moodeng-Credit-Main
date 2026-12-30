-- Tests for 20261225210220_lender_report_lockout.sql. Run with supabase/tests/lender_report_lockout.sh on a throwaway
-- local Postgres, never on a real one. Made-up people, a made-up password, and addresses reserved for documentation.
-- Expected last line: "N/N passed".

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (n serial, name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
-- One call as the edge function (service key) for this address: the error word, or 'open'.
create or replace function pg_temp.ask(p_ip text, p_password text) returns text language plpgsql as $$
declare v jsonb;
begin
  set local role service_role;
  v := public.credit_line_lender_report_server(p_password, p_ip);
  reset role;
  return coalesce(v ->> 'error', case when v ? 'facility' then 'open' end);
end $$;
-- The same statement run as a visitor: the error code, or 'ok'.
create or replace function pg_temp.as_who(p_role text, p_sql text) returns text language plpgsql as $$
begin
  execute format('set local role %I', p_role);
  begin
    execute p_sql;
  exception when others then
    reset role;
    return sqlstate;
  end;
  reset role;
  return 'ok';
end $$;
create or replace function pg_temp.wrong(p_ip text, p_times int) returns text language plpgsql as $$
declare v text;
begin
  for i in 1..p_times loop v := pg_temp.ask(p_ip, 'nope'); end loop;
  return v;
end $$;
create or replace function pg_temp.fresh() returns void language sql as $$ delete from public.credit_facility_access_attempts $$;

-- Same answer as before for the right password.
select pg_temp.check('the report is the same, field for field', public.credit_line_lender_report_server(' Made-Up-Pass ', null) = (select answer from t.before));
select pg_temp.check('and it is a full report', (select answer -> 'facility' ->> 'name' = 'Made-up line' and jsonb_array_length(answer -> 'loans') = 2 and jsonb_array_length(answer -> 'ledger') = 1 from t.before));
-- What the API runs for a visitor who picks a column that breaks when the password is wrong. It used to undo the try.
select pg_temp.check('a visitor cannot call either check, so cannot undo a try',
  (select bool_and(pg_temp.as_who(r, q) = '42501') from unnest(array['anon', 'authenticated']) r, unnest(array[
    $q$select (x ->> 'error')::int from public.credit_line_lender_report('nope') x$q$,
    $q$select (x ->> 'error')::int from public.credit_line_lender_report_server('nope', '192.0.2.1') x$q$]) q));
select pg_temp.check('the service key can call the new one', has_function_privilege('service_role', 'public.credit_line_lender_report_server(text, text)', 'EXECUTE'));
select pg_temp.check('nobody outside reads the tries',
  not has_table_privilege('anon', 'public.credit_facility_access_attempts', 'SELECT') and not has_table_privilege('authenticated', 'public.credit_facility_access_attempts', 'SELECT'));

-- One address.
select pg_temp.fresh();
select pg_temp.check('5th wrong try is still answered', pg_temp.wrong('192.0.2.1', 5) = 'wrong_password');
select pg_temp.check('6th is locked, even with the right password', pg_temp.ask('192.0.2.1', 'made-up-pass') = 'locked');
select pg_temp.check('a locked call is not counted', (select count(*) = 5 from public.credit_facility_access_attempts));
select pg_temp.check('another address still opens it', pg_temp.ask('192.0.2.2', 'made-up-pass') = 'open');
update public.credit_facility_access_attempts set attempted_at = now() - interval '16 minutes' where not ok;
select pg_temp.check('after 15 minutes the first address is free again', pg_temp.ask('192.0.2.1', 'made-up-pass') = 'open');

-- Everybody together: 30 in 15 minutes.
select pg_temp.fresh();
select pg_temp.ask('198.51.100.1', 'made-up-pass') as opened \gset
select pg_temp.wrong('203.0.113.' || n, 5) from generate_series(1, 5) n \g /dev/null
select pg_temp.wrong('203.0.113.6', 4) \g /dev/null
select pg_temp.check('29 wrong tries: a new address still gets an answer', pg_temp.ask('203.0.113.7', 'nope') = 'wrong_password');
select pg_temp.check('30: a new address is locked', pg_temp.ask('203.0.113.8', 'made-up-pass') = 'locked');
select pg_temp.check('30: so is a caller with no address', pg_temp.ask(null, 'made-up-pass') = 'locked');
select pg_temp.check('30: an address that opened it before is not', :'opened' = 'open' and pg_temp.ask('198.51.100.1', 'made-up-pass') = 'open');
select pg_temp.check('but it keeps its own limit', pg_temp.wrong('198.51.100.1', 6) = 'locked');
update public.credit_facility_access_attempts set attempted_at = now() - interval '31 days' where ok;
delete from public.credit_facility_access_attempts where ip = '198.51.100.1' and not ok;
select pg_temp.check('opened 31 days ago does not count as known', pg_temp.ask('198.51.100.1', 'made-up-pass') = 'locked');

-- Everybody together: 960 in 24 hours.
select pg_temp.fresh();
insert into public.credit_facility_access_attempts (ok, ip, attempted_at) select false, '203.0.113.9', now() - interval '3 hours' from generate_series(1, 959);
insert into public.credit_facility_access_attempts (ok, ip, attempted_at) values (true, '198.51.100.1', now() - interval '2 days');
select pg_temp.check('959 in a day: a new address still gets an answer', pg_temp.ask('192.0.2.20', 'nope') = 'wrong_password');
select pg_temp.check('960: a new address is locked', pg_temp.ask('192.0.2.21', 'made-up-pass') = 'locked');
select pg_temp.check('960: a known address is not', pg_temp.ask('198.51.100.1', 'made-up-pass') = 'open');

-- Addresses.
select pg_temp.fresh();
select pg_temp.check('no address: 10 wrong tries are answered, as before', pg_temp.wrong(null, 10) = 'wrong_password');
select pg_temp.check('no address: the 11th is locked', pg_temp.ask(null, 'made-up-pass') = 'locked');
select pg_temp.check('an address that is not one goes in the same count', pg_temp.ask('not-an-address', 'made-up-pass') = 'locked');
select pg_temp.fresh();
select pg_temp.wrong('2001:db8:1:2::1', 3) \g /dev/null
select pg_temp.wrong('2001:db8:1:2:ffff::9', 2) \g /dev/null
select pg_temp.check('IPv6: one network counts as one', pg_temp.ask('2001:db8:1:2:abcd::5', 'made-up-pass') = 'locked');
select pg_temp.check('IPv6: the next network is free', pg_temp.ask('2001:db8:1:3::1', 'made-up-pass') = 'open');
select pg_temp.fresh();
select pg_temp.wrong('::ffff:192.0.2.30', 2) \g /dev/null
select pg_temp.wrong('::FFFF:c000:21e', 2) \g /dev/null
select pg_temp.wrong('192.0.2.30', 1) \g /dev/null
select pg_temp.check('IPv4 in IPv6 form is the same address, however it is written', pg_temp.ask('192.0.2.30', 'made-up-pass') = 'locked');
select pg_temp.check('and the next one in that form is free', pg_temp.ask('::ffff:192.0.2.31', 'made-up-pass') = 'open');
select pg_temp.check('they are saved as plain IPv4', (select array_agg(distinct ip order by ip) = array['192.0.2.30', '192.0.2.31'] from public.credit_facility_access_attempts));

select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ' [' || coalesce(detail, '') || ']' end from results order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

\elif :{?before}
revoke all on function public.credit_line_lender_report(text) from public;
-- As on the real one: new functions are open to everybody until a migration closes them.
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
grant execute on function public.credit_line_lender_report(text) to anon, authenticated, service_role;
create table t.before as select public.credit_line_lender_report('made-up-pass') as answer;

\else
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
create schema t;
create schema extensions;
create extension pgcrypto schema extensions;
create table public.credit_facilities (id uuid primary key default gen_random_uuid(), name text, notes text, commitment_usd numeric, annual_rate numeric, created_at timestamptz default now());
create table public.credit_facility_access (facility_id uuid, password_hash text);
create table public.credit_facility_access_attempts (id bigserial primary key, attempted_at timestamptz not null default now(), ok boolean not null);
create index credit_facility_access_attempts_at_idx on public.credit_facility_access_attempts (attempted_at desc);
alter table public.credit_facility_access_attempts enable row level security;
create table public.credit_facility_loans (facility_id uuid, loan_id uuid, rationale text);
create table public.credit_facility_ledger (id bigserial, facility_id uuid, occurred_at timestamptz, kind text, amount_usd numeric, created_at timestamptz default now());
create table public.users (id uuid primary key, username text, is_didit text, is_world_id text, didit_submitted_at timestamptz, liveness_status text, messenger_verified_at timestamptz, video_call_outcome text);
create table public.loans (id uuid primary key, tracking_id text, borrower_user_id uuid, funded_at timestamptz, due_date date, loan_amount numeric, total_repayment_amount numeric,
  usd_total_at_request numeric, repaid_amount numeric, repaid_at timestamptz, repayment_status text, hash text[], reason text, borrower_wallet text, vault_address text, lender_wallet text);
insert into public.credit_facilities (id, name, notes, commitment_usd, annual_rate) values ('00000000-0000-4000-8000-0000000000f1', 'Made-up line', 'private note', 1000, 0.1);
insert into public.credit_facility_access values ('00000000-0000-4000-8000-0000000000f1', extensions.crypt('made-up-pass', extensions.gen_salt('bf', 4)));
insert into public.users values ('00000000-0000-4000-8000-0000000000a1', 'userone', 'ACTIVE', 'INACTIVE', '2026-01-02', 'APPROVED', '2026-01-03', 'attended');
insert into public.loans values
  ('00000000-0000-4000-8000-0000000000b1', 'T1', '00000000-0000-4000-8000-0000000000a1', '2026-02-01', '2026-03-01', 15, 17, 17, 17, '2026-02-20', 'Paid', array['0xmadeup'], 'food', '0xw1', '0xv', '0xl'),
  ('00000000-0000-4000-8000-0000000000b2', 'T2', null, '2026-03-01', '2026-04-01', 25, 28, 28, 0, null, 'Unpaid', null, 'fare', '0xw2', null, null);
insert into public.credit_facility_loans values ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000b1', 'because'), ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000b2', null);
insert into public.credit_facility_ledger (facility_id, occurred_at, kind, amount_usd) values ('00000000-0000-4000-8000-0000000000f1', '2026-01-15', 'draw', 100);
\endif
