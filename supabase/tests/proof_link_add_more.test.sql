-- Behaviour tests for 20261226190000_proof_link_add_more.sql. THROWAWAY Postgres only (never production):
--   createdb addmore && psql -d addmore -f supabase/tests/proof_link_add_more.test.sql
-- Expected last line: "all passed". Everyone here is made up.
\set ON_ERROR_STOP 1
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
end $$;
create schema app_private; create schema storage;
create table public.users (id uuid primary key, loan_access_status text);
create table storage.objects (bucket_id text default 'proof-requests', name text);
create table public.proof_requests (id uuid primary key default gen_random_uuid(), user_id uuid, token text, status text, items jsonb, files jsonb not null default '[]', created_by text, expires_at timestamptz default now() + interval '1 day', submitted_at timestamptz default now() - interval '1 hour', submit_count int default 1, ai_ask jsonb);
create table public.calls (k text, id uuid);
create function app_private.proof_request_call(p_key text, p_id uuid) returns void language sql as $$ insert into public.calls values (p_key, p_id) $$;
create function app_private.link_pdf_waits(p uuid) returns uuid language sql as $$ select null::uuid $$;
create function app_private.proof_ask(p uuid) returns jsonb language sql as $$ select null::jsonb $$;
create function app_private.link_asks(p_items jsonb, p_id text) returns boolean language sql as $$ select exists (select 1 from jsonb_array_elements(p_items) i where i->>'id' = p_id) $$;
\i supabase/migrations/20261226190000_proof_link_add_more.sql
\i supabase/migrations/20261226190000_proof_link_add_more.sql
create function pg_temp.ok(what text, good boolean) returns void language plpgsql as $$ begin if good is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.t() returns text language sql as $$ select repeat('a', 32) $$;
create function pg_temp.f(n text) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('path', repeat('a', 32)||'/more/'||n, 'name', n, 'mime', 'application/pdf', 'size', 5)) $$;
create function pg_temp.err(p_item text, p_files jsonb) returns text language plpgsql as $$ begin perform public.add_more_proof(pg_temp.t(), p_item, p_files); return null; exception when others then return sqlerrm; end $$;
insert into users values ('00000000-0000-4000-8000-000000000001', 'approved');
insert into proof_requests (user_id, token, status, items, files, created_by) values ('00000000-0000-4000-8000-000000000001', pg_temp.t(), 'submitted', '[{"id":"wallet","kind":"proof"},{"id":"q","kind":"question"}]', '[{"item":"wallet","path":"old"}]', 'Team');
insert into storage.objects (name) values (pg_temp.t()||'/more/a.pdf'), ('other/a.pdf');
select pg_temp.ok('sent link: uploads go in, the page is told', app_private.proof_request_open(pg_temp.t()) and (proof_link_questions(pg_temp.t())->>'can_add')::boolean);
select pg_temp.ok('refused: a question, not uploaded, another folder, none, twice the same',
  pg_temp.err('q', pg_temp.f('a.pdf')) = 'unknown item' and pg_temp.err('wallet', pg_temp.f('b.pdf')) = 'file not found'
  and pg_temp.err('wallet', '[{"path":"other/a.pdf"}]') = 'file not found' and pg_temp.err('wallet', '[]') = 'no files'
  and pg_temp.err('wallet', pg_temp.f('a.pdf') || pg_temp.f('a.pdf')) = 'file not found');
select pg_temp.ok('nothing saved by those', (select submit_count = 1 and jsonb_array_length(files) = 1 from proof_requests) and not exists (select 1 from calls));
set role anon;
select public.add_more_proof(repeat('a', 32), 'wallet', jsonb_build_array(jsonb_build_object('path', repeat('a', 32)||'/more/a.pdf', 'name', 'a.pdf', 'mime', 'application/pdf', 'size', 5)));
reset role;
select pg_temp.ok('added: old file kept, a new send, the team told once, read again', (select status = 'submitted' and submit_count = 2 and submitted_at > now() - interval '1 minute' and files->0->>'path' = 'old' and files->1->>'item' = 'wallet' from proof_requests) and (select count(*) = 1 from calls where k = 'proof_request') and (proof_link_questions(pg_temp.t())->>'reading')::boolean);
create function pg_temp.closed(p_set text) returns boolean language plpgsql as $$ declare r boolean; begin
  begin execute 'update public.'||p_set; r := not app_private.proof_request_open(pg_temp.t()) and pg_temp.err('wallet', pg_temp.f('a.pdf')) = 'link closed'; raise exception 'undo'; exception when others then return r; end; end $$;
select pg_temp.ok('closed when: '||s, pg_temp.closed(s)) from unnest(array[
  $q$proof_requests set status = 'reviewed'$q$, $q$proof_requests set expires_at = now()$q$, $q$proof_requests set created_by = 'Papers rule'$q$, $q$proof_requests set created_by = 'Betting rule'$q$,
  $q$proof_requests set items = items || '[{"id":"bet_promise","kind":"promise"}]'$q$, $q$proof_requests set items = '[{"id":"q","kind":"question"}]'$q$,
  $q$proof_requests set files = (select jsonb_agg('{}'::jsonb) from generate_series(1, 30))$q$, $q$users set loan_access_status = 'rejected'$q$]) s;
select 'all passed';
