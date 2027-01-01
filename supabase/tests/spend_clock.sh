#!/bin/bash
# Runs spend_clock.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): a stand-in of ads_report,
# then 20270102150000_spend_clock.sql twice (the second run must change nothing).
set -euo pipefail
export PGOPTIONS='--client-min-messages=notice'
cd "$(dirname "$0")/../.."
db=spend_clock_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
M=supabase/migrations; t=supabase/tests/spend_clock.test.sql
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
run -v stand_ins=1 -f $t
for _ in 1 2; do run --single-transaction -f $M/20270102150000_spend_clock.sql; done
run -At -v run_tests=1 -f $t
echo "spend_clock: all passed"
