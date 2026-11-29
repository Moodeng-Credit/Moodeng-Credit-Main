-- Behaviour tests for migration 20261129210000_repeat_loan_observe.sql (why-now answers, check-ins,
-- would-auto-approve verdicts): RLS + ownership of the new tables and RPCs.
--
-- Run against a THROWAWAY Postgres database only (never production). Part 1 creates minimal stand-ins
-- for the Supabase pieces the migration needs (roles with Supabase's default grants, auth.uid(),
-- private.current_user_is_admin(), loans, telegram_bot_settings), then apply the migration yourself:
--
--   psql -d t -f supabase/tests/repeat_loan_observe.test.sql
--   psql -d t -f supabase/migrations/20261129210000_repeat_loan_observe.sql
--   psql -d t -v run_tests=1 -f supabase/tests/repeat_loan_observe.test.sql
--
-- Expected final line: "N/N passed".

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$
  select ('11111111-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Runs a statement as `authenticated` with the given user, records whether it failed and the error.
create temp table tries (name text, failed boolean, err text, val text);
grant all on tries to authenticated, anon;
create or replace function pg_temp.try(p_name text, p_user uuid, p_sql text, p_role text default 'authenticated') returns void language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(p_user);
  execute format('set local role %I', p_role);
  begin
    execute p_sql into v;
    reset role;
    insert into tries values (p_name, false, null, v);
  exception when others then
    reset role;
    insert into tries values (p_name, true, sqlerrm, null);
  end;
  perform pg_temp.as_user(null);
end $$;

-- borrower 1 owns request l(1) (Requested) and a repaid loan l(2) (paid 3h ago); borrower 2 owns l(3).
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, repaid_at, updated_at) values
  (pg_temp.l(1), pg_temp.u(1), 'Requested', null, null, now()),
  (pg_temp.l(2), pg_temp.u(1), 'Lent', 'Paid', now() - interval '3 hours', now()),
  (pg_temp.l(3), pg_temp.u(2), 'Requested', null, null, now()),
  (pg_temp.l(4), pg_temp.u(1), 'Lent', 'Paid', now() - interval '20 days', now() - interval '20 days');

