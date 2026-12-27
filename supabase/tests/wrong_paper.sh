#!/bin/bash
# Runs wrong_paper.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of three other
# tests and its own, the real files it stands on, the migration twice, then the tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=wrong_paper_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
m=supabase/migrations
t=supabase/tests/wrong_paper.test.sql
quiet() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null 2> >(grep -v 'NOTICE' >&2); }
# one function as it is in its own migration
cut_fn() { sed -n "/^create or replace function $2(/,/^\\\$\\\$;/p" "$m/$1"; }
quiet -f supabase/tests/stuck_people.test.sql
quiet -f supabase/tests/person_checklist.test.sql
quiet -v stand_ins=1 -f $t
quiet -1 -f $m/20261225219000_stuck_people.sql
sed -n '/^-- ── 3 ──/,$p' $m/20261225222000_paper_nudges.sql | quiet -1
quiet -1 -f $m/20261225212000_my_next_step.sql
quiet -1 -f $m/20261226000000_one_eligibility_checklist.sql
{
   cut_fn 20261215250000_papers_gaps.sql app_private.paper_of_item
   cut_fn 20261215250000_papers_gaps.sql app_private.paper_link_items
   cut_fn 20261215250000_papers_gaps.sql app_private.papers_items
   cut_fn 20261215250000_papers_gaps.sql app_private.paper_link_state
} | quiet -1
quiet -1 -f $m/20261227110000_card_owed_papers.sql
quiet -v before=1 -f $t
for _ in 1 2; do quiet -1 -f $m/20261227230000_wrong_paper_still_missing.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t 2>&1 | grep -v '^|*$' | grep -v 'NOTICE'
