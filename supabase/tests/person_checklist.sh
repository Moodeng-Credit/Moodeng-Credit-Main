#!/bin/bash
# Runs person_checklist.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of
# stuck_people.test.sql and its own, the files it stands on, then the migration twice, then the tests. The stuck list's own
# tests run on top of it too: a paper's "whose move" now comes from app_private.paper_tone.
set -euo pipefail
cd "$(dirname "$0")/../.."
new=supabase/migrations/20261226000000_one_eligibility_checklist.sql
quiet() { psql -qX -v ON_ERROR_STOP=1 "$@" >/dev/null; }
for test in person_checklist stuck_people; do
  db=${test}_with_checklist_$$
  createdb "$db"
  trap 'dropdb --if-exists "$db"' EXIT
  quiet -d "$db" -f supabase/tests/stuck_people.test.sql 2>/dev/null
  quiet -d "$db" -f supabase/tests/person_checklist.test.sql 2>/dev/null
  quiet -1 -d "$db" -f supabase/migrations/20261225219000_stuck_people.sql 2>/dev/null
  sed -n '/^-- ── 3 ──/,$p' supabase/migrations/20261225222000_paper_nudges.sql | quiet -1 -d "$db" 2>/dev/null
  # The borrower's card (part 4) has its own test: my_next_step.sh.
  for _ in 1 2; do sed '/^-- ── 4 ──/,$d' "$new" | quiet -1 -d "$db" 2>/dev/null; done
  psql -qXAt -d "$db" -v run_tests=1 -f "supabase/tests/$test.test.sql" 2>&1 | grep -v '^|*$' | grep -v 'NOTICE\|WARNING\|CONTEXT\|^\(PL/pgSQL\|SQL\) ' | tail -60
  dropdb "$db"
done
