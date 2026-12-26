-- public.before_request on a throwaway local Postgres: psql -v ON_ERROR_STOP=1 -f this file, from the repo root.
-- Stand-ins for what it reads; the real migration is loaded on top.
\set ON_ERROR_STOP 1
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if; end loop; end $$;
create schema app_private;
create table public.t (u uuid primary key, stage text, blocker text, gated boolean, rows jsonb);
create table public.loan_request_drafts (user_id uuid, sent_at timestamptz, updated_at timestamptz);
create table public.loans (borrower_user_id uuid, created_at timestamptz);
create function app_private.person_stage(p uuid) returns jsonb language sql stable as $$ select jsonb_build_object('stage', stage, 'blocker', blocker) from public.t where u = p $$;
create function app_private.person_papers(p uuid) returns jsonb language sql stable as $$ select jsonb_build_object('rows', rows) from public.t where u = p $$;
create function public.needs_pre_kyc_gate(p uuid) returns boolean language sql stable as $$ select gated from public.t where u = p $$;
create table public.guard (is_on boolean); insert into public.guard values (false);
create function app_private.proof_guard_settings() returns table (is_on boolean) language sql stable as $$ select is_on from public.guard $$;
create table public.decline (mode text, reasons jsonb); insert into public.decline values ('on', '[]');
create function app_private.request_decline_settings() returns table (mode text) language sql stable as $$ select mode from public.decline $$;
create function app_private.request_decline_reasons(p uuid) returns jsonb language sql stable as $$ select case when reasons is null then '{"skip":"team pass"}'::jsonb else jsonb_build_object('reasons', reasons) end from public.decline $$;
\i supabase/migrations/20261226200000_before_request.sql
create function pg_temp.is(name text, stage text, gated boolean, rows jsonb, want jsonb, draft interval default null, sent boolean default false, loan_after boolean default false) returns void language plpgsql as $$
declare id uuid := gen_random_uuid(); got jsonb;
begin
  insert into public.t values (id, split_part(stage, ':', 1), nullif(split_part(stage, ':', 2), ''), gated, rows);
  if draft is not null then insert into public.loan_request_drafts values (id, case when sent then now() end, now() - draft); end if;
  if loan_after then insert into public.loans values (id, now()); end if;
  got := public.before_request(id);
  if got is distinct from want then raise exception '% : got %, want %', name, got, want; end if;
end $$;
\set open '[{"id":"a","label":"Payslips","state":"done","tone":"done"},{"id":"b","label":"Where your pay arrives","code":"wrong_paper","tone":"theirs","hint":"x"},{"id":"c","label":"Your electric bill","tone":"ours"}]'
\set left '{"go":true,"rows":[{"label":"Where your pay arrives","code":"wrong_paper","tone":"theirs"},{"label":"Your electric bill","tone":"ours"}]}'
\set ready '{"go":true,"rows":[]}'
\set no '{"go":false,"rows":[]}'
select pg_temp.is('papers missing: named, the finished one left out', 'papers', false, :'open', :'left');
select pg_temp.is('everything done', 'form', false, '[{"label":"Payslips","tone":"done"}]', :'ready');
select pg_temp.is('no papers asked (a pass, or the rule is off)', 'form', false, '[]', :'ready');
select pg_temp.is('stage unknown: the papers decide', null, false, :'open', :'left');
select pg_temp.is('repaid everything: papers missing', 'active:no_open_loan', false, :'open', :'left');
select pg_temp.is('repaid everything: ready', 'active:no_open_loan', false, '[]', :'ready');
select pg_temp.is('repaying, no form open', 'active:repaying', false, '[]', :'no');
select pg_temp.is('repaying, a form open', 'active:repaying', false, :'open', :'left', '1 day');
select pg_temp.is('repaying, an old form', 'active:repaying', false, '[]', :'no', '8 days');
select pg_temp.is('repaying, that form was sent', 'active:repaying', false, '[]', :'no', '1 day', true);
select pg_temp.is('repaying, a loan since that form', 'active:repaying', false, '[]', :'no', '1 day', false, true);
select pg_temp.is('request on the board', 'board', false, '[]', :'no');
select pg_temp.is('request with the team', 'team_check', false, '[]', :'no');
select pg_temp.is('closed', 'closed', false, '[]', :'no');
select pg_temp.is('interview not decided', 'decision', true, '[]', :'no');
select pg_temp.is('let in before, an old step open', 'book_call', false, '[]', :'ready');
-- The guard on: a paper that waits for our look does not stop the form, one the AI is reading still does.
update public.guard set is_on = true;
select pg_temp.is('guard on: only what they must send', 'papers', false, :'open', '{"go":true,"rows":[{"label":"Where your pay arrives","code":"wrong_paper","tone":"theirs"}]}');
select pg_temp.is('guard on: with our team = ready', 'active:no_open_loan', false, '[{"label":"Your electric bill","tone":"ours"}]', :'ready');
select pg_temp.is('guard on: being read', 'form', false, '[{"label":"Your electric bill","tone":"reading"}]', '{"go":true,"rows":[{"label":"Your electric bill","tone":"reading"}]}');
update public.guard set is_on = false;
select pg_temp.is('guard off: they said they have none', 'form', false, '[{"label":"Payslips","tone":"ours","none":"said"}]', :'ready');
update public.decline set reasons = '["cash_not_landed"]';
select pg_temp.is('we would turn it down at once', 'active:no_open_loan', false, '[]', :'no');
update public.decline set mode = 'observe';
select pg_temp.is('that rule only watches', 'active:no_open_loan', false, '[]', :'ready');
update public.decline set mode = 'on', reasons = null;
select pg_temp.is('that rule skips them', 'active:no_open_loan', false, '[]', :'ready');
do $$ begin
  if has_function_privilege('anon', 'public.before_request(uuid)', 'execute') or has_function_privilege('authenticated', 'public.before_request(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.before_request(uuid)', 'execute') then raise exception 'grants'; end if;
end $$;
select 'before_request: all passed' as result;
