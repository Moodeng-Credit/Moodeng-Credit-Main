-- Behaviour tests for 20261214190000_pay_card (the one-time "Your pay" card), on ONE throwaway database: this file's
-- stand-ins (the \else block), then 20261124230000_about_you_card, 20261214180000_about_family_size, then
-- 20261214190000 (twice: it must be safe to re-run), then this file with -v run_tests=1. Also run it WITHOUT
-- 20261214180000: the dossier patch must work either way. Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.sw(p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values ('pay_card', p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Each save is its own statement, checked by the next one: a row read in the same statement can run first.
create or replace function pg_temp.as_user(p_as uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  begin
    execute p_sql into r;
  exception when others then
    r := 'ERR ' || sqlstate;
  end;
  reset role;
  return r;
end $$;
create or replace function pg_temp.save(p_as uuid, p jsonb) returns text language sql as $$
  select pg_temp.as_user(p_as, format('select public.save_pay_answers(%L::jsonb)', p)) $$;
create or replace function pg_temp.shown(p_as uuid) returns text language sql as $$
  select pg_temp.as_user(p_as, 'select public.pay_card_state()')::jsonb ->> 'show' $$;

\set good '{"gross": 20000, "net": 15000, "loans": ["sss", "coop"], "loan_month": 2500, "months_left": "4to12", "advance": 0, "paluwagan": 500, "remit": 3000}'
\set none '{"gross": 12000, "net": 11000, "loans": [], "loan_month": 0, "months_left": null, "advance": 1000, "paluwagan": 0, "remit": 0}'

-- The card: off by default, on only for people who have not answered
select pg_temp.check('card: switch missing = not shown', pg_temp.shown(pg_temp.u(1)) = 'false');
select pg_temp.sw('maybe');
select pg_temp.check('card: an unexpected switch value = not shown', pg_temp.shown(pg_temp.u(1)) = 'false');
select pg_temp.sw('on');
select pg_temp.check('card: on + no answer = shown', pg_temp.shown(pg_temp.u(1)) = 'true');
select pg_temp.check('card: signed out = not shown', pg_temp.shown(null) = 'false');
select pg_temp.check('card: no users row = not shown', pg_temp.shown(pg_temp.u(99)) = 'false');

-- Bad answers are refused
select pg_temp.check('save: signed out refused', pg_temp.save(null, :'good'::jsonb) = 'ERR 42501');
select pg_temp.check('save: not an object', pg_temp.save(pg_temp.u(1), '[]'::jsonb) = 'ERR 22023');
select pg_temp.check('save: a missing number', pg_temp.save(pg_temp.u(1), :'good'::jsonb - 'remit') = 'ERR 22023');
select pg_temp.check('save: a number as text', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"gross": "20000"}') = 'ERR 22023');
select pg_temp.check('save: not whole pesos', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"remit": 10.5}') = 'ERR 22023');
select pg_temp.check('save: below zero', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"advance": -1}') = 'ERR 22023');
select pg_temp.check('save: too big', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"gross": 2000001}') = 'ERR 22023');
select pg_temp.check('save: more lands than the pay', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"net": 20001}') = 'ERR 22023');
select pg_temp.check('save: no pay', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"gross": 0, "net": 0}') = 'ERR 22023');
select pg_temp.check('save: a loan we do not ask about', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"loans": ["bank"]}') = 'ERR 22023');
select pg_temp.check('save: the same loan twice', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"loans": ["sss", "sss"]}') = 'ERR 22023');
select pg_temp.check('save: loans not a list', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"loans": "sss"}') = 'ERR 22023');
select pg_temp.check('save: a loan with no amount', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"loan_month": 0}') = 'ERR 22023');
select pg_temp.check('save: a loan bigger than the pay', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"loan_month": 20001}') = 'ERR 22023');
select pg_temp.check('save: a loan with no time left', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"months_left": null}') = 'ERR 22023');
select pg_temp.check('save: a time left we do not offer', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"months_left": "soon"}') = 'ERR 22023');
select pg_temp.check('save: no loan but an amount', pg_temp.save(pg_temp.u(1), :'none'::jsonb || '{"loan_month": 500}') = 'ERR 22023');
select pg_temp.check('save: no loan but a time left', pg_temp.save(pg_temp.u(1), :'none'::jsonb || '{"months_left": "lt4"}') = 'ERR 22023');
select pg_temp.check('save: nothing was saved by any of those', (select pay_answers is null and pay_answers_at is null from public.users where id = pg_temp.u(1)));

-- Good answers
select pg_temp.check('save: with loans', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"extra": "dropped"}') = 'true');
select pg_temp.check('save: kept exactly, extra keys dropped',
  (select pay_answers = :'good'::jsonb and pay_answers_at is not null from public.users where id = pg_temp.u(1)));
select pg_temp.check('save: no loans', pg_temp.save(pg_temp.u(2), :'none'::jsonb) = 'true');
select pg_temp.check('save: no loans kept exactly', (select pay_answers = :'none'::jsonb from public.users where id = pg_temp.u(2)));
select pg_temp.check('save: months_left may be left out with no loans', pg_temp.save(pg_temp.u(2), :'none'::jsonb - 'months_left') = 'true');
select pg_temp.check('save: card gone once answered', pg_temp.shown(pg_temp.u(1)) = 'false' and pg_temp.shown(pg_temp.u(3)) = 'true');
select pg_temp.check('save: only their own row changes', (select pay_answers is null from public.users where id = pg_temp.u(3)));
select pg_temp.check('save: no users row = false', pg_temp.save(pg_temp.u(99), :'none'::jsonb) = 'false');

select pg_temp.check('anon cannot execute',
  not has_function_privilege('anon', 'public.save_pay_answers(jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.pay_card_state()', 'execute'));

-- The admin dossier carries the answer (and the patch ran once)
select pg_temp.check('dossier: pay_answers added, the keys around it still there',
  (select (d -> 'pay_answers') = :'good'::jsonb and d ? 'pay_answers_at' and d ? 'about_kids' and d ? 'about_you_at'
   from (select public.admin_user_dossier(pg_temp.u(1)) -> 'user' as d) x));
select pg_temp.check('dossier: patched once',
  (select (length(f) - length(replace(f, '''pay_answers'',', ''))) = length('''pay_answers'',')
   from (select pg_get_functiondef('public.admin_user_dossier'::regproc) as f) x));

select case when ok then 'ok   ' else 'FAIL ' end || name || coalesce(' — ' || detail, '') from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, the settings table,
-- the users table, and an admin_user_dossier shaped like the live one around about_kids.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
create schema if not exists auth;
grant usage on schema auth to anon, authenticated;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create table public.telegram_bot_settings (key text primary key, value text not null);
revoke all on public.telegram_bot_settings from anon, authenticated;
create table public.users (id uuid primary key);
revoke all on public.users from anon, authenticated;
insert into public.users (id) values
  ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002'), ('00000000-0000-0000-0000-000000000003');
-- The about_ columns come with the migrations run after this block.
set check_function_bodies = off;
create or replace function public.admin_user_dossier(p_user uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('user', (
    select jsonb_build_object('id', u.id) || jsonb_build_object('about_age', u.about_age, 'about_kids', u.about_kids, 'about_you_at', u.about_you_at)
    from public.users u where u.id = p_user)) $$;
reset check_function_bodies;
\endif
