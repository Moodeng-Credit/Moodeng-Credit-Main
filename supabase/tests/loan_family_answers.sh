#!/bin/bash
# Runs 20261230210000_loan_family_answers.sql twice on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it),
# with the real save_about_you and save_family. Made-up people only.
set -euo pipefail
cd "$(dirname "$0")/../.."
M=supabase/migrations
db=loan_family_answers_$$
trap 'dropdb --if-exists "$db" 2>/dev/null' EXIT
quiet() { PGOPTIONS="-c client_min_messages=error" psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
createdb "$db"
quiet <<'SQL'
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema auth; create schema app_private;
grant usage on schema auth, public to anon, authenticated, service_role;
-- As on live: a new table in public is open to everyone until the migration closes it.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.users (id uuid primary key,
  about_gender text check (about_gender in ('female', 'male')), about_age smallint check (about_age between 18 and 99),
  about_kids smallint check (about_kids between 0 and 20), about_others smallint check (about_others between 0 and 20),
  about_you_at timestamptz, about_others_at timestamptz,
  -- The newest save_about_you writes these too (20270103110000).
  about_kids_in_school smallint check (about_kids_in_school between 0 and 20), about_kids_in_school_at timestamptz);
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid references public.users (id),
  loan_amount numeric not null, loan_status text default 'Requested', funded_at timestamptz, on_hold_since timestamptz, created_at timestamptz default now());
alter table public.loans enable row level security;
create policy own_insert on public.loans for insert to authenticated with check (borrower_user_id = auth.uid());
create policy open_read on public.loans for select to authenticated using (true);
insert into public.users (id) select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid from generate_series(1, 6) n;
-- A loan from before the migration, of someone who has answered: it must stay without a row.
update public.users set about_kids = 1, about_you_at = now() where id = '00000000-0000-0000-0000-000000000006';
insert into public.loans (id, borrower_user_id, loan_amount) values ('11111111-0000-0000-0000-000000000099', '00000000-0000-0000-0000-000000000006', 20);
SQL
# The newest save_about_you and save_family.
for f in save_about_you save_family; do
  awk -v f="create or replace function public.$f(" 'index(tolower($0), f) == 1 { on = 1 } on { print } on && /^\$(function|fn)?\$;$/ { exit }' \
    "$(grep -liE "create or replace function public\.$f\(" $M/*.sql | sort | tail -1)" | quiet
done
for _ in 1 2; do quiet -1 -f $M/20261230210000_loan_family_answers.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/loan_family_answers.test.sql 2>&1 | grep -v '^|*$' | tail -40
