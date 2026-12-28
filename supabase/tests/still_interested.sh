#!/bin/bash
# Runs still_interested.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins, then the
# migration twice, then the tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=still_interested_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
t=supabase/tests/still_interested.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f supabase/migrations/20261228140000_still_interested.sql 2>&1 | grep -v NOTICE || true; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t
