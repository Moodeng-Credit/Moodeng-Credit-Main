#!/bin/bash
# Runs betting_counted_again.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins and
# migrations of approve_card_second_part.sh, 20261225232000, then 20261227150000 twice. The older Approve card tests run on
# top of it too, in a database of their own: what they say must not change.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=betting_counted_again_$$
trap 'dropdb --if-exists "$db"; dropdb --if-exists "${db}_old"' EXIT
t=supabase/tests/betting_counted_again.test.sql
m=supabase/migrations
run() { psql -qX -v ON_ERROR_STOP=1 -d "$1" "${@:2}"; }
for d in "$db" "${db}_old"; do
  createdb "$d"
  run "$d" -v stand_ins=1 -f supabase/tests/approve_card_not_checked.test.sql
  run "$d" -v stand_ins=1 -f supabase/tests/approve_card_second_part.test.sql
  run "$d" -f $m/20261225220000_late_photo_checks.sql
  # The time it went live is a fixed date: here it is always 3 days ago, so the tests mean the same on any day.
  for f in $m/20261225216000_approve_card_not_checked.sql $m/20261225221000_approve_card_second_part.sql $m/20261225232000_approve_card_live_since.sql; do
    sed -E "s/timestamptz '[^']*' as live_since/now() - interval '3 days' as live_since/" "$f" | run "$d"
  done
  run "$d" -v stand_ins=1 -f $t
  for _ in 1 2; do run "$d" -f $m/20261227150000_betting_counted_again.sql; done
done
psql -qXAt -v ON_ERROR_STOP=1 -d "${db}_old" -v run_tests=1 -f supabase/tests/approve_card_second_part.test.sql | grep -v '^|*$' | grep -v '^ok '
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t | grep -v '^|*$'
