#!/bin/bash
# Runs chat_promises.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the real call page and
# follow-up migrations on the stand-ins of the older tests, then 20261229170000 twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=chat_promises_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" -f "$1" >/dev/null; }
run supabase/tests/reminder_answers.test.sql
run supabase/migrations/20261220110000_reach_card.sql
run supabase/migrations/20261220130000_reminder_answers.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f supabase/tests/followup_calls_due.test.sql >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f supabase/tests/followup_extend.test.sql >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f supabase/tests/followup_mahjid.test.sql >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f supabase/tests/chat_promises.test.sql >/dev/null
for m in 20261220030000_followup_board 20261220150000_followup_contract 20261220200000_call_queue \
  20261220220000_followup_call_today 20261220250000_followup_hidden 20261221140000_followup_calls_due \
  20261221230000_followup_call_again 20261222230000_followup_open_calls 20261223010000_followup_stuck \
  20261223030000_followup_extend 20261223090000_followup_mahjid 20261229170000_chat_promises 20261229170000_chat_promises; do
  run "supabase/migrations/$m.sql"
done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f supabase/tests/chat_promises.test.sql | grep -v '^$'
