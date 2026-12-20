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

# Review P9: a database without the ICU locale provider (here the C locale): this file stops before changing anything.
dbc="payroll_abroad_c_$$"
createdb -T "$dbn" --locale-provider=libc --locale=C "$dbc" 2>/dev/null || createdb -T template0 --locale-provider=libc --locale=C "$dbc"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$dbn"; dropdb --if-exists "$dbc"' EXIT
if out=$(psql -qX -v ON_ERROR_STOP=1 -d "$dbc" -f ../migrations/20261220190000_signup_payroll_abroad.sql 2>&1); then
  echo "guard: FAIL (ran on a database that is not ICU)"; exit 1
else
  case "$out" in *"this file needs a database with the ICU locale provider"*) echo "guard: stopped on a database that is not ICU" ;; *) echo "guard: FAIL (stopped for another reason)"; echo "$out" | tail -5; exit 1 ;; esac
fi
[ "$(psql -qXAt -d "$dbc" -c "select to_regprocedure('app_private.intake_plain_chars(text)') is null")" = "t" ] && echo "guard: nothing made on it" || { echo "guard: FAIL"; exit 1; }
dropdb --if-exists "$dbc"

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
# Review P10: the rollback (supabase/queries/rollback_20261220190000_signup_payroll_abroad.sql) on a fresh copy with both
# files: the two functions hash as 20261220180000's guard expects, what this file added is gone, the rollback runs
# twice, 20261220180000 runs again over it (its guard passes), and Part 1's own checks pass.
db5="payroll_abroad_rb_$$"
createdb -T template0 --locale-provider=icu --icu-locale=en-US --locale=en_US.UTF-8 "$db5"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$dbn"; dropdb --if-exists "$db3"; dropdb --if-exists "$db4"; dropdb --if-exists "$db5"' EXIT
r5() { psql -qX -v ON_ERROR_STOP=1 -d "$db5" "$@" >/dev/null; }
r5 -f income_intake.test.sql
for m in 20261128190100_limit_spin_hardening 20261129100000_ladder_five_groups 20261129200000_income_intake; do r5 -f "../migrations/$m.sql"; done
r5 -f income_interview.test.sql
r5 -f ../migrations/20261130100000_income_interview.sql
r5 -f ../migrations/20261215210000_signup_missing_questions.sql
r5 -f signup_payroll_path.test.sql
awk 'index($0, "create or replace function app_private.pay_route_name_ok(") == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' ../migrations/20261216130000_pay_route_card.sql | r5
awk 'index($0, "CREATE OR REPLACE FUNCTION public.pre_screening_intake_save(") == 1 { on = 1 } on { print } on && /^\$function\$;$/ { exit }' ../migrations/20261217020000_sign_up_uploads.sql | r5
awk 'index($0, "CREATE OR REPLACE FUNCTION private.loan_checkin_for_team(") == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' ../migrations/20261215205000_returning_card.sql | r5
r5 -f ../migrations/20261220180000_signup_payroll_path.sql
r5 -f ../migrations/20261220190000_signup_payroll_abroad.sql
# A changed function: the rollback stops before changing anything.
psql -qX -v ON_ERROR_STOP=1 -d "$db5" -c "alter function public.pre_screening_intake_save(text, text, jsonb) set search_path to public" >/dev/null
if out=$(psql -qX -1 -v ON_ERROR_STOP=1 -d "$db5" -f ../queries/rollback_20261220190000_signup_payroll_abroad.sql 2>&1); then
  echo "rollback: FAIL (ran over a changed function)"; exit 1
else
  case "$out" in *"is neither 20261220190000's version nor 20261220180000's"*) echo "rollback: stopped on a changed function" ;; *) echo "rollback: FAIL (stopped for another reason)"; echo "$out" | tail -5; exit 1 ;; esac
