-- Behaviour tests for 20261214180000_about_family_size (family size on "About you" and the one-time "Your family"
-- card), on ONE throwaway database: this file's stand-ins (the \else block), then 20261124230000_about_you_card,
-- then 20261214180000 (twice: it must be safe to re-run), then this file with -v run_tests=1. Expected last line
-- "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.sw(p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values ('family_card', p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Each save is its own statement, checked by the next one: a row read in the same statement can run first.
-- Runs one statement as a signed-in person (or as nobody); returns its text result, or 'ERR <sqlstate>'.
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
create or replace function pg_temp.person(n int) returns public.users language sql as $$ select * from public.users where id = pg_temp.u(n) $$;

-- "About you" with the new answer
select pg_temp.check('about you: 4 answers saved',
  pg_temp.as_user(pg_temp.u(1), $q$select public.save_about_you('female', 27, 2, 1)$q$) = 'true');
select pg_temp.check('about you: 4 answers are on their row',
  (select p.about_kids = 2 and p.about_others = 1 and p.about_others_at is not null and p.about_you_at is not null from pg_temp.person(1) p));
select pg_temp.check('about you: an older app (3 named answers) still saves',
  pg_temp.as_user(pg_temp.u(2), $q$select public.save_about_you(p_gender => 'male', p_age => 40, p_kids => 0)$q$) = 'true');
select pg_temp.check('about you: an older app leaves the family answer empty',
  (select p.about_kids = 0 and p.about_others is null and p.about_others_at is null from pg_temp.person(2) p));
select pg_temp.check('about you: an older app never wipes the family answer',
  pg_temp.as_user(pg_temp.u(1), $q$select public.save_about_you('female', 28, 3)$q$) = 'true');
select pg_temp.check('about you: the family answer is still there',
  (select p.about_kids = 3 and p.about_others = 1 from pg_temp.person(1) p));
select pg_temp.check('about you: others out of range refused',
  pg_temp.as_user(pg_temp.u(2), $q$select public.save_about_you('male', 40, 0, 21)$q$) = 'ERR 22023'
  and pg_temp.as_user(pg_temp.u(2), $q$select public.save_about_you('male', 40, 0, -1)$q$) = 'ERR 22023');
select pg_temp.check('about you: signed out refused',
  pg_temp.as_user(null, $q$select public.save_about_you('male', 40, 0, 1)$q$) = 'ERR 42501');
select pg_temp.check('about you: only one save_about_you left',
  (select count(*) = 1 from pg_proc where proname = 'save_about_you' and pronamespace = 'public'::regnamespace));

-- The one-time card: off by default
select pg_temp.check('card: switch missing = not shown',
  pg_temp.as_user(pg_temp.u(2), $q$select public.family_card_state()$q$)::jsonb = '{"show": false, "kids": 0}'::jsonb);
select pg_temp.sw('yes');
select pg_temp.check('card: an unexpected switch value = not shown',
  (pg_temp.as_user(pg_temp.u(2), $q$select public.family_card_state()$q$)::jsonb ->> 'show') = 'false');
select pg_temp.sw(' ON ');
select pg_temp.check('card: on + no answer = shown, with the kids they said',
  pg_temp.as_user(pg_temp.u(2), $q$select public.family_card_state()$q$)::jsonb = '{"show": true, "kids": 0}'::jsonb);
select pg_temp.check('card: on + never did About you = shown, kids unknown',
  pg_temp.as_user(pg_temp.u(3), $q$select public.family_card_state()$q$)::jsonb = '{"show": true, "kids": null}'::jsonb);
select pg_temp.check('card: on + already answered = not shown',
  (pg_temp.as_user(pg_temp.u(1), $q$select public.family_card_state()$q$)::jsonb ->> 'show') = 'false');
select pg_temp.check('card: signed out = not shown',
  (pg_temp.as_user(null, $q$select public.family_card_state()$q$)::jsonb ->> 'show') = 'false');
select pg_temp.check('card: someone with no users row = not shown',
  (pg_temp.as_user(pg_temp.u(99), $q$select public.family_card_state()$q$)::jsonb ->> 'show') = 'false');

-- Saving the card
select pg_temp.check('save: bad answers refused',
  pg_temp.as_user(pg_temp.u(2), $q$select public.save_family(1, null)$q$) = 'ERR 22023'
  and pg_temp.as_user(pg_temp.u(2), $q$select public.save_family(21, 0)$q$) = 'ERR 22023'
  and pg_temp.as_user(null, $q$select public.save_family(1, 1)$q$) = 'ERR 42501');
select pg_temp.check('save: kids and others saved, the rest of About you untouched',
  pg_temp.as_user(pg_temp.u(2), $q$select public.save_family(1, 0)$q$) = 'true');
select pg_temp.check('save: the rest of About you untouched',
  (select p.about_kids = 1 and p.about_others = 0 and p.about_others_at is not null and p.about_gender = 'male' and p.about_age = 40
       from pg_temp.person(2) p));
select pg_temp.check('save: "nobody else" (0) counts as answered, card gone',
  (pg_temp.as_user(pg_temp.u(2), $q$select public.family_card_state()$q$)::jsonb ->> 'show') = 'false');
select pg_temp.check('save: only their own row changes', (select p.about_others is null from pg_temp.person(3) p));
select pg_temp.check('save: no users row = false', pg_temp.as_user(pg_temp.u(99), $q$select public.save_family(1, 1)$q$) = 'false');

-- Signed-out callers cannot reach any of it
select pg_temp.check('anon cannot execute',
  not has_function_privilege('anon', 'public.save_about_you(text, integer, integer, integer)', 'execute')
  and not has_function_privilege('anon', 'public.save_family(integer, integer)', 'execute')
  and not has_function_privilege('anon', 'public.family_card_state()', 'execute'));

-- The admin dossier carries the two new keys (and the patch is safe to run twice)
select pg_temp.check('dossier: about_others and about_others_at added once',
  (select (public.admin_user_dossier(pg_temp.u(1)) -> 'user') @> '{"about_kids": 3, "about_others": 1}'::jsonb
      and (public.admin_user_dossier(pg_temp.u(1)) -> 'user') ? 'about_others_at'
      and (public.admin_user_dossier(pg_temp.u(1)) -> 'user' ->> 'about_age') = '28')
  and (select (length(pg_get_functiondef('public.admin_user_dossier'::regproc))
             - length(replace(pg_get_functiondef('public.admin_user_dossier'::regproc), '''about_others'',', ''))) = length('''about_others'',')));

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
