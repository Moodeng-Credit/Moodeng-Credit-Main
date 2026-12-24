#!/bin/bash
# Runs interview_explain.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the income
# questions and the interview as they were built, then 20261225000000 twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=interview_explain_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" 2>&1 | grep -v 'NOTICE' || true; }
m=supabase/migrations
run -f supabase/tests/income_intake.test.sql
for f in $m/20261128190100_*.sql $m/20261129100000_*.sql $m/20261129200000_*.sql; do run -f "$f"; done
run -f supabase/tests/income_interview.test.sql
run -f $m/20261130100000_income_interview.sql
run -c "alter table public.pre_screenings add column if not exists files_removed_at timestamptz, add column if not exists draft_answers jsonb, add column if not exists intake_reads jsonb, add column if not exists created_at timestamptz default now();
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable as \$\$ select coalesce(current_setting('test.admin', true), '') = 'on' \$\$;"
run -f $m/20261216233000_admin_interview_videos.sql
for _ in 1 2; do run -f $m/20261225000000_interview_explain.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/interview_explain.test.sql 2>&1 | grep -v '^|*$'
