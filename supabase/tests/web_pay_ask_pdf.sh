#!/bin/bash
# Runs web_pay_ask_pdf.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of
# still_needed and papers_rule_stops with their migrations (paper_asks, link_stop, link_mark, papers_ask and paper_link_ok are
# the real ones), the real functions that read which paper a row stands for, then 20261230150000 twice.
set -euo pipefail
export PGOPTIONS='--client-min-messages=warning'
cd "$(dirname "$0")/../.."
db=web_pay_pdf_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
M=supabase/migrations; t=supabase/tests/web_pay_ask_pdf.test.sql
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
# one function exactly as it is in its own migration
cut_fn() { awk -v f="create or replace function $2(" 'index(tolower($0), f) == 1 { on = 1; tag = "" } on { print; if (tag == "" && match($0, /\$[a-z]*\$/)) { tag = substr($0, RSTART, RLENGTH); next } if (tag != "" && index($0, tag) == 1) { exit } }' $M/"$1"_*.sql; echo ';'; }
run -v stand_ins=1 -f supabase/tests/still_needed.test.sql
run -f $M/20261230010000_still_needed.sql
run -f $M/20261230020000_asks_counted_exactly.sql
run -v stand_ins=1 -f supabase/tests/papers_rule_stops.test.sql
run -f $M/20261230064000_papers_rule_stops.sql
run -v stand_ins=1 -f $t
{ echo 'set check_function_bodies = off;'
  cut_fn 20261207170000 app_private.evidence_try_date
  for f in paper_of_item paper_link_items; do cut_fn 20261217220000 app_private.$f; done
  cut_fn 20261227170000 app_private.ask_history_days
  for f in paper_link_state proof_link_holds papers_link_parks; do cut_fn 20261215250000 app_private.$f; done
  cut_fn 20261230070000 app_private.ask_key
  for f in app_private.web_pay_ask_on app_private.web_pay_asked app_private.web_pay_ask public.start_web_pay_proof; do cut_fn 20261228170000 $f; done
} | run
for _ in 1 2; do run --single-transaction -f $M/20261230150000_web_pay_ask_pdf.sql; done
run -At -v run_tests=1 -f $t
