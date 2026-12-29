#!/bin/bash
# Runs landing_activity.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
set -euo pipefail
cd "$(dirname "$0")/../.."
db=landing_activity_$$
trap 'dropdb --if-exists "$db"' EXIT
createdb "$db"
run() { PGOPTIONS="-c client_min_messages=warning" psql -qXAt -v ON_ERROR_STOP=1 -d "$db" "$@"; }
run -v setup=1 -f supabase/tests/landing_activity.test.sql
run -f "${MIGRATION:-supabase/migrations/20261228080000_landing_activity_no_initials.sql}"
run -f supabase/tests/landing_activity.test.sql
