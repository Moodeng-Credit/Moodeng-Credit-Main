#!/bin/sh
# 20261220180000_signup_payroll_path on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the
# signup_full_list chain, this test's part 1, app_private.pay_route_name_ok as it is in 20261216130000, the migration
# twice, the checks (and the signup_full_list checks again: nothing of theirs may change). Made-up people only.
set -e
cd "$(dirname "$0")"
db="payroll_path_$$"
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
run -f income_intake.test.sql
for m in 20261128190100_limit_spin_hardening 20261129100000_ladder_five_groups 20261129200000_income_intake; do run -f "../migrations/$m.sql"; done
run -f income_interview.test.sql
run -f ../migrations/20261130100000_income_interview.sql
run -f ../migrations/20261215210000_signup_missing_questions.sql
run -f signup_payroll_path.test.sql
awk 'index($0, "create or replace function app_private.pay_route_name_ok(") == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' \
  ../migrations/20261216130000_pay_route_card.sql | run
# The live versions of the two functions this file replaces that the chain above does not create (checked by the
# guard at the top of the migration: md5 of each function's body).
awk 'index($0, "CREATE OR REPLACE FUNCTION public.pre_screening_intake_save(") == 1 { on = 1 } on { print } on && /^\$function\$;$/ { exit }' \
  ../migrations/20261217020000_sign_up_uploads.sql | run
awk 'index($0, "CREATE OR REPLACE FUNCTION private.loan_checkin_for_team(") == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' \
  ../migrations/20261215205000_returning_card.sql | run
run -f ../migrations/20261220180000_signup_payroll_path.sql
run -f ../migrations/20261220180000_signup_payroll_path.sql
echo "guard: first and second run passed"
# One of the four changed by someone else in between: the file stops before replacing anything.
db3="payroll_path_guard_$$"
createdb -T "$db" "$db3"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$db3"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db3" >/dev/null <<'SQL'
do $x$ begin execute replace(pg_get_functiondef('public.intake_place(uuid, jsonb, jsonb)'::regprocedure), 'begin', '-- changed by hand' || chr(10) || 'begin'); end $x$;
SQL
before=$(psql -qXAt -d "$db3" -c "select md5(prosrc) from pg_proc where oid = 'app_private.intake_full_value_ok(text, jsonb, text, boolean)'::regprocedure")
if out=$(psql -qX -v ON_ERROR_STOP=1 -d "$db3" -f ../migrations/20261220180000_signup_payroll_path.sql 2>&1); then
  echo "guard: FAIL (a changed intake_place was replaced)"; exit 1
else
  msg='public.intake_place(uuid, jsonb, jsonb) was changed since this file was written: compare before applying'
  case "$out" in *"$msg"*) echo "guard: stopped: $msg" ;; *) echo "guard: FAIL (stopped for another reason)"; echo "$out" | tail -5; exit 1 ;; esac
fi
after=$(psql -qXAt -d "$db3" -c "select md5(prosrc) from pg_proc where oid = 'app_private.intake_full_value_ok(text, jsonb, text, boolean)'::regprocedure")
[ "$before" = "$after" ] && echo "guard: nothing else replaced" || { echo "guard: FAIL (something was replaced)"; exit 1; }
# Review P13: the same body with only its settings changed (search_path) is a change too: the file stops.
db4="payroll_path_guard4_$$"
createdb -T "$db" "$db4"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$db3"; dropdb --if-exists "$db4"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db4" -c "alter function public.intake_place(uuid, jsonb, jsonb) set search_path to public" >/dev/null
if out=$(psql -qX -v ON_ERROR_STOP=1 -d "$db4" -f ../migrations/20261220180000_signup_payroll_path.sql 2>&1); then
  echo "guard: FAIL (a function with other settings was replaced)"; exit 1
else
  case "$out" in *"public.intake_place(uuid, jsonb, jsonb) was changed since this file was written"*) echo "guard: stopped on changed settings, same body" ;; *) echo "guard: FAIL (stopped for another reason)"; echo "$out" | tail -5; exit 1 ;; esac
