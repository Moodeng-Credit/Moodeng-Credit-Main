#!/bin/bash
# Runs move_due_date.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of
# reminder_answers.test.sql, move_due_date_base.sql (the live due-date rules), 20261220110000, 20261220130000,
# 20261220200000, the made-up people + what every re-created function returns before, then 20261220210000 twice.
# Last: two taps at once from two connections.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=move_due_$$
db_alone=${db}_alone
createdb "$db"
createdb "$db_alone"
trap 'dropdb "$db"; dropdb "$db_alone"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$1" -f "$2"; }

# Wrong order: alone, it stops at its first statement with one plain message and creates nothing.
if out=$(psql -qX -v ON_ERROR_STOP=1 -d "$db_alone" -f supabase/migrations/20261220210000_move_due_date.sql 2>&1); then
  echo "FAIL wrong order: it ran"
else
  msg=$(printf '%s\n' "$out" | sed -n 's/^.*ERROR:  //p' | head -1)
  made=$(psql -qXAt -d "$db_alone" -c "select count(*) from pg_proc where proname in ('move_my_due_date', 'due_move_offer')")
  [ "$msg" = "Apply 20261220200000 first" ] && [ "$made" = "0" ] && echo "wrong order: 1/1 stopped with the message" \
    || echo "FAIL wrong order: message [$msg], functions made: $made"
fi

run "$db" supabase/tests/reminder_answers.test.sql
run "$db" supabase/tests/move_due_date_base.sql
run "$db" supabase/migrations/20261220110000_reach_card.sql 2>/dev/null
run "$db" supabase/migrations/20261220130000_reminder_answers.sql 2>/dev/null
run "$db" supabase/migrations/20261220200000_call_queue.sql 2>/dev/null
psql -qX -v ON_ERROR_STOP=1 -v capture=1 -d "$db" -f supabase/tests/move_due_date.test.sql >/dev/null
run "$db" supabase/migrations/20261220210000_move_due_date.sql 2>/dev/null
run "$db" supabase/migrations/20261220210000_move_due_date.sql 2>/dev/null
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/move_due_date.test.sql 2>&1 | grep -v '^|*$' | grep -v 'NOTICE' | tail -40

# W1: where 20261215100000 (the last four days, not on live) is applied: its loan_full_from_at as written reads the
# moved date; running this file again after it makes it read the date before the borrower's own moves.
psql -qXAt -v ON_ERROR_STOP=1 -v setup=1 -d "$db" -f supabase/tests/move_due_date_last4.sql
awk '/^create or replace function app_private.loan_full_from_at/,/^\$function\$;$/' \
  supabase/migrations/20261215100000_last_four_days_auto_raise.sql | psql -qX -v ON_ERROR_STOP=1 -d "$db" -f - >/dev/null
psql -qXAt -v ON_ERROR_STOP=1 -v before=1 -v phase=before -d "$db" -f supabase/tests/move_due_date_last4.sql | grep -v '^$'
run "$db" supabase/migrations/20261220210000_move_due_date.sql 2>/dev/null
psql -qXAt -v ON_ERROR_STOP=1 -v phase=after -d "$db" -f supabase/tests/move_due_date_last4.sql | grep -v '^$'

# Two taps at once (Wes, the same day): the first holds the loan for 1.5 s; the second waits, then finds it moved.
wes=00000000-0000-0000-0000-000000000035
loan=10000000-0000-0000-0000-000000000065
day=$(psql -qXAt -d "$db" -c "select ((due_date at time zone 'UTC')::date + 3) from public.loans where id = '$loan'")
seen=$(psql -qXAt -d "$db" -c "select (due_date at time zone 'Asia/Manila')::date from public.loans where id = '$loan'")
first=$(mktemp "${TMPDIR:-/tmp}/move_first.XXXXXX")
psql -qXAt -d "$db" -o "$first" -c "begin; select set_config('request.jwt.claim.sub', '$wes', true); select public.move_my_due_date('$loan', '$day', 'other', '$seen')->>'status'; select pg_sleep(1.5); commit;" &
sleep 0.4
second=$(printf '%s\n' "select set_config('request.jwt.claim.sub', '$wes', false) \\g /dev/null" \
  "select public.move_my_due_date('$loan', '$day', 'other', '$seen')->>'status';" | psql -qXAt -d "$db" -f -)
