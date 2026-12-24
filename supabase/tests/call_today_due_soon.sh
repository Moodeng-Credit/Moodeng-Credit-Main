#!/bin/bash
# Runs call_today_due_soon.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the real call
# page and follow-up migrations on the stand-ins of followup_calls_due.test.sql, then 20261225180000 twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=call_today_due_soon_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" -f "$1" 2>/dev/null; }
new=supabase/migrations/20261225180000_call_today_due_soon.sql
run supabase/tests/reminder_answers.test.sql
run supabase/migrations/20261220110000_reach_card.sql
run supabase/migrations/20261220130000_reminder_answers.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f supabase/tests/followup_calls_due.test.sql
for m in 20261220030000_followup_board 20261220150000_followup_contract 20261220200000_call_queue \
  20261220220000_followup_call_today 20261220250000_followup_hidden; do run "supabase/migrations/$m.sql"; done
# Before 20261221140000 the tap function is an older one: the new file must stop, not replace it.
if out=$(psql -qX -v ON_ERROR_STOP=1 -1 -d "$db" -f "$new" 2>&1); then echo "FAIL guard: it ran on another version"; else
  case "$out" in *'is not the version this migration was written for'*) echo 'guard: stopped on another version' ;; *) echo "FAIL guard: $out" ;; esac
fi
run supabase/migrations/20261221140000_followup_calls_due.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -c "create table public.base_defs as select p.proname::text f, p.prosrc d from pg_proc p
  where p.proname in ('call_queue_rows', 'call_queue_count', 'call_queue_nudge', 'followup_call_list', 'followup_due_rows')"
run "$new"
run "$new"
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/call_today_due_soon.test.sql 2>&1 | grep -v '^|*$' | grep -v 'NOTICE' | tail -40
