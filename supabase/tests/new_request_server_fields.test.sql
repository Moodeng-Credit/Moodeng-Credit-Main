-- Tests for 20261225211000_new_request_server_fields.sql. On a throwaway local Postgres, never on a real one:
--   createdb scratch && psql -qX -d scratch -f supabase/tests/new_request_server_fields.test.sql; dropdb scratch
-- It makes small stand-ins, runs the migration twice, then the tests. Last line: "N/N passed".
\set ON_ERROR_STOP 1
set client_min_messages = warning;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
grant usage on schema public to anon, authenticated, service_role;
create schema private;
create schema app_private;
create table public.loans (
  id uuid primary key default gen_random_uuid(), created_at timestamptz default now(), updated_at timestamptz default now(),
  on_hold_since timestamptz, on_hold_reason text, funding_method text, repayment_schedule_late_at timestamptz,
  repayment_plan_note text, reason text);
grant select, insert, update on public.loans to authenticated, service_role;
-- Stand-in for the live function: only the check this migration changes.
create function private.enforce_loan_repayment_schedule() returns trigger language plpgsql set search_path to '' as $function$
begin
  if new.repayment_plan_note is distinct from (case when tg_op = 'UPDATE' then old.repayment_plan_note end)
     and coalesce(current_setting('request.jwt.claim.role', true), '') not in ('', 'service_role')
     and current_user not in ('postgres', 'supabase_admin', 'service_role') then
    raise exception 'loans: only the team can set a payment plan' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
create trigger zz_enforce_loan_repayment_schedule before insert or update on public.loans
  for each row execute function private.enforce_loan_repayment_schedule();
-- Stand-in for our own holds, which come later in name order.
create function private.hold() returns trigger language plpgsql as $$
begin if new.reason = 'hold me' then new.on_hold_since := now(); new.on_hold_reason := 'team_check'; end if; return new; end $$;
create trigger zz_hold before insert on public.loans for each row execute function private.hold();

\i supabase/migrations/20261225211000_new_request_server_fields.sql
\i supabase/migrations/20261225211000_new_request_server_fields.sql

create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.send(p_role text, p jsonb) returns jsonb language plpgsql as $$
declare v public.loans;
begin
  execute format('set local role %I', p_role);
  insert into public.loans select (jsonb_populate_record(null::public.loans,
    jsonb_build_object('id', gen_random_uuid(), 'created_at', now(), 'updated_at', now()) || p)).* returning * into v;
  reset role;
  return to_jsonb(v);
exception when others then
  return jsonb_build_object('error', sqlerrm);
end $$;
create function pg_temp.same_time(p text) returns boolean language sql as $$ select p::timestamptz = now() $$;

begin;
select pg_temp.check('app: old date replaced', pg_temp.same_time(v ->> 'created_at'), v::text) from pg_temp.send('authenticated', '{"created_at": "-infinity"}') v;
select pg_temp.check('app: empty date replaced', pg_temp.same_time(v ->> 'created_at'), v::text) from pg_temp.send('authenticated', '{"created_at": null}') v;
select pg_temp.check('app: id replaced', v ->> 'id' is not null and v ->> 'id' <> '00000000-0000-0000-0000-000000000001', v::text)
  from pg_temp.send('authenticated', '{"id": "00000000-0000-0000-0000-000000000001"}') v;
select pg_temp.check('app: hold marks sent along are dropped', v ->> 'on_hold_since' is null and v ->> 'on_hold_reason' is null and v -> 'error' is null, v::text)
  from pg_temp.send('authenticated', '{"on_hold_since": "2026-01-01", "on_hold_reason": "awaiting_proof"}') v;
select pg_temp.check('app: our own hold still lands', v ->> 'on_hold_reason' = 'team_check', v::text)
  from pg_temp.send('authenticated', '{"reason": "hold me", "on_hold_reason": "awaiting_proof"}') v;
select pg_temp.check('app: funding method dropped', v ->> 'funding_method' is null and v -> 'error' is null, v::text)
  from pg_temp.send('authenticated', '{"funding_method": "smart_contract"}') v;
select pg_temp.check('app: a payment plan is refused', v ->> 'error' like '%only the team%', v::text) from pg_temp.send('authenticated', '{"repayment_plan_note": "mine"}') v;
select pg_temp.check('app: a plain request goes through', v -> 'error' is null, v::text) from pg_temp.send('authenticated', '{"reason": "rice"}') v;
select pg_temp.check('server: keeps what it sends', v ->> 'id' = '00000000-0000-0000-0000-000000000002' and v ->> 'on_hold_reason' = 'x' and v ->> 'repayment_plan_note' = 'team', v::text)
  from pg_temp.send('service_role', '{"id": "00000000-0000-0000-0000-000000000002", "on_hold_reason": "x", "repayment_plan_note": "team"}') v;
commit;

\pset tuples_only on
select 'FAILED: ' || name || coalesce(' -- ' || detail, '') from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
