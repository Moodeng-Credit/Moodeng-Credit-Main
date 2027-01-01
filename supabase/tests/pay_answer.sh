#!/bin/bash
# Runs pay_answer.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins, then 20270103100000 twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=pay_answer_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/pay_answer.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f $t
for _ in 1 2; do PGOPTIONS="-c client_min_messages=error" psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20270103100000_pay_answer.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f $t | grep -v '^|*$'
