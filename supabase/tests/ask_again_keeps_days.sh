#!/bin/bash
# Runs ask_again_keeps_days.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of
# papers_say_what_we_saw with the real functions that count the days, the real paper_link_scans, paper_link_state and link_mark,
# then 20261230220000 twice.
set -euo pipefail
export PGOPTIONS='--client-min-messages=warning'
cd "$(dirname "$0")/../.."
db=ask_again_days_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
M=supabase/migrations; T=supabase/tests; t=$T/ask_again_keeps_days.test.sql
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
run -c "do \$\$ begin execute replace(pg_get_functiondef('app_private.history_files(uuid)'::regprocedure), 'app_private.history_files(', 'app_private.history_files_before('); end \$\$"
for _ in 1 2; do run --single-transaction -f $M/20261230220000_ask_again_keeps_days.sql; done
run -At -v run_tests=1 -f $t
