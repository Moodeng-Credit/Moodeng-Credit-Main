#!/bin/bash
# Runs two_accounts_papers.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
set -euo pipefail
cd "$(dirname "$0")/../.."
db=two_accounts_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
# cut <migration> <function>: one function as it is in its own migration
cut_fn() { awk -v f="create or replace function $2(" 'index($0, f) == 1 { on = 1 } on { print } on && /^\$(function)?\$;$/ { exit }' "supabase/migrations/$1"; }
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/two_accounts_papers.test.sql
{
   echo 'set check_function_bodies = off;'
   cut_fn 20261215230000_papers_before_send.sql app_private.paper_span_days
   cut_fn 20261215230000_papers_before_send.sql app_private.paper_days_in_window
   for fn in pay_history_covers papers_history_ok lending_apps_seen paper_states; do cut_fn 20261215250000_papers_gaps.sql "app_private.$fn"; done
   cut_fn 20261214200000_raise_old_prescreen_payslip.sql app_private.raise_proof_parts
   for fn in app_private.evidence_try_date public.evidence_dashboard_cards; do cut_fn 20261207170000_evidence_dashboard_cards.sql $fn; done
} | psql -qX -v ON_ERROR_STOP=1 -d "$db"
psql -qX -d "$db" -v run_tests=1 -v before=1 -f supabase/tests/two_accounts_papers.test.sql > /dev/null
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261216125000_two_accounts_papers.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261216125000_two_accounts_papers.sql
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/two_accounts_papers.test.sql | grep -v '^|*$' | tail -30
