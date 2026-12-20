#!/bin/bash
# Runs reminder_answers.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
set -euo pipefail
cd "$(dirname "$0")/../.."
db=reminder_answers_$$
createdb "$db"
db_alone=${db}_alone
db_noreach=${db}_noreach
createdb "$db_alone"
createdb "$db_noreach"
trap 'dropdb "$db"; dropdb "$db_alone"; dropdb "$db_noreach"' EXIT

# Wrong order: this migration alone stops at its first statement with one plain message and creates nothing.
order_ok=0
order_n=0
order_check() { # name, database
  local out msg made
  order_n=$((order_n + 1))
  if out=$(psql -qX -v ON_ERROR_STOP=1 -d "$2" -f supabase/migrations/20261220130000_reminder_answers.sql 2>&1); then
    echo "FAIL $1: it ran"
    return
  fi
  msg=$(printf '%s\n' "$out" | sed -n 's/^.*ERROR:  //p' | head -1)
  made=$(psql -qXAt -d "$2" -c "select count(*) from pg_proc where proname in ('answer_reminder', 'reminder_answers_on')")
  if [ "$msg" = "Apply 20261220110000_reach_card.sql first" ] && [ "$made" = "0" ]; then
    order_ok=$((order_ok + 1))
  else
    echo "FAIL $1: message [$msg], functions made: $made"
  fi
}
order_check 'fresh database' "$db_alone"
psql -qX -v ON_ERROR_STOP=1 -d "$db_noreach" -f supabase/tests/reminder_answers.test.sql
order_check 'stand-ins without the reach card' "$db_noreach"
echo "wrong order: $order_ok/$order_n stopped with the message"

psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/reminder_answers.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261220110000_reach_card.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261220130000_reminder_answers.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261220130000_reminder_answers.sql
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/reminder_answers.test.sql | grep -v '^|*$' | tail -40
