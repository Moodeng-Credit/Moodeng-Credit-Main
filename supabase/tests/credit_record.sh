#!/bin/bash
# Runs credit_record.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
set -euo pipefail
cd "$(dirname "$0")/../.."
db=credit_record_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/credit_record.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261220170000_credit_record.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261220170000_credit_record.sql
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/credit_record.test.sql | grep -v '^|*$' | tail -30
