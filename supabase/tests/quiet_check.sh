#!/bin/bash
# Runs quiet_check.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins, then the
# migration twice, then the tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=quiet_check_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
t=supabase/tests/quiet_check.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f supabase/migrations/20261227160000_quiet_check.sql 2>&1 | grep -v NOTICE || true; done
# The team's message holds it for 20 hours.
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f supabase/migrations/20261227235800_team_message_holds_reminder.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t
