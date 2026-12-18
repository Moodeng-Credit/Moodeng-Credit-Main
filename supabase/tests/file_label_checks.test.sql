-- Behaviour test for 20261216210000_file_label_checks.sql and 20261218160000_admin_file_labels_cards.sql, on a throwaway database:
--   1. this file (stand-ins)   2. both migrations in order, the last one twice   3. this file with -v run_tests=1. Everyone here is made up.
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
insert into public.users (id, username, display_name) values (pg_temp.u(1), 'team', 'Team Person'), (pg_temp.u(2), 'borrower', null), (pg_temp.u(3), 'other', null);
insert into public.paper_sends (doc_id, user_id, paper) values (pg_temp.u(90), pg_temp.u(2), 'papers_payslips'), (pg_temp.u(91), pg_temp.u(3), 'papers_history');

-- A borrower can neither read nor write, by the functions or the table.
select set_config('test.uid', pg_temp.u(2)::text, true), set_config('test.admin', 'false', true);
select pg_temp.fails('borrower cannot read', format('select public.admin_file_labels(%L)', pg_temp.u(2)), '42501');
select pg_temp.fails('borrower cannot mark', format('select public.admin_check_file_label(%L, ''a/b.jpg'', ''payslip'', ''right'')', pg_temp.u(2)), '42501');
set local role authenticated;
select pg_temp.fails('no table access', 'select * from public.file_label_checks', '42501');
reset role;

select set_config('test.uid', pg_temp.u(1)::text, true), set_config('test.admin', 'true', true);
select pg_temp.ck('nothing yet', public.admin_file_labels(pg_temp.u(2)) ->> 'checks', '[]');
select pg_temp.ck('only their own sends', public.admin_file_labels(pg_temp.u(2)) ->> 'sent_for', jsonb_build_object(pg_temp.u(90), 'papers_payslips')::text);
select pg_temp.ck('no card photos', public.admin_file_labels(pg_temp.u(3)) ->> 'cards', '[]');
insert into public.evidence_card_attempts (user_id, card, path, readable, failed) values (pg_temp.u(2), 'gscore', 'u2/score.jpg', true, false), (pg_temp.u(3), 'bill', 'u3/bill.jpg', null, true);
select pg_temp.ck('only their own card photos', jsonb_array_length(public.admin_file_labels(pg_temp.u(2)) -> 'cards')::text, '1');
select pg_temp.ck('the card photo', public.admin_file_labels(pg_temp.u(2)) -> 'cards' -> 0 ->> 'path', 'u2/score.jpg');
select pg_temp.ck('one that failed is there too', public.admin_file_labels(pg_temp.u(3)) -> 'cards' -> 0 ->> 'failed', 'true');
select pg_temp.ck('right', public.admin_check_file_label(pg_temp.u(2), 'a/b.jpg', 'payslip', 'right', 'bill') -> 'checks' -> 0 ->> 'verdict', 'right');
select pg_temp.ck('right keeps no other label', public.admin_file_labels(pg_temp.u(2)) -> 'checks' -> 0 ->> 'correct', null);
select pg_temp.ck('who', public.admin_file_labels(pg_temp.u(2)) -> 'checks' -> 0 ->> 'by', 'Team Person');
select pg_temp.ck('wrong replaces it', public.admin_check_file_label(pg_temp.u(2), 'a/b.jpg', 'payslip', 'wrong', 'bank_statement') -> 'checks' -> 0 ->> 'correct', 'bank_statement');
select pg_temp.ck('still one mark', jsonb_array_length(public.admin_file_labels(pg_temp.u(2)) -> 'checks')::text, '1');
select pg_temp.fails('wrong needs what it is', format('select public.admin_check_file_label(%L, ''a/b.jpg'', ''payslip'', ''wrong'')', pg_temp.u(2)), '23514');
select pg_temp.fails('an odd label', format('select public.admin_check_file_label(%L, ''a/b.jpg'', ''payslip'', ''wrong'', ''Drop; it'')', pg_temp.u(2)), '23514');
select pg_temp.fails('an odd verdict', format('select public.admin_check_file_label(%L, ''a/b.jpg'', ''payslip'', ''maybe'')', pg_temp.u(2)), '23514');
select pg_temp.ck('another person has none', public.admin_file_labels(pg_temp.u(3)) ->> 'checks', '[]');
select pg_temp.ck('taken back', public.admin_check_file_label(pg_temp.u(2), 'a/b.jpg', 'payslip', null) ->> 'checks', '[]');
select pg_temp.ck('the paper itself is untouched', (select string_agg(paper, ',' order by paper) from public.paper_sends), 'papers_history,papers_payslips');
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
create table if not exists public.users (id uuid primary key, username text, display_name text);
create table if not exists public.paper_sends (doc_id uuid primary key, user_id uuid not null, paper text not null);
create table if not exists public.evidence_card_attempts (id bigint generated always as identity primary key, user_id uuid not null, card text not null, path text not null,
  readable boolean, failed boolean, created_at timestamptz not null default now());
\endif
