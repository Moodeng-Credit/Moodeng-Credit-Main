-- Behaviour tests for 20261230060000_kept_promises_card, on ONE throwaway database: this file (the stand-ins in the \else
-- block), then the migration twice (it must be safe to re-run), then this file with -v run_tests=1.
-- Expected last line "N/N passed". Everyone here is made up.
\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean);
create or replace function pg_temp.check(p_name text, p_ok boolean) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false)) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(p_as uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  begin execute p_sql into r; exception when others then r := 'ERR ' || sqlstate; end;
  reset role;
  return r;
end $$;
create or replace function pg_temp.save(p_as uuid, p jsonb, p_proof text[] default '{}') returns text language sql as $$
  select pg_temp.as_user(p_as, format('select public.save_kept_promises(%L::jsonb, %L::text[])', p, p_proof)) $$;
create or replace function pg_temp.shown(p_as uuid) returns text language sql as $$
  select pg_temp.as_user(p_as, 'select public.kept_promises_state()')::jsonb ->> 'show' $$;
\set good '{"pays": ["rent", "paluwagan"], "longest": "rent", "kept_for": "gt12", "last_paid": "month", "pot": "paying", "helps": true, "role": "help", "role_for": "lt6"}'
\set none '{"pays": [], "longest": null, "kept_for": null, "last_paid": null, "pot": null, "helps": false, "role": null, "role_for": null}'
\set mine '{00000000-0000-0000-0000-000000000001/community/a.jpg}'

select pg_temp.check('off when the switch is missing', pg_temp.shown(pg_temp.u(1)) = 'false');
insert into public.telegram_bot_settings values ('kept_promises_card', 'on');
select pg_temp.check('on: shown', pg_temp.shown(pg_temp.u(1)) = 'true');
select pg_temp.check('signed out: not shown', pg_temp.shown(null) = 'false');
select pg_temp.check('signed out: not saved', pg_temp.save(null, :'good') = 'ERR 42501');
select pg_temp.check('refused: ' || t.name, pg_temp.save(pg_temp.u(1), :'good'::jsonb || t.patch) = 'ERR 22023')
from (values ('a payment we do not ask about', '{"pays": ["church"]}'::jsonb), ('twice', '{"pays": ["rent", "rent"], "pot": null}'),
  ('longest not listed', '{"longest": "bills"}'), ('no time', '{"kept_for": null}'), ('a last day we do not offer', '{"last_paid": "never"}'),
  ('paluwagan, no turn', '{"pot": null}'), ('a turn, no paluwagan', '{"pays": ["rent"]}'), ('no role', '{"role": null}'),
  ('a role, no group', '{"helps": false}'), ('helps as text', '{"helps": "true"}'), ('pays not a list', '{"pays": "rent"}'),
  ('nothing, but a time', '{"pays": [], "pot": null}')) t(name, patch);
select pg_temp.check('proof not there', pg_temp.save(pg_temp.u(1), :'good', '{00000000-0000-0000-0000-000000000001/community/no.jpg}') = 'ERR 22023');
select pg_temp.check('proof of someone else', pg_temp.save(pg_temp.u(2), :'good', :'mine') = 'ERR 22023');
select pg_temp.check('proof outside the folder', pg_temp.save(pg_temp.u(1), :'good', '{00000000-0000-0000-0000-000000000001/pay.jpg}') = 'ERR 22023');
select pg_temp.check('proof without a group', pg_temp.save(pg_temp.u(1), :'none', :'mine') = 'ERR 22023');
select pg_temp.check('none of those saved', not exists (select 1 from public.kept_promises));
select pg_temp.check('saved, with proof', pg_temp.save(pg_temp.u(1), :'good'::jsonb || '{"group": "St Name"}', :'mine') = 'true');
select pg_temp.check('kept exactly: a group name is dropped', (select answers = :'good'::jsonb and proof = :'mine' from public.kept_promises where user_id = pg_temp.u(1)));
select pg_temp.check('saved: nothing at all', pg_temp.save(pg_temp.u(2), :'none') = 'true');
select pg_temp.check('gone once answered', pg_temp.shown(pg_temp.u(1)) = 'false' and pg_temp.shown(pg_temp.u(3)) = 'true');
select pg_temp.check('no users row = false', pg_temp.save(pg_temp.u(99), :'none') = 'false');
select pg_temp.check('the app cannot read or write the table', pg_temp.as_user(pg_temp.u(1), 'select count(*) from public.kept_promises') = 'ERR 42501');
select pg_temp.check('visitors cannot call it', not has_function_privilege('anon', 'public.save_kept_promises(jsonb, text[])', 'execute')
  and not has_function_privilege('anon', 'public.kept_promises_state()', 'execute'));
select pg_temp.check('the person page has it, and what was there', (select d -> 'kept_promises' -> 'answers' = :'good'::jsonb and d ? 'pay_answers_at' and d ? 'id'
  from (select public.admin_user_dossier(pg_temp.u(1)) -> 'user' as d) x));
select 'FAIL ' || name from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
create schema auth; grant usage on schema auth to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema storage;
create table storage.objects (bucket_id text, name text);
insert into storage.objects values ('income-docs', '00000000-0000-0000-0000-000000000001/community/a.jpg'), ('income-docs', '00000000-0000-0000-0000-000000000001/pay.jpg');
create table public.telegram_bot_settings (key text primary key, value text not null);
create table public.users (id uuid primary key, pay_answers jsonb, pay_answers_at timestamptz);
revoke all on public.users, public.telegram_bot_settings from anon, authenticated;
insert into public.users (id) select ('00000000-0000-0000-0000-00000000000' || n)::uuid from generate_series(1, 3) n;
create function public.admin_user_dossier(p_user uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('user', (select jsonb_build_object('id', u.id) || jsonb_build_object('pay_answers', u.pay_answers, 'pay_answers_at', u.pay_answers_at)
    from public.users u where u.id = p_user)) $$;
\endif
