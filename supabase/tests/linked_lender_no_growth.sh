#!/bin/bash
# Runs linked_lender_no_growth.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins
# of ladder5.test.sql and of the test itself, the five migrations that make the live growth step, then the ordinary-lender
# answers before and after 20261225210300 (they must be the same), and the rule. Also: the growth step here is the live one
# (its md5 on 2026-12-25), a second run changes nothing, and a changed function is refused.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=linked_lender_$$
createdb "$db"
trap 'dropdb "$db"; rm -f "$before" "$after"' EXIT
before=$(mktemp); after=$(mktemp)
run() { psql -qXAt -v ON_ERROR_STOP=1 -d "$db" "$@"; }
M=supabase/migrations/20261225210300_linked_lender_no_growth.sql
T=supabase/tests/linked_lender_no_growth.test.sql
md5s() { run -c "select p.proname || ' ' || md5(p.prosrc) from pg_proc p where p.oid in ('app_private.apply_loan_progression_core_at(uuid,text,numeric,numeric,numeric,timestamptz,numeric)'::regprocedure, 'private.award_repayment_pandesal(uuid)'::regprocedure) order by 1"; }

{
  run -f supabase/tests/ladder5.test.sql
  run -f $T
  for f in 20261128190100_limit_spin_hardening 20261129100000_ladder_five_groups 20261201180000_grace_half_step \
           20261202030000_month_cap_from_gate 20261202080000_early_rule_all; do
    run -f supabase/migrations/$f.sql
  done
} >/dev/null 2>&1
[ "$(md5s)" = "apply_loan_progression_core_at 020f8dcedd50c2e7aa351bb3cd749eb3
award_repayment_pandesal 127f54e18663a63f15e0b6a8a28a6243" ] && echo "the two functions are the live ones: 1/1" || echo "FAIL not the live functions: $(md5s)"

run -v snap=1 -f $T >"$before"
run -f $M
one=$(md5s)
run -v snap=1 -f $T >"$after"
[ -s "$before" ] && cmp -s "$before" "$after" && echo "ordinary lenders, before = after: 1/1 ($(wc -l <"$before" | tr -d ' ') lines)" || { echo "FAIL ordinary lenders changed"; diff "$before" "$after" || true; }
run -f $M
[ "$one" = "$(md5s)" ] && echo "run twice: 1/1" || echo "FAIL the second run changed something"
run -v run_tests=1 -f $T | grep -v "^|*$"

run -c "do \$x\$ begin execute replace(pg_get_functiondef('private.award_repayment_pandesal(uuid)'::regprocedure), '-- Linked lender', '-- Changed'); end \$x\$"
run -c "do \$x\$ begin execute replace(pg_get_functiondef('private.award_repayment_pandesal(uuid)'::regprocedure), '10000000', '10000001'); end \$x\$"
if out=$(run -f $M 2>&1); then echo "FAIL a changed function was patched"; else
  case "$out" in *"is not the one we know"*) echo "a changed function is refused: 1/1" ;; *) echo "FAIL refused with: $out" ;; esac
fi
