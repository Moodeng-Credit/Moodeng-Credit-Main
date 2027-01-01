#!/bin/bash
# Runs no_wallet_before_the_request.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins for the tables, the
# real score and the real daily check, then 20270102220000 twice, then its dry run.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=no_wallet_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/no_wallet_before_the_request.test.sql
n=20270102220000_no_wallet_before_the_request
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" 2> >(grep -v NOTICE >&2); }
run -v stand_ins=1 -f supabase/tests/own_account_and_due_day.test.sql
run -v stand_ins=1 -f $t
run -f supabase/migrations/20260506003000_consensus_risk_score.sql
run -f supabase/migrations/20261226020000_own_account_and_due_day.sql
# The function as the first migration made it: the line this changes has been the same since.
run -f <(sed -n '/^create or replace function app_private.run_admin_integrity_check/,/^\$\$;/p' supabase/migrations/20260518000000_admin_daily_integrity_check.sql)
psql -qX -d "$db" -f supabase/queries/dryrun_$n.sql 2>&1 | grep -o 'DRYRUN.*'
run -v before=1 -f $t
for _ in 1 2; do run -f supabase/migrations/$n.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t | grep -v '^|*$'
