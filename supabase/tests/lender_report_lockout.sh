#!/bin/bash
# Runs lender_report_lockout.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the function
# as it was before (20261112150000), its answer kept for comparison, then 20261225210220_lender_report_lockout.sql twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=lender_lockout_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
run -f supabase/tests/lender_report_lockout.test.sql
awk 'index($0, "create or replace function public.credit_line_lender_report(") == 1 { on = 1 } on { print } on && /^\$(function)?\$;$/ { exit }' \
   supabase/migrations/20261112150000_credit_line_report_vault_and_repay_wallet.sql | run
run -v before=1 -f supabase/tests/lender_report_lockout.test.sql
run -f supabase/migrations/20261225210220_lender_report_lockout.sql
run -f supabase/migrations/20261225210220_lender_report_lockout.sql 2>/dev/null
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/lender_report_lockout.test.sql 2>&1 | grep -v '^|*$' | tail -40
