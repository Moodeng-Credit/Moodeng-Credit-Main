#!/bin/bash
# Runs 20261231235500_sent_before_we_read.sql twice on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), on the
# stand-ins of sent_before_we_read.test.sql, then sends requests: unread, read and good, weak, a red flag, betting, a question.
# The hold functions are the real ones (cut out of their own migrations). Everyone is made up.
# income_gate is tried on supabase/tests/income_gate_cases.json, the same cases as src/test/incomeGateCases.test.ts.
set -euo pipefail
cd "$(dirname "$0")/../.."
M=supabase/migrations
db=sent_before_we_read_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
export PGOPTIONS='--client-min-messages=warning'
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" > /dev/null; }
cut_fn() { awk -v f="create or replace function $2(" 'index(tolower($0), f) == 1 { on = 1; tag = "" } on { print; if (tag == "" && match($0, /\$[a-z]*\$/)) { tag = substr($0, RSTART, RLENGTH); next } if (tag != "" && index($0, tag) == 1) { exit } }' $M/"$1"_*.sql; echo ';'; }

run -v stand_ins=1 -f supabase/tests/sent_before_we_read.test.sql
{ cut_fn 20261202090000 app_private.income_doc_useful; cut_fn 20261215250000 app_private.proof_link_holds
  cut_fn 20261223150000 app_private.sync_proof_holds; cut_fn 20261215170000 app_private.hold_request_awaiting_proof; } | run
run -f $M/20261231235500_sent_before_we_read.sql
run -f $M/20261231235500_sent_before_we_read.sql
run -v triggers=1 -f supabase/tests/sent_before_we_read.test.sql
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v cases="$(cat supabase/tests/income_gate_cases.json)" -f supabase/tests/sent_before_we_read.test.sql
