-- Behaviour tests for 20261201130000_money_history, on ONE throwaway database: this file's stand-ins (the \else
-- block), then the migration (twice: it must be safe to re-run), then this file with -v run_tests=1.
-- Expected last line "N/N passed". Everyone and every address here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Ask as a signed-in person (null = anonymous visitor), through the authenticated / anon role.
create or replace function pg_temp.ctx(p_as uuid, p_user uuid default null) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role ' || case when p_as is null then 'anon' else 'authenticated' end;
  r := public.money_history_context(p_user);
  reset role;
  return r;
end $$;
create or replace function pg_temp.has(p jsonb, p_item jsonb) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(p -> 'known') e where e @> p_item) $$;

insert into public.users (id, wallet_address) values
  (pg_temp.u(1), '0xAAAA00000000000000000000000000000000B001'),
  (pg_temp.u(2), '0xaaaa00000000000000000000000000000000b002'),
  (pg_temp.u(3), null);
insert into public.admin_users (user_id, active, role) values (pg_temp.u(99), true, 'admin'), (pg_temp.u(98), false, 'admin');
insert into public.loans (id, borrower_user_id, lender_wallet, vault_address, hash, interest_return_hash, created_at) values
  (gen_random_uuid(), pg_temp.u(1), '0xCCCC00000000000000000000000000000000C001', null, array['0xFUND1', '0xREPAY1', '0xREPAY2'], '0xINTBACK1', now() - interval '20 days'),
  (gen_random_uuid(), pg_temp.u(1), '0xcccc00000000000000000000000000000000c001', '0xVAULT0000000000000000000000000000000000V1', array['0xFUND2'], null, now() - interval '5 days'),
  (gen_random_uuid(), pg_temp.u(1), null, null, '{}', null, now() - interval '1 day'),
  (gen_random_uuid(), pg_temp.u(2), '0xDDDD00000000000000000000000000000000D002', null, array['0xOTHERFUND'], null, now());
insert into public.withdrawals (borrower_user_id, amount, exchange, destination_address, tx_hash, created_at) values
  (pg_temp.u(1), 10, 'PDAX', '0xEEEE00000000000000000000000000000000E001', '0xCASH1', now() - interval '3 days'),
  (pg_temp.u(1), 5, 'GCash via Stableyard', '0xEEEE00000000000000000000000000000000E002', '0xCASH2', now() - interval '2 days'),
  (pg_temp.u(2), 7, 'Coins.ph', '0xEEEE00000000000000000000000000000000E003', '0xOTHERCASH', now());
insert into public.stableyard_deposits (id, user_id, status, settlement_tx_hash, created_at) values
  ('deposit_1', pg_temp.u(1), 'settled', '0xDEP1', now() - interval '4 days'),
  ('deposit_2', pg_temp.u(1), 'settling', '0xDEP2', now() - interval '1 day'),
  ('deposit_3', pg_temp.u(2), 'settled', '0xOTHERDEP', now());

-- Defaults
select pg_temp.check('switch defaults to off', (select value from public.telegram_bot_settings where key = 'money_history') = 'off');
select pg_temp.check('test list defaults to empty', (select value from public.telegram_bot_settings where key = 'money_history_test_user_ids') = '');

-- Off: nothing but {on:false}, for everyone who is not an admin looking at someone else.
select pg_temp.check('off: borrower gets exactly {on:false}', pg_temp.ctx(pg_temp.u(1)) = '{"on": false}'::jsonb);
select pg_temp.check('off: own id as p_user is still off', pg_temp.ctx(pg_temp.u(1), pg_temp.u(1)) = '{"on": false}'::jsonb);
select pg_temp.check('anonymous: {on:false}', pg_temp.ctx(null) = '{"on": false}'::jsonb);
select pg_temp.check('off: admin looking at a borrower gets the list', (pg_temp.ctx(pg_temp.u(99), pg_temp.u(1)) ->> 'on')::boolean);
select pg_temp.check('off: inactive admin gets nothing', pg_temp.ctx(pg_temp.u(98), pg_temp.u(1)) = '{"on": false}'::jsonb);
select pg_temp.check('borrower asking about someone else gets nothing', pg_temp.ctx(pg_temp.u(2), pg_temp.u(1)) = '{"on": false}'::jsonb);

-- Test: only listed accounts (spaces and case ignored).
select pg_temp.sw('money_history', ' Test ');
select pg_temp.sw('money_history_test_user_ids', ' ' || upper(pg_temp.u(2)::text) || ' , 00000000-0000-0000-0000-000000000123');
select pg_temp.check('test: listed account is on', (pg_temp.ctx(pg_temp.u(2)) ->> 'on')::boolean);
select pg_temp.check('test: unlisted account is off', pg_temp.ctx(pg_temp.u(1)) = '{"on": false}'::jsonb);
select pg_temp.check('test: anonymous is off', pg_temp.ctx(null) = '{"on": false}'::jsonb);

