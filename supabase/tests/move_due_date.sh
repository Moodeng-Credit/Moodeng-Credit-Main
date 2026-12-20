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

# W1 / X2: the last four days (20261215100000, not on live), in BOTH orders, with the rule forced on.
#   12-15 first: its loan_full_from_at as written reads the moved date (19 Jan); 20261220210000 after it fixes it.
#   210000 first: the 12-15 file's own guard at its end re-creates it on the reward date (12 Jan) by itself.
# Its first loan_full_from_at only (the second copy, inside its guard, is what l4guard runs).
l4fn() { awk '/^create or replace function app_private.loan_full_from_at/{on=1} on{print} on && /^\$function\$;$/{exit}' supabase/migrations/20261215100000_last_four_days_auto_raise.sql; }
l4guard() { awk '/^do \$guard\$$/,/^end \$guard\$;$/' supabase/migrations/20261215100000_last_four_days_auto_raise.sql; }
psql -qXAt -v ON_ERROR_STOP=1 -v setup=1 -d "$db" -f supabase/tests/move_due_date_last4.sql
l4fn | psql -qX -v ON_ERROR_STOP=1 -d "$db" -f - >/dev/null
psql -qXAt -v ON_ERROR_STOP=1 -v before=1 -v phase='12-15 as written, before 210000' -d "$db" -f supabase/tests/move_due_date_last4.sql | grep -v '^$'
run "$db" supabase/migrations/20261220210000_move_due_date.sql 2>/dev/null
psql -qXAt -v ON_ERROR_STOP=1 -v phase='12-15 then 210000' -d "$db" -f supabase/tests/move_due_date_last4.sql | grep -v '^$'
{ l4fn; l4guard; } | psql -qX -v ON_ERROR_STOP=1 -d "$db" -f - >/dev/null
psql -qXAt -v ON_ERROR_STOP=1 -v phase='210000 then 12-15 (its own guard)' -d "$db" -f supabase/tests/move_due_date_last4.sql | grep -v '^$'
f1215=$(psql -qXAt -d "$db" -c "select md5(prosrc) from pg_proc where oid = 'app_private.loan_full_from_at(public.loans)'::regprocedure")
run "$db" supabase/migrations/20261220210000_move_due_date.sql 2>/dev/null
f210=$(psql -qXAt -d "$db" -c "select md5(prosrc) from pg_proc where oid = 'app_private.loan_full_from_at(public.loans)'::regprocedure")
[ "$f1215" = "$f210" ] && echo "last four days: either order, the same function: 1/1" || echo "FAIL last four days: the two orders give different bodies"
# Without 20261220210000 (a database with nothing in it) the guard does nothing and raises nothing.
l4guard | psql -qX -v ON_ERROR_STOP=1 -d "$db_alone" -f - >/dev/null \
  && [ "$(psql -qXAt -d "$db_alone" -c "select count(*) from pg_proc where proname = 'loan_full_from_at'")" = "0" ] \
  && echo "last four days: without 210000 the guard is a no-op: 1/1" || echo "FAIL last four days: the guard did something without 210000"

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

# X7: live must be what this file was written against. A change to one of the six bodies it replaces (here a comment
# added to loan_counts_for_affiliate) stops it at once, with the function named, and nothing is changed.
psql -qX -v ON_ERROR_STOP=1 -d "$db" -c "do \$x\$ begin execute replace(pg_get_functiondef('app_private.loan_counts_for_affiliate(public.loans)'::regprocedure), 'select ', 'select /* hand edit */ '); end \$x\$" >/dev/null
psql -qX -d "$db" -c "drop function public.due_move_card(uuid)" >/dev/null
if out=$(psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261220210000_move_due_date.sql 2>&1); then
  echo "FAIL live guard: it ran over a hand-edited function"
else
  msg=$(printf '%s\n' "$out" | sed -n 's/^.*ERROR:  //p' | head -1)
  back=$(psql -qXAt -d "$db" -c "select to_regprocedure('public.due_move_card(uuid)') is not null")
  [ "$msg" = "Live differs from what 20261220210000 was written against: app_private.loan_counts_for_affiliate(public.loans). Diff it first." ] \
    && [ "$back" = "f" ] && echo "live guard: 1/1 stopped, named the function, changed nothing" || echo "FAIL live guard: [$msg] re-created: $back"
