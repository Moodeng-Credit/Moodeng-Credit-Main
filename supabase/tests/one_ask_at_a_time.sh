#!/bin/bash
# Runs one_ask_at_a_time.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins of the
# tables and of the two jobs, then 20270102110000_one_ask_at_a_time.sql twice (the second run must change nothing).
set -euo pipefail
export PGOPTIONS='--client-min-messages=notice'
cd "$(dirname "$0")/../.."
db=one_ask_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
M=supabase/migrations; t=supabase/tests/one_ask_at_a_time.test.sql
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
run -v stand_ins=1 -f $t
for _ in 1 2; do run --single-transaction -f $M/20270102110000_one_ask_at_a_time.sql; done
run -At -v run_tests=1 -f $t
echo "one_ask_at_a_time: all passed"
