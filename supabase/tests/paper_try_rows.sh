#!/bin/bash
# Runs supabase/queries/paper_try_rows.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins and the real
# functions of link_names_missing_days.sh, made-up answers of the try door, on the day itself and on another day. After each run
# the database has to be as it was.
set -euo pipefail
export PGOPTIONS='--client-min-messages=warning'
cd "$(dirname "$0")/../.."
db=paper_try_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
M=supabase/migrations; T=supabase/tests; t=$T/link_names_missing_days.test.sql
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
# one function exactly as it is in its own migration
cut_fn() { awk -v f="create or replace function $2(" 'index(tolower($0), f) == 1 { on = 1; tag = "" } on { print; if (tag == "" && match($0, /\$[a-z]*\$/)) { tag = substr($0, RSTART, RLENGTH); next } if (tag != "" && index($0, tag) == 1) { exit } }' $M/"$1"_*.sql; echo ';'; }
# the block of a migration ($2 = its tag) that puts pieces into functions, for the functions of $3 only
pieces() { sed -n "/^do \\\$$2\\\$/,/\\\$$2\\\$;\$/p" $M/"$1"_*.sql | sed -E "s/^(    \) t\([^)]*\))/\1 where $3/"; }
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
  # as 20261218120000 left them: a held file never counts
  cut_fn 20261215250000 app_private.paper_link_scans | awk '{ print } /coalesce\(d.readable, true\)/ { print "    and not app_private.paper_held(d.doc_checks)" }'
  cut_fn 20261227230000 app_private.link_paper_is_another
} | run
pieces 20261223200000 do 'n = 4' | run
pieces 20261227230000 patch "sig like '%paper_link_state%'" | run
run -f $M/20261230080000_received_counts_everywhere.sql
run --single-transaction -f $M/20261230140000_papers_say_what_we_saw.sql
run -v stand_ins=1 -f $t
pieces 20261230150000 piece "fn ~ 'link_state|link_mark'" | run
run --single-transaction -f $M/20261230220000_ask_again_keeps_days.sql
run -v stand_ins=1 -f $T/payslips_both_halves.test.sql
cut_fn 20261215250000 app_private.paper_slips_full | awk '{ print } /coalesce\(i.extracted->>.readable/ { print "        and not app_private.paper_held(i.doc_checks, i.decision, i.decided_by)" }' | run
run --single-transaction -f $M/20261230230000_payslips_both_halves.sql
run --single-transaction -f $M/20261231030000_history_window_app.sql
run --single-transaction -f $M/20261231050000_history_ask_follows_rule.sql
for f in sent_as history_sent_as; do cut_fn 20261231060000 app_private.$f; done | run
pieces 20261231060000 piece "fn like '%paper_saw%'" | run
run --single-transaction -f $M/20261231110000_link_names_missing_days.sql
run --single-transaction -f $M/20261231120000_month_end_leftovers.sql
run -v stand_ins=1 -f $T/paper_try_rows.test.sql
# what is in the database, to compare
state() { psql -qXAt -d "$db" -c "select md5(string_agg(pg_get_functiondef(p.oid), '' order by p.oid)) from pg_proc p where p.pronamespace in ('app_private'::regnamespace, 'public'::regnamespace) and p.prokind = 'f'" -c "select (select count(*) from public.users), (select count(*) from auth.users), (select count(*) from public.income_documents), (select count(*) from public.proof_requests), (select count(*) from public.document_scans)"; }
before=$(state)
ask() { # name, input
  python3 - "$2" > "${TMPDIR:-/tmp}/$db.sql" <<'P'
import sys
q = open('supabase/queries/paper_try_rows.sql').read()
assert q.count('\nPASTE_THE_INPUT_HERE\n') == 1
print(q.replace('\nPASTE_THE_INPUT_HERE\n', '\n' + sys.argv[1] + '\n'))
P
  out=$(psql -qX -d "$db" -f "${TMPDIR:-/tmp}/$db.sql" 2>&1 | grep -m1 'DRYRUN\|ERROR' || true); rm -f "${TMPDIR:-/tmp}/$db.sql"
  json=${out#*DRYRUN }
  [ "$json" != "$out" ] || { echo "FAILED: $1: $out"; exit 1; }
  printf '%s' "$json" | psql -qX -v ON_ERROR_STOP=1 -d "$db" -c "create table if not exists public.answers (name text, a jsonb)" -c "\copy public.answers (a) from pstdin csv quote e'\x01' delimiter e'\x02'" -c "update public.answers set name = '$1' where name is null"
}
day=$(psql -qXAt -d "$db" -c "select (now() at time zone 'Asia/Manila')::date")
sends() { psql -qXAt -d "$db" -c "select public.door_says('$1', '$2')"; }
ask form "$(sends form "$day")"
ask link "$(sends link "$day")"
ask moved "$(sends form 2027-02-20)"
[ "$(state)" = "$before" ] && echo "ok - nothing is left: no person, no paper, every function as it was" || { echo "FAILED: something is left"; exit 1; }
run -At -v run_tests=1 -f $T/paper_try_rows.test.sql
