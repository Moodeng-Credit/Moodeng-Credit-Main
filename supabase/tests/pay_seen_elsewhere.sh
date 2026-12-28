#!/bin/bash
# Runs pay_seen_elsewhere.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of
# team_notes.test.sql and its own, open_issues as 20261223233000_foreign_pay.sql made it, then the migration twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=pay_seen_elsewhere_$$
quiet() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
for t in team_notes pay_seen_elsewhere; do quiet -f "supabase/tests/$t.test.sql"; done
sed -n '/^create or replace function app_private.open_issues(/,/^\$function\$;/p' supabase/migrations/20261223233000_foreign_pay.sql | quiet -1
for _ in 1 2; do quiet -1 -f supabase/migrations/20261228002000_pay_seen_elsewhere.sql; done
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/pay_seen_elsewhere.test.sql 2>&1 | grep -v '^$' | tail -40
