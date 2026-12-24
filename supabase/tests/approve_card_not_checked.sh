#!/bin/bash
# Runs approve_card_not_checked.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins,
# what the function gave before, then 20261225216000 twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=approve_card_not_checked_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/approve_card_not_checked.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
m=supabase/migrations/20261225216000_approve_card_not_checked.sql
# The time it went live is a fixed date: here it is always 3 days ago, so the tests mean the same on any day.
[ "$(grep -c "timestamptz '[^']*' as live_since" $m)" = 1 ]
for _ in 1 2; do sed "s/timestamptz '[^']*' as live_since/now() - interval '3 days' as live_since/" $m | psql -qX -v ON_ERROR_STOP=1 -d "$db"; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t | grep -v '^|*$'
