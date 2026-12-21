#!/bin/bash
# Runs history_days_shown.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
set -euo pipefail
cd "$(dirname "$0")/../.."
db=history_days_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
# cut <migration> <function>: one function as it is in its own migration
cut_fn() { awk -v f="create or replace function $2(" 'index($0, f) == 1 { on = 1 } on { print } on && /^\$(function)?\$;$/ { exit }' "supabase/migrations/$1"; }
t=supabase/tests/history_days_shown.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f $t
{
   echo 'set check_function_bodies = off;'
   for fn in evidence_try_date evidence_intake_read evidence_read_days; do cut_fn 20261207170000_evidence_dashboard_cards.sql "app_private.$fn"; done
   cut_fn 20261215230000_papers_before_send.sql app_private.paper_span_days
   cut_fn 20261215230000_papers_before_send.sql app_private.paper_days_in_window
   cut_fn 20261215250000_papers_gaps.sql app_private.papers_history_ok
   for fn in paper_periods paper_span_days paper_days_in_window; do cut_fn 20261216125000_two_accounts_papers.sql "app_private.$fn"; done
   # as 20261216125000 patched it: the days of a paper come from paper_span_days
   cut_fn 20261214200000_raise_old_prescreen_payslip.sql app_private.raise_proof_parts |
      perl -0pe 's/\(coalesce\(app_private\.evidence_try_date\(d\.extracted ->> .period_end.\), d\.created_at::date\)\s*- app_private\.evidence_try_date\(d\.extracted ->> .period_start.\) \+ 1\)::numeric as days/app_private.paper_span_days(d.extracted, d.created_at)::numeric as days/ or die "raise_proof_parts changed"'
} | psql -qX -v ON_ERROR_STOP=1 -d "$db"
psql -qXAt -d "$db" -v run_tests=1 -v before=1 -f $t
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261216230000_history_days_shown.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261216230000_history_days_shown.sql
psql -qXAt -d "$db" -v run_tests=1 -f $t | grep -v '^$'
