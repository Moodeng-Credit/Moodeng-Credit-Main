#!/bin/bash
# Runs people_paths.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of
# stuck_people.test.sql, person_checklist.test.sql and its own, the files it stands on, then the migration twice, then the tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=people_paths_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
quiet() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null 2>&1; }
quiet -f supabase/tests/stuck_people.test.sql
quiet -f supabase/tests/person_checklist.test.sql
quiet -1 -f supabase/migrations/20261225219000_stuck_people.sql
sed -n '/^-- ── 3 ──/,$p' supabase/migrations/20261225222000_paper_nudges.sql | quiet -1
sed '/^-- ── 4 ──/,$d' supabase/migrations/20261226000000_one_eligibility_checklist.sql | quiet -1
quiet -f supabase/tests/people_paths.test.sql
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f supabase/migrations/20261227100000_people_paths.sql 2>&1 | grep -v NOTICE || true; done
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/people_paths.test.sql 2>&1 | grep -v '^|*$' | grep -v 'NOTICE\|WARNING\|CONTEXT\|^\(PL/pgSQL\|SQL\) ' | tail -60
