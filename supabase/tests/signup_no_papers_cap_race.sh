#!/bin/zsh
# Two turn-down runs at the same moment must not pass 10 an hour between them (20261215280000, the lock).
# Needs a database already set up as in signup_no_papers.test.sql (stand-ins + migrations). Usage:
#   supabase/tests/signup_no_papers_cap_race.sh "psql -h /tmp -p 54385 -U postgres -X -q -d t"
# Made-up people only.
set -e
PSQL=(${=1})
DIR=${0:a:h}
"${PSQL[@]}" -v ON_ERROR_STOP=1 >/dev/null <<SQL
\i $DIR/signup_no_papers_helpers.sql
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.due(n) from generate_series(1, 12) n;
SQL
# Run A: 10 turn-downs, then holds its transaction open for 3 seconds.
"${PSQL[@]}" -At -c "begin; select count(*) filter (where r = 'rejected') from (select public.signup_no_papers_reject(('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid) r from generate_series(1, 10) n) x; select pg_sleep(3); commit;" > /tmp/np_race_a &
sleep 1
# Run B, at the same time: one more. Without the lock it counts 0 committed and turns them down too.
B=$("${PSQL[@]}" -At -c "select public.signup_no_papers_reject('00000000-0000-0000-0000-000000000011'::uuid)")
wait
A=$(head -1 /tmp/np_race_a)
echo "run A turned down: $A; run B answered: $B"
[[ "$A" == "10" && "$B" == "cap" ]] && echo "ok   cap race: 10 at most" || { echo "FAIL cap race"; exit 1; }
