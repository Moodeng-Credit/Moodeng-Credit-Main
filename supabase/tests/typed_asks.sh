#!/bin/bash
# Runs typed_asks.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of
# still_needed.test.sql, 20261230010000 and 20261230020000, the stand-ins of this test, then 20261230100000 twice. The checks
# of still_needed.test.sql run on top as well: every ask of before must count as before.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=typed_asks_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/typed_asks.test.sql
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
run -v stand_ins=1 -f supabase/tests/still_needed.test.sql
run -f supabase/migrations/20261230010000_still_needed.sql
run -f supabase/migrations/20261230020000_asks_counted_exactly.sql
run -v stand_ins=1 -f $t
for _ in 1 2; do run -f supabase/migrations/20261230100000_typed_asks.sql; done
run -At -v run_tests=1 -f supabase/tests/still_needed.test.sql
run -At -v run_tests=1 -f $t
