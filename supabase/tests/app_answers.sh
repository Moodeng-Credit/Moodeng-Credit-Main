#!/bin/bash
# Runs app_answers.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins, then the
# migration twice, then the tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=app_answers_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
t=supabase/tests/app_answers.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
for _ in 1 2; do PGOPTIONS='-c client_min_messages=warning' psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f supabase/migrations/20261228160000_app_answers_to_messenger.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t
