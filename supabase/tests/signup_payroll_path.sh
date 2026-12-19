#!/bin/sh
# 20261220120000_signup_payroll_path on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the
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
run -f ../migrations/20261220120000_signup_payroll_path.sql
run -f ../migrations/20261220120000_signup_payroll_path.sql
psql -qXAt -v run_tests=1 -d "$db" -f signup_payroll_path.test.sql | tail -40
psql -qXAt -v run_tests=1 -d "$db" -f signup_full_list.test.sql | tail -3
# The live pre_screening_intake_save's own checks (sign_up_uploads), with this migration's version in place of it.
db2="payroll_path_up_$$"
createdb "$db2"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$db2"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -f sign_up_uploads.test.sql >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -f ../migrations/20261217020000_sign_up_uploads.sql >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -c "create table if not exists public.telegram_bot_settings (key text primary key, value text); create schema if not exists private; create table if not exists public.loan_checkins (id uuid primary key default gen_random_uuid(), user_id uuid, answers jsonb, same boolean default false, created_at timestamptz default now())" >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -f ../migrations/20261220120000_signup_payroll_path.sql >/dev/null
psql -qXAt -v run_tests=1 -d "$db2" -f sign_up_uploads.test.sql | tail -1
