#!/bin/bash
# While we wait for the paper of her pay account (20270103100000, payAnswer.ts) nobody gets a higher limit than today. Runs the REAL ladder functions, the
# newest of each in supabase/migrations, on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), with what the server really saves with the
# switch off and on (pay_answer_ceiling.json; payAnswer.test.ts checks that it is). Made-up people only.
set -euo pipefail
cd "$(dirname "$0")/../.."
M=supabase/migrations
db=pay_answer_ceiling_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { PGOPTIONS="-c client_min_messages=error" psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
t=supabase/tests/pay_answer_ceiling.test.sql
run -v stand_ins=1 -f $t
for f in app_private.safe_num app_private.safe_date app_private.effective_limit app_private.ladder_group_for_php app_private.ladder_groups app_private.counted_pay \
  app_private.payslip_month_php app_private.income_doc_monthly_php app_private.income_doc_weak_history app_private.limit_intake_evidence app_private.limit_ceiling \
  app_private.apply_group_start app_private.intake_group_start_on_approve public.intake_place; do
  awk -v f="function $f(" 'tolower($0) ~ /create (or replace )?function/ && index(tolower($0), f) { on = 1 } on { print } on && /\$[a-z_]*\$;[ ]*$/ { exit }' \
    "$(grep -liE "create (or replace )?function $f\(" $M/*.sql | sort | tail -1)" | run
done
run -At -v run_tests=1 -v saved="$(cat supabase/tests/pay_answer_ceiling.json)" -f $t | grep -v '^|*$'
