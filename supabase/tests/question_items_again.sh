#!/bin/bash
# Runs question_items_again.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins and real functions
# of only_what_stops.sh with its migration, then 20261231090000 twice.
set -euo pipefail
export PGOPTIONS='--client-min-messages=warning'
cd "$(dirname "$0")/../.."
db=question_items_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
M=supabase/migrations; T=supabase/tests; t=$T/question_items_again.test.sql
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
# one function exactly as it is in its own migration
cut_fn() { awk -v f="create or replace function $2(" 'index(tolower($0), f) == 1 { on = 1; tag = "" } on { print; if (tag == "" && match($0, /\$[a-z]*\$/)) { tag = substr($0, RSTART, RLENGTH); next } if (tag != "" && index($0, tag) == 1) { exit } }' $M/"$1"_*.sql; echo ';'; }
run -v stand_ins=1 -f supabase/tests/still_needed.test.sql
run -f $M/20261230010000_still_needed.sql
run -f $M/20261230020000_asks_counted_exactly.sql
run -v stand_ins=1 -f supabase/tests/received_counts_everywhere.test.sql
run -v stand_ins=1 -f $T/papers_say_what_we_saw.test.sql
{ echo "set check_function_bodies = off;"; cut_fn 20261207170000 app_private.evidence_try_date; cut_fn 20261129100000 app_private.safe_num
  for f in paper_shown paper_unseen_days paper_days_in_window paper_span_days; do cut_fn 20261216230000 app_private.$f; done
  for f in history_days_list history_days_together history_two_months_seen; do cut_fn 20261223221000 app_private.$f; done
  cut_fn 20261223221000 public.my_papers_for
  cut_fn 20261215250000 app_private.paper_link_items; cut_fn 20261215250000 app_private.paper_link_scans
} | run
run -f $M/20261230080000_received_counts_everywhere.sql
run --single-transaction -f $M/20261230140000_papers_say_what_we_saw.sql
run --single-transaction -f $M/20261231030000_history_window_app.sql
run -c "alter table public.income_documents add column if not exists questions jsonb, add column if not exists answers jsonb not null default '[]', add column if not exists checks jsonb,
  add column if not exists questions_asked_at timestamptz, add column if not exists decided_by text, add column if not exists metrics jsonb, add column if not exists password_at timestamptz;
  alter table public.users add column if not exists preferred_locale text, add column if not exists market text;"
{ echo "set check_function_bodies = off;"; cut_fn 20261117170000 public.income_doc_question_text;
  cut_fn 20261217160000 app_private.paper_form_questions; cut_fn 20261217160000 app_private.papers_with_questions; cut_fn 20261226000000 app_private.paper_tone
  cut_fn 20261228120000 app_private.stage_papers; cut_fn 20261230064000 app_private.payslip_half_words; } | run
run -f $M/20261231060000_questions_do_not_ask_for_papers.sql
run -c "alter table public.users add column if not exists loan_access_status text, add column if not exists messenger_psid text, add column if not exists is_test boolean, add column if not exists account_status text, add column if not exists blocked_for_good_at timestamptz;
  create table if not exists public.loans (borrower_user_id uuid); alter table public.loans add column if not exists loan_status text, add column if not exists repayment_status text, add column if not exists funded_at timestamptz, add column if not exists created_at timestamptz default now();
  create table if not exists public.loan_request_drafts (user_id uuid); alter table public.loan_request_drafts add column if not exists amount numeric, add column if not exists stopped_at text, add column if not exists sent_at timestamptz, add column if not exists updated_at timestamptz default now();
  create table if not exists public.telegram_bot_settings (key text primary key, value text);
  create table if not exists public.paper_cant_says (user_id uuid, paper text, why text, said_at timestamptz, primary key (user_id, paper));
  alter table public.income_documents add column if not exists answers_reviewed_at timestamptz, add column if not exists messenger_asked_at timestamptz, add column if not exists messenger_asked_id text, add column if not exists questions_told_at timestamptz, add column if not exists questions_tried_at timestamptz;
  alter table public.proof_requests add column if not exists ai_ask jsonb, add column if not exists ai_read jsonb, add column if not exists submit_count int, add column if not exists token text, add column if not exists submitted_at timestamptz;
  create or replace function app_private.loan_past_due_at(p public.loans) returns timestamptz language sql stable as \$f\$ select now() + interval '20 days' \$f\$;
  create or replace function app_private.send_link_for(uuid, text, text) returns text language sql as \$f\$ select 'token' \$f\$;
  create table if not exists public.send_links (token text, user_id uuid, paper text);
  create table public.called (body jsonb); create schema if not exists net; create schema if not exists vault; create table vault.decrypted_secrets (name text, decrypted_secret text);
  create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as \$f\$ insert into public.called values (body) returning 1::bigint \$f\$;"
run -c "create or replace function auth.uid() returns uuid language sql stable as \$f\$ select nullif(coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), current_setting('t.uid', true)), '')::uuid \$f\$"
{ echo "set check_function_bodies = off;"; cut_fn 20261121120000 public.save_income_doc_answer; cut_fn 20261225193000 public.get_send_link; cut_fn 20261217190000 app_private.proof_ask
  cut_fn 20261224220000 public.paper_questions_to_tell; cut_fn 20261217170000 public.my_paper_questions | sed 's/public.my_paper_questions/app_private.my_income_doc_questions/'; cut_fn 20261217190000 public.my_paper_questions; } | run
run -f $M/20261228190000_settled_in_chat.sql
run --single-transaction -f $M/20261231070000_only_what_stops_the_request.sql
run -c "alter table public.income_documents add column if not exists decided_at timestamptz, add column if not exists decision_reason text, add column if not exists password_at timestamptz, add column if not exists resend_reason text"
{ echo "set check_function_bodies = off;"; cut_fn 20261213200000 public.get_my_income_document; } | run
for _ in 1 2; do run --single-transaction -f $M/20261231090000_question_items_and_again.sql; done
run -At -v run_tests=1 -f $t
