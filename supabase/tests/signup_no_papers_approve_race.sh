#!/bin/zsh
# Approving someone while a no-papers run is working must never wait for it (20261215280000: the sweep changes no row
# the approval needs, and the status trigger only adds a row). Needs a database set up as in signup_no_papers.test.sql.
#   zsh supabase/tests/signup_no_papers_approve_race.sh "psql -h /tmp -p 54385 -U postgres -X -q -d t"
# Made-up people only.
set -e
zmodload zsh/datetime
PSQL=(${=1})
DIR=${0:a:h}
OK=1
for STEP in void sweep; do
"${PSQL[@]}" -v ON_ERROR_STOP=1 >/dev/null <<SQL
\i $DIR/signup_no_papers_helpers.sql
select pg_temp.reset();
select pg_temp.on_since('20 days');
select pg_temp.person(1, '4 days'); select pg_temp.person(2, '4 days');
insert into public.signup_no_papers_steps (user_id, step, clock_at, claimed_at, ways, sent_at, result)
  values (pg_temp.u(1), 'day2', (select created_at from public.pre_screenings where user_id = pg_temp.u(1)), now() - interval '1 day', '{Messenger}', now() - interval '1 day', 'sent');
update public.users set video_call_booking_uid = 'cal-1' where id = pg_temp.u(1);
SQL
if [[ $STEP == void ]]; then CALL="select public.signup_no_papers_void()"; else CALL="select public.signup_no_papers_sweep(false)"; fi
# One run, holding its transaction open for 4 seconds, as a long loop would.
"${PSQL[@]}" -At -c "begin; $CALL; select pg_sleep(4); commit;" >/dev/null &
sleep 1
T0=$EPOCHREALTIME
"${PSQL[@]}" -v ON_ERROR_STOP=1 -c "set statement_timeout = '3s'" -c "update public.users set loan_access_status = 'approved' where id in ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002')" || OK=0
MS=${$(( (EPOCHREALTIME - T0) * 1000 ))%.*}
wait
N=$("${PSQL[@]}" -At -c "select count(*) from public.signup_no_papers_restarts where why = 'status_changed'")
echo "approving 2 people during the open $STEP step: $MS ms, $N restarts saved"
(( MS < 500 && N == 2 )) || OK=0
done
(( OK )) && echo "ok   an approval never waits for a run" || { echo "FAIL approval waits"; exit 1; }
