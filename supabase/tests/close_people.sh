#!/bin/bash
# Runs close_people.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins, the
# migrations twice, then the tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=close_people_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/close_people.test.sql >/dev/null
for _ in 1 2; do
  for m in 20261227180000_close_people 20261227231000_close_people_everyone; do
    psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f "supabase/migrations/$m.sql" 2>&1 >/dev/null | grep -v NOTICE || true
  done
done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f supabase/tests/close_people.test.sql 2>&1 | grep -v '^|*$' | grep -v '^CONTEXT\|^SQL ' | tail -40