wait
first_status=$(grep -E '^(moved|already|off|closed|late|used_up|too_far)$' "$first" | head -1)
rm -f "$first"
rows=$(psql -qXAt -d "$db" -c "select count(*) from public.loan_extensions where loan_id = '$loan' and source = 'borrower'")
due=$(psql -qXAt -d "$db" -c "select (due_date at time zone 'UTC')::date from public.loans where id = '$loan'")
if [ "$first_status" = "moved" ] && [ "$second" = "already" ] && [ "$rows" = "1" ] && [ "$due" = "$day" ]; then
  echo "two at once: 1/1 one move (first $first_status, second $second, rows $rows)"
else
  echo "FAIL two at once: first [$first_status] second [$second] rows [$rows] due [$due] wanted [$day]"
fi

# V4: two taps at once with DIFFERENT days (Joy, both sheets showing the same due day): the first (+3) holds the loan;
# the second (+5) waits, then finds the due day is no longer the one it showed: 'already', nothing moves again (before
# V4 it moved the loan +2 more: two rows, 5 days).
joy=00000000-0000-0000-0000-000000000049
jloan=10000000-0000-0000-0000-000000000080
jseen=$(psql -qXAt -d "$db" -c "select (due_date at time zone 'Asia/Manila')::date from public.loans where id = '$jloan'")
jday1=$(psql -qXAt -d "$db" -c "select '$jseen'::date + 3")
jday2=$(psql -qXAt -d "$db" -c "select '$jseen'::date + 5")
jfirst=$(mktemp "${TMPDIR:-/tmp}/move_first.XXXXXX")
psql -qXAt -d "$db" -o "$jfirst" -c "begin; select set_config('request.jwt.claim.sub', '$joy', true); select public.move_my_due_date('$jloan', '$jday1', 'other', '$jseen')->>'status'; select pg_sleep(1.5); commit;" &
sleep 0.4
jsecond=$(printf '%s\n' "select set_config('request.jwt.claim.sub', '$joy', false) \\g /dev/null" \
  "select (public.move_my_due_date('$jloan', '$jday2', 'other', '$jseen'))::text;" | psql -qXAt -d "$db" -f -)
wait
jfirst_status=$(grep -E '^(moved|already|off|closed|late|used_up|too_far|too_early)$' "$jfirst" | head -1)
rm -f "$jfirst"
jrows=$(psql -qXAt -d "$db" -c "select count(*) from public.loan_extensions where loan_id = '$jloan' and source = 'borrower'")
jmoved=$(psql -qXAt -d "$db" -c "select due_moved_days from public.loans where id = '$jloan'")
jwant=$(psql -qXAt -d "$db" -c "select jsonb_build_object('status', 'already', 'due_on', '$jday1'::date, 'moves_left', 1)::text")
if [ "$jfirst_status" = "moved" ] && [ "$jsecond" = "$jwant" ] && [ "$jrows" = "1" ] && [ "$jmoved" = "3" ]; then
  echo "different days at once: 1/1 one move (first $jfirst_status +3, second already, rows $jrows, days $jmoved)"
else
  echo "FAIL different days at once: first [$jfirst_status] second [$jsecond] rows [$jrows] days [$jmoved] wanted [$jwant]"
fi

# M6: a stranger's call never takes or waits for a lock on someone else's loan. Fay's own move holds her loan for
# 1.5 s; meanwhile Cara calls a move on Fay's loan with lock_timeout 500 ms: she must be refused at once (42501), not
# wait for the row (55P03 = she tried to lock it).
fay=00000000-0000-0000-0000-000000000044
floan=10000000-0000-0000-0000-000000000074
fday=$(psql -qXAt -d "$db" -c "select ((due_date at time zone 'Asia/Manila')::date + 2) from public.loans where id = '$floan'")
fseen=$(psql -qXAt -d "$db" -c "select (due_date at time zone 'Asia/Manila')::date from public.loans where id = '$floan'")
psql -qXAt -d "$db" -c "begin; select set_config('request.jwt.claim.sub', '$fay', true); select public.move_my_due_date('$floan', '$fday', 'other', '$fseen')->>'status'; select pg_sleep(1.5); commit;" >/dev/null 2>&1 &
sleep 0.5
stranger=$(printf '%s\n' "set lock_timeout = '500ms';" "\\set VERBOSITY verbose" \
  "select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000004', false) \\g /dev/null" \
  "select public.move_my_due_date('$floan', '$fday', 'other', '$fseen');" | psql -qXAt -d "$db" -f - 2>&1 | grep -o 'ERROR:  [0-9A-Z]*' | head -1)
wait
if [ "$stranger" = "ERROR:  42501" ]; then
  echo "stranger: 1/1 refused at once while Fay's own move held her loan (no wait, no lock)"
else
  echo "FAIL stranger: [$stranger]"
fi
