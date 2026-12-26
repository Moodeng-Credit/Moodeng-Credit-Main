-- public.before_request on a throwaway local Postgres: psql -v ON_ERROR_STOP=1 -f this file, from the repo root.
-- Stand-ins for what it reads; the real migration is loaded on top.
\set ON_ERROR_STOP 1
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if; end loop; end $$;
create schema app_private;
create table public.t (u uuid primary key, stage text, gated boolean, rows jsonb);
create table public.loan_request_drafts (user_id uuid, sent_at timestamptz, updated_at timestamptz);
create table public.loans (borrower_user_id uuid, created_at timestamptz);
create function app_private.person_stage(p uuid) returns jsonb language sql stable as $$ select jsonb_build_object('stage', stage) from public.t where u = p $$;
create function app_private.person_papers(p uuid) returns jsonb language sql stable as $$ select jsonb_build_object('rows', rows) from public.t where u = p $$;
create function public.needs_pre_kyc_gate(p uuid) returns boolean language sql stable as $$ select gated from public.t where u = p $$;
\i supabase/migrations/20261226200000_before_request.sql
create function pg_temp.is(name text, stage text, gated boolean, rows jsonb, want jsonb, draft interval default null, sent boolean default false, loan_after boolean default false) returns void language plpgsql as $$
declare id uuid := gen_random_uuid(); got jsonb;
begin
  insert into public.t values (id, stage, gated, rows);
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
select pg_temp.is('repaying, no form open', 'active', false, '[]', :'no');
select pg_temp.is('repaying, a form open', 'active', false, :'open', :'left', '1 day');
select pg_temp.is('repaying, an old form', 'active', false, '[]', :'no', '8 days');
select pg_temp.is('repaying, that form was sent', 'active', false, '[]', :'no', '1 day', true);
select pg_temp.is('repaying, a loan since that form', 'active', false, '[]', :'no', '1 day', false, true);
select pg_temp.is('request on the board', 'board', false, '[]', :'no');
select pg_temp.is('request with the team', 'team_check', false, '[]', :'no');
select pg_temp.is('closed', 'closed', false, '[]', :'no');
select pg_temp.is('interview not decided', 'decision', true, '[]', :'no');
select pg_temp.is('let in before, an old step open', 'book_call', false, '[]', :'ready');
do $$ begin
  if has_function_privilege('anon', 'public.before_request(uuid)', 'execute') or has_function_privilege('authenticated', 'public.before_request(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.before_request(uuid)', 'execute') then raise exception 'grants'; end if;
end $$;
select 'before_request: all passed' as result;
