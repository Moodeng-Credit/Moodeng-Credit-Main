#!/bin/bash
# Runs saw_list_top.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of month_end_leftovers.sh,
# paper_saw as its migrations leave it on 2026-12-31 (kept as "_before"), then 20261231140000 twice.
set -euo pipefail
export PGOPTIONS='--client-min-messages=warning'
cd "$(dirname "$0")/../.."
db=saw_top_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
M=supabase/migrations; T=supabase/tests; t=$T/saw_list_top.test.sql
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
# one function exactly as it is in its own migration
cut_fn() { awk -v f="create or replace function $2(" 'index(tolower($0), f) == 1 { on = 1; tag = "" } on { print; if (tag == "" && match($0, /\$[a-z]*\$/)) { tag = substr($0, RSTART, RLENGTH); next } if (tag != "" && index($0, tag) == 1) { exit } }' $M/"$1"_*.sql; echo ';'; }
run -v stand_ins=1 -f supabase/tests/still_needed.test.sql
run -f $M/20261230010000_still_needed.sql
run -f $M/20261230020000_asks_counted_exactly.sql
run -v stand_ins=1 -f supabase/tests/received_counts_everywhere.test.sql
run -v stand_ins=1 -f $T/papers_say_what_we_saw.test.sql
{ echo "set check_function_bodies = off;"; cut_fn 20261207170000 app_private.evidence_try_date; cut_fn 20261129100000 app_private.safe_num
  for f in paper_shown paper_unseen_days paper_days_in_window paper_span_days; do cut_fn 20261216230000 app_private.$f; done
  for f in history_days_list history_days_together history_two_months_seen; do cut_fn 20261223221000 app_private.$f; done
  cut_fn 20261223221000 public.my_papers_for
  cut_fn 20261215250000 app_private.paper_link_items; cut_fn 20261215250000 app_private.paper_link_scans
} | run
run -f $M/20261230080000_received_counts_everywhere.sql
# The day the test says it is, in every function that asks for the time.
clock() { sed -E "s/\(now\(\) at time zone 'Asia\/Manila'\)::date/public.t_today()/g; s/current_date/public.t_today()/g; s/now\(\)/public.t_now()/g"; }
run -v stand_ins=1 -f $T/history_ask_follows_rule.test.sql
run -v stand_ins=1 -f $T/month_end_leftovers.test.sql
{ cat $M/20261230140000_papers_say_what_we_saw.sql | clock; } | run --single-transaction
for f in paper_shown paper_days_in_window paper_span_days; do cut_fn 20261216230000 app_private.$f | clock; done | run
run --single-transaction -f $M/20261231030000_history_window_app.sql
psql -qXAt -d "$db" -c "select pg_get_functiondef('app_private.papers_history_ok(uuid)'::regprocedure)" -c "select ';'" -c "select pg_get_functiondef('app_private.paper_link_scans(uuid)'::regprocedure)" -c "select ';'" | clock | run
clock < $M/20261231050000_history_ask_follows_rule.sql | run --single-transaction
{ for f in sent_as history_sent_as; do cut_fn 20261231060000 app_private.$f; done; } | run
# the piece of paper_saw only
sed -n '/^do \$piece\$/,/\$piece\$;$/p' $M/20261231060000_*.sql | sed -E "s/^(    \) t\([^)]*\))/\1 where fn like '%paper_saw%'/" | run
run --single-transaction -f $M/20261231120000_month_end_leftovers.sql
run -c "do \$\$ begin execute replace(pg_get_functiondef('app_private.paper_saw(uuid,text,text,uuid,timestamptz)'::regprocedure), 'app_private.paper_saw(', 'app_private.paper_saw_before('); end \$\$"
for _ in 1 2; do run --single-transaction -f $M/20261231140000_saw_list_top.sql; done
run -At -v run_tests=1 -f $t
