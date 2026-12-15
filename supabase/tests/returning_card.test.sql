-- Behaviour tests for 20261215205000_returning_card ("Your money now" for returning borrowers, and the papers on Emma's
-- list), on ONE throwaway database: this file's stand-ins (the \else block), then 20261124230000_about_you_card,
-- 20261214180000_about_family_size, 20261214190000_pay_card, then 20261215205000 (twice: it must be safe to re-run),
-- then this file with -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/returning_card.test.sql            (stand-ins)
--   psql -v ON_ERROR_STOP=1 -f <each migration above> ; again 20261215205000
--   psql -v run_tests=1 -f supabase/tests/returning_card.test.sql
-- Run it once WITHOUT the app_private.pay_landing_for_team stand-in too (-v no_landing=1 on the stand-in step):
-- the papers must then say landing null and the page must still load.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.sw(p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values ('returning_card', p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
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
create or replace function pg_temp.save(p_as uuid, p jsonb, p_same boolean default false) returns text language sql as $$
  select pg_temp.as_user(p_as, format('select public.save_loan_checkin(%L::jsonb, %L)', p, p_same)) $$;
create or replace function pg_temp.state(p_as uuid) returns jsonb language sql as $$
  select pg_temp.as_user(p_as, 'select public.loan_checkin_state()')::jsonb $$;
create or replace function pg_temp.mode(p_as uuid) returns text language sql as $$
  select pg_temp.state(p_as) ->> 'mode' $$;
-- Save, then forget it (so the day's limit of 10 never hides a refusal).
create or replace function pg_temp.save_once(p_as uuid, p jsonb) returns text language plpgsql as $$
declare r text;
begin
  r := pg_temp.save(p_as, p);
  delete from public.loan_checkins where user_id = p_as;
  return r;
end $$;
create or replace function pg_temp.fund(p_user uuid, p_at timestamptz) returns void language sql as $$
  insert into public.loans (borrower_user_id, funded_at) values (p_user, p_at) $$;

-- The same made-up answers as src/test/loanCheckin.test.ts (JOB and FAMILY).
\set job '{"work": "job", "jobstart": "gt12", "worktime": {"type": "full", "days": 6, "hours": 8}, "side": {"has": "yes", "from": ["ride"], "amount": 2000}, "rent": {"mode": "share", "amount": 2500}, "bills": {"none": false, "amount": 1200}, "debts": {"has": "yes", "who": ["app", "p56"], "monthly": 1500, "late": "no"}, "app": {"used": "yes", "total": 4000, "why": "limit", "gscore": 610}, "payback": "payday", "backup": "wait"}'
\set fam '{"work": "family", "jobstart": null, "worktime": null, "side": {"has": "no", "from": [], "amount": null}, "rent": {"mode": "none", "amount": null}, "bills": {"none": true, "amount": null}, "debts": {"has": "no", "who": [], "monthly": null, "late": null}, "app": {"used": "no", "total": null, "why": null, "gscore": null}, "payback": "unsure", "backup": "dunno"}'

-- Who sees the card: off by default; on: borrowed before, or never answered sign-up; not Indonesia
select pg_temp.check('state: switch missing = none', pg_temp.mode(pg_temp.u(1)) = 'none');
select pg_temp.sw('yes please');
select pg_temp.check('state: an unexpected switch value = none', pg_temp.mode(pg_temp.u(1)) = 'none');
select pg_temp.sw(' ON ');
select pg_temp.check('state: on, borrowed before, no sign-up answers = full', pg_temp.mode(pg_temp.u(1)) = 'full');
select pg_temp.check('state: on, never borrowed, never answered sign-up = full', pg_temp.mode(pg_temp.u(3)) = 'full');
select pg_temp.check('state: never borrowed but answered sign-up = none', pg_temp.mode(pg_temp.u(4)) = 'none');
select pg_temp.check('state: Indonesia = none', pg_temp.mode(pg_temp.u(5)) = 'none');
select pg_temp.check('state: signed out = none', pg_temp.mode(null) = 'none');
select pg_temp.check('state: no users row = none', pg_temp.mode(pg_temp.u(99)) = 'none');
select pg_temp.check('state: borrowed and answered sign-up = full, with what sign-up said',
  (select s ->> 'mode' = 'full'
      and s -> 'known' -> 'worktime' = '{"type": "part", "days": 5, "hours": 6}'::jsonb
      and s -> 'known' ->> 'jobstart' = '4to12'
      and s -> 'known' -> 'apphist' = '{"used": "yes", "why": "interest", "gscore": null}'::jsonb
      and s -> 'known' -> 'appdebt' is null
      and not (s -> 'known' ? 'payback') and not (s -> 'known' ? 'purpose') and not (s -> 'known' ? 'band')
   from (select pg_temp.state(pg_temp.u(2)) as s) x));

-- Bad answers are refused (the same rules as CHECKIN_VALID in src/lib/loanCheckin.ts)
select pg_temp.check('save: signed out refused', pg_temp.save(null, :'job'::jsonb) = 'ERR 42501');
select pg_temp.check('save: not an object', pg_temp.save(pg_temp.u(1), '[]'::jsonb) = 'ERR 22023');
select pg_temp.check('save: a job with no hours', pg_temp.save(pg_temp.u(1), jsonb_set(:'job'::jsonb, '{worktime,hours}', '0')) = 'ERR 22023');
select pg_temp.check('save: hours as text', pg_temp.save(pg_temp.u(1), jsonb_set(:'job'::jsonb, '{worktime,hours}', '"8"')) = 'ERR 22023');
select pg_temp.check('save: 25 hours a day', pg_temp.save(pg_temp.u(1), jsonb_set(:'job'::jsonb, '{worktime,hours}', '25')) = 'ERR 22023');
select pg_temp.check('save: a job with no time in it', pg_temp.save(pg_temp.u(1), :'job'::jsonb || '{"jobstart": null}') = 'ERR 22023');
select pg_temp.check('save: family money with work hours', pg_temp.save(pg_temp.u(1), :'fam'::jsonb || '{"worktime": {"type": "full", "days": 5, "hours": 8}}') = 'ERR 22023');
select pg_temp.check('save: extra income with no amount', pg_temp.save(pg_temp.u(1), jsonb_set(:'job'::jsonb, '{side,amount}', 'null')) = 'ERR 22023');
select pg_temp.check('save: half a peso', pg_temp.save(pg_temp.u(1), jsonb_set(:'job'::jsonb, '{rent,amount}', '2500.5')) = 'ERR 22023');
select pg_temp.check('save: debts with nobody named', pg_temp.save(pg_temp.u(1), jsonb_set(:'job'::jsonb, '{debts,who}', '[]')) = 'ERR 22023');
select pg_temp.check('save: the same lender twice', pg_temp.save(pg_temp.u(1), jsonb_set(:'job'::jsonb, '{debts,who}', '["app", "app"]')) = 'ERR 22023');
select pg_temp.check('save: owes an app, never used one', pg_temp.save(pg_temp.u(1), :'job'::jsonb || '{"app": {"used": "no", "total": null, "why": null, "gscore": null}}') = 'ERR 22023');
select pg_temp.check('save: owes an app, 0 there', pg_temp.save(pg_temp.u(1), jsonb_set(:'job'::jsonb, '{app,total}', '0')) = 'ERR 22023');
select pg_temp.check('save: GScore over 1000', pg_temp.save(pg_temp.u(1), jsonb_set(:'job'::jsonb, '{app,gscore}', '1001')) = 'ERR 22023');
select pg_temp.check('save: a why we do not offer', pg_temp.save(pg_temp.u(1), jsonb_set(:'job'::jsonb, '{app,why}', '"lower"')) = 'ERR 22023');
select pg_temp.check('save: repay from extra income they do not have', pg_temp.save(pg_temp.u(1), :'fam'::jsonb || '{"payback": "side"}') = 'ERR 22023');
select pg_temp.check('save: payday with no work', pg_temp.save(pg_temp.u(1), :'fam'::jsonb || '{"work": "none", "payback": "payday"}') = 'ERR 22023');
select pg_temp.check('save: wait for payday with no work', pg_temp.save(pg_temp.u(1), :'fam'::jsonb || '{"work": "none", "backup": "wait"}') = 'ERR 22023');
select pg_temp.check('save: family will help when family is the money', pg_temp.save(pg_temp.u(1), :'fam'::jsonb || '{"payback": "family"}') = 'ERR 22023');
select pg_temp.check('save: nothing saved by any of those', not exists (select 1 from public.loan_checkins));

-- Every repay and backup chip the phone offers (checkinPaybackOptions / checkinBackupOptions) is taken
select pg_temp.check('save: every chip the phone offers is taken', (
  select count(*) = 38 and bool_and(pg_temp.save_once(pg_temp.u(6), a) = 'true') from (
    select :'fam'::jsonb || jsonb_build_object('work', w, 'payback', p, 'backup', b) as a
      from (values ('family', 'payday'), ('family', 'unsure'), ('none', 'family'), ('none', 'unsure')) wp(w, p)
     cross join (values ('wait'), ('family'), ('app'), ('pawn'), ('dunno')) bb(b)
     where not (w = 'none' and b = 'wait')
    union all
    select :'job'::jsonb || jsonb_build_object('payback', p, 'backup', b)
      from unnest(array['payday', 'side', 'family', 'unsure']) p cross join unnest(array['wait', 'family', 'app', 'pawn', 'dunno']) b) x));

-- Good answers
select pg_temp.check('save: a job', pg_temp.save(pg_temp.u(1), :'job'::jsonb || '{"extra": "dropped"}') = 'true');
select pg_temp.check('save: kept exactly, extra keys dropped',
  (select answers = :'job'::jsonb and not same from public.loan_checkins where user_id = pg_temp.u(1)));
select pg_temp.check('save: family money, no debts, never used an app', pg_temp.save(pg_temp.u(3), :'fam'::jsonb) = 'true');
select pg_temp.check('save: an app used before, paid off, GScore not known',
  pg_temp.save(pg_temp.u(2), :'fam'::jsonb || '{"app": {"used": "yes", "total": 0, "why": "options", "gscore": null}}') = 'true');
select pg_temp.check('save: no users row = false', pg_temp.save(pg_temp.u(99), :'fam'::jsonb) = 'false');

-- After answering: gone until a newer loan is funded, then "Still the same?" with the last answer
select pg_temp.check('state: answered, no newer loan = none', pg_temp.mode(pg_temp.u(1)) = 'none');
select pg_temp.fund(pg_temp.u(1), now() + interval '1 minute');
select pg_temp.check('state: a loan funded after the answer = recheck with it',
  (select s ->> 'mode' = 'recheck' and s -> 'known' = :'job'::jsonb from (select pg_temp.state(pg_temp.u(1)) as s) x));
select pg_temp.check('save: "Still the same" saved as same', pg_temp.save(pg_temp.u(1), :'job'::jsonb || '{"payback": "unsure"}', true) = 'true');
select pg_temp.check('save: history kept, newest first is the same one',
  (select count(*) = 2 and bool_or(same) from public.loan_checkins where user_id = pg_temp.u(1)));
update public.loan_checkins set created_at = now() + interval '2 minutes' where user_id = pg_temp.u(1) and same;
select pg_temp.check('state: after "Still the same" = none again', pg_temp.mode(pg_temp.u(1)) = 'none');

-- Too many saves in a day are refused
select pg_temp.check('save: the 11th in a day is refused',
  (select bool_and(pg_temp.save(pg_temp.u(7), :'fam'::jsonb) = 'true') from generate_series(1, 10))
  and pg_temp.save(pg_temp.u(7), :'fam'::jsonb) = 'ERR P0001');

-- Grants
select pg_temp.check('anon cannot execute',
  not has_function_privilege('anon', 'public.save_loan_checkin(jsonb, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.loan_checkin_state()', 'execute'));
select pg_temp.check('the team functions are not callable from outside',
  not has_function_privilege('authenticated', 'private.loan_checkin_for_team(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.screening_papers_for_team(uuid)', 'execute')
  and not has_function_privilege('anon', 'private.screening_papers_for_team(uuid)', 'execute'));
select pg_temp.check('the table is not readable by borrowers',
  not has_table_privilege('authenticated', 'public.loan_checkins', 'select')
  and not has_table_privilege('anon', 'public.loan_checkins', 'select'));
select pg_temp.check('the state and save functions run with a fixed search_path',
  (select bool_and(p.proconfig is not null and p.prosecdef) from pg_proc p
    where p.proname in ('loan_checkin_state', 'save_loan_checkin', 'loan_checkin_for_team', 'screening_papers_for_team')));

-- The team's copy (admin dossier)
select pg_temp.check('dossier: loan_checkin is the newest answer, with sign-up beside it',
  (select d -> 'loan_checkin' ->> 'from' = 'loan' and (d -> 'loan_checkin' -> 'same')::boolean
      and d -> 'loan_checkin' -> 'answers' ->> 'payback' = 'unsure'
      and d -> 'loan_checkin' -> 'sign_up' = 'null'::jsonb
   from (select public.admin_user_dossier(pg_temp.u(1)) -> 'user' as d) x));
select pg_temp.check('dossier: sign-up only = from sign_up, with band, payday and purpose for the team',
  (select d -> 'loan_checkin' ->> 'from' = 'sign_up'
      and d -> 'loan_checkin' -> 'answers' ->> 'band' = 'b14'
      and d -> 'loan_checkin' -> 'answers' ->> 'purpose' is not null
      and d -> 'loan_checkin' -> 'answers' -> 'apphist' is not null
      and not (d -> 'loan_checkin' -> 'answers' ? 'gcash')
   from (select public.admin_user_dossier(pg_temp.u(4)) -> 'user' as d) x));
select pg_temp.check('dossier: an answer here AND sign-up = both',
  (select d -> 'loan_checkin' ->> 'from' = 'loan' and d -> 'loan_checkin' -> 'sign_up' ->> 'jobstart' = '4to12'
   from (select public.admin_user_dossier(pg_temp.u(2)) -> 'user' as d) x));
select pg_temp.check('dossier: never answered anything = null', (select public.admin_user_dossier(pg_temp.u(8)) -> 'user' -> 'loan_checkin' = 'null'::jsonb));
select pg_temp.check('dossier: screening papers from raise_proof_parts',
  (select p -> 'history' = 'true'::jsonb and p -> 'history_days' = '31'::jsonb and p -> 'pay_paper' = 'false'::jsonb
      and p ->> 'income_kind' = 'payslip' and p -> 'bill' = 'false'::jsonb
   from (select public.admin_user_dossier(pg_temp.u(1)) -> 'user' -> 'screening_papers' as p) x));
select pg_temp.check('dossier: landing = pay_landing_for_team when it exists, else null',
  (select case when to_regprocedure('app_private.pay_landing_for_team(uuid)') is null then p -> 'landing' = 'null'::jsonb
               else p -> 'landing' ->> 'status' = 'not_landed' end
   from (select public.admin_user_dossier(pg_temp.u(1)) -> 'user' -> 'screening_papers' as p) x));
select pg_temp.check('dossier: a failing papers check = null parts, the page still loads',
  (select p -> 'history' = 'null'::jsonb and p -> 'landing' = 'null'::jsonb and d ? 'about_kids'
   from (select public.admin_user_dossier(pg_temp.u(8)) -> 'user' as d, public.admin_user_dossier(pg_temp.u(8)) -> 'user' -> 'screening_papers' as p) x));
select pg_temp.check('dossier: the keys around it still there',
  (select d ? 'about_kids' and d ? 'about_others' and d ? 'pay_answers' and d ? 'about_you_at'
   from (select public.admin_user_dossier(pg_temp.u(1)) -> 'user' as d) x));
select pg_temp.check('dossier: each key patched once',
  (select (length(f) - length(replace(f, 'private.loan_checkin_for_team', ''))) = length('private.loan_checkin_for_team')
      and (length(f) - length(replace(f, 'private.screening_papers_for_team', ''))) = length('private.screening_papers_for_team')
   from (select pg_get_functiondef('public.admin_user_dossier(uuid)'::regprocedure) as f) x));

select case when ok then 'ok   ' else 'FAIL ' end || name || coalesce(' — ' || detail, '') from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, the settings table,
-- users, loans and pre_screenings (only the columns read here), app_private.raise_proof_parts and (unless
-- -v no_landing=1) app_private.pay_landing_for_team, and an admin_user_dossier shaped like the live one around
-- about_kids. The about_ and pay_ columns come with the migrations run after this block.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
create schema if not exists auth;
grant usage on schema auth to anon, authenticated;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create schema if not exists private;
grant usage on schema private to authenticated;
create schema if not exists app_private;
create table public.telegram_bot_settings (key text primary key, value text not null);
revoke all on public.telegram_bot_settings from anon, authenticated;
create table public.users (id uuid primary key, market text);
revoke all on public.users from anon, authenticated;
-- 1 borrowed, no sign-up; 2 borrowed + sign-up; 3 new, no sign-up; 4 new + sign-up; 5 Indonesia; 6, 7 spare; 8 papers check fails
insert into public.users (id, market) values
  ('00000000-0000-0000-0000-000000000001', null), ('00000000-0000-0000-0000-000000000002', null),
  ('00000000-0000-0000-0000-000000000003', null), ('00000000-0000-0000-0000-000000000004', null),
  ('00000000-0000-0000-0000-000000000005', 'ID'), ('00000000-0000-0000-0000-000000000006', null),
  ('00000000-0000-0000-0000-000000000007', null), ('00000000-0000-0000-0000-000000000008', null);
create table public.loans (id bigserial primary key, borrower_user_id uuid references public.users(id), funded_at timestamptz);
revoke all on public.loans from anon, authenticated;
insert into public.loans (borrower_user_id, funded_at) values
  ('00000000-0000-0000-0000-000000000001', now() - interval '30 days'),
  ('00000000-0000-0000-0000-000000000002', now() - interval '20 days'),
  ('00000000-0000-0000-0000-000000000005', now() - interval '20 days');
create table public.pre_screenings (id bigserial primary key, user_id uuid references public.users(id), intake jsonb, created_at timestamptz default now());
revoke all on public.pre_screenings from anon, authenticated;
insert into public.pre_screenings (user_id, intake, created_at) values
  ('00000000-0000-0000-0000-000000000002', '{"work": "job", "worktime": {"type": "part", "days": 5, "hours": 6}, "jobstart": "4to12", "band": "b10", "payday": "d1530", "purpose": {"v": "food"}, "payback": "payday", "apphist": {"used": "yes", "why": "interest", "gscore": null}, "gcash": {"files": []}}', now() - interval '60 days'),
  ('00000000-0000-0000-0000-000000000004', '{"work": "sell", "jobstart": "gt12", "band": "b14", "payday": "changes", "purpose": {"v": "bills"}, "apphist": {"used": "no", "why": null, "gscore": null}, "gcash": {"files": []}}', now() - interval '5 days'),
  ('00000000-0000-0000-0000-000000000005', '{"work": "job"}', now() - interval '5 days');
create or replace function app_private.raise_proof_parts(p_user uuid) returns jsonb language plpgsql stable as $$
begin
  if p_user = '00000000-0000-0000-0000-000000000008' then
    raise exception 'made-up failure';
  end if;
  return jsonb_build_object('income', false, 'history', true, 'bill', false, 'checking', false, 'income_kind', 'payslip',
                            'history_sent', true, 'history_days', 31);
end $$;
revoke all on function app_private.raise_proof_parts(uuid) from public, anon, authenticated;
\if :{?no_landing}
\else
create or replace function app_private.pay_landing_for_team(p_user uuid) returns jsonb language plpgsql stable as $$
begin
  if p_user = '00000000-0000-0000-0000-000000000008' then
    raise exception 'made-up failure';
  end if;
  return jsonb_build_object('status', 'not_landed', 'payslip_net', 9000, 'payday', '2026-11-30', 'landed_on', null);
end $$;
revoke all on function app_private.pay_landing_for_team(uuid) from public, anon, authenticated;
\endif
set check_function_bodies = off;
create or replace function public.admin_user_dossier(p_user_id uuid) returns jsonb language sql stable security definer
set search_path to 'public', 'pg_temp' as $$
  select jsonb_build_object('user', (
    select jsonb_build_object('id', u.id) || jsonb_build_object('about_age', u.about_age, 'about_kids', u.about_kids, 'about_you_at', u.about_you_at)
    from public.users u where u.id = p_user_id)) $$;
reset check_function_bodies;
\endif
