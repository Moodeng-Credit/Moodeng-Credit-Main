#!/bin/bash
# Runs quiet_call_offer.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of the
# quiet check, the migrations (the new one twice), then the tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=quiet_call_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
run -v stand_ins=1 -f supabase/tests/quiet_check.test.sql
run -v stand_ins=1 -f supabase/tests/quiet_call_offer.test.sql
run -1 -f supabase/migrations/20261227160000_quiet_check.sql 2>&1 | grep -v NOTICE || true
run -1 -f supabase/migrations/20261227235800_team_message_holds_reminder.sql
for _ in 1 2; do run -1 -f supabase/migrations/20261228030000_quiet_call_offer.sql 2>&1 | grep -v NOTICE || true; done
for _ in 1 2; do run -1 -f supabase/migrations/20261228040000_quiet_call_no_passed_reminder.sql; done
run -At -v run_tests=1 -f supabase/tests/quiet_call_offer.test.sql
