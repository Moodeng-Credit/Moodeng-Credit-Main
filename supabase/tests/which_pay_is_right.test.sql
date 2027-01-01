-- Tests for 20270103050000_which_pay_is_right.sql on a throwaway local Postgres, made-up people only. From the repo root:
--   createdb wpr && psql -X -v ON_ERROR_STOP=1 -d wpr -f supabase/tests/which_pay_is_right.test.sql && dropdb wpr
\set QUIET 1
set client_min_messages = warning;
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema auth; create schema app_private;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.users (id uuid primary key, market text default 'PH', pay_answers jsonb, pay_answers_at timestamptz, pay_route jsonb, pay_route_at timestamptz, payday_days smallint[]);
-- 1 yen = 0.35 pesos here.
create function app_private.typed_php(n int, c text) returns int language sql immutable as $$ select case when c = 'JPY' then greatest(1, round(n * 0.35))::int end $$;
create function app_private.pay_route_card_on() returns boolean language sql stable as $$ select true $$;
create function app_private.pay_currency_here(p uuid) returns text language sql stable as $$ select null::text $$;
create function public.pay_route_state() returns jsonb language sql stable security definer set search_path to '' as $function$
  select coalesce((
    select jsonb_build_object(
      'show', app_private.pay_route_card_on() and u.pay_route_at is null and u.market is distinct from 'ID',
      'net', (u.pay_answers ->> 'net')::numeric,
      'days', to_jsonb(u.payday_days),
      'currency', app_private.pay_currency_here(u.id))
    from public.users u where u.id = auth.uid()), jsonb_build_object('show', false));
$function$;
create function public.admin_user_dossier(p uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('pay_route', u.pay_route, 'pay_route_at', u.pay_route_at, 'x', 1) from public.users u where u.id = p $$;

insert into public.users (id, pay_answers) values
  ('00000000-0000-4000-8000-000000000001', '{"gross": 18000, "net": 13500, "loans": [], "loan_month": 0, "advance": 0, "paluwagan": 500, "remit": 0, "months_left": null}'),
  ('00000000-0000-4000-8000-000000000002', '{"gross": 15000, "net": 13500, "loans": [], "loan_month": 0, "advance": 0, "paluwagan": 0, "remit": 0, "months_left": null}'),
  ('00000000-0000-4000-8000-000000000003', '{"gross": 91000, "net": 70000, "loans": [], "loan_month": 0, "advance": 0, "paluwagan": 0, "remit": 0, "months_left": null, "currency": "JPY", "typed": {"gross": 260000, "net": 200000}}'),
  ('00000000-0000-4000-8000-000000000004', null);

\i supabase/migrations/20270103050000_which_pay_is_right.sql
\i supabase/migrations/20270103050000_which_pay_is_right.sql

do $$
declare v jsonb; a jsonb; failed boolean;
begin
  -- Her pick is the monthly number: nothing on file changes, both numbers are kept.
  perform set_config('test.uid', '00000000-0000-4000-8000-000000000001', true);
  select pay_answers into a from public.users where id = auth.uid();
  v := public.save_pay_pick('{"when": "twice", "each": 8000, "said": 13500, "picked": "month"}');
  assert v = '{"ok": true, "corrected": false}', v::text;
  assert (select pay_answers = a from public.users where id = auth.uid()), 'a number moved';
  assert public.pay_route_state() -> 'pick' = '{"when": "twice", "each": 8000, "said": 13500, "picked": "month", "currency": null}', (public.pay_route_state())::text;

  -- Her pick is each time x how often: what lands in a month is corrected, nothing else.
  v := public.save_pay_pick('{"when": "twice", "each": 8000, "said": 13500, "picked": "each"}');
  assert v = '{"ok": true, "corrected": true}', v::text;
  assert (select pay_answers = a || '{"net": 16000}' from public.users where id = auth.uid()), 'not corrected, or more than that';
  assert (public.admin_user_dossier(auth.uid()) -> 'pay_pick') @> '{"each_php": 8000, "month_php": 16000, "said_php": 13500, "gross_php": 18000, "picked": "each", "corrected": true}';
  assert not (public.admin_user_dossier(auth.uid()) -> 'pay_pick') ? 'user_id';
  -- The screen she taps on shows an old number: nothing happens.
  v := public.save_pay_pick('{"when": "twice", "each": 8000, "said": 13500, "picked": "each"}');
  assert v = '{"ok": false}', v::text;
  -- Every week.
  v := public.save_pay_pick('{"when": "weekly", "each": 4000, "said": 16000, "picked": "each"}');
  assert (select (pay_answers ->> 'net')::int from public.users where id = auth.uid()) = 17333, 'weekly';

  -- Over the pay before deductions: her pick is kept, no number changes.
  perform set_config('test.uid', '00000000-0000-4000-8000-000000000002', true);
  select pay_answers into a from public.users where id = auth.uid();
  v := public.save_pay_pick('{"when": "twice", "each": 8000, "said": 13500, "picked": "each"}');
  assert v = '{"ok": true, "corrected": false}', v::text;
  assert (select pay_answers = a from public.users where id = auth.uid()), 'over gross: a number moved';
  assert (select picked = 'each' and month_php = 16000 and gross_php = 15000 from public.pay_picks where user_id = auth.uid()), 'over gross: the pick';

  -- Another currency: what she typed and the pesos move together.
  perform set_config('test.uid', '00000000-0000-4000-8000-000000000003', true);
  v := public.save_pay_pick('{"when": "twice", "each": 120000, "said": 200000, "picked": "each", "currency": "JPY"}');
  assert (select (pay_answers ->> 'net')::int = 84000 and (pay_answers #>> '{typed,net}')::int = 240000 and (pay_answers #>> '{typed,gross}')::int = 260000 from public.users where id = auth.uid()), 'yen';
  assert public.pay_route_state() -> 'pick' ->> 'each' = '120000', 'yen in the state';
  -- The same number in the wrong money is refused.
  assert public.save_pay_pick('{"when": "twice", "each": 120000, "said": 240000, "picked": "each", "currency": "SAR"}') = '{"ok": false}';

  -- Never answered "Your pay".
  perform set_config('test.uid', '00000000-0000-4000-8000-000000000004', true);
  assert public.save_pay_pick('{"when": "once", "each": 5, "said": 7, "picked": "each"}') = '{"ok": false}';
  assert public.pay_route_state() -> 'pick' = 'null', 'no pick';
  foreach v in array array['{"when": "daily", "each": 5, "said": 7, "picked": "each"}', '{"when": "once", "each": 0, "said": 7, "picked": "each"}',
                           '{"when": "once", "each": 5.5, "said": 7, "picked": "each"}', '{"when": "once", "each": 5, "said": 7, "picked": "x"}', '[]']::jsonb[] loop
    failed := false;
    begin perform public.save_pay_pick(v); exception when invalid_parameter_value then failed := true; end;
    assert failed, 'taken: ' || v::text;
  end loop;
  perform set_config('test.uid', '', true);
  failed := false;
  begin perform public.save_pay_pick('{"when": "once", "each": 5, "said": 7, "picked": "each"}'); exception when insufficient_privilege then failed := true; end;
  assert failed, 'signed out';
end $$;
do $$ begin
  assert not has_table_privilege('authenticated', 'public.pay_picks', 'select'), 'the table can be read';
  assert has_function_privilege('authenticated', 'public.save_pay_pick(jsonb)', 'execute') and not has_function_privilege('anon', 'public.save_pay_pick(jsonb)', 'execute');
end $$;
select 'which_pay_is_right: ok';
