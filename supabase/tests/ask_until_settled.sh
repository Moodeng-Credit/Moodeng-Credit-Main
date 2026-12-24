#!/bin/bash
# Runs ask_until_settled.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins, then
# 20261224220000 twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=ask_until_settled_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/ask_until_settled.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
for _ in 1 2; do psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261224220000_ask_until_settled.sql 2>&1 | grep -v NOTICE || true; done
psql -qXAt -d "$db" -v run_tests=1 -f $t 2>&1 | grep -v '^|*$'
