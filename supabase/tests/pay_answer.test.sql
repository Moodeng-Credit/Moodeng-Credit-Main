-- Tests for 20270103090000_pay_answer.sql. supabase/tests/pay_answer.sh runs it. Everyone here is made up.
\if :{?stand_ins}
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create schema auth; create schema app_private;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.me', true), '')::uuid $$;
create table public.telegram_bot_settings (key text primary key, value text);
create table public.users (id uuid primary key, market text, pay_route jsonb);
create table public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, intake_result jsonb, team_decision text, sent_at timestamptz, created_at timestamptz default now());
create table public.pay_landings (user_id uuid primary key, status text);
create table public.pay_route_checks (user_id uuid primary key, status text);
create table public.files (user_id uuid, kind text, day_from date, day_to date, sent date, account text);
create function public.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function app_private.pay_route_account(p_user uuid) returns text language sql stable as $$
  select case u.pay_route ->> 'where' when 'gcash' then 'GCash' when 'maya' then 'Maya' when 'bank' then u.pay_route ->> 'account' end from public.users u where u.id = p_user $$;
create function app_private.history_files(p_user uuid) returns setof public.files language sql stable as $$ select * from public.files where user_id = p_user $$;
-- As on live.
create function app_private.pay_history_covers(p_start date, p_end date, p_payday date, p_sent date) returns boolean language sql immutable as $$
  select coalesce(p_start <= p_payday and (p_end >= p_payday + 7 or (p_sent >= p_payday + 3 and p_end >= greatest(p_payday, least(p_payday + 7, p_sent) - 3))), false) $$;
create function app_private.papers_check(p_user uuid, p_reason text) returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare
  v_ok text[] := case when p_reason = 'ok on a link' then array['papers_pay_lands'] end;
  out jsonb := '[{"id": "papers_history", "done": true}]'::jsonb;
begin
  if p_reason = 'has the row' then out := out || '[{"id": "papers_pay_lands", "done": false, "label": "theirs"}]'::jsonb; end if;
  return out;
end;
$f$;
\endif

\if :{?run_tests}
create temp table results (name text, ok boolean, detail text);
create function pg_temp.has(p_name text, p_ok boolean, p_detail text default '') returns void language sql as $$ insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.row(n int, p_reason text default '') returns jsonb language sql volatile as $$
  select r from jsonb_array_elements(app_private.papers_check(public.u(n), p_reason)) r where r ->> 'id' = 'papers_pay_lands' $$;
create function pg_temp.sw(v text) returns void language sql as $$ insert into public.telegram_bot_settings values ('pay_answer_rule', v) on conflict (key) do update set value = excluded.value $$;
create function pg_temp.name(n int, w text, a text default null) returns text language plpgsql as $$ begin
  perform set_config('test.me', case when n = 0 then '' else public.u(n)::text end, true);
  return public.name_pay_account(w, a)::text;
