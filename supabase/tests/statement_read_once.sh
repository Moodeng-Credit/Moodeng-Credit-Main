#!/bin/bash
# Runs statement_read_once.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins
# and tables of the statement step, then 20261224130000 twice, then the checks; and two calls at the same moment.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=statement_read_once_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f "$1"; }
run supabase/tests/statement_step.test.sql >/dev/null
run supabase/migrations/20261130160500_statement_step.sql >/dev/null 2>&1
run supabase/migrations/20261224130000_statement_read_once.sql
run supabase/migrations/20261224130000_statement_read_once.sql 2>/dev/null
run supabase/tests/statement_read_once.test.sql

# Twenty calls for the same files at once: exactly one does the read.
psql -qX -d "$db" -c "insert into public.borrower_statements (id, user_id) values ('00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000001')"
go=$(for i in $(seq 20); do psql -qXAt -d "$db" -c "select public.statement_read_claim('00000000-0000-0000-0000-000000000021', array['a'], 'try-at-once-$i')->>'go'" & done | grep -c true || true)
[ "$go" = 1 ] && echo "twenty at once: 1/1, one read" || echo "FAIL twenty at once: $go reads"
