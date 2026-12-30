#!/bin/bash
# Runs 20261231010000_second_contact.sql twice on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), with the
# real whatsapp_messages table. pg_cron is not there, so the schedule itself is not tested. Made-up people only.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=second_contact_$$
trap 'dropdb --if-exists "$db" 2>/dev/null' EXIT
quiet() { PGOPTIONS="-c client_min_messages=error" psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
createdb "$db"
quiet <<'SQL'
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema auth; create schema app_private; create schema private; create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
grant usage on schema auth, public to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.telegram_bot_settings (key text primary key, value text);
create table public.users (id uuid primary key, display_name text, market text, is_test boolean default false,
  whatsapp_number text, whatsapp_contact_id text, whatsapp_verified_at timestamptz, viber_number text);
alter table public.users enable row level security;
create policy own on public.users to authenticated using (id = auth.uid()) with check (id = auth.uid());
grant select, insert, update on public.users to authenticated;
insert into public.users (id) select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid from generate_series(1, 7) n;
SQL
quiet -f supabase/migrations/20261230220000_whatsapp_direct.sql
for _ in 1 2; do quiet -1 -f supabase/migrations/20261231010000_second_contact.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/second_contact.test.sql 2>&1 | grep -v '^|*$' | tail -50
