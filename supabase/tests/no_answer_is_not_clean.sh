#!/bin/bash
# Runs no_answer_is_not_clean.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), on top of the files last_check.sh
# stands on, with link_mark, links_mark_themselves and read_kind from their own migrations. BEFORE=1 = without the new migration.
set -euo pipefail
export PGOPTIONS='--client-min-messages=error'
cd "$(dirname "$0")/../.."
M=supabase/migrations; T=supabase/tests
db=no_answer_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
# one function exactly as it is in its own migration
cut_fn() { awk -v f="create or replace function $2(" 'index(tolower($0), f) == 1 { on = 1 } on { print } on && /^\$\$;/ { exit }' $M/"$1"_*; }
for t in stuck_people person_checklist clean_for_loan betting_line last_check; do run -f "$T/$t.test.sql" >/dev/null; done
run -1 -f $M/20261225219000_stuck_people.sql >/dev/null
sed -n '/^-- ── 3 ──/,$p' $M/20261225222000_paper_nudges.sql | run -1 >/dev/null
sed '/^-- ── 4 ──/,$d' $M/20261226000000_one_eligibility_checklist.sql | run -1 >/dev/null
for f in 20261227181500_clean_for_loan 20261227223000_betting_line_two_more 20261227235500_last_check; do run -1 -f $M/$f.sql >/dev/null; done
{ echo 'set check_function_bodies = off;'
  echo 'create table public.document_scans (id uuid primary key default gen_random_uuid(), user_id uuid, origin text, slot text, paths text[], readable boolean, extracted jsonb, doc_checks jsonb, created_at timestamptz default now());'
  echo 'alter table public.income_documents add column if not exists status text, add column if not exists flags jsonb;'
  echo 'create table if not exists public.pay_landings (user_id uuid, status text);'
  echo 'alter table public.proof_requests add column if not exists app_asks int default 0;'
  echo "create or replace function app_private.papers_history_ok(p uuid) returns boolean language sql as 'select true';"
  echo "create or replace function app_private.paper_slips_full(p uuid) returns boolean language sql as 'select true';"
  cut_fn 20261228100000 app_private.link_mark; cut_fn 20261228100000 app_private.links_mark_themselves
  cut_fn 20261231190000 app_private.read_kind; } | run
[ -n "${BEFORE:-}" ] || for _ in 1 2; do run -1 -f $M/20261231200000_no_answer_is_not_clean.sql >/dev/null; done
# The stories of clean_for_loan (nobody decided yet) and of last_check (approved, a request waits), with their own made-up people.
helpers() { awk -v f="create function pg_temp.$2(" 'index($0, f) == 1 { on = 1 } on { print } on && /\$\$;$/ { exit }' $T/$1.test.sql | sed "s/pg_temp.$2(/pg_temp.$3(/"; }
{ helpers clean_for_loan u u; helpers clean_for_loan look clean; helpers clean_for_loan good somebody; helpers last_check look last; helpers last_check good asks; cat $T/no_answer_is_not_clean.test.sql; } | run -At
