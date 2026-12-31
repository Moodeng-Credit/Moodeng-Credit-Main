#!/bin/bash
# Runs second_kit_findings.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the payslip rows as
# paid_often_saved.sh builds them, then 20261231160000 twice; the checks of payslips_both_halves run again on top.
set -euo pipefail
export PGOPTIONS='--client-min-messages=warning'
cd "$(dirname "$0")/../.."
db=paid_often_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
M=supabase/migrations; T=supabase/tests; t=$T/payslips_both_halves.test.sql
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
# one function exactly as it is in its own migration
cut_fn() { awk -v f="create or replace function $2(" 'index(tolower($0), f) == 1 { on = 1; tag = "" } on { print; if (tag == "" && match($0, /\$[a-z]*\$/)) { tag = substr($0, RSTART, RLENGTH); next } if (tag != "" && index($0, tag) == 1) { exit } }' $M/"$1"_*.sql; echo ';'; }
run -v stand_ins=1 -f $T/still_needed.test.sql
run -f $M/20261230010000_still_needed.sql
run -f $M/20261230020000_asks_counted_exactly.sql
run -v stand_ins=1 -f $T/received_counts_everywhere.test.sql
run -v stand_ins=1 -f $T/papers_say_what_we_saw.test.sql
{ echo "set check_function_bodies = off;"; cut_fn 20261207170000 app_private.evidence_try_date; cut_fn 20261129100000 app_private.safe_num
  for f in paper_shown paper_unseen_days paper_days_in_window paper_span_days; do cut_fn 20261216230000 app_private.$f; done
  for f in history_days_list history_days_together history_two_months_seen; do cut_fn 20261223221000 app_private.$f; done
  cut_fn 20261223221000 public.my_papers_for
  echo 'drop function app_private.paper_link_state(uuid, text, boolean);'
  for f in paper_link_items paper_link_state; do cut_fn 20261215250000 app_private.$f; done
  # as 20261218120000 left it: a held file never counts
  cut_fn 20261215250000 app_private.paper_link_scans | awk '{ print } /coalesce\(d.readable, true\)/ { print "    and not app_private.paper_held(d.doc_checks)" }'
} | run
run -f $M/20261230080000_received_counts_everywhere.sql
run --single-transaction -f $M/20261230140000_papers_say_what_we_saw.sql
run --single-transaction -f $M/20261230220000_ask_again_keeps_days.sql
run -v stand_ins=1 -f $t
# as 20261218120000 left it: a held file never counts
cut_fn 20261215250000 app_private.paper_slips_full | awk '{ print } /coalesce\(i.extracted->>.readable/ { print "        and not app_private.paper_held(i.doc_checks, i.decision, i.decided_by)" }' | run
run -c "do \$\$ declare r record; begin for r in select p.oid, p.proname from pg_proc p where p.pronamespace = 'app_private'::regnamespace and p.proname in ('paper_states', 'still_needed') loop
    execute replace(pg_get_functiondef(r.oid), 'app_private.' || r.proname || '(', 'app_private.' || r.proname || '_before('); end loop; end \$\$"
run --single-transaction -f $M/20261230230000_payslips_both_halves.sql
run -c "do \$\$ begin execute replace(pg_get_functiondef('app_private.payslip_ask(uuid,boolean,date)'::regprocedure), 'app_private.payslip_ask(', 'app_private.payslip_ask_before('); end \$\$"
for _ in 1 2; do run --single-transaction -f $M/20261231020000_paid_often_saved.sql; done
# What was there before, to see which checks fail on it: BEFORE=1.
if [ "${BEFORE:-}" != 1 ]; then for _ in 1 2; do run --single-transaction -f $M/20261231160000_second_kit_findings.sql; done; fi
if [ "${BEFORE:-}" != 1 ]; then run -At -v run_tests=1 -f $t | tail -1; fi
run -At -v run_tests=1 ${BEFORE:+-v go_on=1} -f $T/second_kit_findings.test.sql | grep -E '^(ok|NOT OK) '
