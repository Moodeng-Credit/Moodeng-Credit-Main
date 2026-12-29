#!/bin/bash
# Runs stuck_list_once.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the list and the dots
# as on live, kept under other names ("was_"), this update twice, every answer compared with the old one, then the ROLLBACK
# at the end of the migration and the same look again.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=stuck_list_once_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
export PGOPTIONS='-c client_min_messages=error'
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
M=supabase/migrations
new=$M/20261229110000_stuck_list_once.sql
run -f supabase/tests/stuck_people.test.sql
run -f supabase/tests/person_checklist.test.sql
run -1 -f $M/20261225219000_stuck_people.sql
sed -n '/^-- ── 3 ──/,$p' $M/20261225222000_paper_nudges.sql | run -1
sed '/^-- ── 4 ──/,$d' $M/20261226000000_one_eligibility_checklist.sql | run -1
run -f supabase/tests/people_paths.test.sql
run -1 -f $M/20261227100000_people_paths.sql
run -c 'drop function app_private.person_papers(uuid)' # the next one brings a stand-in with another argument name
run -f supabase/tests/stuck_what_is_missing.test.sql
run -1 -f $M/20261227140000_stuck_what_is_missing.sql
run -1 -f $M/20261227190000_stuck_list_more_time.sql
run -f supabase/tests/people_standing.test.sql
{ echo "do \$patch\$ declare v_def text := pg_get_functiondef('app_private.stuck_people_rows(integer)'::regprocedure); v_old text[]; v_new text[]; begin"
  awk "/^      v_old := array.*jsonb_build_object\('missing'/ { on = 1 } /betting_goal_people%' then/ { exit } on { print }" $M/20261227191000_ranking_focus.sql
  echo 'for i in 1 .. 2 loop v_def := replace(v_def, v_old[i], v_new[i]); end loop; execute v_def; end; $patch$;'; } | run
run -f supabase/tests/waiting_requests.test.sql
run -1 -f $M/20261228010000_waiting_requests_and_queue.sql
run -1 -f $M/20261228130000_undecided_stay_on_the_list.sql
run -1 -f $M/20261229100000_admin_people_standing.sql
run -f supabase/tests/stuck_list_once.test.sql
look() { psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -v run_tests=1 -v part="$1" -f supabase/tests/stuck_list_once.test.sql 2>&1 | grep -v '^|*$'; }
for _ in 1 2; do run -1 -f $new; done
echo 'After the update:'; look new
undo() { sed -n '/^\/\* ROLLBACK/,/^\*\//p' $new | sed "1d;\$d" | sed -n "$1" | run -1; }
undo '/^-- A\./,/^-- B\./p'
run -1 -f $M/20261229100000_admin_people_standing.sql
undo '/^-- C\./,$p'
echo 'After the rollback:'; look back
