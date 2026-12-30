#!/bin/bash
# Runs questions_not_papers.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins and the real
# functions of history_window_app.sh, the functions about questions as they are in their own migrations, then 20261231060000 twice.
set -euo pipefail
export PGOPTIONS='--client-min-messages=warning'
cd "$(dirname "$0")/../.."
db=questions_papers_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
M=supabase/migrations; T=supabase/tests; t=$T/questions_not_papers.test.sql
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
run -v before=1 -f $t
for _ in 1 2; do run --single-transaction -f $M/20261231060000_questions_do_not_ask_for_papers.sql; done
run -At -v run_tests=1 -f $t
