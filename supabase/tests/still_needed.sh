#!/bin/bash
# Runs still_needed.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins, then
# 20261230010000 and 20261230020000, each twice, then still_needed as 20261230080000 has it (paper_states stays the
# stand-in here: received_counts_everywhere.sh runs the real one).
set -euo pipefail
cd "$(dirname "$0")/../.."
db=still_needed_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/still_needed.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261230010000_still_needed.sql; done
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261230020000_asks_counted_exactly.sql; done
sed -n '/^create or replace function app_private.still_needed(/,/^\$\$;/p' supabase/migrations/20261230080000_received_counts_everywhere.sql | psql -qX -v ON_ERROR_STOP=1 -d "$db"
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t
