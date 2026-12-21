-- Behaviour tests for 20261207110000_document_scans, on ONE throwaway database: this file's stand-ins (the \else
-- block), then the migration (twice: it must be safe to re-run), then this file with -v run_tests=1.
-- Expected last line "N/N passed". Everyone here is made up.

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
create or replace function pg_temp.save(p_origin text, p_extracted jsonb) returns uuid language plpgsql as $$
declare r uuid;
begin
  execute 'set role service_role';
  r := public.document_scan_save(pg_temp.u(1), pg_temp.u(50), p_origin, 'proof', array['tok/intake-proof-1.jpg'], 'payslip', true,
                                 p_extracted, '{"top_in": []}'::jsonb, 'deepseek-flash', 'scan-1', array['abc']);
  reset role;
  return r;
end $$;
-- Count rows as a signed-in person (null = anonymous visitor).
create or replace function pg_temp.seen(p_as uuid) returns bigint language plpgsql as $$
declare n bigint;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute (case when p_as is null then 'set role anon' else 'set role authenticated' end);
  begin
    select count(*) into n from public.document_scans;
  exception when insufficient_privilege then
    n := -1;
  end;
  reset role;
  return n;
end $$;

insert into public.users (id) values (pg_temp.u(1)), (pg_temp.u(9)) on conflict do nothing;
insert into public.pre_screenings (id, user_id) values (pg_temp.u(50), pg_temp.u(1)) on conflict do nothing;
insert into public.admin_users (user_id) values (pg_temp.u(9)) on conflict do nothing;

-- The setting
select pg_temp.check('setting seeded off', (select value from public.telegram_bot_settings where key = 'document_scans') = 'off');
select pg_temp.check('off: helper false', not app_private.document_scans_on());
select pg_temp.check('off: save returns null', pg_temp.save('intake_card', '{"readable": true}'::jsonb) is null);
select pg_temp.check('off: nothing saved', (select count(*) from public.document_scans) = 0);
select pg_temp.sw('ON');
select pg_temp.check('only exactly on counts (ON)', not app_private.document_scans_on());
select pg_temp.sw(' on');
select pg_temp.check('only exactly on counts ( on)', not app_private.document_scans_on());
select pg_temp.sw('on');
select pg_temp.check('on: helper true', app_private.document_scans_on());

-- Saving
select pg_temp.check('on: save returns an id', pg_temp.save('intake_card', '{"readable": true, "transactions": [{"amount": 8400}]}'::jsonb) is not null);
select pg_temp.check('on: one row', (select count(*) from public.document_scans) = 1);
select pg_temp.check('row keeps the whole copy',
  (select extracted -> 'transactions' -> 0 ->> 'amount' from public.document_scans limit 1) = '8400');
select pg_temp.check('row keeps facts, paths, model', (select facts ? 'top_in' and paths = array['tok/intake-proof-1.jpg'] and model = 'deepseek-flash' from public.document_scans limit 1));
do $$ begin
  perform pg_temp.save('somewhere', '{}'::jsonb);
  perform pg_temp.check('unknown origin refused', false);
exception when others then
  perform pg_temp.check('unknown origin refused', true);
end $$;
do $$ begin
  perform pg_temp.save('statement', '[1, 2]'::jsonb);
  perform pg_temp.check('non-object refused', false);
exception when others then
  perform pg_temp.check('non-object refused', true);
end $$;
do $$ begin
  perform pg_temp.save('statement', jsonb_build_object('blob', (select string_agg(md5(i::text), '') from generate_series(1, 80000) i)));
  perform pg_temp.check('over 2 MB refused', false);
exception when others then
  perform pg_temp.check('over 2 MB refused', true);
end $$;
select pg_temp.check('refused saves left no row', (select count(*) from public.document_scans) = 1);

-- Who can read
select pg_temp.check('admin reads it', pg_temp.seen(pg_temp.u(9)) = 1);
select pg_temp.check('the borrower sees nothing', pg_temp.seen(pg_temp.u(1)) = 0);
select pg_temp.check('a visitor cannot read', pg_temp.seen(null) = -1);

-- Grants
select pg_temp.check('anon cannot save', not has_function_privilege('anon', 'public.document_scan_save(uuid, uuid, text, text, text[], text, boolean, jsonb, jsonb, text, text, text[])', 'execute'));
select pg_temp.check('authenticated cannot save', not has_function_privilege('authenticated', 'public.document_scan_save(uuid, uuid, text, text, text[], text, boolean, jsonb, jsonb, text, text, text[])', 'execute'));
select pg_temp.check('service role can save', has_function_privilege('service_role', 'public.document_scan_save(uuid, uuid, text, text, text[], text, boolean, jsonb, jsonb, text, text, text[])', 'execute'));
select pg_temp.check('helper hidden from authenticated', not has_function_privilege('authenticated', 'app_private.document_scans_on()', 'execute'));
select pg_temp.check('authenticated cannot insert', not has_table_privilege('authenticated', 'public.document_scans', 'insert'));

-- Cascade: a deleted account takes its copies with it
delete from public.users where id = pg_temp.u(1);
select pg_temp.check('account delete removes copies', (select count(*) from public.document_scans) = 0);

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
