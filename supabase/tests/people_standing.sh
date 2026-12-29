#!/bin/bash
# Runs people_standing.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins and updates
# of waiting_requests.sh, the piece of 20261227191000 about the list, 20261228130000, this update twice, then the tests.
# The list is the one of live then, and every answer is compared with it.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=people_standing_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
export PGOPTIONS='-c client_min_messages=warning'
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
M=supabase/migrations
run -f supabase/tests/stuck_people.test.sql
run -1 -f $M/20261225219000_stuck_people.sql
sed -n '/^-- ── 3 ──/,$p' $M/20261225222000_paper_nudges.sql | run -1
run -f supabase/tests/stuck_what_is_missing.test.sql
run -1 -f $M/20261227140000_stuck_what_is_missing.sql
run -f supabase/tests/people_standing.test.sql
{ echo "do \$patch\$ declare v_def text := pg_get_functiondef('app_private.stuck_people_rows(integer)'::regprocedure); v_old text[]; v_new text[]; begin"
  awk "/^      v_old := array.*jsonb_build_object\('missing'/ { on = 1 } /betting_goal_people%' then/ { exit } on { print }" $M/20261227191000_ranking_focus.sql
  echo 'for i in 1 .. 2 loop v_def := replace(v_def, v_old[i], v_new[i]); end loop; execute v_def; end; $patch$;'; } | run
run -f supabase/tests/waiting_requests.test.sql
run -1 -f $M/20261228010000_waiting_requests_and_queue.sql
run -1 -f $M/20261228130000_undecided_stay_on_the_list.sql
for _ in 1 2; do run -1 -f $M/20261229100000_admin_people_standing.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -f supabase/tests/people_standing.test.sql 2>&1 | grep -v '^|*$'
