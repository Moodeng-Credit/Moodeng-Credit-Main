#!/bin/bash
# Runs spending_account_open.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of
# team_notes.test.sql and pay_seen_elsewhere.test.sql, open_issues as the older migrations made it, then the migration twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=spending_account_open_$$
quiet() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
for t in team_notes pay_seen_elsewhere; do quiet -f "supabase/tests/$t.test.sql"; done
sed -n '/^create or replace function app_private.open_issues(/,/^\$function\$;/p' supabase/migrations/20261223233000_foreign_pay.sql | quiet -1
quiet -c "create or replace function app_private.unanswered_questions(p_user uuid) returns jsonb language sql as \$\$ select '[]'::jsonb \$\$"
if ! psql -qXAt -d "$db" -c "select prosrc from pg_proc where proname = 'open_issues'" | grep -q unanswered_questions; then
   def=$(psql -qXAt -d "$db" -c "select replace(pg_get_functiondef('app_private.open_issues(uuid,boolean)'::regprocedure), E'\n  return out;', E'\n  out := out || app_private.unanswered_questions(p_user);\n  return out;')")
   quiet -c "$def"
fi
quiet -1 -f supabase/migrations/20261228002000_pay_seen_elsewhere.sql
for _ in 1 2; do quiet -1 -f supabase/migrations/20261228010000_spending_account_open.sql; done
psql -qXAt -d "$db" -f supabase/tests/spending_account_open.test.sql 2>&1 | grep -v '^$' | tail -20
