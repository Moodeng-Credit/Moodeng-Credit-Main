-- Behaviour tests for 20261201233000_card_switches, 20261215110000_raise_amount_hidden and
-- 20261224160000_ask_early_off, on ONE throwaway
-- database: this file's stand-ins (the \else block), then the three migrations in order (each twice: they must be
-- safe to re-run), then this file with -v run_tests=1.
-- Expected last line "N/N passed". Everyone here is made up.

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
create or replace function pg_temp.ask(p_as uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.card_switches();
  reset role;
  return r;
end $$;

-- Defaults (raise_amount_hidden is written ON: checked, then set off so the older checks read as they did)
select pg_temp.check('raise_amount_hidden is written on, its list empty',
  (select value from public.telegram_bot_settings where key = 'raise_amount_hidden') = 'on'
  and (select value from public.telegram_bot_settings where key = 'raise_amount_hidden_test_user_ids') = '');
select pg_temp.sw('raise_amount_hidden', 'off');
select pg_temp.check('cards_v2 defaults to off', (select value from public.telegram_bot_settings where key = 'cards_v2') = 'off');
select pg_temp.check('which_loan_card defaults to off', (select value from public.telegram_bot_settings where key = 'which_loan_card') = 'off');
select pg_temp.check('test lists default to empty',
  (select count(*) from public.telegram_bot_settings where key in ('cards_v2_test_user_ids', 'which_loan_card_test_user_ids') and value = '') = 2);
select pg_temp.check('off: both false', pg_temp.ask(pg_temp.u(1)) = '{"cards_v2": false, "which_loan_card": false, "raise_amount_hidden": false, "ask_early_off": false}'::jsonb);
select pg_temp.check('no user: both false', pg_temp.ask(null) = '{"cards_v2": false, "which_loan_card": false, "raise_amount_hidden": false, "ask_early_off": false}'::jsonb);

-- Test lists (spaces and letter case ignored)
select pg_temp.sw('cards_v2', 'test');
select pg_temp.sw('cards_v2_test_user_ids', ' ' || upper(pg_temp.u(1)::text) || ' , ' || pg_temp.u(3)::text);
select pg_temp.check('test: listed person gets cards_v2', (pg_temp.ask(pg_temp.u(1)) ->> 'cards_v2')::boolean);
select pg_temp.check('test: which_loan_card stays off', not (pg_temp.ask(pg_temp.u(1)) ->> 'which_loan_card')::boolean);
select pg_temp.check('test: someone else gets nothing', pg_temp.ask(pg_temp.u(2)) = '{"cards_v2": false, "which_loan_card": false, "raise_amount_hidden": false, "ask_early_off": false}'::jsonb);
select pg_temp.sw('which_loan_card', ' TEST ');
select pg_temp.sw('which_loan_card_test_user_ids', pg_temp.u(2)::text);
select pg_temp.check('the two lists are separate', pg_temp.ask(pg_temp.u(2)) = '{"cards_v2": false, "which_loan_card": true, "raise_amount_hidden": false, "ask_early_off": false}'::jsonb);
select pg_temp.check('test with no user: false', pg_temp.ask(null) = '{"cards_v2": false, "which_loan_card": false, "raise_amount_hidden": false, "ask_early_off": false}'::jsonb);

-- On / unknown values
select pg_temp.sw('cards_v2', 'on');
select pg_temp.check('on: everyone signed in', (pg_temp.ask(pg_temp.u(9)) ->> 'cards_v2')::boolean);
select pg_temp.check('on: still nothing without a user', not (pg_temp.ask(null) ->> 'cards_v2')::boolean);
select pg_temp.sw('cards_v2', 'yes');
select pg_temp.check('an unknown value is off', not (pg_temp.ask(pg_temp.u(1)) ->> 'cards_v2')::boolean);
delete from public.telegram_bot_settings where key = 'which_loan_card';
select pg_temp.check('a missing row is off', not (pg_temp.ask(pg_temp.u(2)) ->> 'which_loan_card')::boolean);

-- raise_amount_hidden (20261215110000): the same three values, its own list
select pg_temp.check('raise_amount_hidden off: false', not (pg_temp.ask(pg_temp.u(1)) ->> 'raise_amount_hidden')::boolean);
select pg_temp.sw('raise_amount_hidden', 'test');
select pg_temp.sw('raise_amount_hidden_test_user_ids', pg_temp.u(5)::text);
select pg_temp.check('raise_amount_hidden test: the listed person only',
  (pg_temp.ask(pg_temp.u(5)) ->> 'raise_amount_hidden')::boolean and not (pg_temp.ask(pg_temp.u(1)) ->> 'raise_amount_hidden')::boolean);
select pg_temp.check('raise_amount_hidden test: the other switches are not moved by it',
  not (pg_temp.ask(pg_temp.u(5)) ->> 'cards_v2')::boolean and not (pg_temp.ask(pg_temp.u(5)) ->> 'which_loan_card')::boolean);
select pg_temp.sw('raise_amount_hidden', 'on');
select pg_temp.check('raise_amount_hidden on: everyone signed in, nobody signed out',
  (pg_temp.ask(pg_temp.u(9)) ->> 'raise_amount_hidden')::boolean and not (pg_temp.ask(null) ->> 'raise_amount_hidden')::boolean);
select pg_temp.sw('raise_amount_hidden', 'off');

-- ask_early_off (20261224160000): the same three values, its own list, written off
select pg_temp.check('ask_early_off is written off, its list empty',
  (select value from public.telegram_bot_settings where key = 'ask_early_off') = 'off'
  and (select value from public.telegram_bot_settings where key = 'ask_early_off_test_user_ids') = '');
select pg_temp.sw('ask_early_off', 'test');
select pg_temp.sw('ask_early_off_test_user_ids', pg_temp.u(6)::text);
select pg_temp.check('ask_early_off test: the listed person only',
  (pg_temp.ask(pg_temp.u(6)) ->> 'ask_early_off')::boolean and not (pg_temp.ask(pg_temp.u(1)) ->> 'ask_early_off')::boolean);
select pg_temp.sw('ask_early_off', 'on');
select pg_temp.check('ask_early_off on: everyone signed in, and nothing else moves',
  pg_temp.ask(pg_temp.u(9)) - 'cards_v2' = '{"which_loan_card": false, "raise_amount_hidden": false, "ask_early_off": true}'::jsonb);
select pg_temp.sw('ask_early_off', 'off');

-- The helper only knows its four keys
select pg_temp.sw('money_history', 'on');
select pg_temp.check('helper ignores other keys', not app_private.card_switch_on('money_history', pg_temp.u(1)));

-- Grants
select pg_temp.check('anon cannot call', not has_function_privilege('anon', 'public.card_switches()', 'execute'));
select pg_temp.check('authenticated can call', has_function_privilege('authenticated', 'public.card_switches()', 'execute'));
select pg_temp.check('helper hidden from authenticated', not has_function_privilege('authenticated', 'app_private.card_switch_on(text, uuid)', 'execute'));

-- An error never says "show the amounts": the key is left out, which the app reads as hidden. (Last: it drops the helper.)
drop function app_private.card_switch_on(text, uuid);
select pg_temp.check('error: the cards off, no answer about the amounts',
  pg_temp.ask(pg_temp.u(1)) = '{"cards_v2": false, "which_loan_card": false}'::jsonb);

select * from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, and the settings table.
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
create table public.telegram_bot_settings (key text primary key, value text not null);
revoke all on public.telegram_bot_settings from anon, authenticated;
\endif
