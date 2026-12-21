-- Behaviour tests for 20261214130000_raise_needs_proof, on ONE throwaway database: this file's stand-ins (the \else
-- block), then the migration (twice: it must be safe to re-run), then this file with -v run_tests=1.
-- Expected last line "N/N passed". Everyone here is made up.
-- The stand-ins of grant_raise_at / claim_limit_increase_at / my_limit_claims are small copies of what the
-- real ones do (a waiting row or the limit at once; everything waiting onto the limit; the total).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.sw(p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values ('raise_needs_proof', p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.cs(n int) returns numeric language sql as $$ select cs from public.users where id = pg_temp.u(n) $$;
create or replace function pg_temp.mine(p_as uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.my_limit_claims();
  reset role;
  return r;
end $$;
create or replace function pg_temp.claim(p_as uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.claim_limit_increase();
  reset role;
  return r;
end $$;

select pg_temp.check('the switch was written on', (select value from public.telegram_bot_settings where key = 'raise_needs_proof') = 'on');
select pg_temp.check('the old functions are kept as *_core',
  to_regprocedure('app_private.grant_raise_core_at(uuid,numeric,text,uuid,timestamptz,boolean)') is not null
  and to_regprocedure('app_private.claim_limit_increase_core_at(uuid,uuid,timestamptz)') is not null
  and to_regprocedure('app_private.my_limit_claims_core()') is not null
  and to_regprocedure('public.my_limit_claims_core()') is null);
select pg_temp.check('a borrower cannot call the inner functions',
  not has_function_privilege('authenticated', 'app_private.raise_proof_state(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.my_limit_claims_core()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.grant_raise_at(uuid,numeric,text,uuid,timestamptz,boolean)', 'execute')
  and not has_function_privilege('anon', 'public.my_limit_claims()', 'execute')
  and has_function_privilege('authenticated', 'public.my_limit_claims()', 'execute'));

-- 1: no proof, a tier borrower (their raises were claims already)
select pg_temp.check('1 no proof: send', app_private.raise_proof_state(pg_temp.u(1)) = 'send');
select pg_temp.check('1 a raise is written waiting', app_private.grant_raise_at(pg_temp.u(1), 2, 'step', null, now(), true) is not null and pg_temp.cs(1) = 15);
select pg_temp.check('1 the card is told: send', pg_temp.mine(pg_temp.u(1)) @> '{"total": 2, "proof": "send"}'::jsonb, pg_temp.mine(pg_temp.u(1))::text);
select pg_temp.check('1 claim refused, nothing lost',
  pg_temp.claim(pg_temp.u(1)) = '{"claimed": 0, "new_limit": 15, "remaining": 2, "waiting": true, "reason": "proof", "proof": "send"}'::jsonb
  and pg_temp.cs(1) = 15, pg_temp.claim(pg_temp.u(1))::text);
-- a document still being read
insert into public.income_documents (user_id, status) values (pg_temp.u(1), 'processing');
select pg_temp.check('1 being read: checking', app_private.raise_proof_state(pg_temp.u(1)) = 'checking' and (pg_temp.claim(pg_temp.u(1)) ->> 'proof') = 'checking' and pg_temp.cs(1) = 15);
-- read: a wrong paper, a resend, a declined one are not proof
update public.income_documents set status = 'done', doc_type = 'other' where user_id = pg_temp.u(1);
select pg_temp.check('1 an "other" paper: send', app_private.raise_proof_state(pg_temp.u(1)) = 'send');
update public.income_documents set doc_type = 'payslip', verdict = 'resend' where user_id = pg_temp.u(1);
select pg_temp.check('1 a resend: send', app_private.raise_proof_state(pg_temp.u(1)) = 'send');
update public.income_documents set verdict = 'needs_review', decision = 'declined' where user_id = pg_temp.u(1);
select pg_temp.check('1 declined by the team: send', app_private.raise_proof_state(pg_temp.u(1)) = 'send');
update public.income_documents set decision = null, created_at = now() - interval '91 days' where user_id = pg_temp.u(1);
select pg_temp.check('1 a readable paper from 91 days ago: send', app_private.raise_proof_state(pg_temp.u(1)) = 'send');
update public.income_documents set created_at = now() - interval '89 days' where user_id = pg_temp.u(1);
select pg_temp.check('1 a readable paper: ok, and the card says so', app_private.raise_proof_state(pg_temp.u(1)) = 'ok' and (pg_temp.mine(pg_temp.u(1)) ->> 'proof') = 'ok');
select pg_temp.check('1 now the claim lands', pg_temp.claim(pg_temp.u(1)) @> '{"claimed": 2, "new_limit": 17, "remaining": 0}'::jsonb and pg_temp.cs(1) = 17);
select pg_temp.check('1 nothing waiting: no proof word', not (pg_temp.mine(pg_temp.u(1)) ? 'proof') and (pg_temp.mine(pg_temp.u(1)) ->> 'total')::numeric = 0);

-- 2: a legacy joiner (raises went straight onto the limit), no proof
select pg_temp.check('2 legacy, no proof: the raise WAITS instead of landing',
  app_private.grant_raise_at(pg_temp.u(2), 10, 'step', null, now(), false) is not null and pg_temp.cs(2) = 15);
select pg_temp.check('2 claim refused', (pg_temp.claim(pg_temp.u(2)) ->> 'reason') = 'proof' and pg_temp.cs(2) = 15);
-- statements: thin is not proof, 14 days is
insert into public.borrower_statements (user_id, status, days_covered, submitted_at) values (pg_temp.u(2), 'complete', 13, now());
select pg_temp.check('2 a 13-day statement: send', app_private.raise_proof_state(pg_temp.u(2)) = 'send');
update public.borrower_statements set days_covered = 14, status = 'open' where user_id = pg_temp.u(2);
select pg_temp.check('2 not submitted: send', app_private.raise_proof_state(pg_temp.u(2)) = 'send');
update public.borrower_statements set status = 'partial' where user_id = pg_temp.u(2);
select pg_temp.check('2 a 14-day statement: ok, the claim lands', app_private.raise_proof_state(pg_temp.u(2)) = 'ok'
  and (pg_temp.claim(pg_temp.u(2)) ->> 'claimed')::numeric = 10 and pg_temp.cs(2) = 25);
select pg_temp.check('2 legacy WITH proof: straight onto the limit, as before',
  app_private.grant_raise_at(pg_temp.u(2), 10, 'step', null, now(), false) is null and pg_temp.cs(2) = 35);

-- 3: team-approved proof (has_income_proof); 4: Indonesia (exempt)
select pg_temp.check('3 has_income_proof: ok', app_private.raise_proof_state(pg_temp.u(3)) = 'ok'
  and app_private.grant_raise_at(pg_temp.u(3), 3, 'spin', null, now(), false) is null and pg_temp.cs(3) = 18);
select pg_temp.check('4 Indonesia: ok without any proof', app_private.raise_proof_state(pg_temp.u(4)) = 'ok'
  and app_private.grant_raise_at(pg_temp.u(4), 5, 'step', null, now(), false) is null and pg_temp.cs(4) = 20);

-- 5: the switch off = exactly as before; a raise held while it was on becomes claimable
select pg_temp.check('5 on: held', app_private.grant_raise_at(pg_temp.u(5), 1, 'repay', null, now(), false) is not null and pg_temp.cs(5) = 15);
select pg_temp.sw('off');
select pg_temp.check('5 off: ok', app_private.raise_proof_state(pg_temp.u(5)) = 'ok' and (pg_temp.mine(pg_temp.u(5)) ->> 'proof') = 'ok');
select pg_temp.check('5 off: a new raise lands at once', app_private.grant_raise_at(pg_temp.u(5), 1, 'repay', null, now(), false) is null and pg_temp.cs(5) = 16);
select pg_temp.check('5 off: the held one can be claimed', (pg_temp.claim(pg_temp.u(5)) ->> 'claimed')::numeric = 1 and pg_temp.cs(5) = 17);
select pg_temp.sw('anything else');
select pg_temp.check('5 a strange value = off', app_private.raise_proof_state(pg_temp.u(5)) = 'ok');
select pg_temp.sw('on');

-- 6: the check itself breaks -> ok (fail open), nothing raises
select pg_temp.check('6 a broken check answers ok', app_private.raise_proof_state(pg_temp.u(6)) = 'ok'
  and app_private.grant_raise_at(pg_temp.u(6), 1, 'repay', null, now(), false) is null and pg_temp.cs(6) = 16);
-- nobody / nothing
select pg_temp.check('no user: ok and null', app_private.raise_proof_state(null) = 'ok' and pg_temp.mine(null) is null);
select pg_temp.check('nothing waiting and no proof: the claim answers as before', pg_temp.claim(pg_temp.u(7)) = '{"claimed": 0, "new_limit": 15, "remaining": 0}'::jsonb);

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create schema if not exists app_private;
grant usage on schema app_private to anon, authenticated, service_role;
alter default privileges in schema app_private grant all on functions to anon, authenticated;
create table public.telegram_bot_settings (key text primary key, value text not null);
revoke all on public.telegram_bot_settings from anon, authenticated;
insert into public.telegram_bot_settings values ('limit_claims', 'on');
create table public.users (id uuid primary key, cs numeric not null default 15, market text);
insert into public.users (id, market)
select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, case when n = 4 then 'ID' end from generate_series(1, 7) n;
create table public.income_documents (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null default 'pending',
  doc_type text, decision text, verdict text, extracted jsonb, metrics jsonb, created_at timestamptz not null default now());
revoke all on public.income_documents from anon, authenticated;
create table public.borrower_statements (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null default 'open',
  days_covered smallint, submitted_at timestamptz, created_at timestamptz not null default now());
revoke all on public.borrower_statements from anon, authenticated;
create table public.limit_claims (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, amount numeric not null, source text, ref uuid,
  earned_at timestamptz not null, claimed_at timestamptz, claimed_amount numeric not null default 0);
revoke all on public.limit_claims from anon, authenticated;
create function app_private.effective_limit(p numeric) returns numeric language sql immutable as $$ select coalesce(p, 15) $$;
create function app_private.is_id_exempt(p_user uuid) returns boolean language sql stable as $$
  select exists (select 1 from public.users u where u.id = p_user and u.market = 'ID') $$;
-- user 3 has team-approved proof; user 6's check breaks
create function app_private.has_income_proof(p_user uuid) returns boolean language plpgsql stable as $$
begin
  if p_user = '00000000-0000-0000-0000-000000000006' then raise exception 'boom'; end if;
  return p_user = '00000000-0000-0000-0000-000000000003';
end $$;
create function app_private.pending_claims(p_user uuid) returns numeric language sql stable security definer set search_path to '' as $$
  select coalesce((select sum(c.amount - c.claimed_amount) from public.limit_claims c where c.user_id = p_user and c.claimed_at is null), 0) $$;
create function app_private.grant_raise_at(p_user uuid, p_amount numeric, p_source text, p_ref uuid, p_now timestamptz, p_claimable boolean)
returns uuid language plpgsql security definer set search_path to '' as $$
declare v_id uuid;
begin
  if coalesce(p_claimable, false) and (select value from public.telegram_bot_settings where key = 'limit_claims') = 'on' then
    insert into public.limit_claims (user_id, amount, source, ref, earned_at) values (p_user, p_amount, p_source, p_ref, p_now) returning id into v_id;
    return v_id;
  end if;
  update public.users set cs = cs + p_amount where id = p_user;
  return null;
end $$;
create function app_private.claim_limit_increase_at(p_user uuid, p_id uuid, p_now timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_sum numeric; v_cs numeric;
begin
  select coalesce(sum(amount - claimed_amount), 0) into v_sum from public.limit_claims where user_id = p_user and claimed_at is null;
  update public.limit_claims set claimed_amount = amount, claimed_at = p_now where user_id = p_user and claimed_at is null;
  update public.users set cs = cs + v_sum where id = p_user returning cs into v_cs;
  return jsonb_build_object('claimed', v_sum, 'new_limit', v_cs, 'remaining', 0);
end $$;
create function public.claim_limit_increase(p_id uuid default null) returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  return app_private.claim_limit_increase_at(auth.uid(), p_id, now());
end $$;
create function public.my_limit_claims() returns jsonb language sql stable security definer set search_path to '' as $$
  select case when auth.uid() is null then null else jsonb_build_object('total', app_private.pending_claims(auth.uid()), 'banked', 0, 'items', '[]'::jsonb) end $$;
revoke all on function public.my_limit_claims() from public, anon;
grant execute on function public.my_limit_claims() to authenticated;
\endif
