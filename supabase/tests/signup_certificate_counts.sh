#!/bin/bash
# Runs signup_certificate_counts.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), on top of
# the files the checklist stands on. Then the checklist's own tests and those of clean_for_loan run on the new version.
# Part 2 of the migration changes two long functions in place and stops by itself when they are not what it expects.
set -euo pipefail
cd "$(dirname "$0")/../.."
quiet() { psql -qX -v ON_ERROR_STOP=1 "$@" >/dev/null; }
for test in signup_certificate_counts clean_for_loan person_checklist; do
  db=${test}_letter_$$
  createdb "$db"
  trap 'dropdb --if-exists "$db"' EXIT
  for t in stuck_people person_checklist clean_for_loan betting_line signup_certificate_counts; do quiet -d "$db" -f "supabase/tests/$t.test.sql" 2>/dev/null; done
  quiet -1 -d "$db" -f supabase/migrations/20261225219000_stuck_people.sql 2>/dev/null
  sed -n '/^-- ── 3 ──/,$p' supabase/migrations/20261225222000_paper_nudges.sql | quiet -1 -d "$db" 2>/dev/null
  sed '/^-- ── 4 ──/,$d' supabase/migrations/20261226000000_one_eligibility_checklist.sql | quiet -1 -d "$db" 2>/dev/null
  quiet -1 -d "$db" -f supabase/migrations/20261227181500_clean_for_loan.sql
  # The older tests know the betting line as it was before this one.
  if [ "$test" = signup_certificate_counts ]; then quiet -1 -d "$db" -f supabase/migrations/20261227223000_betting_line_two_more.sql; fi
  for _ in 1 2; do sed '/^-- ── 2 ──/,/^-- ── 3 ──/d' supabase/migrations/20261228001000_signup_certificate_counts.sql | quiet -1 -d "$db"; done
  psql -qXAt -d "$db" -v run_tests=1 -f "supabase/tests/$test.test.sql" 2>&1 | grep -v '^|*$' | grep -v 'NOTICE\|WARNING\|CONTEXT\|^\(PL/pgSQL\|SQL\) ' | tail -60
  dropdb "$db"
done
