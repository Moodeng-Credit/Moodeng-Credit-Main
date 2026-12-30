#!/bin/bash
# Runs 20261229190000_spending_account_lock.sql twice on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), on
# the real spending_state and the real decide_pre_screening. Made-up people only.
set -euo pipefail
cd "$(dirname "$0")/../.."
M=supabase/migrations
db=spending_lock_$$
trap 'dropdb --if-exists "$db" 2>/dev/null' EXIT
quiet() { PGOPTIONS="-c client_min_messages=error" psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
createdb "$db"
quiet <<'SQL'
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema auth; create schema private; create schema app_private;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function private.current_user_is_admin() returns boolean language sql stable as $$ select true $$;
create function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select true $$;
create function app_private.pre_screening_call(jsonb) returns void language sql as $$ select $$;
create table public.users (id uuid primary key, username text, display_name text, loan_access_status text default 'none', market text);
create table public.telegram_bot_settings (key text primary key, value text);
create table public.pre_screenings (id uuid primary key, user_id uuid, status text, team_decision text, team_decided_by text, team_decided_at timestamptz, team_reason text);
create table public.document_scans (user_id uuid, doc_type text, created_at timestamptz);
create table public.income_documents (user_id uuid, doc_type text, status text, created_at timestamptz, analyzed_at timestamptz);
create table public.paper_passes (user_id uuid, given_by uuid, ends_at timestamptz, cancelled_at timestamptz);
SQL
sed -n '/^-- ── 1 ──/,/^\/\* For the edge functions/p' $M/20261228213000_spending_account_first.sql | sed '$d' | quiet -1
awk 'index(tolower($0), "create or replace function public.decide_pre_screening(") == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' \
  "$(grep -li 'function public.decide_pre_screening' $M/*.sql | grep -v spending_account_lock | sort | tail -1)" | quiet
for _ in 1 2; do quiet -1 -f $M/20261229190000_spending_account_lock.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/spending_account_lock.test.sql 2>&1 | grep -v '^|*$' | tail -20
