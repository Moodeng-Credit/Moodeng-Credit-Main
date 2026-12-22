#!/bin/bash
# Runs call_queue.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it). Uses the stand-ins of
# reminder_answers.test.sql, then 20261220110000_reach_card.sql, 20261220130000_reminder_answers.sql, a copy of the
# base definitions, then 20261220200000_call_queue.sql twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=call_queue_$$
db_alone=${db}_alone
db_noreminders=${db}_noreminders
createdb "$db"
createdb "$db_alone"
createdb "$db_noreminders"
trap 'dropdb "$db"; dropdb "$db_alone"; dropdb "$db_noreminders"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$1" -f "$2"; }

# Wrong order: this migration alone stops at its first statement with one plain message and creates nothing.
order_ok=0
order_n=0
order_check() { # name, database
  local out msg made
  order_n=$((order_n + 1))
  if out=$(psql -qX -v ON_ERROR_STOP=1 -d "$2" -f supabase/migrations/20261220200000_call_queue.sql 2>&1); then
    echo "FAIL $1: it ran"
    return
  fi
  msg=$(printf '%s\n' "$out" | sed -n 's/^.*ERROR:  //p' | head -1)
  made=$(psql -qXAt -d "$2" -c "select count(*) from pg_proc where proname in ('call_queue_list', 'call_queue_on')")
  if [ "$msg" = "Apply 20261220130000_reminder_answers.sql first" ] && [ "$made" = "0" ]; then
    order_ok=$((order_ok + 1))
  else
    echo "FAIL $1: message [$msg], functions made: $made"
  fi
}
order_check 'fresh database' "$db_alone"
run "$db_noreminders" supabase/tests/reminder_answers.test.sql
run "$db_noreminders" supabase/migrations/20261220110000_reach_card.sql 2>/dev/null
order_check 'reach card only' "$db_noreminders"
echo "wrong order: $order_ok/$order_n stopped with the message"

run "$db" supabase/tests/reminder_answers.test.sql
run "$db" supabase/migrations/20261220110000_reach_card.sql 2>/dev/null
run "$db" supabase/migrations/20261220130000_reminder_answers.sql 2>/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db" -c "create table public.base_defs as
  select 'reach_state' f, pg_get_functiondef('public.reach_state()'::regprocedure) d
  union all select 'silent', pg_get_functiondef('private.silent_late_borrowers()'::regprocedure)"
run "$db" supabase/migrations/20261220200000_call_queue.sql 2>/dev/null
run "$db" supabase/migrations/20261220200000_call_queue.sql 2>/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db" -c "alter table public.loans add column if not exists on_hold_reason text"
run "$db" supabase/migrations/20261223130000_call_queue_skip_paid_scammer.sql
run "$db" supabase/migrations/20261223130000_call_queue_skip_paid_scammer.sql
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/call_queue.test.sql 2>&1 | grep -v '^|*$' | grep -v 'NOTICE' | tail -40
