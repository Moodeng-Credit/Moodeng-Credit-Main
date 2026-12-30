#!/bin/bash
# Runs team_link_knows_waiting.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins
# of team_link_no_repeat.test.sql, 20261230070000, then 20261230090000 twice, then the checks of both files.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=team_link_knows_waiting_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f supabase/tests/team_link_no_repeat.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261230070000_team_link_no_repeat.sql
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261230090000_team_link_knows_waiting.sql; done
for t in team_link_no_repeat team_link_knows_waiting; do psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f supabase/tests/$t.test.sql; done
