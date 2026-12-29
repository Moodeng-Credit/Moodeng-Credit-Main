#!/bin/bash
# Runs stuck_people.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): its stand-ins, then the
# migration twice, what 20261225222000 changes of it on live (its part 3) twice, 20261228130000 twice, then the tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=stuck_people_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
new=supabase/migrations/20261225219000_stuck_people.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/stuck_people.test.sql 2>/dev/null
psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f "$new" >/dev/null
psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f "$new" >/dev/null
for _ in 1 2; do sed -n '/^-- ── 3 ──/,$p' supabase/migrations/20261225222000_paper_nudges.sql | psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" >/dev/null; done
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f supabase/migrations/20261228130000_undecided_stay_on_the_list.sql >/dev/null; done
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/stuck_people.test.sql 2>&1 | grep -v '^|*$' | grep -v 'NOTICE\|WARNING\|CONTEXT\|^\(PL/pgSQL\|SQL\) ' | tail -60
