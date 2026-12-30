#!/bin/bash
# Runs papers_rule_stops.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins
# of still_needed.test.sql, 20261230010000 and 20261230020000 (paper_asks and link_stop are the real ones), the
# stand-ins of this test, 20261230064000 twice, then still_needed as 20261230080000 has it.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=papers_rule_stops_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/papers_rule_stops.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f supabase/tests/still_needed.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261230010000_still_needed.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261230020000_asks_counted_exactly.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261230064000_papers_rule_stops.sql; done
sed -n '/^create or replace function app_private.still_needed(/,/^\$\$;/p' supabase/migrations/20261230080000_received_counts_everywhere.sql | psql -qX -v ON_ERROR_STOP=1 -d "$db"
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t