begin;
-- ── save_loan_request_context ownership + validation ─────────────────────────────────────────────
select pg_temp.try('owner saves', pg_temp.u(1), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000001', 'salary_delayed', '  paid late this month ', null)::text$q$);
select pg_temp.try('other user cannot save on someone else''s request', pg_temp.u(2), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000001', 'emergency', null, null)::text$q$);
select pg_temp.try('no user cannot save', null, $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000003', 'emergency', null, null)::text$q$);
select pg_temp.try('anon cannot call', pg_temp.u(2), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000003', 'emergency', null, null)::text$q$, 'anon');
select pg_temp.try('not an open request (Lent)', pg_temp.u(1), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000002', 'emergency', null, null)::text$q$);
select pg_temp.try('unknown category refused', pg_temp.u(2), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000003', 'party', null, null)::text$q$);
select pg_temp.try('201-char note refused', pg_temp.u(2), format($q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000003', 'emergency', %L, null)::text$q$, repeat('x', 201)));
select pg_temp.try('photo outside own folder refused', pg_temp.u(2), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000003', 'emergency', null, '00000000-0000-0000-0000-000000000001/why-now/a.jpg')::text$q$);
select pg_temp.try('photo path with .. refused', pg_temp.u(2), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000003', 'emergency', null, '00000000-0000-0000-0000-000000000002/why-now/../x.jpg')::text$q$);
select pg_temp.try('own photo accepted', pg_temp.u(2), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000003', 'bills_due', null, '00000000-0000-0000-0000-000000000002/why-now/b.jpg')::text$q$);
select pg_temp.try('second answer for same loan is ignored, not an error', pg_temp.u(1), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000001', 'emergency', null, null)::text$q$);
select pg_temp.try('second call adds the photo', pg_temp.u(1), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000001', 'emergency', null, '00000000-0000-0000-0000-000000000001/why-now/p1.jpg')::text$q$);
select pg_temp.try('third call cannot replace the photo', pg_temp.u(1), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000001', 'emergency', null, '00000000-0000-0000-0000-000000000001/why-now/p2.jpg')::text$q$);
commit;

insert into results select 'owner saves their answer', not failed, err from tries where name = 'owner saves';
insert into results select 'note trimmed, user_id = caller', (select note = 'paid late this month' and user_id = pg_temp.u(1) and category = 'salary_delayed' from public.loan_request_context where loan_id = pg_temp.l(1)), null;
insert into results select name, failed and err ilike '%not your request%', err from tries where name in ('other user cannot save on someone else''s request', 'not an open request (Lent)');
insert into results select name, failed and err ilike '%sign in%', err from tries where name = 'no user cannot save';
insert into results select name, failed and err ilike '%permission denied%', err from tries where name = 'anon cannot call';
insert into results select name, failed, err from tries where name in ('unknown category refused', '201-char note refused', 'photo outside own folder refused', 'photo path with .. refused');
insert into results select name, not failed, err from tries where name in ('own photo accepted', 'second answer for same loan is ignored, not an error');
insert into results select 'photo added once, answer and note unchanged',
  (select photo_path = '00000000-0000-0000-0000-000000000001/why-now/p1.jpg' and category = 'salary_delayed' and note = 'paid late this month'
     from public.loan_request_context where loan_id = pg_temp.l(1)), null;
insert into results select 'first answer kept', (select category from public.loan_request_context where loan_id = pg_temp.l(1)) = 'salary_delayed', null;

-- ── RLS: owner reads own context only; nobody reads the service-role tables ──────────────────────
truncate tries;
insert into public.repay_next_loan_reads (loan_id, user_id, verdict) values (pg_temp.l(2), pg_temp.u(1), 'ready');
insert into public.repeat_autofund_verdicts (loan_id, user_id, mode, eligible, reasons) values (pg_temp.l(1), pg_temp.u(1), 'observe', false, '["x"]');
insert into public.repay_check_ins (user_id, loan_id, answer) values (pg_temp.u(1), pg_temp.l(2), 2);
insert into public.loan_timing_flags (user_id, kind) values (pg_temp.u(1), 'early');
begin;
select pg_temp.try('owner sees own context', pg_temp.u(1), $q$select count(*)::text from public.loan_request_context$q$);
select pg_temp.try('other borrower / lender sees none of it', pg_temp.u(2), $q$select string_agg(user_id::text, ',') from public.loan_request_context where user_id <> '00000000-0000-0000-0000-000000000002'$q$);
select pg_temp.try('borrower cannot insert context directly', pg_temp.u(2), $q$insert into public.loan_request_context (loan_id, user_id, category) values ('11111111-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000002', 'emergency') returning 'x'$q$);
select pg_temp.try('borrower cannot update context', pg_temp.u(1), $q$update public.loan_request_context set note = 'changed' returning 'x'$q$);
select pg_temp.try('anon cannot read context', null, $q$select count(*)::text from public.loan_request_context$q$, 'anon');
select pg_temp.try('reads hidden', pg_temp.u(1), $q$select count(*)::text from public.repay_next_loan_reads$q$);
select pg_temp.try('verdicts hidden', pg_temp.u(1), $q$select count(*)::text from public.repeat_autofund_verdicts$q$);
select pg_temp.try('check-ins hidden', pg_temp.u(1), $q$select count(*)::text from public.repay_check_ins$q$);
select pg_temp.try('timing flags hidden', pg_temp.u(1), $q$select count(*)::text from public.loan_timing_flags$q$);
select pg_temp.try('anon reads hidden', null, $q$select count(*)::text from public.repay_next_loan_reads$q$, 'anon');
commit;
insert into results select 'owner sees exactly their 1 row', not failed and val = '1', coalesce(err, val) from tries where name = 'owner sees own context';
insert into results select 'other user sees no one else''s answers', not failed and val is null, coalesce(err, val) from tries where name = 'other borrower / lender sees none of it';
insert into results select name, failed and err ilike '%permission denied%', err from tries
  where name in ('borrower cannot insert context directly', 'borrower cannot update context', 'anon cannot read context', 'reads hidden', 'verdicts hidden', 'check-ins hidden', 'timing flags hidden', 'anon reads hidden');

-- ── why_now_card_state: switch off by default, then repaid-within-48h ────────────────────────────
truncate tries;
begin;
select pg_temp.try('card: switch missing', pg_temp.u(1), $q$select public.why_now_card_state()::text$q$);
commit;
insert into public.telegram_bot_settings (key, value) values ('why_now_card', 'observe');
begin;
select pg_temp.try('card: odd value', pg_temp.u(1), $q$select public.why_now_card_state()::text$q$);
commit;
update public.telegram_bot_settings set value = ' ON ' where key = 'why_now_card';
begin;
select pg_temp.try('card: on + repaid 3h ago', pg_temp.u(1), $q$select public.why_now_card_state()::text$q$);
select pg_temp.try('card: on, nothing repaid recently', pg_temp.u(2), $q$select public.why_now_card_state()::text$q$);
select pg_temp.try('card: anon', null, $q$select public.why_now_card_state()::text$q$, 'anon');
commit;
update public.loans set refunded_at = now() where id = pg_temp.l(2);
begin;
select pg_temp.try('card: refunded loan does not count', pg_temp.u(1), $q$select public.why_now_card_state()::text$q$);
commit;
update public.loans set refunded_at = null where id = pg_temp.l(2);
insert into results select name, not failed and val = 'false', coalesce(err, val) from tries
  where name in ('card: switch missing', 'card: odd value', 'card: on, nothing repaid recently', 'card: refunded loan does not count');
insert into results select name, not failed and val = 'true', coalesce(err, val) from tries where name = 'card: on + repaid 3h ago';
insert into results select name, failed and err ilike '%permission denied%', err from tries where name = 'card: anon';

-- ── admin_user_auto_signals: admins only ──────────────────────────────────────────────────────────
truncate tries;
begin;
select pg_temp.try('admin rpc: borrower refused', pg_temp.u(1), $q$select public.admin_user_auto_signals('00000000-0000-0000-0000-000000000001')::text$q$);
select pg_temp.try('admin rpc: admin', pg_temp.u(99), $q$select public.admin_user_auto_signals('00000000-0000-0000-0000-000000000001')::text$q$);
select pg_temp.try('admin rpc: anon', null, $q$select public.admin_user_auto_signals('00000000-0000-0000-0000-000000000001')::text$q$, 'anon');
commit;
insert into results select name, failed and err ilike '%admins only%', err from tries where name = 'admin rpc: borrower refused';
insert into results select name, failed and err ilike '%permission denied%', err from tries where name = 'admin rpc: anon';
insert into results select 'admin sees why-now, check-ins and verdicts',
  not failed and jsonb_array_length(val::jsonb -> 'why_now') = 1 and (val::jsonb -> 'why_now' -> 0 ->> 'category') = 'salary_delayed'
  and jsonb_array_length(val::jsonb -> 'check_ins') = 1 and jsonb_array_length(val::jsonb -> 'verdicts') = 1
  and (val::jsonb -> 'why_now' -> 0 ->> 'photo_path') = '00000000-0000-0000-0000-000000000001/why-now/p1.jpg',
  coalesce(err, val) from tries where name = 'admin rpc: admin';

-- ── "Why now?" follow-up to the team card (private.why_now_followup → action 'why_now') ───────────
truncate tries;
select pg_temp.try('follow-up: borrower cannot call it', pg_temp.u(1), $q$select private.why_now_followup('11111111-0000-0000-0000-000000000001')::text$q$);
select pg_temp.try('card ids hidden', pg_temp.u(1), $q$select count(*)::text from public.loan_request_cards$q$);
select pg_temp.try('card ids hidden from anon', null, $q$select count(*)::text from public.loan_request_cards$q$, 'anon');
-- Stand-in that records each call instead of pg_net (the grants on the real one stay as the migration set them).
create table public.followup_calls (loan_id uuid);
create or replace function private.why_now_followup(p_loan_id uuid) returns void language plpgsql security definer set search_path to '' as $$
begin insert into public.followup_calls (loan_id) values (p_loan_id); end $$;
insert into public.loans (id, borrower_user_id, loan_status) values
  (pg_temp.l(5), pg_temp.u(1), 'Requested'), (pg_temp.l(6), pg_temp.u(1), 'Requested'), (pg_temp.l(7), pg_temp.u(1), 'Requested');
-- the switch is ' ON ' here (set above)
begin;
select pg_temp.try('follow-up: on, first answer', pg_temp.u(1), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000005', 'emergency', 'roof', null)::text$q$);
select pg_temp.try('follow-up: on, photo added after', pg_temp.u(1), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000005', 'emergency', null, '00000000-0000-0000-0000-000000000001/why-now/r.jpg')::text$q$);
commit;
update public.telegram_bot_settings set value = 'off' where key = 'why_now_card';
begin;
select pg_temp.try('follow-up: off', pg_temp.u(1), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000006', 'bills_due', null, null)::text$q$);
commit;
update public.telegram_bot_settings set value = 'on' where key = 'why_now_card';
create or replace function private.why_now_followup(p_loan_id uuid) returns void language plpgsql security definer set search_path to '' as $$
begin raise exception 'pg_net is down'; end $$;
begin;
select pg_temp.try('follow-up: failing call', pg_temp.u(1), $q$select public.save_loan_request_context('11111111-0000-0000-0000-000000000007', 'keep_building', null, null)::text$q$);
commit;
insert into results select name, failed and err ilike '%permission denied%', err from tries
  where name in ('follow-up: borrower cannot call it', 'card ids hidden', 'card ids hidden from anon');
insert into results select 'switch on: the first answer calls the follow-up once (not again for the photo)',
  (select count(*) from public.followup_calls where loan_id = pg_temp.l(5)) = 1
  and (select bool_and(not failed) from tries where name in ('follow-up: on, first answer', 'follow-up: on, photo added after')), null;
insert into results select 'switch off: answer saved, no follow-up',
  (select count(*) from public.followup_calls where loan_id = pg_temp.l(6)) = 0
  and exists (select 1 from public.loan_request_context where loan_id = pg_temp.l(6)), null;
insert into results select 'a failing follow-up never blocks the save',
  not failed and exists (select 1 from public.loan_request_context where loan_id = pg_temp.l(7)), coalesce(err, val)
  from tries where name = 'follow-up: failing call';
insert into results select 'the real follow-up is SECURITY DEFINER, not executable by anon/authenticated',
  not has_function_privilege('authenticated', 'private.why_now_followup(uuid)', 'execute')
  and not has_function_privilege('anon', 'private.why_now_followup(uuid)', 'execute'), null;

-- ── Migration applies twice ──────────────────────────────────────────────────────────────────────
insert into results select 'every new function has search_path set to empty',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname in ('save_loan_request_context', 'why_now_card_state', 'admin_user_auto_signals')
                and not ('search_path=""' = any (coalesce(p.proconfig, '{}')))), null;
insert into results select 'no trigger on loans was added', not exists (select 1 from pg_trigger where tgrelid = 'public.loans'::regclass and not tgisinternal), null;

select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants (anon/authenticated get everything new
-- in public, functions are executable by PUBLIC), so the migration's revokes are what's tested.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
create schema if not exists auth;
grant usage on schema auth to anon, authenticated;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create schema if not exists private;
-- Admin = the test user ...0099.
create or replace function private.current_user_is_admin() returns boolean language sql stable as $$
  select auth.uid() = '00000000-0000-0000-0000-000000000099'::uuid $$;
grant usage on schema private to anon, authenticated;
grant execute on function private.current_user_is_admin() to anon, authenticated;
create table public.loans (
  id uuid primary key, borrower_user_id uuid, loan_status text, repayment_status text,
  repaid_at timestamptz, updated_at timestamptz default now(), refunded_at timestamptz
);
create table public.telegram_bot_settings (key text primary key, value text not null);
-- What Supabase's tables look like to a borrower: they can read loans (RLS elsewhere), not settings.
revoke all on public.telegram_bot_settings from anon, authenticated;
\endif
