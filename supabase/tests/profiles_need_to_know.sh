#!/bin/bash
# Runs profiles_need_to_know.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
# The stand-in tables and helpers are those of visitor_reads.test.sql.
set -euo pipefail
cd "$(dirname "$0")/../.."
migration=supabase/migrations/20261228060000_profiles_need_to_know.sql
tests=supabase/tests/profiles_need_to_know.test.sql
db=profiles_need_to_know_$$
trap 'dropdb --if-exists "$db"' EXIT
createdb "$db"
run() { PGOPTIONS="-c client_min_messages=warning" psql -qXAt -v ON_ERROR_STOP=1 -d "$db" "$@"; }
run -f supabase/tests/visitor_reads.test.sql > /dev/null
run -f supabase/migrations/20261222180000_visitors_no_names_no_wallets.sql > /dev/null
run -v setup=1 -f "$tests"
if [ -z "${SKIP_MIGRATION:-}" ]; then run -f "$migration"; run -f "$migration"; fi
run -f "$tests"
