#!/bin/bash
# Runs old_loan_plan.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
set -euo pipefail
cd "$(dirname "$0")/../.."
db=old_loan_plan_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/old_loan_plan.test.sql
for file in 20261224100000_old_loan_plan 20261224180000_old_loan_start_at_15 20261225130000_old_loan_contract 20261225160000_old_loan_closed_note 20261227163100_scammed_people; do
  for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -d "$db" -f "supabase/migrations/$file.sql" 2>&1 | grep -v NOTICE || true; done
done
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/old_loan_plan.test.sql
