#!/bin/bash
# Runs late_photo_checks.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins for the
# tables, then 20261225220000 twice and 20261227150000 (the amounts) twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=late_photo_checks_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/late_photo_checks.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261225220000_late_photo_checks.sql; done
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261227150000_betting_counted_again.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t | grep -v '^|*$'
