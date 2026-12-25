#!/bin/bash
# Runs own_account_and_due_day.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins for the
# tables, the real score (20260506003000), then 20261226020000 twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=own_account_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/own_account_and_due_day.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20260506003000_consensus_risk_score.sql 2> >(grep -v NOTICE >&2)
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v after_score=1 -f $t
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261226020000_own_account_and_due_day.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t | grep -v '^|*$'
