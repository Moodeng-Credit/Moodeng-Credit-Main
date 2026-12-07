-- Behaviour tests for 20261207230000_drop_mimo_api_key, on ONE throwaway database: this file's stand-ins (the \else
-- block), then 20261207220000_mimo_api_key, then the drop migration (twice: it must be safe to re-run), then this file
-- with -v run_tests=1. Expected last line "N/N passed".

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;

select pg_temp.check('public.mimo_api_key() is gone', to_regprocedure('public.mimo_api_key()') is null);
select pg_temp.check('no mimo_api_key function in any schema', not exists (select 1 from pg_proc where proname = 'mimo_api_key'));

select * from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: the roles the add migration grants to and the vault view as a plain table.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
\endif
