-- Behaviour tests for 20261207210000_image_strips_secret, on ONE throwaway database: this file's stand-ins (the \else
-- block), then the migration (twice: it must be safe to re-run), then this file with -v run_tests=1. Expected last line
-- "N/N passed". The secret value is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;

select pg_temp.check('no secret yet: null', public.image_strips_secret() is null);
insert into vault.decrypted_secrets (name, decrypted_secret) values ('OTHER_SECRET', 'not-this-one'), ('IMAGE_STRIPS_SECRET', 'made-up-test-value');
select pg_temp.check('reads the vault secret by name', public.image_strips_secret() = 'made-up-test-value');
select pg_temp.check('service role can call it', has_function_privilege('service_role', 'public.image_strips_secret()', 'execute'));
select pg_temp.check('anon cannot call it', not has_function_privilege('anon', 'public.image_strips_secret()', 'execute'));
select pg_temp.check('a signed-in person cannot call it', not has_function_privilege('authenticated', 'public.image_strips_secret()', 'execute'));
select pg_temp.check('public cannot call it', not exists (
  select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.image_strips_secret()'::regprocedure and a.grantee = 0));
select pg_temp.check('security definer with an empty search_path', exists (
  select 1 from pg_proc where oid = 'public.image_strips_secret()'::regprocedure and prosecdef and proconfig @> array['search_path=""']));

select * from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants (functions granted to everyone, which the migration must
-- take back) and the vault view as a plain table.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create schema if not exists vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
\endif