fi
[ "$(psql -qXAt -d "$db5" -c "select to_regclass('public.intake_company_pairs') is not null")" = "t" ] && echo "rollback: nothing dropped" || { echo "rollback: FAIL (dropped after stopping)"; exit 1; }
psql -qX -v ON_ERROR_STOP=1 -d "$db5" -c "alter function public.pre_screening_intake_save(text, text, jsonb) set search_path to ''" >/dev/null
psql -qX -1 -v ON_ERROR_STOP=1 -d "$db5" -f ../queries/rollback_20261220190000_signup_payroll_abroad.sql >/dev/null
psql -qX -1 -v ON_ERROR_STOP=1 -c "set client_min_messages = warning" -d "$db5" -f ../queries/rollback_20261220190000_signup_payroll_abroad.sql >/dev/null
echo "rollback: first and second run passed"
q="select f || '=' || md5(p.prosrc || '|' || p.prosecdef::text || '|' || coalesce(array_to_string(p.proconfig, ','), '') || '|' || p.provolatile::text) from unnest(array['public.pre_screening_intake_save(text, text, jsonb)', 'app_private.intake_full_value_ok(text, jsonb, text, boolean)']) f join pg_proc p on p.oid = to_regprocedure(f) order by 1"
got=$(psql -qXAt -d "$db5" -c "$q" | tr '\n' ' ')
want=$(for f in 'app_private.intake_full_value_ok(text, jsonb, text, boolean)' 'public.pre_screening_intake_save(text, text, jsonb)'; do
  printf '%s=%s ' "$f" "$(grep -F "('$f', '" ../migrations/20261220180000_signup_payroll_path.sql | head -1 | sed -E "s/.*', '[0-9a-f]{32}', '([0-9a-f]{32})'.*/\1/")"; done)
[ "$got" = "$want" ] && echo "rollback: both functions are 20261220180000's own (its guard's hashes)" || { echo "rollback: FAIL"; echo " got  $got"; echo " want $want"; exit 1; }
left=$(psql -qXAt -d "$db5" -c "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'app_private') and p.proname in ('intake_same_company', 'intake_company_pairs_list', 'intake_company_pair_remove', 'intake_payroll_counts', 'intake_abroad_ok', 'intake_own_word_ok', 'intake_name_left_ok', 'intake_company_key', 'intake_company_tokens', 'intake_plain_chars')" )
[ "$left" = "0" ] && [ "$(psql -qXAt -d "$db5" -c "select to_regclass('public.intake_company_pairs') is null")" = "t" ] && echo "rollback: what 20261220190000 added is gone" || { echo "rollback: FAIL ($left functions left)"; exit 1; }
r5 -f ../migrations/20261220180000_signup_payroll_path.sql
echo "rollback: 20261220180000 runs again over it"
psql -qXAt -v run_tests=1 -d "$db5" -f signup_payroll_path.test.sql | tail -1 | sed 's/^/rollback: Part 1 checks /'
psql -qXAt -v run_tests=1 -d "$db5" -f signup_full_list.test.sql | tail -1 | sed 's/^/rollback: full list checks /'
# The live pre_screening_intake_save's own checks (sign_up_uploads), with this migration's version in place of it.
db2="payroll_abroad_up_$$"
createdb -T template0 --locale-provider=icu --icu-locale=en-US --locale=en_US.UTF-8 "$db2"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$dbn"; dropdb --if-exists "$db3"; dropdb --if-exists "$db4"; dropdb --if-exists "$db5"; dropdb --if-exists "$db2"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -f sign_up_uploads.test.sql >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -f ../migrations/20261217020000_sign_up_uploads.sql >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -c "create table if not exists public.telegram_bot_settings (key text primary key, value text); create schema if not exists private; create table if not exists public.loan_checkins (id uuid primary key default gen_random_uuid(), user_id uuid, answers jsonb, same boolean default false, created_at timestamptz default now()); create or replace function private.current_user_is_admin() returns boolean language sql stable as \$\$ select false \$\$" >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -f ../migrations/20261220180000_signup_payroll_path.sql >/dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db2" -f ../migrations/20261220190000_signup_payroll_abroad.sql >/dev/null
psql -qXAt -v run_tests=1 -d "$db2" -f sign_up_uploads.test.sql | tail -1
# Review round Q6: applying while a sign-up write holds public.pre_screenings (an open transaction that wrote to it).
# The file, run as one transaction, stops after its 3 s lock_timeout instead of queueing, and nothing is changed; run
# again once the writer is gone, it goes through. Run statement by statement, it stops part way (section 1 in, the
# table and the counts not); the second run finishes.
lockdb="payroll_abroad_lock_$$"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$dbn"; dropdb --if-exists "$db3"; dropdb --if-exists "$db4"; dropdb --if-exists "$db5"; dropdb --if-exists "$db2"; dropdb --if-exists "$lockdb"' EXIT
build() {
  dropdb --if-exists "$lockdb"
  createdb -T template0 --locale-provider=icu --icu-locale=en-US --locale=en_US.UTF-8 "$lockdb"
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
  l -f signup_payroll_abroad.test.sql
  l -f ../migrations/20261220180000_signup_payroll_path.sql
}
state() { psql -qXAt -d "$lockdb" -c "select (to_regprocedure('app_private.intake_plain_chars(text)') is not null)::text || ' ' || (to_regclass('public.intake_company_pairs') is not null)::text || ' ' || (to_regprocedure('public.intake_payroll_counts()') is not null)::text"; }
hold() { psql -qXAt -d "$lockdb" -c "begin; lock table public.pre_screenings in row exclusive mode; select pg_sleep(6); commit;" >/dev/null 2>&1 & }
build
hold
sleep 0.5
t0=$(date +%s)
out1=$({ psql -qX -1 -v ON_ERROR_STOP=1 -d "$lockdb" -f ../migrations/20261220190000_signup_payroll_abroad.sql 2>&1 || true; } | sed -n 's/^.*ERROR:  //p' | head -1)
t1=$(date +%s)
after1=$(state)
wait
psql -qX -1 -v ON_ERROR_STOP=1 -d "$lockdb" -f ../migrations/20261220190000_signup_payroll_abroad.sql >/dev/null 2>&1
after2=$(state)
if [ "$out1" = "canceling statement due to lock timeout" ] && [ $((t1 - t0)) -le 5 ] && [ "$after1" = "false false false" ] && [ "$after2" = "true true true" ]; then
  echo "apply while pre_screenings is held: 1/1 stopped in $((t1 - t0)) s with nothing changed, then went through"
else
  echo "FAIL apply while held: [$out1] in $((t1 - t0)) s, after [$after1], retry [$after2]"; exit 1
fi
build
hold
sleep 0.5
out2=$({ psql -qX -v ON_ERROR_STOP=1 -d "$lockdb" -f ../migrations/20261220190000_signup_payroll_abroad.sql 2>&1 || true; } | sed -n 's/^.*ERROR:  //p' | head -1)
part=$(state)
wait
psql -qX -v ON_ERROR_STOP=1 -d "$lockdb" -f ../migrations/20261220190000_signup_payroll_abroad.sql >/dev/null 2>&1
after3=$(state)
if [ "$out2" = "canceling statement due to lock timeout" ] && [ "$part" = "true false false" ] && [ "$after3" = "true true true" ]; then
  echo "statement by statement: 1/1 stopped part way (section 1 in, the table and the counts not), the second run finished"
else
  echo "FAIL statement by statement: [$out2] part [$part] after [$after3]"; exit 1
fi
lt2=$(psql -qXAt -d "$lockdb" -c "set lock_timeout = '7s'" -f ../migrations/20261220190000_signup_payroll_abroad.sql -c "show lock_timeout" 2>/dev/null | tail -1)
[ "$lt2" = "0" ] && echo "lock_timeout reset at the end: 1/1" || { echo "FAIL lock_timeout after the file: [$lt2]"; exit 1; }
