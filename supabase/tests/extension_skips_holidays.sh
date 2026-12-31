#!/bin/bash
# Runs extension_skips_holidays.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): what
# extension_contract.sh sets up, the holiday list of 20261231233000, then 20261231234000 twice. On a second copy with an
# empty list the whole contract suite runs again: without holidays nothing may change.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=ext_holidays_$$
db_none=${db}_none
createdb "$db"; createdb "$db_none"
trap 'dropdb "$db"; dropdb "$db_none"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$1" -f "$2"; }
setup() {
  run "$1" supabase/tests/reminder_answers.test.sql
  run "$1" supabase/tests/move_due_date_base.sql
  psql -qX -d "$1" -c "alter table public.loans add column loan_amount numeric"
  for f in 20261220110000_reach_card 20261220130000_reminder_answers 20261220200000_call_queue 20261220210000_move_due_date; do run "$1" supabase/migrations/$f.sql; done
  psql -qX -v ON_ERROR_STOP=1 -v capture=1 -d "$1" -f supabase/tests/paid_extension.test.sql
  run "$1" supabase/migrations/20261221220000_paid_extension.sql
  psql -qX -v ON_ERROR_STOP=1 -v setup=1 -d "$1" -f supabase/tests/extension_contract.test.sql
  for f in 20261231100000_extension_contract 20261231101000_extension_only_signed; do run "$1" supabase/migrations/$f.sql; done
  psql -qX -v ON_ERROR_STOP=1 -d "$1" -c "alter table public.kyc_identities add column date_of_birth date, add column issuing_state text"
  # The list and its two helpers only: the payday part has its own tests.
  sed -n '/^-- Easter Sunday of a year/,/^revoke all on function app_private.next_due_day/p' supabase/migrations/20261231233000_no_due_on_holidays.sql | psql -qX -v ON_ERROR_STOP=1 -d "$1"
  for again in 1 2; do run "$1" supabase/migrations/20261231234000_extension_skips_holidays.sql; done
  psql -qX -d "$1" -c "delete from app_private.bank_holidays"
}
(setup "$db" >/dev/null 2>"${TMPDIR:-/tmp}/$db.log" || { cat "${TMPDIR:-/tmp}/$db.log"; exit 1; }) & a=$!
(setup "$db_none" >/dev/null 2>"${TMPDIR:-/tmp}/$db_none.log" || { cat "${TMPDIR:-/tmp}/$db_none.log"; exit 1; }) & b=$!
wait $a; wait $b
psql -qXAt -v ON_ERROR_STOP=1 -d "$db_none" -f supabase/tests/extension_contract.test.sql 2>&1 | grep -v '^|*$' | grep -v NOTICE | tail -20 | sed 's/^/no holidays, contract suite: /'
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/extension_skips_holidays.test.sql 2>&1 | grep -v '^|*$' | grep -v NOTICE | tail -20
