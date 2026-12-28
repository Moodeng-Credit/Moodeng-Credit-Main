#!/bin/bash
# Runs still_interested.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins, then the
# migrations twice, then the tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=still_interested_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
t=supabase/tests/still_interested.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
for _ in 1 2; do
  for m in 20261228140000_still_interested 20261228150000_still_interested_after_call_reminder; do
    psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f supabase/migrations/$m.sql 2>&1 | grep -v NOTICE || true
  done
done
# The second one once more by itself: it must not add its line again.
psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f supabase/migrations/20261228150000_still_interested_after_call_reminder.sql
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t
