#!/bin/bash
# Runs request_status_card.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins,
# the real drafts migration, then 20261221170000 twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=request_status_card_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" -f "$1" 2>/dev/null; }
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f supabase/tests/request_status_card.test.sql
run supabase/migrations/20261115200000_loan_request_drafts.sql
run supabase/migrations/20261221170000_request_status_card.sql
run supabase/migrations/20261221170000_request_status_card.sql
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/request_status_card.test.sql 2>&1 | grep -v '^|*$' | tail -40