fi
dropdb --if-exists "$db4"
psql -qXAt -v run_tests=1 -d "$db" -f signup_payroll_path.test.sql 2>&1 | grep -v "^$" | tail -40
psql -qXAt -v run_tests=1 -d "$db" -f signup_full_list.test.sql | tail -3
# The live pre_screening_intake_save's own checks (sign_up_uploads), with this migration's version in place of it.
db2="payroll_path_up_$$"
createdb "$db2"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$db3"; dropdb --if-exists "$db2"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -f sign_up_uploads.test.sql >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -f ../migrations/20261217020000_sign_up_uploads.sql >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -c "create table if not exists public.telegram_bot_settings (key text primary key, value text); create schema if not exists private; create table if not exists public.loan_checkins (id uuid primary key default gen_random_uuid(), user_id uuid, answers jsonb, same boolean default false, created_at timestamptz default now())" >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -f ../migrations/20261220180000_signup_payroll_path.sql >/dev/null
psql -qXAt -v run_tests=1 -d "$db2" -f sign_up_uploads.test.sql | tail -1
# Review round Q6: applying while someone holds public.pre_screenings (as a long report or an open sign-up write
# would). A reader holds it for 6 s; the file, run as one transaction, stops after its 3 s lock_timeout instead of
# queueing, and nothing is changed; run again once the reader is gone, it goes through. Run statement by statement, it
# stops part way (a reader does not block the trigger, which takes SHARE ROW EXCLUSIVE; it blocks the new column, which
# takes ACCESS EXCLUSIVE: functions and trigger in, intake_pay not); the second run finishes.
lockdb="payroll_path_lock_$$"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$db3"; dropdb --if-exists "$db2"; dropdb --if-exists "$lockdb"' EXIT
build() {
  dropdb --if-exists "$lockdb"; createdb "$lockdb"
  l() { psql -qX -v ON_ERROR_STOP=1 -d "$lockdb" "$@" >/dev/null 2>&1; }
  l -f income_intake.test.sql
  for m in 20261128190100_limit_spin_hardening 20261129100000_ladder_five_groups 20261129200000_income_intake; do l -f "../migrations/$m.sql"; done
  l -f income_interview.test.sql
  l -f ../migrations/20261130100000_income_interview.sql
  l -f ../migrations/20261215210000_signup_missing_questions.sql
  l -f signup_payroll_path.test.sql
  awk 'index($0, "create or replace function app_private.pay_route_name_ok(") == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' ../migrations/20261216130000_pay_route_card.sql | l
  awk 'index($0, "CREATE OR REPLACE FUNCTION public.pre_screening_intake_save(") == 1 { on = 1 } on { print } on && /^\$function\$;$/ { exit }' ../migrations/20261217020000_sign_up_uploads.sql | l
  awk 'index($0, "CREATE OR REPLACE FUNCTION private.loan_checkin_for_team(") == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' ../migrations/20261215205000_returning_card.sql | l
}
state() { psql -qXAt -d "$lockdb" -c "select (to_regprocedure('app_private.signup_payroll_path_on(uuid)') is not null)::text || ' ' || exists (select 1 from pg_trigger where tgname = 'pre_screenings_stamp_payroll')::text || ' ' || exists (select 1 from information_schema.columns where table_name = 'pre_screenings' and column_name = 'intake_pay')::text"; }
hold() { psql -qXAt -d "$lockdb" -c "begin; lock table public.pre_screenings in access share mode; select pg_sleep(6); commit;" >/dev/null 2>&1 & }
build
hold
sleep 0.5
t0=$(date +%s)
out1=$({ psql -qX -1 -v ON_ERROR_STOP=1 -d "$lockdb" -f ../migrations/20261220180000_signup_payroll_path.sql 2>&1 || true; } | sed -n 's/^.*ERROR:  //p' | head -1)
t1=$(date +%s)
after1=$(state)
wait
psql -qX -v ON_ERROR_STOP=1 -d "$lockdb" -f ../migrations/20261220180000_signup_payroll_path.sql >/dev/null 2>&1
after2=$(state)
if [ "$out1" = "canceling statement due to lock timeout" ] && [ $((t1 - t0)) -le 5 ] && [ "$after1" = "false false false" ] && [ "$after2" = "true true true" ]; then
  echo "apply while pre_screenings is held: 1/1 stopped in $((t1 - t0)) s with nothing changed, then went through"
else
  echo "FAIL apply while held: [$out1] in $((t1 - t0)) s, after [$after1], retry [$after2]"; exit 1
fi
build
hold
sleep 0.5
out2=$({ psql -qX -v ON_ERROR_STOP=1 -d "$lockdb" -f ../migrations/20261220180000_signup_payroll_path.sql 2>&1 || true; } | sed -n 's/^.*ERROR:  //p' | head -1)
part=$(state)
lt=$(psql -qXAt -d "$lockdb" -c "show lock_timeout")
wait
psql -qX -v ON_ERROR_STOP=1 -d "$lockdb" -f ../migrations/20261220180000_signup_payroll_path.sql >/dev/null 2>&1
after3=$(state)
if [ "$out2" = "canceling statement due to lock timeout" ] && [ "$part" = "true true false" ] && [ "$after3" = "true true true" ] && [ "$lt" = "0" ]; then
  echo "statement by statement: 1/1 stopped part way (functions and trigger in, intake_pay not), the second run finished"
else
  echo "FAIL statement by statement: [$out2] part [$part] after [$after3] lock_timeout in a new session [$lt]"; exit 1
fi
# The file leaves the session's lock_timeout as it found it.
lt2=$(psql -qXAt -d "$lockdb" -c "set lock_timeout = '7s'" -f ../migrations/20261220180000_signup_payroll_path.sql -c "show lock_timeout" 2>/dev/null | tail -1)
[ "$lt2" = "0" ] && echo "lock_timeout reset at the end: 1/1" || { echo "FAIL lock_timeout after the file: [$lt2]"; exit 1; }
