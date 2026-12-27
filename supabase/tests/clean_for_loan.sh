#!/bin/bash
# Runs clean_for_loan.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), on top of the files
# the checklist stands on. The checklist's own tests run again on the new version of it.
set -euo pipefail
cd "$(dirname "$0")/../.."
quiet() { psql -qX -v ON_ERROR_STOP=1 "$@" >/dev/null; }
for test in clean_for_loan person_checklist; do
  db=${test}_loan_$$
  createdb "$db"
  trap 'dropdb --if-exists "$db"' EXIT
  for t in stuck_people person_checklist clean_for_loan; do quiet -d "$db" -f "supabase/tests/$t.test.sql" 2>/dev/null; done
  quiet -1 -d "$db" -f supabase/migrations/20261225219000_stuck_people.sql 2>/dev/null
  sed -n '/^-- ── 3 ──/,$p' supabase/migrations/20261225222000_paper_nudges.sql | quiet -1 -d "$db" 2>/dev/null
  sed '/^-- ── 4 ──/,$d' supabase/migrations/20261226000000_one_eligibility_checklist.sql | quiet -1 -d "$db" 2>/dev/null
  for _ in 1 2; do quiet -1 -d "$db" -f supabase/migrations/20261227181500_clean_for_loan.sql; done
  psql -qXAt -d "$db" -v run_tests=1 -f "supabase/tests/$test.test.sql" 2>&1 | grep -v '^|*$' | grep -v 'NOTICE\|WARNING\|CONTEXT\|^\(PL/pgSQL\|SQL\) ' | tail -60
  dropdb "$db"
done
