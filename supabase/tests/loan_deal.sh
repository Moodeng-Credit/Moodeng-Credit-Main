#!/bin/bash
# Runs loan_deal.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), and the old loan plan's
# own tests again with this migration on top.
set -euo pipefail
cd "$(dirname "$0")/../.."
for test in old_loan_plan loan_deal; do
  db=loan_deal_$$_$test
  createdb "$db"
  trap 'dropdb --if-exists "$db"' EXIT
  psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/old_loan_plan.test.sql # the stand-in tables
  for file in 20261224100000_old_loan_plan 20261224180000_old_loan_start_at_15 20261225130000_old_loan_contract 20261225160000_old_loan_closed_note 20261225235000_loan_deal 20261225235000_loan_deal; do
    psql -qX -v ON_ERROR_STOP=1 -d "$db" -f "supabase/migrations/$file.sql" 2>&1 | grep -v NOTICE || true
  done
  echo "$test:"
  psql -qXAt -d "$db" -v run_tests=1 -f "supabase/tests/$test.test.sql"
  dropdb "$db"; trap - EXIT
done
