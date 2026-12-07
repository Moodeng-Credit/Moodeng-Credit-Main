-- Behaviour tests for 20261207140000_document_scan_dedupe, on ONE throwaway database: this file's stand-ins (the
-- \else block), then 20261207110000_document_scans, then 20261207140000_document_scan_dedupe (twice: it must be safe
-- to re-run), then this file with -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.sw(p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values ('document_scans', p_value)
  on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Save as the service role.
create or replace function pg_temp.save(p_user uuid, p_origin text, p_hashes text[], p_slot text default 'x') returns uuid language plpgsql as $$
declare r uuid;
begin
  execute 'set role service_role';
  r := public.document_scan_save(p_user, null, p_origin, p_slot, array['u/payslip-1.jpg'], 'payslip', true,
                                 '{"readable": true}'::jsonb, '{}'::jsonb, 'deepseek-flash', 'scan-1', p_hashes);
  reset role;
  return r;
end $$;
create or replace function pg_temp.n() returns bigint language sql as $$ select count(*) from public.document_scans $$;

insert into public.users (id) values (pg_temp.u(1)), (pg_temp.u(2)) on conflict do nothing;

-- Off: still nothing saved, no copy found
select pg_temp.check('off: save returns null', pg_temp.save(pg_temp.u(1), 'income_doc', array['h1']) is null);
select pg_temp.check('off: nothing saved', pg_temp.n() = 0);
select pg_temp.sw('on');

-- The same files twice: one copy, the same id back
create temp table ids (k text primary key, id uuid);
grant all on ids to service_role;
insert into ids values ('first', pg_temp.save(pg_temp.u(1), 'income_doc', array['h1', 'h2']));
select pg_temp.check('on: first save returns an id', (select id from ids where k = 'first') is not null);
select pg_temp.check('same files again: the first id back', pg_temp.save(pg_temp.u(1), 'income_doc', array['h1', 'h2'], 'other slot') = (select id from ids where k = 'first'));
select pg_temp.check('same files in another order: the first id back', pg_temp.save(pg_temp.u(1), 'income_doc', array['h2', 'h1']) = (select id from ids where k = 'first'));
select pg_temp.check('same set with a repeat: the first id back', pg_temp.save(pg_temp.u(1), 'income_doc', array['h2', 'h1', 'h1']) = (select id from ids where k = 'first'));
select pg_temp.check('one copy kept', pg_temp.n() = 1);
select pg_temp.check('the kept copy is the first one (slot unchanged)', (select slot from public.document_scans) = 'x');

-- Not the same: each one saves
select pg_temp.check('a subset saves', pg_temp.save(pg_temp.u(1), 'income_doc', array['h1']) is distinct from (select id from ids where k = 'first'));
select pg_temp.check('a superset saves', pg_temp.save(pg_temp.u(1), 'income_doc', array['h1', 'h2', 'h3']) is distinct from (select id from ids where k = 'first'));
select pg_temp.check('another origin saves', pg_temp.save(pg_temp.u(1), 'proof_request', array['h1', 'h2']) is distinct from (select id from ids where k = 'first'));
select pg_temp.check('another account saves', pg_temp.save(pg_temp.u(2), 'income_doc', array['h1', 'h2']) is distinct from (select id from ids where k = 'first'));
select pg_temp.check('four more rows', pg_temp.n() = 5);
select pg_temp.check('proof_request repeat dedupes too', pg_temp.save(pg_temp.u(1), 'proof_request', array['h2', 'h1']) = (select id from public.document_scans where origin = 'proof_request'));
select pg_temp.check('still five', pg_temp.n() = 5);

-- Null / empty hashes, or no account: never dedupe
select pg_temp.save(pg_temp.u(1), 'statement', null);
select pg_temp.save(pg_temp.u(1), 'statement', null);
select pg_temp.check('null hashes never dedupe', (select count(*) from public.document_scans where origin = 'statement') = 2);
select pg_temp.save(pg_temp.u(1), 'intake_card', '{}');
select pg_temp.save(pg_temp.u(1), 'intake_card', '{}');
select pg_temp.check('empty hashes never dedupe', (select count(*) from public.document_scans where origin = 'intake_card') = 2);
select pg_temp.save(pg_temp.u(1), 'prescreen_grade', array[null, 'h9']::text[]);
select pg_temp.save(pg_temp.u(1), 'prescreen_grade', array[null, 'h9']::text[]);
select pg_temp.check('a null hash in the list never dedupes', (select count(*) from public.document_scans where origin = 'prescreen_grade') = 2);
select pg_temp.save(null, 'prescreen_grade', array['h7']);
select pg_temp.save(null, 'prescreen_grade', array['h7']);
select pg_temp.check('no account never dedupes', (select count(*) from public.document_scans where origin = 'prescreen_grade' and user_id is null) = 2);
-- An older copy without hashes is never matched
select pg_temp.save(pg_temp.u(2), 'proof_request', null);
select pg_temp.check('a later hashed save returns an id', pg_temp.save(pg_temp.u(2), 'proof_request', array['h5']) is not null);
select pg_temp.check('a later hashed save is not matched to a hashless copy',
  (select count(*) from public.document_scans where user_id = pg_temp.u(2) and origin = 'proof_request') = 2);

-- The old checks still hold
do $$ begin
  perform pg_temp.save(pg_temp.u(1), 'somewhere', array['h1']);
  perform pg_temp.check('unknown origin still refused', false);
exception when others then
  perform pg_temp.check('unknown origin still refused', true);
end $$;
select pg_temp.sw('off');
select pg_temp.check('off again: a known copy is not returned', pg_temp.save(pg_temp.u(1), 'income_doc', array['h1', 'h2']) is null);

-- Grants unchanged
select pg_temp.check('anon cannot save', not has_function_privilege('anon', 'public.document_scan_save(uuid, uuid, text, text, text[], text, boolean, jsonb, jsonb, text, text, text[])', 'execute'));
select pg_temp.check('authenticated cannot save', not has_function_privilege('authenticated', 'public.document_scan_save(uuid, uuid, text, text, text[], text, boolean, jsonb, jsonb, text, text, text[])', 'execute'));
select pg_temp.check('service role can save', has_function_privilege('service_role', 'public.document_scan_save(uuid, uuid, text, text, text[], text, boolean, jsonb, jsonb, text, text, text[])', 'execute'));
select pg_temp.check('one function, same signature', (select count(*) from pg_proc where proname = 'document_scan_save') = 1);

select * from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, the settings table,
-- users / pre_screenings / admin_users, and the admin check.
create extension if not exists pgcrypto;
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
grant usage on schema app_private to anon, authenticated, service_role;
alter default privileges in schema app_private grant all on functions to anon, authenticated;
create table public.telegram_bot_settings (key text primary key, value text not null);
revoke all on public.telegram_bot_settings from anon, authenticated;
create table public.users (id uuid primary key);
create table public.pre_screenings (id uuid primary key, user_id uuid references public.users (id) on delete set null);
create table public.admin_users (user_id uuid primary key, active boolean not null default true);
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active) $$;
grant execute on function app_private.is_moodeng_admin() to authenticated;
\endif
