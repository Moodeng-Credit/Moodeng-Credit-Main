#!/bin/bash
# Runs 20261228213000_spending_account_first.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), each
# part on the real functions it changes, twice: the checklist and "all clean", the offer of a call to quiet people, and the
# betting sums. The older tests of the checklist and of the call offer run again on top of it. Made-up people only.
set -euo pipefail
cd "$(dirname "$0")/../.."
M=supabase/migrations
new=$M/20261228213000_spending_account_first.sql
T=supabase/tests
db=spending_first_$$
trap 'for x in a a2 b c; do dropdb --if-exists "${db}_$x" 2>/dev/null; done' EXIT
quiet() { PGOPTIONS="-c client_min_messages=error" psql -qX -v ON_ERROR_STOP=1 "$@" >/dev/null; }
part() { sed -n "/^-- ── $1 ──/,/^-- ── $(($1 + 1)) ──/p" "$new"; }
show() { grep -v '^|*$' | grep -v 'NOTICE\|WARNING\|CONTEXT\|^\(PL/pgSQL\|SQL\) ' | tail -40; }
job='create schema if not exists private; create table if not exists private.cron_tasks (jobname text primary key, every_min int, offset_min int, utc_hours int[], expected_schedule text, priority int);
     create or replace function private.cron_fold(text) returns void language sql as $$ select $$; create schema if not exists cron;
     create or replace function cron.schedule(text, text, text) returns bigint language sql as $$ select 1::bigint $$;'

# a) The rule, the checklist and "all clean".
d=${db}_a; createdb "$d"
for t in stuck_people person_checklist clean_for_loan betting_line; do quiet -d "$d" -f "$T/$t.test.sql"; done
quiet -1 -d "$d" -f $M/20261225219000_stuck_people.sql
sed -n '/^-- ── 3 ──/,$p' $M/20261225222000_paper_nudges.sql | quiet -1 -d "$d"
sed '/^-- ── 4 ──/,$d' $M/20261226000000_one_eligibility_checklist.sql | quiet -1 -d "$d"
quiet -1 -d "$d" -f $M/20261227181500_clean_for_loan.sql
quiet -1 -d "$d" -f $M/20261227223000_betting_line_two_more.sql
quiet -d "$d" -c "$job
  create table public.document_scans (user_id uuid, doc_type text, created_at timestamptz default now());
  alter table public.income_documents add column status text, add column doc_type text, add column analyzed_at timestamptz;"
for _ in 1 2; do { part 1; part 4; part 5; } | psql -qX1 -v ON_ERROR_STOP=1 -d "$d" 2>&1 >/dev/null | grep -v NOTICE || true; done
for _ in 1 2; do quiet -1 -d "$d" -f $M/20261228220000_spending_due_pending.sql; done
createdb -T "$d" "${db}_a2"
echo 'the checklist as before while the switch is off:'
psql -qXAt -d "${db}_a2" -v run_tests=1 -f $T/person_checklist.test.sql 2>&1 | show
psql -qXAt -d "$d" -v ON_ERROR_STOP=1 -f $T/spending_account_first.test.sql 2>&1 | show

# b) The offer of a call to quiet people.
d=${db}_b; createdb "$d"
quiet -d "$d" -v stand_ins=1 -f $T/quiet_check.test.sql
quiet -d "$d" -v stand_ins=1 -f $T/quiet_call_offer.test.sql
for f in 20261227160000_quiet_check 20261227235800_team_message_holds_reminder 20261228030000_quiet_call_offer 20261228040000_quiet_call_no_passed_reminder; do quiet -1 -d "$d" -f $M/$f.sql; done
quiet -d "$d" -c "create function app_private.spending_first_on() returns boolean language sql stable as \$\$ select coalesce(current_setting('test.on', true), '') = 'on' \$\$;
  create function app_private.spending_state(p uuid) returns jsonb language sql stable as \$\$ select jsonb_build_object('state', coalesce(nullif(current_setting('test.state', true), ''), 'missing')) \$\$;"