exception when others then return sqlstate; end $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Manila')::date $$;
insert into public.users select public.u(n), case when n = 9 then 'ID' end from generate_series(1, 9) n;
insert into public.pre_screenings (user_id, intake_result, sent_at, team_decision)
select public.u(n), '{"pay_wait": {"wait": "papers_pay_lands", "kind": "gcash_history"}}', now() - interval '5 days', case when n = 4 then 'not_fit' end from generate_series(1, 5) n;
insert into public.pre_screenings (user_id, intake_result, sent_at) values (public.u(6), '{"pay_wait": {"wait": "papers_payslips", "kind": "gcash_history"}}', now()), (public.u(7), '{"tier": "u10"}', now());
do $t$ declare r jsonb; d date := pg_temp.today(); begin
  perform pg_temp.has('no switch: the list as it was', pg_temp.row(1) is null and pg_temp.name(1, 'bank', 'Made Up Bank') = 'false' and not exists (select 1 from public.pay_answer_accounts));
  perform pg_temp.sw('off'); perform pg_temp.has('off: the same', pg_temp.row(1) is null and app_private.papers_check(public.u(1), '') = '[{"id": "papers_history", "done": true}]');
  perform pg_temp.sw('yes'); perform pg_temp.has('odd: the same', pg_temp.row(1) is null);
  perform pg_temp.sw('on');
  r := pg_temp.row(1);
  perform pg_temp.has('on, not named: the row with its first day', r ->> 'hint' like 'The history of the account your pay goes into, from % to today. Paid in cash?%' and (r ->> 'from')::date = d - 34 and not (r ->> 'done')::boolean and not r ? 'account', r::text);
  perform pg_temp.has('she names it', pg_temp.name(1, 'bank', '  Made  Up Bank ') = 'true');
  r := pg_temp.row(1);
  perform pg_temp.has('named: the account and the day, as the list says it elsewhere', r ->> 'account' = 'Made Up Bank' and r ->> 'hint' = 'The history of your Made Up Bank, from ' || to_char(d - 34, 'FMDD Mon') || ' to today', r::text);
  perform pg_temp.has('named again: the newest', pg_temp.name(1, 'maya') = 'true' and pg_temp.row(1) ->> 'account' = 'Maya');
  perform pg_temp.has('never a second row', (select count(*) = 1 from jsonb_array_elements(app_private.papers_check(public.u(1), 'has the row')) x where x ->> 'id' = 'papers_pay_lands') and pg_temp.row(1, 'has the row') ->> 'label' = 'theirs');
  perform pg_temp.has('fine on a link: done', (pg_temp.row(1, 'ok on a link') ->> 'done')::boolean);
  perform pg_temp.has('turned down, cash, nothing awaited: no row', pg_temp.row(4) is null and pg_temp.row(6) is null and pg_temp.row(7) is null and pg_temp.row(8) is null);
  insert into public.files values (public.u(1), 'gcash_history', d - 40, d, d, 'gcash PHP');
  perform pg_temp.has('the first account again is not it', not (pg_temp.row(1) ->> 'done')::boolean);
  insert into public.files values (public.u(1), 'maya_history', d - 10, d, d, 'maya PHP');
  perform pg_temp.has('the right one, too short: still open', not (pg_temp.row(1) ->> 'done')::boolean);
  insert into public.files values (public.u(1), 'maya_history', d - 35, d, d, 'maya PHP');
  perform pg_temp.has('the right one from that day on: done', (pg_temp.row(1) ->> 'done')::boolean);
  insert into public.files values (public.u(2), 'bank_statement', d - 35, d, d, 'bank transactionhistory PHP');
  perform pg_temp.has('none named, another kind of account: done', (pg_temp.row(2) ->> 'done')::boolean);
  perform pg_temp.has('a bank named, the reader could not make out its name: done', pg_temp.name(2, 'bank', 'Made Up Bank') = 'true' and (pg_temp.row(2) ->> 'done')::boolean);
  perform pg_temp.has('Maya named, a bank came: not it', pg_temp.name(2, 'maya') = 'true' and not (pg_temp.row(2) ->> 'done')::boolean);
  insert into public.pay_landings values (public.u(3), 'landed'); perform pg_temp.has('the pay was found since: no row', pg_temp.row(3) is null);
  insert into public.pay_route_checks values (public.u(5), 'matched'); perform pg_temp.has('settled on the loan form: no row', pg_temp.row(5) is null);
  update public.pay_route_checks set status = 'no_history'; update public.users set pay_route = '{"where": "bank", "account": "Form Bank"}' where id = public.u(5);
  perform pg_temp.has('named on the form: that one', pg_temp.name(5, 'maya') = 'true' and pg_temp.row(5) ->> 'account' = 'Form Bank');
  update public.pre_screenings set sent_at = now() - interval '50 days' where user_id = public.u(5);
  perform pg_temp.has('a day too long ago: the last 30 days', (pg_temp.row(5) ->> 'from')::date = d - 29);
  insert into public.pre_screenings (user_id, intake_result, sent_at, created_at) values (public.u(5), '{"tier": "b20"}', now(), now() + interval '1 second');
  perform pg_temp.has('a newer pre-screening that waits for nothing: no row', pg_temp.row(5) is null);
  perform pg_temp.has('odd names are refused', pg_temp.name(1, 'cash') = '22023' and pg_temp.name(1, 'bank') = '22023' and pg_temp.name(1, 'bank', '12') = '22023' and pg_temp.name(1, null) = '22023');
  perform pg_temp.has('signed out, and Indonesia', pg_temp.name(0, 'maya') = '42501' and pg_temp.name(9, 'maya') = 'false');
  perform pg_temp.has('closed', not has_table_privilege('authenticated', 'public.pay_answer_accounts', 'select') and not has_function_privilege('anon', 'public.name_pay_account(text, text)', 'execute')
    and not has_function_privilege('anon', 'public.pay_answer_card_on()', 'execute') and has_function_privilege('authenticated', 'public.name_pay_account(text, text)', 'execute'));
  perform pg_temp.has('patched once', (select length(x) - length(replace(x, 'pay_answer_row', '')) = length('pay_answer_row') from pg_get_functiondef('app_private.papers_check(uuid,text)'::regprocedure) x));
  execute $b$do $x$ declare d text := pg_get_functiondef('app_private.papers_check(uuid,text)'::regprocedure); begin execute replace(d, E'  out := out || app_private.pay_answer_row(p_user, out, v_ok);\n', ''); end $x$$b$;
  perform pg_temp.has('the way back', pg_temp.row(2) is null and position('pay_answer' in pg_get_functiondef('app_private.papers_check(uuid,text)'::regprocedure)) = 0);
end $t$;
select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ': ' || coalesce(detail, '') end from results;
select count(*) filter (where ok) || ' of ' || count(*) || ' passed' from results;
do $$ begin if exists (select 1 from results where not ok) then raise exception 'some failed'; end if; end $$;
\endif
