#!/bin/bash
# Runs my_interview_answers.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins, then 20270103010000 twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=interview_answers_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/my_interview_answers.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20270103010000_my_interview_answers.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t | grep -v '^|*$'
