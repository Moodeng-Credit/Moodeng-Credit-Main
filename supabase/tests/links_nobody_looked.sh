#!/bin/bash
# Runs links_nobody_looked.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the ground of
# no_answer_is_not_clean.sh with that migration, the two functions the pages ask, and paper_saw as it is live. BEFORE=1 = without the new one.
set -euo pipefail
export PGOPTIONS='--client-min-messages=error'
cd "$(dirname "$0")/../.."
M=supabase/migrations; T=supabase/tests
db=no_answer_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
# one function exactly as it is in its own migration
cut_fn() { awk -v f="create or replace function $2(" 'index(tolower($0), f) == 1 { on = 1; tag = "" } on { print; if (tag == "" && match($0, /\$[a-z]*\$/)) { tag = substr($0, RSTART, RLENGTH); next } if (tag != "" && index($0, tag) == 1) { exit } }' $M/"$1"_*.sql; echo ';'; }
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
# the block of a migration that puts pieces into functions, for paper_saw only
saw_pieces() { sed -n '/^do \$piece\$/,/\$piece\$;$/p' $M/"$1"_*.sql | sed -E "s/^(    \) t\([^)]*\))/\1 where fn like '%paper_saw%'/"; }
run <<'SQL'
create or replace function app_private.document_scans_on() returns boolean language sql stable as $$ select coalesce((select value = 'on' from public.telegram_bot_settings where key = 'document_scans'), false) $$;
create or replace function app_private.paper_checks_on() returns boolean language sql stable as $$ select coalesce((select value = 'on' from public.telegram_bot_settings where key = 'paper_checks'), false) $$;
create or replace function app_private.send_link_owner_open(p uuid) returns boolean language sql as $$ select true $$;
create or replace function public.income_doc_question_text(jsonb, text, text) returns text language sql as $$ select $1 ->> 'en' $$;
create table public.send_links (token text primary key, user_id uuid, paper text, opened_at timestamptz, expires_at timestamptz default now() + interval '1 day', created_at timestamptz default now() - interval '1 hour');
insert into public.telegram_bot_settings (key, value) values ('document_scans', 'on'), ('paper_checks', 'on') on conflict (key) do update set value = excluded.value;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
alter table public.income_documents add column if not exists id uuid default gen_random_uuid(), add column if not exists files jsonb default '[]', add column if not exists doc_type text, add column if not exists extracted jsonb,
  add column if not exists metrics jsonb, add column if not exists questions jsonb, add column if not exists answers jsonb default '[]', add column if not exists decided_by text, add column if not exists decided_at timestamptz,
  add column if not exists decision_reason text, add column if not exists password_at timestamptz, add column if not exists password_tries int;
alter table public.users add column if not exists preferred_locale text, add column if not exists market text;
alter table public.proof_requests add column if not exists submit_count int;
SQL
{ echo 'set check_function_bodies = off;'
  cut_fn 20261207170000 app_private.evidence_try_date; cut_fn 20261129100000 app_private.safe_num
  for f in paper_shown paper_unseen_days paper_days_in_window paper_span_days; do cut_fn 20261216230000 app_private.$f; done
  for f in bank_id history_account paper_accounts; do cut_fn 20261230140000 app_private.$f; done
  echo "create or replace function app_private.history_days_list(uuid) returns table (kind text, until date, day date) language sql as 'select null::text, null::date, null::date where false';"
  echo "create or replace function app_private.history_files(uuid) returns table (kind text, day_from date, day_to date, unseen jsonb, sent date, account text, last4 text, src uuid) language sql as 'select null::text, null::date, null::date, null::jsonb, null::date, null::text, null::text, null::uuid where false'; create or replace function app_private.history_accounts(uuid) returns setof text language sql as 'select null::text where false'; create or replace function app_private.history_month_seen(uuid) returns jsonb language sql as 'select null::jsonb';"
  for a in "is_earnings_paper(text)" "history_two_months(uuid)"; do echo "create or replace function app_private.$a returns boolean language sql as 'select false';"; done
  cut_fn 20261230140000 app_private.read_why; cut_fn 20261230140000 app_private.paper_saw; cut_fn 20261225193000 public.get_send_link
  awk 'index($0, "CREATE OR REPLACE FUNCTION public.get_my_income_document") == 1 { on = 1 } on { print } on && /^\$function\$;/ { exit }' $M/20261213200000_*.sql; } | run
run -1 -f $M/20261231200000_no_answer_is_not_clean.sql >/dev/null
for m in 20261231150000 20261231160000; do saw_pieces $m | run -1; done
[ -n "${BEFORE:-}" ] || for _ in 1 2; do run -1 -f $M/20261231210000_links_nobody_looked.sql >/dev/null; run -1 -f $M/20261231220000_link_numbers.sql >/dev/null; run -1 -f $M/20261231230000_numbers_not_checked.sql >/dev/null; done
# The stories of clean_for_loan (nobody decided yet) and of last_check (approved, a request waits), with their own made-up people.
helpers() { awk -v f="create function pg_temp.$2(" 'index($0, f) == 1 { on = 1 } on { print } on && /\$\$;$/ { exit }' $T/$1.test.sql | sed "s/pg_temp.$2(/pg_temp.$3(/"; }
{ helpers clean_for_loan u u; helpers clean_for_loan look clean; helpers clean_for_loan good somebody; helpers last_check look last; helpers last_check good asks; cat $T/links_nobody_looked.test.sql; } | run -At
