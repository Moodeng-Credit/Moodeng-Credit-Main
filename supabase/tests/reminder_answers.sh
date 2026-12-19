#!/bin/bash
# Runs reminder_answers.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
set -euo pipefail
cd "$(dirname "$0")/../.."
db=reminder_answers_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/reminder_answers.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261220110000_reach_card.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261220130000_reminder_answers.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261220130000_reminder_answers.sql
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/reminder_answers.test.sql | grep -v '^|*$' | tail -40
