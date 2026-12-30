#!/bin/bash
# Runs team_link_no_repeat.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins, then
# 20261230070000 twice, then the checks.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=team_link_no_repeat_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/team_link_no_repeat.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261230070000_team_link_no_repeat.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t
