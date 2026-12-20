#!/bin/sh
# 20261220190000_signup_payroll_abroad on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the chain of
# signup_payroll_path.sh with 20261220180000, then this migration twice, the guard (stops without Part 1, stops on a
# changed function), the checks, and Part 1's own checks again (nothing of theirs may change). Made-up people only.
set -e
# ICU, as the live database (en-US, ICU): letters of any script are [[:alpha:]] there (review B1). The C locale is not.
cd "$(dirname "$0")"
db="payroll_abroad_$$"
createdb -T template0 --locale-provider=icu --icu-locale=en-US --locale=en_US.UTF-8 "$db"
trap 'dropdb --if-exists "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
# The chain up to just before Part 1, as signup_payroll_path.sh builds it (the live "before" versions).
run -f income_intake.test.sql
for m in 20261128190100_limit_spin_hardening 20261129100000_ladder_five_groups 20261129200000_income_intake; do run -f "../migrations/$m.sql"; done
run -f income_interview.test.sql
run -f ../migrations/20261130100000_income_interview.sql
run -f ../migrations/20261215210000_signup_missing_questions.sql
run -f signup_payroll_path.test.sql
awk 'index($0, "create or replace function app_private.pay_route_name_ok(") == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' \
  ../migrations/20261216130000_pay_route_card.sql | run
awk 'index($0, "CREATE OR REPLACE FUNCTION public.pre_screening_intake_save(") == 1 { on = 1 } on { print } on && /^\$function\$;$/ { exit }' \
  ../migrations/20261217020000_sign_up_uploads.sql | run
awk 'index($0, "CREATE OR REPLACE FUNCTION private.loan_checkin_for_team(") == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' \
  ../migrations/20261215205000_returning_card.sql | run
run -f signup_payroll_abroad.test.sql

# Without Part 1: this file stops before changing anything.
dbn="payroll_abroad_nop1_$$"
createdb -T "$db" "$dbn"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$dbn"' EXIT
before=$(psql -qXAt -d "$dbn" -c "select md5(prosrc) from pg_proc where oid = 'public.pre_screening_intake_save(text, text, jsonb)'::regprocedure")
if out=$(psql -qX -v ON_ERROR_STOP=1 -d "$dbn" -f ../migrations/20261220190000_signup_payroll_abroad.sql 2>&1); then
  echo "guard: FAIL (ran without 20261220180000)"; exit 1
else
  msg='apply 20261220180000_signup_payroll_path first'
  case "$out" in *"$msg"*) echo "guard: stopped without Part 1: $msg" ;; *) echo "guard: FAIL (stopped for another reason)"; echo "$out" | tail -5; exit 1 ;; esac
fi
after=$(psql -qXAt -d "$dbn" -c "select md5(prosrc) from pg_proc where oid = 'public.pre_screening_intake_save(text, text, jsonb)'::regprocedure")
tbl=$(psql -qXAt -d "$dbn" -c "select to_regclass('public.intake_company_pairs') is null")
[ "$before" = "$after" ] && [ "$tbl" = "t" ] && echo "guard: nothing replaced, no table made" || { echo "guard: FAIL (something changed)"; exit 1; }

# Part 1, then this file twice.
run -f ../migrations/20261220180000_signup_payroll_path.sql
run -f ../migrations/20261220190000_signup_payroll_abroad.sql
run -f ../migrations/20261220190000_signup_payroll_abroad.sql
echo "guard: first and second run passed"

# Part 1's save changed by someone else in between: this file stops before replacing anything.
db3="payroll_abroad_guard_$$"
psql -qX -v ON_ERROR_STOP=1 -d "$db" -c "select 1" >/dev/null
createdb -T template0 --locale-provider=icu --icu-locale=en-US --locale=en_US.UTF-8 "$db3"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$dbn"; dropdb --if-exists "$db3"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db3" -f income_intake.test.sql >/dev/null
r3() { psql -qX -v ON_ERROR_STOP=1 -d "$db3" "$@" >/dev/null; }
for m in 20261128190100_limit_spin_hardening 20261129100000_ladder_five_groups 20261129200000_income_intake; do r3 -f "../migrations/$m.sql"; done
r3 -f income_interview.test.sql
r3 -f ../migrations/20261130100000_income_interview.sql
r3 -f ../migrations/20261215210000_signup_missing_questions.sql
r3 -f signup_payroll_path.test.sql
awk 'index($0, "create or replace function app_private.pay_route_name_ok(") == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' ../migrations/20261216130000_pay_route_card.sql | r3
awk 'index($0, "CREATE OR REPLACE FUNCTION public.pre_screening_intake_save(") == 1 { on = 1 } on { print } on && /^\$function\$;$/ { exit }' ../migrations/20261217020000_sign_up_uploads.sql | r3
awk 'index($0, "CREATE OR REPLACE FUNCTION private.loan_checkin_for_team(") == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' ../migrations/20261215205000_returning_card.sql | r3
r3 -f ../migrations/20261220180000_signup_payroll_path.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db3" >/dev/null <<'SQL'
do $x$ begin execute replace(pg_get_functiondef('public.pre_screening_intake_save(text, text, jsonb)'::regprocedure), 'begin', '-- changed by hand' || chr(10) || 'begin'); end $x$;
SQL
before=$(psql -qXAt -d "$db3" -c "select md5(prosrc) from pg_proc where oid = 'app_private.intake_full_value_ok(text, jsonb, text, boolean)'::regprocedure")
if out=$(psql -qX -v ON_ERROR_STOP=1 -d "$db3" -f ../migrations/20261220190000_signup_payroll_abroad.sql 2>&1); then
  echo "guard: FAIL (a changed pre_screening_intake_save was replaced)"; exit 1
