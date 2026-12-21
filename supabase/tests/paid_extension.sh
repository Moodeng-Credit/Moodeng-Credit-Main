#!/bin/bash
# Runs paid_extension.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of
# reminder_answers.test.sql + move_due_date_base.sql (+ loans.loan_amount), 20261220110000, 130000, 200000, 210000, the
# made-up people + what every re-created function returns before, then 20261221220000 twice. Then: a week and a month tapped at once,
# the wrong order, the live guard, and the whole move suite again with this file applied (the move is unchanged).
set -euo pipefail
cd "$(dirname "$0")/../.."
db=paid_ext_$$
db_alone=${db}_alone
db_move=${db}_move
createdb "$db"; createdb "$db_alone"; createdb "$db_move"
trap 'dropdb "$db"; dropdb "$db_alone"; dropdb "$db_move"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$1" -f "$2"; }
base() {
  run "$1" supabase/tests/reminder_answers.test.sql
  run "$1" supabase/tests/move_due_date_base.sql
  psql -qX -d "$1" -c "alter table public.loans add column loan_amount numeric" >/dev/null
  for f in 20261220110000_reach_card 20261220130000_reminder_answers 20261220200000_call_queue; do run "$1" supabase/migrations/$f.sql 2>/dev/null; done
}
M=supabase/migrations/20261221220000_paid_extension.sql

# Wrong order: alone, it stops at its first statement with one plain message and creates nothing.
if out=$(psql -qX -v ON_ERROR_STOP=1 -d "$db_alone" -f $M 2>&1); then echo "FAIL wrong order: it ran"; else
  msg=$(printf '%s\n' "$out" | sed -n 's/^.*ERROR:  //p' | head -1)
  [ "$msg" = "Apply 20261220210000 first" ] && echo "wrong order: 1/1 stopped with the message" || echo "FAIL wrong order: [$msg]"
fi

base "$db"
run "$db" supabase/migrations/20261220210000_move_due_date.sql 2>/dev/null
psql -qX -v ON_ERROR_STOP=1 -v capture=1 -d "$db" -f supabase/tests/paid_extension.test.sql >/dev/null
run "$db" $M 2>/dev/null
run "$db" $M 2>/dev/null
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/paid_extension.test.sql 2>&1 | grep -v '^|*$' | grep -v 'NOTICE' | tail -40

# Two taps at once (Zia, $20): a week tap holds the loan for 1.5 s; a month tap with the same day shown waits, then
# finds the day moved by her own paid week: 'already'. Exactly one applied.
zia=00000000-0000-0000-0000-000000000070
loan=10000000-0000-0000-0000-000000000110
psql -qX -d "$db" -c "insert into public.telegram_bot_settings (key, value) values ('paid_extension', 'on') on conflict (key) do update set value = 'on'" >/dev/null
seen=$(psql -qXAt -d "$db" -c "select (due_date at time zone 'Asia/Manila')::date from public.loans where id = '$loan'")
first=$(mktemp "${TMPDIR:-/tmp}/paid_first.XXXXXX")
psql -qXAt -d "$db" -o "$first" -c "begin; select set_config('request.jwt.claim.sub', '$zia', true); select public.extend_my_loan_paid('$loan', 'week', '$seen', 1, 'other')->>'status'; select pg_sleep(1.5); commit;" &
sleep 0.4
second=$(printf '%s\n' "select set_config('request.jwt.claim.sub', '$zia', false) \\g /dev/null" \
  "select public.extend_my_loan_paid('$loan', 'month', '$seen', 3, 'other')->>'status';" | psql -qXAt -d "$db" -f -)
wait
first_status=$(grep -E '^(extended|already|changed|off|closed|late|used_up|too_early)$' "$first" | head -1); rm -f "$first"
rows=$(psql -qXAt -d "$db" -c "select count(*) || ' ' || string_agg(kind, ',') || ' ' || (select total_repayment_amount::numeric(12,2) from public.loans where id = '$loan') from public.loan_paid_extensions where loan_id = '$loan'")
[ "$first_status" = "extended" ] && [ "$second" = "already" ] && [ "$rows" = "1 week 23.00" ] \
  && echo "two at once: 1/1 one paid extension (week $first_status, month $second, rows $rows)" \
  || echo "FAIL two at once: first [$first_status] second [$second] rows [$rows]"

# Live guard: a hand edit to one of the three bodies this file replaces stops it, names it, changes nothing.
psql -qX -v ON_ERROR_STOP=1 -d "$db" -c "do \$x\$ begin execute replace(pg_get_functiondef('public.admin_loan_due_moves(uuid)'::regprocedure), 'begin', 'begin /* hand edit */'); end \$x\$" >/dev/null
psql -qX -d "$db" -c "drop function public.paid_extension_card(uuid)" >/dev/null
if out=$(psql -qX -v ON_ERROR_STOP=1 -d "$db" -f $M 2>&1); then echo "FAIL live guard: it ran over a hand-edited function"; else
  msg=$(printf '%s\n' "$out" | sed -n 's/^.*ERROR:  //p' | head -1)
  back=$(psql -qXAt -d "$db" -c "select to_regprocedure('public.paid_extension_card(uuid)') is not null")
  [ "$msg" = "Live differs from what 20261221220000 was written against: public.admin_loan_due_moves(uuid). Diff it first." ] && [ "$back" = "f" ] \
    && echo "live guard: 1/1 stopped, named the function, changed nothing" || echo "FAIL live guard: [$msg] re-created: $back"
fi

# The move suite (move_due_date.test.sql) with this file applied right after 20261220210000: every move check must pass
# as before. One check is expected to differ: "body: public.reminder_answer_state()" compares the body with the one
# before 210000 plus the move lines only, and this file adds the paid lines.
base "$db_move"
psql -qX -v ON_ERROR_STOP=1 -v capture=1 -d "$db_move" -f supabase/tests/move_due_date.test.sql >/dev/null
for f in supabase/migrations/20261220210000_move_due_date.sql supabase/migrations/20261220210000_move_due_date.sql $M $M; do run "$db_move" $f 2>/dev/null; done
mout=$(psql -qXAt -v ON_ERROR_STOP=1 -d "$db_move" -f supabase/tests/move_due_date.test.sql 2>&1)
printf '%s\n' "$mout" | grep -E '^[a-zA-Z][^|]*\|' | cut -d'|' -f1 | sed 's/^/move suite with 220000, not passed: /'
printf '%s\n' "$mout" | tail -1 | sed 's/^/move suite with 220000: /'