for _ in 1 2; do part 3 | quiet -1 -d "$d"; done
echo 'the offer of a call as before while the switch is off:'
psql -qXAt -d "$d" -v ON_ERROR_STOP=1 -v run_tests=1 -f $T/quiet_call_offer.test.sql 2>&1 | show
echo 'no offer while the account they spend from is not seen, an offer once it is:'
out=$(PGOPTIONS="-c test.on=on" psql -qXAt -d "$d" -v ON_ERROR_STOP=1 -v run_tests=1 -f $T/quiet_call_offer.test.sql 2>&1 || true)
case $out in *'a dry look works with the switch off : got 0, wanted 1'*) echo 'no offer: ok' ;; *) echo 'FAIL: offered a call' ;; esac
PGOPTIONS="-c test.on=on -c test.state=seen" psql -qXAt -d "$d" -v ON_ERROR_STOP=1 -v run_tests=1 -f $T/quiet_call_offer.test.sql 2>&1 | show

# c) Betting paid on a photo that was set aside.
d=${db}_c; createdb "$d"
cut_fn() { awk -v f="create or replace function $2(" 'index(tolower($0), f) == 1 { on = 1 } on { print } on && /\$(function)?\$;$/ { exit }' "$M/$1"; }
quiet -d "$d" -c "create schema app_private; create table public.borrower_statements (user_id uuid, created_at timestamptz default now(), bet_total_php numeric, bet_names text[], bet_by_day jsonb, page_capped boolean default false, files jsonb default '[]');
  create table public.income_documents (user_id uuid, created_at timestamptz, flags jsonb, decision text, decided_by text);
  create table public.pre_screenings (user_id uuid, created_at timestamptz, grade jsonb, team_decision text, team_decided_by text);
  create table public.proof_requests (user_id uuid, bet_find jsonb, review text, reviewed_by text, reviewed_at timestamptz);
  create table public.linked_account_alerts (user_id uuid, team_cleared_at timestamptz);
  create function app_private.bet_php_after(numeric, jsonb, timestamptz) returns numeric language sql as \$\$ select \$1 \$\$;"
{ echo 'set check_function_bodies = off;'
  cut_fn 20261223130000_proof_link_betting.sql app_private.betting_finds
  cut_fn 20261223150000_betting_business_proof.sql app_private.bet_seen; } | quiet -d "$d"
quiet -d "$d" -c "do \$\$ begin execute replace(pg_get_functiondef('app_private.bet_seen(uuid, timestamptz, timestamptz)'::regprocedure), 'app_private.bet_seen(', 'app_private.bet_seen_month('); end \$\$"
for _ in 1 2; do { echo 'set check_function_bodies = off;'; part 2; } | psql -qX1 -v ON_ERROR_STOP=1 -d "$d"; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$d" <<'SQL'
\set f '[{"problem": "wrong_doc", "gambling": {"ok": true, "names": ["Test Casino"]}, "bet": {"php": 200, "open": 0}}, {"problem": "wrong_doc", "gambling": {"ok": true, "names": ["Test Games"]}, "bet": {"php": 300, "open": 0}}]'
insert into public.borrower_statements (user_id, bet_total_php, bet_names, files) values
 ('00000000-0000-0000-0000-000000000001', 0, '{}', :'f'),
 ('00000000-0000-0000-0000-000000000002', 0, '{}', replace(:'f', '"php"', '"no"')::jsonb),
 ('00000000-0000-0000-0000-000000000003', 0, '{}', replace(:'f', 'wrong_doc', 'other')::jsonb),
 ('00000000-0000-0000-0000-000000000004', 700, '{Old Name}', '[]');
select case when string_agg(coalesce(x.t, 'nothing'), ' / ' order by n) = '500 Test Casino+Test Games / nothing / nothing / 700 Old Name' then 'betting on a photo set aside: ok' else 'FAIL ' || string_agg(coalesce(x.t, 'nothing'), ' / ' order by n) end
  from generate_series(1, 4) n left join lateral (select f.php || ' ' || array_to_string(f.names, '+') as t from app_private.betting_finds(('00000000-0000-0000-0000-00000000000' || n)::uuid, now() - interval '1 day') f) x on true;
SQL
grep -c 'aside_bet_names' <(psql -qXAt -d "$d" -c "select p.proname || (position('aside_bet_names' in prosrc) > 0) || ' aside_bet_names' from pg_proc p where proname in ('betting_finds', 'bet_seen', 'bet_seen_month') and prosrc like '%aside_bet_names%'") | sed 's/^3$/all three betting rules changed: ok/'