fi

# X1: applying while someone holds a lock on loans. A reader holds loans for 6 s (as a long report would); the file,
# applied as one transaction, stops after its 3 s lock_timeout instead of queueing (and changes nothing); run again
# once the reader is gone, it goes through. Run statement by statement instead, it stops part way; the second run
# finishes the job. A fresh database each time, built like the main one up to 20261220200000.
lockdb=${db}_lock
createdb "$lockdb"
trap 'dropdb "$db"; dropdb "$db_alone"; dropdb --if-exists "$lockdb"' EXIT
for f in supabase/tests/reminder_answers.test.sql supabase/tests/move_due_date_base.sql supabase/migrations/20261220110000_reach_card.sql \
         supabase/migrations/20261220130000_reminder_answers.sql supabase/migrations/20261220200000_call_queue.sql; do
  run "$lockdb" "$f" >/dev/null 2>&1
done
made() { psql -qXAt -d "$lockdb" -c "select (to_regprocedure('public.move_my_due_date(uuid, date, text, date)') is not null)::text || ' ' || exists (select 1 from information_schema.columns where table_name = 'loans' and column_name = 'due_moved_days')::text"; }
psql -qXAt -d "$lockdb" -c "begin; lock table public.loans in access share mode; select pg_sleep(6); commit;" >/dev/null 2>&1 &
sleep 0.5
t0=$(date +%s)
out1=$({ psql -qX -1 -v ON_ERROR_STOP=1 -d "$lockdb" -f supabase/migrations/20261220210000_move_due_date.sql 2>&1 || true; } | sed -n 's/^.*ERROR:  //p' | head -1)
t1=$(date +%s)
after1=$(made)
wait
run "$lockdb" supabase/migrations/20261220210000_move_due_date.sql >/dev/null 2>&1
after2=$(made)
[ "$out1" = "canceling statement due to lock timeout" ] && [ $((t1 - t0)) -le 5 ] && [ "$after1" = "false false" ] && [ "$after2" = "true true" ] \
  && echo "apply while loans is held: 1/1 stopped in $((t1 - t0)) s with nothing changed, then went through" \
  || echo "FAIL apply while held: [$out1] in $((t1 - t0)) s, after [$after1], retry [$after2]"
dropdb "$lockdb"; createdb "$lockdb"
for f in supabase/tests/reminder_answers.test.sql supabase/tests/move_due_date_base.sql supabase/migrations/20261220110000_reach_card.sql \
         supabase/migrations/20261220130000_reminder_answers.sql supabase/migrations/20261220200000_call_queue.sql; do
  run "$lockdb" "$f" >/dev/null 2>&1
done
psql -qXAt -d "$lockdb" -c "begin; lock table public.loans in access share mode; select pg_sleep(6); commit;" >/dev/null 2>&1 &
sleep 0.5
out2=$({ psql -qX -v ON_ERROR_STOP=1 -d "$lockdb" -f supabase/migrations/20261220210000_move_due_date.sql 2>&1 || true; } | sed -n 's/^.*ERROR:  //p' | head -1)
part=$(psql -qXAt -d "$lockdb" -c "select exists (select 1 from information_schema.columns where table_name = 'loan_extensions' and column_name = 'source')::text || ' ' || exists (select 1 from information_schema.columns where table_name = 'loans' and column_name = 'due_moved_days')::text")
lt=$(psql -qXAt -d "$lockdb" -c "show lock_timeout")
wait
run "$lockdb" supabase/migrations/20261220210000_move_due_date.sql >/dev/null 2>&1
after3=$(made)
[ "$out2" = "canceling statement due to lock timeout" ] && [ "$part" = "true false" ] && [ "$after3" = "true true" ] && [ "$lt" = "0" ] \
  && echo "statement by statement: 1/1 stopped part way (loan_extensions done, loans not), the second run finished" \
  || echo "FAIL statement by statement: [$out2] part [$part] after [$after3] lock_timeout in a new session [$lt]"
