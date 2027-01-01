#!/bin/bash
# Runs 20261231080000_second_contact_viber.sql twice on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at
# it), after the two migrations it builds on. The Viber tables are small stand-ins. Made-up people only.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=second_contact_viber_$$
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
create table public.users (id uuid primary key, username text, email text, market text, is_test boolean default false,
  whatsapp_number text, whatsapp_contact_id text, whatsapp_verified_at timestamptz, viber_number text);
insert into public.users (id, username) select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'person' || n from generate_series(1, 9) n;
create table public.viber_outbox (id bigserial primary key, user_id uuid, phone text not null, body text not null,
  kind text not null constraint viber_outbox_kind_check check (kind = any (array['code', 'welcome', 'reminder', 'test'])), status text not null default 'queued',
  attempts integer not null default 0, error text, created_at timestamptz not null default now(), claimed_at timestamptz, sent_at timestamptz);
create table public.viber_inbox (id bigserial primary key, user_id uuid, phone text not null, body text not null, received_at timestamptz not null default now());
create table private.viber_alerts (id bigserial primary key, kind text, message text);
create table private.team_posts (id bigserial primary key, body text);
create function private.viber_team_post(p_text text) returns boolean language sql as $$ insert into private.team_posts (body) values (p_text) returning true $$;
create function private.viber_relay_token_ok(p_token text) returns boolean language sql as $$ select p_token = 'good' $$;
SQL
quiet -f supabase/migrations/20261230220000_whatsapp_direct.sql
quiet -1 -f supabase/migrations/20261231010000_second_contact.sql
for _ in 1 2; do quiet -1 -f supabase/migrations/20261231080000_second_contact_viber.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/second_contact_viber.test.sql 2>&1 | grep -v '^|*$' | tail -40
