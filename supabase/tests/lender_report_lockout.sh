#!/bin/bash
# Runs lender_report_lockout.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the function
# as it is live (20261112150000), its answer kept for comparison, then 20261225210220_lender_report_lockout.sql
# before and after the report was opened the new way, with 20 wrong tries sent together in between.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=lender_lockout_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
ask() { run -At -c "set role service_role" -c "select coalesce(public.credit_line_lender_report_server('$1', '$2') ->> 'error', 'open')"; }
expect() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1 [$2]"; exit 1; fi; }
run -f supabase/tests/lender_report_lockout.test.sql
awk 'index($0, "create or replace function public.credit_line_lender_report(") == 1 { on = 1 } on { print } on && /^\$(function)?\$;$/ { exit }' \
   supabase/migrations/20261112150000_credit_line_report_vault_and_repay_wallet.sql | run
run -v before=1 -f supabase/tests/lender_report_lockout.test.sql
lockout=supabase/migrations/20261225210220_lender_report_lockout.sql
old_door() { run -At -c "select has_function_privilege('anon', 'public.credit_line_lender_report(text)', 'execute')"; }
for i in 1 2; do warned=$(run -f "$lockout" 2>&1 | grep -c 'STILL OPEN'); done
expect 'nobody opened the report the new way yet: it warns' "$warned" 1
expect 'and the old door stays open' "$(old_door)" t
expect 'a wrong try the new way does not close it' "$(ask nope 192.0.2.60; run -f "$lockout" 2>/dev/null; old_door)" "$(printf 'wrong_password\nt')"
run -c "delete from public.credit_facility_access_attempts"
expect 'no lender password at all (an empty database): closed straight away' \
   "$(run -At -c 'begin' -c 'delete from public.credit_facility_access' -f "$lockout" -c "select has_function_privilege('anon', 'public.credit_line_lender_report(text)', 'execute')" -c 'rollback' 2>/dev/null)" f
# A slower password check, so the 20 really overlap.
run -c "update public.credit_facility_access set password_hash = extensions.crypt('made-up-pass', extensions.gen_salt('bf', 10))"
together=$(for i in $(seq 20); do ask nope 192.0.2.50 & done; wait)
expect '20 wrong tries sent together: 5 are answered' "$(grep -c wrong_password <<<"$together")" 5
expect 'and 15 are locked' "$(grep -c locked <<<"$together")" 15
expect 'the lender opens it from another address' "$(ask made-up-pass 192.0.2.51)" open
for i in 1 2; do warned=$(run -f "$lockout" 2>&1 | grep -c 'STILL OPEN' || true); done
expect 'after that the file closes the old door, without a warning' "$warned $(old_door)" '0 f'

psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/lender_report_lockout.test.sql 2>&1 | grep -v '^|*$' | tail -40
