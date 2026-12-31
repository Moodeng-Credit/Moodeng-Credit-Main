#!/bin/bash
# Runs extension_contract.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): everything
# paid_extension.sh sets up, then 20261231100000 + 20261231101000 twice. First the whole paid extension suite again
# (nothing may change while no loan is opened; one check is expected to differ: "the app can extend; signed-out visitors
# cannot", because the unsigned way is closed now), then the contract's own checks, then two signatures at once.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=ext_contract_$$
db_old=${db}_old
createdb "$db"; createdb "$db_old"
trap 'dropdb "$db"; dropdb "$db_old"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$1" -f "$2"; }
setup() {
  run "$1" supabase/tests/reminder_answers.test.sql
  run "$1" supabase/tests/move_due_date_base.sql
  psql -qX -d "$1" -c "alter table public.loans add column loan_amount numeric" >/dev/null
  for f in 20261220110000_reach_card 20261220130000_reminder_answers 20261220200000_call_queue 20261220210000_move_due_date; do run "$1" supabase/migrations/$f.sql 2>/dev/null; done
  psql -qX -v ON_ERROR_STOP=1 -v capture=1 -d "$1" -f supabase/tests/paid_extension.test.sql >/dev/null
  run "$1" supabase/migrations/20261221220000_paid_extension.sql 2>/dev/null
  psql -qX -v ON_ERROR_STOP=1 -v setup=1 -d "$1" -f supabase/tests/extension_contract.test.sql >/dev/null
  for f in 20261231100000_extension_contract 20261231101000_extension_only_signed 20261231100000_extension_contract 20261231101000_extension_only_signed; do run "$1" supabase/migrations/$f.sql 2>/dev/null; done
}
setup "$db_old" >/dev/null; setup "$db" >/dev/null

psql -qXAt -v ON_ERROR_STOP=1 -d "$db_old" -f supabase/tests/paid_extension.test.sql 2>&1 | grep -v '^|*$' | grep -v 'NOTICE' | tail -20 | sed 's/^/paid suite: /'
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/extension_contract.test.sql 2>&1 | grep -v '^|*$' | grep -v 'NOTICE' | tail -40

# Two signatures at once (Zia, $20): the second waits, then finds her own extension. One extension, one contract.
zia=00000000-0000-0000-0000-000000000070
loan=10000000-0000-0000-0000-000000000110
psql -qX -d "$db" -c "insert into public.telegram_bot_settings (key, value) values ('paid_extension', 'on') on conflict (key) do update set value = 'on'" >/dev/null
seen=$(psql -qXAt -d "$db" -c "select (due_date at time zone 'Asia/Manila')::date from public.loans where id = '$loan'")
first=$(mktemp "${TMPDIR:-/tmp}/sign_first.XXXXXX")
psql -qXAt -d "$db" -o "$first" -c "begin; select set_config('request.jwt.claim.sub', '$zia', true); select public.sign_my_extension('$loan', 'week', '$seen', 1, 23, 'other', 'Zia Cruz')->>'status'; select pg_sleep(1.2); commit;" &
sleep 0.4
second=$(printf '%s\n' "select set_config('request.jwt.claim.sub', '$zia', false) \\g /dev/null" \
  "select public.sign_my_extension('$loan', 'week', '$seen', 1, 23, 'other', 'Zia Cruz')->>'status';" | psql -qXAt -d "$db" -f -)
wait
first_status=$(grep -E '^[a-z_]+$' "$first" | head -1); rm -f "$first"
rows=$(psql -qXAt -d "$db" -c "select (select count(*) from public.loan_paid_extensions where loan_id = '$loan') || ' ' || (select count(*) from public.loan_extension_contracts where loan_id = '$loan')")
[ "$first_status" = "extended" ] && [ "$second" = "already" ] && [ "$rows" = "1 1" ] \
  && echo "two at once: 1/1 one extension, one contract" || echo "FAIL two at once: first [$first_status] second [$second] rows [$rows]"
