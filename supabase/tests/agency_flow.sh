#!/bin/bash
# Runs agency_flow.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of
# reminder_answers.test.sql + move_due_date_base.sql (+ loans.loan_amount), 20261220110000, 130000, 200000, 210000 and
# 20261221220000, the made-up people, then 20261223040000 and 20261223050000, twice. Also: the wrong order, that nothing that existed before
# was changed (every function, trigger and public column), and a third run over real rows.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=agency_flow_$$
db_alone=${db}_alone
createdb "$db"; createdb "$db_alone"
trap 'dropdb "$db"; dropdb "$db_alone"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$1" -f "$2"; }
M=supabase/migrations/20261223040000_agency_flow.sql
M2=supabase/migrations/20261223050000_agency_limit_and_pesos.sql

# Wrong order: alone, it stops at its first statement with one plain message and creates nothing.
if out=$(psql -qX -v ON_ERROR_STOP=1 -d "$db_alone" -f $M 2>&1); then echo "FAIL wrong order: it ran"; else
  msg=$(printf '%s\n' "$out" | sed -n 's/^.*ERROR:  //p' | head -1)
  [ "$msg" = "Apply 20261220210000 first" ] && echo "wrong order: 1/1 stopped with the message" || echo "FAIL wrong order: [$msg]"
fi
if out=$(psql -qX -v ON_ERROR_STOP=1 -d "$db_alone" -f $M2 2>&1); then echo "FAIL wrong order (limit): it ran"; else
  msg=$(printf '%s\n' "$out" | sed -n 's/^.*ERROR:  //p' | head -1)
  [ "$msg" = "Apply 20261223040000 first" ] && echo "wrong order (limit): 1/1 stopped with the message" || echo "FAIL wrong order (limit): [$msg]"
fi

run "$db" supabase/tests/reminder_answers.test.sql
run "$db" supabase/tests/move_due_date_base.sql
psql -qX -d "$db" -c "alter table public.loans add column loan_amount numeric" >/dev/null
for f in 20261220110000_reach_card 20261220130000_reminder_answers 20261220200000_call_queue 20261220210000_move_due_date 20261221220000_paid_extension; do
  run "$db" supabase/migrations/$f.sql 2>/dev/null
done
run "$db" supabase/tests/agency_flow.test.sql
# The saved daily rates (20261013170000), the table only.
psql -qX -d "$db" -c "create table public.fx_daily_snapshots (snapshot_date date not null, currency text not null, venue text not null, mid numeric, bid numeric, ask numeric, captured_at timestamptz not null default now(), primary key (snapshot_date, currency, venue))" >/dev/null

# Everything that exists before this file: function bodies, triggers, the columns of every public table.
existing() {
  psql -qXAt -d "$db" <<'SQL'
select md5(coalesce(string_agg(pg_get_functiondef(p.oid), '' order by p.oid::regprocedure::text), '')) from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'app_private', 'private') and p.prokind in ('f', 'p') and p.proname not like '%agency%';
select md5(coalesce(string_agg(t.tgname || ' ' || t.tgrelid::regclass::text || ' ' || t.tgenabled::text, ',' order by t.tgname, t.tgrelid::regclass::text), '')) from pg_trigger t where not t.tgisinternal;
select md5(string_agg(table_name || '.' || column_name || ' ' || data_type, ',' order by table_name, column_name)) from information_schema.columns where table_schema = 'public';
select md5(string_agg(conname || ' ' || pg_get_constraintdef(oid), ',' order by conname)) from pg_constraint where connamespace = 'public'::regnamespace;
SQL
}
before=$(existing)
for f in $M $M2 $M $M2 $M2; do run "$db" $f 2>/dev/null; done
[ "$before" = "$(existing)" ] && echo "nothing existing changed: 1/1 (functions, triggers, public columns and constraints)" || echo "FAIL something existing changed"

psql -qXAt -v ON_ERROR_STOP=1 -v run_tests=1 -d "$db" -f supabase/tests/agency_flow.test.sql 2>&1 | grep -v '^|*$' | grep -v 'NOTICE' | tail -40

# A third run over real rows: nothing is lost, the switch is left as it was.
rows() { psql -qXAt -d "$db" -c "select (select count(*) from app_private.employer_workers) || ' ' || (select count(*) from app_private.employer_loans) || ' ' || (select count(*) from app_private.employer_due_moves) || ' ' || (select value from public.telegram_bot_settings where key = 'agency_flow')"; }
r1=$(rows)
psql -qX -d "$db" -c "update public.telegram_bot_settings set value = 'test' where key = 'agency_flow'" >/dev/null
run "$db" $M 2>/dev/null; run "$db" $M2 2>/dev/null
r2=$(rows)
[ "${r1% off}" = "${r2% test}" ] && [ "${r2##* }" = "test" ] && echo "run again over real rows: 1/1 rows kept ($r2), the switch untouched" || echo "FAIL run again: before [$r1] after [$r2]"

# Two taps at once on "Pay will be late" (the test company's list: one loan due in 7 days, pay day in 5). The first holds
# the pay day for 1.5 s; the second waits, then finds it already moved: 'used_up'. One move, one extension row.
tok=$(psql -qXAt -d "$db" <<'SQL'
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000007', false) \g /dev/null
select public.admin_agency_new_link(e.id, null, 'Second Person', null)->>'token' from app_private.employers e where e.name = 'Sandbox Co';
SQL
)
key=$(psql -qXAt -d "$db" -c "select e->>'key' from jsonb_array_elements(public.agency_page('$tok')->'paydays') e limit 1")
day=$(psql -qXAt -d "$db" -c "select (now() at time zone 'Asia/Manila')::date + 7")
first=$(mktemp "${TMPDIR:-/tmp}/agency_first.XXXXXX")
psql -qXAt -d "$db" -o "$first" -c "begin; select public.agency_pay_late('$tok', '$key', '$day')->>'status'; select pg_sleep(1.5); commit;" &
sleep 0.4
second=$(psql -qXAt -d "$db" -c "select public.agency_pay_late('$tok', '$key', '$day')->>'status'")
wait
first_status=$(grep -E '^(moved|used_up|closed|off|too_far|not_found)$' "$first" | head -1); rm -f "$first"
moves=$(psql -qXAt -d "$db" -c "select count(*) || ' ' || coalesce(sum(m.days), 0) || ' ' || (select count(*) from public.loan_extensions e where e.loan_id = m.loan_id) from app_private.employer_due_moves m where m.loan_id = '10000000-0000-0000-0000-000000000218' group by m.loan_id")
[ "$first_status" = "moved" ] && [ "$second" = "used_up" ] && [ "$moves" = "1 2 1" ] \
  && echo "two at once: 1/1 one move (first $first_status, second $second, rows $moves)" \
  || echo "FAIL two at once: first [$first_status] second [$second] rows [$moves]"
