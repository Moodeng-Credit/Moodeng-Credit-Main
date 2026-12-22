-- Behaviour tests for 20261223050000_admin_rules_map.sql, on a throwaway database:
--   1. this file (its stand-ins, the \else block)   2. the migration (twice)
--   3. this file with -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.
\if :{?run_tests}
\set ON_ERROR_STOP 1
begin;
create temp table results (name text, ok boolean);
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
insert into public.telegram_bot_settings values ('goal_check', 'on'), ('request_decline', '{"mode":"on"}'), ('bot_token_secret', 'never-show-this');
insert into public.request_declines (user_id, reasons, mode, created_at) values
  (pg_temp.u(1), '{gambling}', 'on', now()), (pg_temp.u(1), '{gambling}', 'on', now() - interval '40 days'), (pg_temp.u(2), '{cash_not_landed}', 'on', now());
select set_config('test.admin', 'yes', true);
insert into results select 'switches come out', public.admin_rules_map() -> 'switches' ->> 'goal_check' = 'on';
insert into results select 'a key that is not on the list never comes out', public.admin_rules_map(array[pg_temp.u(1)])::text not like '%never-show-this%';
insert into results select 'only the people asked for, last 30 days', jsonb_array_length(public.admin_rules_map(array[pg_temp.u(1)]) -> 'declines') = 1;
insert into results select 'nobody asked for: no declines', public.admin_rules_map(null) -> 'declines' = '[]'::jsonb;
select set_config('test.admin', 'no', true);
do $$ begin
  perform public.admin_rules_map();
  insert into results values ('not an admin: refused', false);
exception when insufficient_privilege then insert into results values ('not an admin: refused', true); end $$;
insert into results select 'visitors cannot call it', not has_function_privilege('anon', 'public.admin_rules_map(uuid[])', 'execute');
insert into results select 'signed-in people reach the admin check', has_function_privilege('authenticated', 'public.admin_rules_map(uuid[])', 'execute');
select name from results where not coalesce(ok, false);
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
rollback;
\else
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema private;
create function private.current_user_is_admin() returns boolean language sql stable as $$ select current_setting('test.admin', true) = 'yes' $$;
create table public.telegram_bot_settings (key text primary key, value text);
create table public.request_declines (user_id uuid, reasons text[], mode text, created_at timestamptz);
\endif