else
  msg='public.pre_screening_intake_save(text, text, jsonb) is not the version of 20261220180000'
  case "$out" in *"$msg"*) echo "guard: stopped: $msg" ;; *) echo "guard: FAIL (stopped for another reason)"; echo "$out" | tail -5; exit 1 ;; esac
fi
after=$(psql -qXAt -d "$db3" -c "select md5(prosrc) from pg_proc where oid = 'app_private.intake_full_value_ok(text, jsonb, text, boolean)'::regprocedure")
[ "$before" = "$after" ] && echo "guard: nothing else replaced" || { echo "guard: FAIL (something was replaced)"; exit 1; }

psql -qXAt -v run_tests=1 -v fx="$(cat fixtures/signup_payroll_counts.json)" -d "$db" -f signup_payroll_abroad.test.sql | tail -40
# Part 1's own checks on a fresh copy with this file on top (its answers must save exactly as before).
db4="payroll_abroad_p1_$$"
createdb -T template0 --locale-provider=icu --icu-locale=en-US --locale=en_US.UTF-8 "$db4"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$dbn"; dropdb --if-exists "$db3"; dropdb --if-exists "$db4"' EXIT
r4() { psql -qX -v ON_ERROR_STOP=1 -d "$db4" "$@" >/dev/null; }
r4 -f income_intake.test.sql
for m in 20261128190100_limit_spin_hardening 20261129100000_ladder_five_groups 20261129200000_income_intake; do r4 -f "../migrations/$m.sql"; done
r4 -f income_interview.test.sql
r4 -f ../migrations/20261130100000_income_interview.sql
r4 -f ../migrations/20261215210000_signup_missing_questions.sql
r4 -f signup_payroll_path.test.sql
awk 'index($0, "create or replace function app_private.pay_route_name_ok(") == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' ../migrations/20261216130000_pay_route_card.sql | r4
awk 'index($0, "CREATE OR REPLACE FUNCTION public.pre_screening_intake_save(") == 1 { on = 1 } on { print } on && /^\$function\$;$/ { exit }' ../migrations/20261217020000_sign_up_uploads.sql | r4
awk 'index($0, "CREATE OR REPLACE FUNCTION private.loan_checkin_for_team(") == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' ../migrations/20261215205000_returning_card.sql | r4
r4 -f ../migrations/20261220180000_signup_payroll_path.sql
r4 -f ../migrations/20261220190000_signup_payroll_abroad.sql
psql -qXAt -v run_tests=1 -d "$db4" -f signup_payroll_path.test.sql | tail -3
psql -qXAt -v run_tests=1 -d "$db4" -f signup_full_list.test.sql | tail -3
# The live pre_screening_intake_save's own checks (sign_up_uploads), with this migration's version in place of it.
db2="payroll_abroad_up_$$"
createdb -T template0 --locale-provider=icu --icu-locale=en-US --locale=en_US.UTF-8 "$db2"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$dbn"; dropdb --if-exists "$db3"; dropdb --if-exists "$db4"; dropdb --if-exists "$db2"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -f sign_up_uploads.test.sql >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -f ../migrations/20261217020000_sign_up_uploads.sql >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -c "create table if not exists public.telegram_bot_settings (key text primary key, value text); create schema if not exists private; create table if not exists public.loan_checkins (id uuid primary key default gen_random_uuid(), user_id uuid, answers jsonb, same boolean default false, created_at timestamptz default now()); create or replace function private.current_user_is_admin() returns boolean language sql stable as \$\$ select false \$\$" >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -f ../migrations/20261220180000_signup_payroll_path.sql >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -f ../migrations/20261220190000_signup_payroll_abroad.sql >/dev/null
psql -qXAt -v run_tests=1 -d "$db2" -f sign_up_uploads.test.sql | tail -1
