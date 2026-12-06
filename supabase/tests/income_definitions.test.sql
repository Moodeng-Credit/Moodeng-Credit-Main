-- Behaviour tests for 20261207130000_income_definitions, on ONE throwaway database: this file's stand-ins (the
-- \else block), then the migration (twice: it must be safe to re-run), then this file with -v run_tests=1.
-- Expected last line "N/N passed". The values the edge functions treat as on are checked in
-- supabase/functions/_shared/incomeDefinitions.test.ts (only exactly 'on').

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;

select pg_temp.check('setting seeded off', (select value from public.telegram_bot_settings where key = 'income_definitions') = 'off');
select pg_temp.check('exactly one row', (select count(*) from public.telegram_bot_settings where key = 'income_definitions') = 1);
select pg_temp.check('other settings untouched', (select value from public.telegram_bot_settings where key = 'document_scans') = 'on');
select pg_temp.check('borrowers cannot read it', not has_table_privilege('authenticated', 'public.telegram_bot_settings', 'select'));
select pg_temp.check('visitors cannot read it', not has_table_privilege('anon', 'public.telegram_bot_settings', 'select'));

-- Re-running keeps a value the team set.
update public.telegram_bot_settings set value = 'on' where key = 'income_definitions';
insert into public.telegram_bot_settings (key, value) values ('income_definitions', 'off') on conflict (key) do nothing;
select pg_temp.check('re-run keeps on', (select value from public.telegram_bot_settings where key = 'income_definitions') = 'on');

select * from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: roles, the settings table (no borrower grants, as in production) and one other setting.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create table public.telegram_bot_settings (key text primary key, value text not null);
revoke all on public.telegram_bot_settings from anon, authenticated;
insert into public.telegram_bot_settings (key, value) values ('document_scans', 'on');
\endif
