#!/bin/bash
# Runs family_changes.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins, then 20270103060000 twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=family_changes_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/family_changes.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
for _ in 1 2; do PGOPTIONS="-c client_min_messages=error" psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20270103060000_family_changes.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t | grep -v '^|*$'