-- On: everyone signed in; the list is only theirs.
select pg_temp.sw('money_history', 'on');
select pg_temp.check('on: address lower-cased', pg_temp.ctx(pg_temp.u(1)) ->> 'address' = '0xaaaa00000000000000000000000000000000b001');
select pg_temp.check('on: funding hash', pg_temp.has(pg_temp.ctx(pg_temp.u(1)), '{"k":"loan","h":"0xfund1"}'));
select pg_temp.check('on: second loan funding hash', pg_temp.has(pg_temp.ctx(pg_temp.u(1)), '{"k":"loan","h":"0xfund2"}'));
select pg_temp.check('on: repayment hashes', pg_temp.has(pg_temp.ctx(pg_temp.u(1)), '{"k":"repay","h":"0xrepay1"}') and pg_temp.has(pg_temp.ctx(pg_temp.u(1)), '{"k":"repay","h":"0xrepay2"}'));
select pg_temp.check('on: funding hash is not also a repayment', not pg_temp.has(pg_temp.ctx(pg_temp.u(1)), '{"k":"repay","h":"0xfund1"}'));
select pg_temp.check('on: lender address once (case folded)',
  (select count(*) from jsonb_array_elements(pg_temp.ctx(pg_temp.u(1)) -> 'known') e where e ->> 'k' = 'lender') = 1
  and pg_temp.has(pg_temp.ctx(pg_temp.u(1)), '{"k":"lender","a":"0xcccc00000000000000000000000000000000c001"}'));
select pg_temp.check('on: vault address', pg_temp.has(pg_temp.ctx(pg_temp.u(1)), '{"k":"vault","a":"0xvault0000000000000000000000000000000000v1"}'));
select pg_temp.check('on: interest back', pg_temp.has(pg_temp.ctx(pg_temp.u(1)), '{"k":"interest","h":"0xintback1"}'));
select pg_temp.check('on: cash-outs with exchange + destination', pg_temp.has(pg_temp.ctx(pg_temp.u(1)), '{"k":"cashout","h":"0xcash1","a":"0xeeee00000000000000000000000000000000e001","x":"PDAX"}')
  and pg_temp.has(pg_temp.ctx(pg_temp.u(1)), '{"k":"cashout","h":"0xcash2","x":"GCash via Stableyard"}'));
select pg_temp.check('on: settled deposit only', pg_temp.has(pg_temp.ctx(pg_temp.u(1)), '{"k":"deposit","h":"0xdep1"}') and not pg_temp.has(pg_temp.ctx(pg_temp.u(1)), '{"k":"deposit","h":"0xdep2"}'));
select pg_temp.check('on: nothing of another borrower',
  not exists (select 1 from jsonb_array_elements(pg_temp.ctx(pg_temp.u(1)) -> 'known') e where e::text ilike '%other%' or e::text ilike '%d002%' or e::text ilike '%e003%'));
select pg_temp.check('on: no wallet + no rows = empty list', pg_temp.ctx(pg_temp.u(3)) = '{"on": true, "known": [], "address": null}'::jsonb);
select pg_temp.check('on: admin sees the same list as the borrower', pg_temp.ctx(pg_temp.u(99), pg_temp.u(1)) = pg_temp.ctx(pg_temp.u(1)));
select pg_temp.check('on: borrower still cannot ask about someone else', pg_temp.ctx(pg_temp.u(1), pg_temp.u(2)) = '{"on": false}'::jsonb);

-- Bad switch values read as off.
select pg_temp.sw('money_history', 'yes');
select pg_temp.check('unknown switch value = off', pg_temp.ctx(pg_temp.u(1)) = '{"on": false}'::jsonb);
select pg_temp.sw('money_history', 'off');

-- Grants: anon cannot call it at all; the helper is not callable by borrowers.
select pg_temp.check('anon has no execute', not has_function_privilege('anon', 'public.money_history_context(uuid)', 'execute'));
select pg_temp.check('authenticated can execute', has_function_privilege('authenticated', 'public.money_history_context(uuid)', 'execute'));
select pg_temp.check('helper hidden from authenticated', not has_function_privilege('authenticated', 'app_private.money_history_on(uuid)', 'execute'));

select * from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, the tables the
-- function reads (only the columns it uses), and admin_users + is_moodeng_admin as in 20260505230000.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create schema if not exists auth;
grant usage on schema auth to anon, authenticated;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create schema if not exists app_private;
grant usage on schema app_private to anon, authenticated;
alter default privileges in schema app_private grant all on functions to anon, authenticated;
create table public.users (id uuid primary key, wallet_address text);
create table public.loans (
  id uuid primary key, borrower_user_id uuid, lender_wallet text, vault_address text, hash text[] default '{}',
  interest_return_hash text, created_at timestamptz default now()
);
create table public.withdrawals (
  id uuid primary key default gen_random_uuid(), borrower_user_id uuid not null, amount numeric not null, exchange text not null,
  destination_address text not null, tx_hash text not null, created_at timestamptz default now()
);
create table public.stableyard_deposits (
  id text primary key, user_id uuid not null, status text not null, settlement_tx_hash text, created_at timestamptz not null default now()
);
create table public.telegram_bot_settings (key text primary key, value text not null);
create table public.admin_users (user_id uuid primary key, active boolean, role text);
revoke all on public.users, public.loans, public.withdrawals, public.stableyard_deposits, public.telegram_bot_settings, public.admin_users from anon, authenticated;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active = true and au.role in ('owner', 'admin', 'support')) $$;
\endif
