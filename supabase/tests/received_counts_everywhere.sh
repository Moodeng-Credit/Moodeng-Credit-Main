#!/bin/bash
# Runs received_counts_everywhere.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the
# stand-ins of still_needed.test.sql, 20261230010000 and 20261230020000, the stand-ins of this test, paper_states as it
# was before (kept as paper_states_before, to compare), then 20261230080000 twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=received_counts_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/received_counts_everywhere.test.sql
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
run -v stand_ins=1 -f supabase/tests/still_needed.test.sql
run -f supabase/migrations/20261230010000_still_needed.sql
run -f supabase/migrations/20261230020000_asks_counted_exactly.sql
run -v stand_ins=1 -f $t
awk '/^CREATE OR REPLACE FUNCTION app_private.paper_states\(/ { on = 1; sub(/paper_states/, "paper_states_before") } on { print } on && /^\$function\$/ { exit }' \
   supabase/migrations/20261229020000_keep_or_new_limit.sql | run
for _ in 1 2; do run -f supabase/migrations/20261230080000_received_counts_everywhere.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t
