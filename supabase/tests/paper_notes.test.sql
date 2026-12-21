-- Behaviour test for 20261216220000_paper_notes.sql, on a throwaway database:
--   1. this file (stand-ins)   2. the migration, twice   3. this file with -v run_tests=1. Everyone here is made up.
\set ON_ERROR_STOP 1
\if :{?run_tests}
begin;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.ck(name text, got text, want text) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '% : got %, want %', name, got, want; end if; raise notice 'ok %', name; end $$;
create or replace function pg_temp.fails(name text, q text, code text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlstate = code then raise notice 'ok %', name; return; end if;
    raise exception '% : got % (%), want %', name, sqlstate, sqlerrm, code;
  end;
  raise exception '% : it worked, want %', name, code;
end $$;
insert into public.users (id, username) values (pg_temp.u(1), 'team'), (pg_temp.u(2), 'ana'), (pg_temp.u(3), 'ben');

-- signed out
select set_config('test.uid', '', true), set_config('test.admin', 'false', true);
select pg_temp.fails('signed out cannot save', $q$select public.save_paper_note('papers_bill', 'x')$q$, '42501');
select pg_temp.ck('signed out reads nothing', public.my_paper_notes()::text, '{}');

-- Ana writes, changes and takes back
select set_config('test.uid', pg_temp.u(2)::text, true);
select pg_temp.ck('saved, as one line', public.save_paper_note('papers_payslips', E'  My pay was\n\n late\tthis month ') ->> 'note', 'My pay was late this month');
select pg_temp.ck('read back', public.my_paper_notes()::text, '{"papers_payslips": "My pay was late this month"}');
select public.save_paper_note('papers_payslips', 'Two payslips, one company');
select pg_temp.ck('changing it keeps one row', (select count(*) || ' ' || max(note) from public.paper_notes), '1 Two payslips, one company');
select pg_temp.ck('a long one is cut at 300', length(public.save_paper_note('papers_bill', repeat('a', 900)) ->> 'note')::text, '300');
select pg_temp.ck('only blanks = taken back', public.save_paper_note('papers_bill', E' \n ') ->> 'note', '');
select pg_temp.ck('...and gone', (select count(*)::text from public.paper_notes where paper = 'papers_bill'), '0');
select pg_temp.ck('taking back nothing is fine', public.save_paper_note('papers_gscore', null) ->> 'ok', 'true');
select pg_temp.ck('an unknown paper is not saved', public.save_paper_note('users', 'x') ->> 'ok', 'false');
select pg_temp.ck('no paper is not saved', public.save_paper_note(null, 'x') ->> 'ok', 'false');
select pg_temp.ck('words that look like code stay words', public.save_paper_note('papers_history', $q$'); drop table public.users; --$q$) ->> 'note', $q$'); drop table public.users; --$q$);

-- an older request keeps its own note
update public.paper_notes set created_at = now() - interval '3 days', updated_at = now() - interval '3 days' where paper = 'papers_payslips';
select pg_temp.ck('an old note does not fill the box', public.my_paper_notes() ->> 'papers_payslips', null);
select public.save_paper_note('papers_payslips', 'New company');
select pg_temp.ck('...and a new one is a new row', (select count(*)::text from public.paper_notes where paper = 'papers_payslips'), '2');
select public.save_paper_note('papers_payslips', '');
select pg_temp.ck('taking back the new one leaves the old', (select string_agg(note, ',') from public.paper_notes where paper = 'papers_payslips'), 'Two payslips, one company');

-- Ben sees and changes nothing of hers
select set_config('test.uid', pg_temp.u(3)::text, true);
select pg_temp.ck('another borrower reads nothing', public.my_paper_notes()::text, '{}');
select public.save_paper_note('papers_payslips', '');
select pg_temp.ck('...and takes nothing back', (select count(*)::text from public.paper_notes where user_id = pg_temp.u(2)), '2');
select pg_temp.fails('a borrower cannot read the team list', format('select public.admin_paper_notes(%L)', pg_temp.u(2)), '42501');
set local role authenticated;
select pg_temp.fails('no table access', 'select * from public.paper_notes', '42501');
select pg_temp.fails('no table writes', format('insert into public.paper_notes (user_id, paper, note) values (%L, ''papers_bill'', ''x'')', pg_temp.u(2)), '42501');
reset role;
set local role anon;
select pg_temp.fails('anon cannot call save', $q$select public.save_paper_note('papers_bill', 'x')$q$, '42501');
select pg_temp.fails('anon cannot call the team list', format('select public.admin_paper_notes(%L)', pg_temp.u(2)), '42501');
reset role;

-- the team
select set_config('test.uid', pg_temp.u(1)::text, true), set_config('test.admin', 'true', true);
insert into public.paper_notes (user_id, paper, note, created_at, updated_at) values
  (pg_temp.u(2), 'papers_payslips', 'Newest', now(), now()), (pg_temp.u(2), 'papers_bill', 'Too old', now() - interval '200 days', now() - interval '200 days');
select pg_temp.ck('the newest for each paper, newest first', (select string_agg(x->>'paper' || '=' || left(x->>'note', 6), ',' order by x->>'paper') from jsonb_array_elements(public.admin_paper_notes(pg_temp.u(2))) x),
  $q$papers_history='); dr,papers_payslips=Newest$q$);
select pg_temp.ck('with the time', (public.admin_paper_notes(pg_temp.u(2)) -> 0 ->> 'at' is not null)::text, 'true');
select pg_temp.ck('nobody = none', public.admin_paper_notes(pg_temp.u(3))::text, '[]');
delete from public.users where id = pg_temp.u(2);
select pg_temp.ck('a deleted account takes its notes along', (select count(*)::text from public.paper_notes), '0');
rollback;
\echo 'all passed'
\else
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema if not exists auth; create schema if not exists private;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create or replace function private.current_user_is_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), '') = 'true' $$;
create table if not exists public.users (id uuid primary key, username text);
\endif
