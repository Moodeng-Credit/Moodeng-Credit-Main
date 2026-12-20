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
