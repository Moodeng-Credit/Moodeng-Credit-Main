#!/bin/bash
# Runs visitor_reads.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
set -euo pipefail
cd "$(dirname "$0")/../.."
migration=supabase/migrations/20261222180000_visitors_no_names_no_wallets.sql
tests=supabase/tests/visitor_reads.test.sql
db=visitor_reads_$$
trap 'dropdb --if-exists "$db"' EXIT
createdb "$db"
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f "$tests"
echo "before: $(psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v show=1 -f "$tests")"
if [ -z "${SKIP_MIGRATION:-}" ]; then
   PGOPTIONS="-c client_min_messages=warning" psql -qX -v ON_ERROR_STOP=1 -d "$db" -f "$migration"
   PGOPTIONS="-c client_min_messages=warning" psql -qX -v ON_ERROR_STOP=1 -d "$db" -f "$migration"
   echo "after:  $(psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v show=1 -f "$tests")"
fi
psql -qXAt -d "$db" -v run_tests=1 -f "$tests" | grep -v '^|*$' | tail -40
