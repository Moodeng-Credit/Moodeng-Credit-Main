#!/bin/sh
# 20261216190000_send_links.sql and 20261216200000_send_link_followup_answers.sql on a throwaway local Postgres (stand-ins, the migrations twice, the checks).
set -e
cd "$(dirname "$0")"
db="send_links_$$"
createdb "$db"
trap 'dropdb --if-exists "$db"; for r in anon authenticated service_role; do dropuser --if-exists "$r" 2>/dev/null || true; done' EXIT
psql -qX -d "$db" -f send_links.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f ../migrations/20261216190000_send_links.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f ../migrations/20261216190000_send_links.sql 2>&1 | grep -v NOTICE || true
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f ../migrations/20261216200000_send_link_followup_answers.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f ../migrations/20261216200000_send_link_followup_answers.sql 2>&1 | grep -v NOTICE || true
psql -qX -v ON_ERROR_STOP=1 -d "$db" -c "alter table public.income_documents add column if not exists questions jsonb, add column if not exists answers jsonb default '[]', add column if not exists decision text, add column if not exists decided_by text; create schema if not exists app_private; set check_function_bodies = off;
  create function public.income_doc_question_text(jsonb, text, text) returns text language sql as 'select \$1->>''en'''; create function app_private.paper_form_questions(jsonb, jsonb) returns table (q jsonb, answered boolean, ord bigint) language sql as 'select null::jsonb, false, 1::bigint where false';
  create function public.answer_my_paper_question(uuid, text, text) returns integer language sql as 'select 0'; create table if not exists public.loans (borrower_user_id uuid, loan_status text, repayment_status text);
  alter table public.users add column if not exists preferred_locale text, add column if not exists market text, add column if not exists loan_access_status text;"
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f ../migrations/20261217170000_paper_questions_everywhere.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f ../migrations/20261217170000_paper_questions_everywhere.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f ../migrations/20261225193000_send_link_reason.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f ../migrations/20261225193000_send_link_reason.sql
psql -qXAt -v run_tests=1 -d "$db" -f send_links.test.sql
