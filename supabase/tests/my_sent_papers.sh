#!/bin/bash
# Runs my_sent_papers.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): small tables, the real helpers from their
# migrations, then 20270102000000 twice.
set -euo pipefail
export PGOPTIONS='--client-min-messages=error'
cd "$(dirname "$0")/../.."
db=my_sent_papers_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
# The newest text of one helper, from the migration that has it.
helper() { awk -v name="app_private.$1" 'tolower($0) ~ "^create or replace function " name "\\(" { on = 1 } on { print } on && /\$\$;|\$function\$;/ { exit }' "$(grep -il "create or replace function app_private.$1(" supabase/migrations/*.sql | tail -1)"; }
run <<'SQL'
create schema app_private; create schema auth;
do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.users (id uuid primary key, user_role text, loan_access_status text, account_status text default 'active', loan_requests_blocked boolean, blocked_for_good_at timestamptz);
create table public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid, files jsonb, note text, status text default 'done', doc_type text, extracted jsonb, flags jsonb, score int, memo text, ai_note text, risk text,
  decision text, decision_reason text, decided_by text, verdict text, resend_reason text, checks jsonb, doc_checks jsonb, metrics jsonb, created_at timestamptz);
create table public.paper_sends (doc_id uuid, user_id uuid, paper text, created_at timestamptz);
create table public.borrower_statements (id uuid primary key default gen_random_uuid(), user_id uuid, context text, source_app text, files jsonb, submitted_at timestamptz, bet_total_php int, bet_names text[], bet_hold boolean, holder_match boolean, lender_names text[]);
create table public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, income_files jsonb, sent_at timestamptz, files_removed_at timestamptz, grade jsonb, score int, team_decision text, team_reason text);
create table public.proof_requests (id uuid primary key default gen_random_uuid(), user_id uuid, token text, items jsonb, files jsonb, created_by text, created_at timestamptz, submitted_at timestamptz, review text, review_note text, ai_read jsonb, bet_find jsonb);
create table public.document_scans (id uuid primary key default gen_random_uuid(), user_id uuid, paths text[], doc_type text, readable boolean, extracted jsonb, doc_checks jsonb, created_at timestamptz);
create table public.locked_pdfs (bucket text, path text, user_id uuid, opened_at timestamptz);
create table public.evidence_card_attempts (user_id uuid, card text, readable boolean, failed boolean, created_at timestamptz);
create function app_private.refused_why(uuid) returns text language sql as $$ select 'blur'::text $$;
create function app_private.link_pdf_waits(uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;
SQL
for name in evidence_try_date paper_periods paper_of_item read_kind; do helper "$name" | run; done
for _ in 1 2; do run -1 -f supabase/migrations/20270102000000_my_sent_papers.sql; done
run -At -f supabase/tests/my_sent_papers.test.sql
