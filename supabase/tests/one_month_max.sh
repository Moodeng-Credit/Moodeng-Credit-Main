#!/bin/bash
# Runs one_month_max.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
set -euo pipefail
cd "$(dirname "$0")/../.."
db=one_month_max_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
export PGOPTIONS='-c client_min_messages=warning'
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/old_loan_plan.test.sql # the stand-in tables
psql -qX -v ON_ERROR_STOP=1 -d "$db" -c 'drop function if exists app_private.payday_split_first(uuid, date, date)' # the real one comes below
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/payday_plus_one.test.sql # and the payday ones
for file in 20261202120000_payday_due 20261213190000_payday_plus_one 20261213210000_payday_split_server 20261224100000_old_loan_plan 20261224180000_old_loan_start_at_15 20261225130000_old_loan_contract 20261225160000_old_loan_closed_note 20261225235000_loan_deal 20261228043000_one_month_max 20261228043000_one_month_max; do
  psql -qX -v ON_ERROR_STOP=1 -d "$db" -f "supabase/migrations/$file.sql" > /dev/null
done
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/one_month_max.test.sql
