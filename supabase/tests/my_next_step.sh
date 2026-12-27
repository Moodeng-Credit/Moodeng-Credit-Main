#!/bin/bash
# Runs my_next_step.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): its stand-ins, then the
# migration twice, then the tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=my_next_step_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
new=supabase/migrations/20261225212000_my_next_step.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/my_next_step.test.sql 2>/dev/null
psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f "$new" >/dev/null
psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f "$new" >/dev/null
# What 20261226000000 changes of it (its part 4: their own papers next to what is missing), twice.
for _ in 1 2; do sed -n '/^-- ── 4 ──/,$p' supabase/migrations/20261226000000_one_eligibility_checklist.sql | psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" >/dev/null; done
# 20261227110000, twice: papers they owe while it is our turn. Two helpers of the papers rule come from their own migrations.
{
   sed -n '/^create or replace function app_private.stage_cannot_get(/,/^\$\$;/p' supabase/migrations/20261225219000_stuck_people.sql
   sed -n '/^create or replace function app_private.papers_items(/,/^\$\$;/p' supabase/migrations/20261215250000_papers_gaps.sql
} | psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" >/dev/null
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f supabase/migrations/20261227110000_card_owed_papers.sql >/dev/null; done
# 20261227220000, twice: moodeng.app/papers puts what is missing on a link our team sent. With the real names of the papers.
sed -n '/^create or replace function app_private.paper_of_item(/,/^\$\$;/p' supabase/migrations/20261215250000_papers_gaps.sql | psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" >/dev/null
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f supabase/migrations/20261227220000_papers_page_asks_all.sql >/dev/null; done
# 20261228050000, twice: ID checked, and the call still comes first.
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f supabase/migrations/20261228050000_next_step_call_first.sql >/dev/null; done
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/my_next_step.test.sql 2>&1 | grep -v '^|*$' | tail -60
