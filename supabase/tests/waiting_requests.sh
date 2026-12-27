#!/bin/bash
# Runs waiting_requests.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): what
# stuck_what_is_missing.sh stands on, its update, this update twice, then the tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=waiting_requests_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
run -f supabase/tests/stuck_people.test.sql 2>/dev/null
run -1 -f supabase/migrations/20261225219000_stuck_people.sql >/dev/null
sed -n '/^-- ── 3 ──/,$p' supabase/migrations/20261225222000_paper_nudges.sql | run -1 >/dev/null
run -f supabase/tests/stuck_what_is_missing.test.sql >/dev/null 2>&1
run -1 -f supabase/migrations/20261227140000_stuck_what_is_missing.sql >/dev/null 2>&1
run -f supabase/tests/waiting_requests.test.sql >/dev/null
for _ in 1 2; do run -1 -f supabase/migrations/20261228010000_waiting_requests_and_queue.sql >/dev/null 2>&1; done
run -At -v run_tests=1 -f supabase/tests/waiting_requests.test.sql 2>&1 | sed 's/^psql:[^ ]* //' | grep -v '^$'
