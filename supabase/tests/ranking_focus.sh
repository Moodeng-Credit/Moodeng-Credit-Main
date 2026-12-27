#!/bin/bash
# Runs 20261227191000_ranking_focus.sql, and 20261227200000 after it, on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins
# of the quiet check, the real functions it changes, the update twice, the quiet check's own tests again (nothing may
# change there), then ranking_focus.test.sql. Made-up people only.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=ranking_focus_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
# The real functions name tables this test does not have: read when they run, not when they are made.
export PGOPTIONS='-c check_function_bodies=off -c client_min_messages=warning'
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
M=supabase/migrations
cut_fn() { awk -v f="create or replace function $2(" 'index(tolower($0), f) == 1 { on = 1 } on { print } on && /\$(function)?\$;$/ { exit }' "$M/$1" | run; }
run -v stand_ins=1 -f supabase/tests/quiet_check.test.sql
run -1 -f $M/20261227160000_quiet_check.sql
run -v stand_ins=1 -f supabase/tests/ranking_focus.test.sql
cut_fn 20261227140000_stuck_what_is_missing.sql app_private.stuck_people_rows
for f in app_private.betting_goal_since app_private.betting_goal_people public.betting_goal_look public.betting_goal_due public.betting_goal_failed app_private.betting_goal_words; do
  cut_fn 20261226080000_betting_goal.sql $f
done
cut_fn 20261226100000_agent_proof.sql app_private.betting_goal_line
# The one piece of 20261227080000 about who is due.
{ echo 'do $patch$ declare v_def text; v_old text[]; v_new text[]; begin'
  awk "/pg_get_functiondef\('app_private.betting_goal_people/ { on = 1 } on { print } on && /^  end if;/ { exit }" $M/20261227080000_betting_ask_first.sql
  echo 'end; $patch$;'; } | run
for _ in 1 2; do run -1 -f $M/20261227191000_ranking_focus.sql; done
cut_fn 20261227140000_stuck_what_is_missing.sql app_private.stuck_chat_waits
run -1 -f $M/20261227200000_waits_for_us_stays.sql
run -1 -f $M/20261227235800_team_message_holds_reminder.sql
PGOPTIONS='' psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f supabase/tests/quiet_check.test.sql 2>&1 | grep -c 'ok ' | sed 's/$/ checks of the quiet check still pass/'
PGOPTIONS='' psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f supabase/tests/ranking_focus.test.sql 2>&1 | sed 's/^psql:[^ ]* //' | grep -v '^$'
