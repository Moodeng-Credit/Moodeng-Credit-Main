#!/bin/bash
# Runs loans_public_read.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it),
# once from the repo's old starting point and once from live's.
set -euo pipefail
cd "$(dirname "$0")/../.."
migration=supabase/migrations/20261220230000_loans_public_read_unpaid_only.sql
tests=supabase/tests/loans_public_read.test.sql
db=""
trap '[ -n "$db" ] && dropdb --if-exists "$db"' EXIT
for start in repo live; do
   db=loans_public_read_${start}_$$
   createdb "$db"
   psql -qX -v ON_ERROR_STOP=1 -v start="$start" -d "$db" -f "$tests"
   echo "start=$start, before: $(psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v show=1 -f "$tests")"
   PGOPTIONS="-c client_min_messages=warning" psql -qX -v ON_ERROR_STOP=1 -d "$db" -f "$migration"
   PGOPTIONS="-c client_min_messages=warning" psql -qX -v ON_ERROR_STOP=1 -d "$db" -f "$migration"
   echo "start=$start, after:  $(psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v show=1 -f "$tests")"
   psql -qXAt -d "$db" -v run_tests=1 -f "$tests" | grep -v '^|*$' | tail -30
   dropdb "$db"
   db=""
done
