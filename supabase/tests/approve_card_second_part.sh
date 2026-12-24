#!/bin/bash
# Runs approve_card_second_part.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins,
# 20261225216000, then 20261225221000 twice. OLD=1 leaves the new file out: every new check must fail then.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=approve_card_second_part_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/approve_card_second_part.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f supabase/tests/approve_card_not_checked.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
files=(supabase/migrations/20261225216000_approve_card_not_checked.sql)
[ -n "${OLD:-}" ] || files+=(supabase/migrations/20261225221000_approve_card_second_part.sql supabase/migrations/20261225221000_approve_card_second_part.sql)
# The time it went live is a fixed date: here it is always 3 days ago, so the tests mean the same on any day.
for m in "${files[@]}"; do
  [ "$(grep -c "timestamptz '2099-[^']*' as live_since" "$m")" = 1 ]
  sed "s/timestamptz '[^']*' as live_since/now() - interval '3 days' as live_since/" "$m" | psql -qX -v ON_ERROR_STOP=1 -d "$db"
done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -v has_new="$([ -n "${OLD:-}" ] && echo 0 || echo 1)" -f $t | grep -v '^|*$'
