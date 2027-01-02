#!/bin/bash
# Runs ready_for_call.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
set -euo pipefail
cd "$(dirname "$0")/../.."
db=ready_for_call_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/ready_for_call.test.sql >/dev/null
# Twice: the file can run again.
for _ in 1 2; do psql -qX1 -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261229180000_ready_for_call.sql >/dev/null 2>&1; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f supabase/tests/ready_for_call.test.sql 2>&1 | grep -v '^$' | grep -v 'NOTICE:  relation'
