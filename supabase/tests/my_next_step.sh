#!/bin/bash
# Runs my_next_step.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): its stand-ins, then the
# migration twice, then the tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=my_next_step_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
new=supabase/migrations/20261225212000_my_next_step.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/my_next_step.test.sql 2>/dev/null
psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f "$new" >/dev/null
psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f "$new" >/dev/null
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/my_next_step.test.sql 2>&1 | grep -v '^|*$' | tail -60
