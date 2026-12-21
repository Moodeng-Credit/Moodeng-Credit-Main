#!/bin/bash
# Runs the papers SQL tests with 20261216170000_papers_last_check on top, on a throwaway local Postgres
# (PGHOST / PGPORT / PGUSER point at it). Everyone in them is made up.
#   papers_last_check.sh [last_check|before_send|ask_papers|forgotten|loan_form|electric|billname|checks|rule|rule_checkins|guard|signup ...]   (no name = all)
#   papers_last_check.sh compare [on/9 on/17 off/9 ...]   the same people without and with it, every 15 minutes for 48 hours:
#                    papers_last_check_compare.test.sql (papers rule on or off / hour of the day it starts)
#                    ONLY='a word' = only the situations with that in their name; DBS='old new'; KEEP=dir for the logs
#   NEW=0            without 20261216170000 (what is live before it)
#   FIRST='a b'      only these migrations before it (default: 20261216125000 and 20261216130000, both live; '' = none)
set -euo pipefail
export PGOPTIONS='--client-min-messages=warning'
cd "$(dirname "$0")/../.."
M=supabase/migrations; T=supabase/tests; NEW=${NEW:-1}
first=${FIRST-20261216125000 20261216130000}
db=""
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" > /dev/null; }
mig() { for m in "$@"; do run -f "$(ls $M/"$m"_*.sql)"; done; }
# cut_fn <migration> <function>: one function exactly as it is in its own migration
cut_fn() { awk -v f="create or replace function $2(" 'index(tolower($0), f) == 1 { on = 1; tag = "" } on { print; if (tag == "" && match($0, /\$[a-z]*\$/)) { tag = substr($0, RSTART, RLENGTH); next } if (tag != "" && index($0, tag) == 1) { exit } }' $M/"$1"_*.sql; }
helpers() {
   { echo 'set check_function_bodies = off;'
     cut_fn 20261129100000 app_private.safe_num; echo ';'
     cut_fn 20261203190000 app_private.counted_pay; echo ';'
     cut_fn 20261203220000 app_private.payslip_month_php; echo ';'
     for f in evidence_try_date evidence_intake_read evidence_read_days; do cut_fn 20261207170000 app_private.$f; echo ';'; done
     cut_fn 20261214200000 app_private.raise_proof_parts; } | run
}
new() {
   # 20261216125000 also patches the dashboard cards (evidence_dashboard_cards), which none of these tests run.
   { echo 'set check_function_bodies = off;'; cut_fn 20261207170000 public.evidence_dashboard_cards; } | run
   run -c 'alter table public.users add column if not exists pay_answers jsonb, add column if not exists payday_days smallint[], add column if not exists payday_days_at timestamptz'
   for m in $first; do mig "$m" "$m"; done
   # The 7-day rule's one function it changes: loaded, never run, outside signup_no_papers.test.sql.
   if [[ $(psql -qXAt -d "$db" -c "select to_regclass('public.signup_no_papers_steps') is null") == t ]]; then
      run -c 'create table public.signup_no_papers_steps (id uuid)'
      { echo 'set check_function_bodies = off;'; cut_fn 20261215280000 app_private.no_papers_state; } | run
   fi
   if [[ $NEW == 1 ]]; then mig 20261216170000; mig 20261216170000; loan_form; fi
}
# 20261217160000: the AI's questions on the loan form, and earnings papers from people with a job.
loan_form() {
   run -c "alter table public.income_documents add column if not exists questions jsonb, add column if not exists answers jsonb not null default '[]',
         add column if not exists decided_by text, add column if not exists answers_reviewed_at timestamptz, add column if not exists messenger_asked_at timestamptz,
         add column if not exists messenger_asked_id text, add column if not exists password_at timestamptz;
      alter table public.users add column if not exists preferred_locale text, add column if not exists market text;"
   { echo 'set check_function_bodies = off;'; cut_fn 20261117170000 public.income_doc_question_text; echo ';'; cut_fn 20261121120000 public.save_income_doc_answer; echo ';'; } | run
   # The guard and sign-up databases have no my_papers or papers_check of their own: nothing there runs them.
   if [[ $(psql -qXAt -d "$db" -c "select to_regprocedure('app_private.papers_check(uuid, text)') is not null and to_regprocedure('public.my_papers(text)') is not null") == t ]]; then
      mig 20261217160000; mig 20261217160000
      # 20261217170000: the same questions for every form (my_paper_questions). get_send_link is only loaded here: send_links.sh runs it.
      run -c 'alter table public.users add column if not exists loan_access_status text'
      { echo 'set check_function_bodies = off;'; cut_fn 20261216190000 public.get_send_link; echo ';'; } | run
      run -c 'alter database '"$db"' set check_function_bodies = off'
      mig 20261217170000; mig 20261217170000
      # 20261217220000: the electric bill row. Its switch is off here, so every older test must pass as it is.
      mig 20261216220000
      mig 20261217220000; mig 20261217220000
      # 20261218020000: whose name a bill is in. No bill in the older tests has name_is, so every one must pass as it is.
      mig 20261218020000; mig 20261218020000
   # 20261218120000: failed checks hold a paper. Its switch is off here, so every older test must pass as it is.
   # Not next to the sign-up test: it has none of the papers functions.
   if [[ $(psql -qXAt -d "$db" -c "select to_regprocedure('app_private.paper_slips_full(uuid)') is null") == f ]]; then
      run -c 'alter table public.income_documents add column if not exists file_hashes text[]' -c 'alter table public.document_scans add column if not exists file_hashes text[]'
      mig 20261218120000; mig 20261218120000
   fi
   fi
}
show() { psql -qXAt -d "$db" -v run_tests=1 "${@:2}" -f "$T/$1.test.sql" 2>&1 | grep -v '^|*$' | grep -E 'FAIL|ERROR|passed|^f\|' || true; }
# The sick-answers table and the link's locked PDFs, as live has them.
more() {
   run -c "create table if not exists public.locked_pdfs (bucket text, path text, user_id uuid, source_id uuid, tries int default 0, found_at timestamptz default now(), opened_at timestamptz, opened_how text);
      create table if not exists public.loan_sick_answers (loan_id uuid primary key, user_id uuid, created_at timestamptz not null default now(), who text, severity text, more_costs text, payer text, what_happened text);
      alter table public.messenger_attachments add column if not exists skipped text;
      alter table public.income_documents add column if not exists decided_by text, add column if not exists note text,
         add column if not exists analyzed_at timestamptz, add column if not exists decided_at timestamptz, add column if not exists decision text;"
   { echo 'set check_function_bodies = off;'; cut_fn 20261216094000 app_private.proof_sent_elsewhere; cut_fn 20261216120000 app_private.loan_what_happened; } | run
}
papers_db() { # every papers migration as live, checkins=1 also makes public.loan_checkins
   run "$@" -f $T/papers_rule.test.sql; run -f $T/papers_before_send.test.sql
   run -c 'create schema if not exists private'
   helpers
   { cut_fn 20261106120000 public.get_proof_request; cut_fn 20261102220000 public.submit_income_document; } | run
   run -v before=1 -f $T/papers_rule.test.sql
   mig 20261215170000 20261215220000 20261215220000 20261215230000 20261215230000 20261215240000 20261216101000 20261215250000 20261215250000
   more; mig 20261215270000
}
one() {
   case $1 in
      last_check) papers_db -v checkins=1; new
         { cut_fn 20261106120000 public.review_proof_request; } | run
         show papers_last_check ;;
      before_send) papers_db; new; show papers_before_send ;;
      electric) papers_db -v checkins=1; new; { cut_fn 20261106120000 public.review_proof_request; } | run; show electric_bill_always ;;
      billname) papers_db -v checkins=1; new; run -c 'create unique index on public.borrower_evidence (user_id, key)'; show bill_whose_name ;;
      checks) papers_db -v checkins=1; new; { cut_fn 20261106120000 public.review_proof_request; } | run
         run -c 'create unique index on public.borrower_evidence (user_id, key)'; show paper_checks ;;
      ask_papers|forgotten) papers_db -v checkins=1; new; { cut_fn 20261106120000 public.review_proof_request; } | run
         run -c "alter table public.users add column if not exists loan_access_status text; create table if not exists public.admin_users (user_id uuid, display_name text, active boolean);
            create or replace function app_private.is_moodeng_admin() returns boolean language sql stable as \$f\$ select coalesce(current_setting('test.admin', true), '') = 'on' \$f\$"
         mig 20261218230000 20261218230000 20261219000000 20261219000000
         if [[ $1 == forgotten ]]; then show papers_forgotten; else show admin_ask_papers; fi ;;
      loan_form) papers_db -v checkins=1; new; show loan_form_questions ;;
      rule) papers_db; new; show papers_rule ;;
      rule_checkins) papers_db -v checkins=1; new; show papers_rule -v checkins=1 ;;
      guard) # the guard alone first, then with the papers rule on top of its small stand-ins
         run -f $T/proof_guard.test.sql; mig 20261215170000 20261215170000 20261216101000; show proof_guard
         dropdb "$db"; createdb "$db"; run -f $T/proof_guard.test.sql; guard_tables; mig 20261215170000 20261215220000 20261215230000 20261215240000 20261216101000 20261215250000; more
         { echo 'set check_function_bodies = off;'; cut_fn 20261215270000 public.evidence_card_begin; } | run
         new; show proof_guard ;;
      signup) run -f $T/signup_no_papers.test.sql
         mig 20261215205000 20261215260000 20261215260000 20261215280000 20261215280000 20261216115000 20261216115000
         signup_tables; new; show signup_no_papers ;;
   esac
}
# What the papers rule touches, next to proof_guard.test.sql's few tables.
guard_tables() {
   run -c "alter table public.income_documents add column id uuid primary key default gen_random_uuid(), add column status text default 'done', add column doc_type text,
         add column extracted jsonb, add column metrics jsonb, add column decision text, add column verdict text, add column password_at timestamptz, add column resend_reason text;
      create table public.evidence_card_attempts (id bigint generated always as identity primary key, user_id uuid not null, card text not null, path text not null, readable boolean, created_at timestamptz not null default now());
      create table public.borrower_evidence (user_id uuid, key text, value jsonb, updated_at timestamptz default now());
      create function app_private.evidence_switch_on(text, uuid) returns boolean language sql as 'select false';
      create table public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, created_at timestamptz default now(), intake jsonb, draft_intake jsonb, intake_reads jsonb, payslip_month jsonb);
      create schema if not exists private; create function private.current_user_is_admin() returns boolean language sql as 'select false';
      alter table public.proof_requests add column answers jsonb not null default '{}', add column files jsonb not null default '[]', add column review_note text, add column reviewed_by text;
      alter table public.loans add column reason text;
      alter table public.users add column income_type text;
      alter table public.borrower_statements add column status text, add column days_covered integer, add column lender_names text[] not null default '{}', add column created_at timestamptz default now(), add column date_from date, add column date_to date;
      create table public.loan_cap_overrides (loan_id uuid primary key, reason text);"
   sed -n '/^create table public.document_scans/,/;$/p' $T/papers_before_send.test.sql | run
   helpers
}
# signup_no_papers.test.sql has none of the papers functions: the ones 20261216170000 changes are loaded as they are, never run there.
signup_tables() {
   run -c "alter table public.proof_requests add column review text, add column created_by text, add column answers jsonb, add column sent_at timestamptz, add column submitted_at timestamptz,
         add column funded_anyway_loan uuid, add column funded_anyway_at timestamptz, add column funded_anyway_by text, add column funded_anyway_reason text;
      create table public.pay_landings (user_id uuid primary key, status text, payday date);"
   more
   { echo 'set check_function_bodies = off;'
     cut_fn 20261215270000 public.evidence_card_begin; cut_fn 20261214200000 app_private.raise_proof_parts
     for f in app_private.proof_guard_rows public.proof_guard_sweep public.proof_ask_for_loan public.fund_without_proof; do cut_fn 20261215170000 $f; done
     for f in lending_apps_seen paper_states papers_items papers_ask papers_settle_links papers_recheck papers_after_landing papers_check proof_hold_needed; do cut_fn 20261215250000 app_private.$f; done; cut_fn 20261215230000 public.my_papers; cut_fn 20261215250000 public.say_paid_in_cash; } | run
   run -c "alter database $db set check_function_bodies = off"
}
compare() {
   local t=$T/papers_last_check_compare.test.sql out; out=$(mktemp -d)
   for r in "$@"; do for d in ${DBS:-old new release}; do (
      NEW=$([[ $d == new ]] && echo 1 || echo 0); db="papers_cmp_${$}_$d"; createdb "$db"; trap 'dropdb --if-exists --force "$db"' EXIT
      papers_db -v checkins=1; new; { cut_fn 20261106120000 public.review_proof_request; } | run
      # The website's send links (20261216190000, 20261216200000), after our file in "new", before it in "release".
      run -c "do \$\$ begin create role anon; exception when duplicate_object then null; end \$\$; create table auth.users (id uuid primary key);
         create schema if not exists extensions; create extension if not exists pgcrypto with schema extensions;
         create or replace function extensions.gen_random_bytes(int) returns bytea language sql as 'select decode(md5(random()::text), ''hex'')'; alter table public.users add column user_role text;
         alter table public.pre_screenings add column followup_sent_at timestamptz, add column followup_card jsonb, add column team_decision text, add column asks jsonb, add column followup_answers jsonb;"
      mig 20261216190000 20261216200000
      local v=(-v db="$d" -v run="$r" -v rule="${r%/*}" -v start="${r#*/} hours" -v steps=${STEPS:-192}); [[ $d == release ]] && v+=(-v release=${RELEASE:-88} -v migration="$(ls $M/20261216170000_*.sql)")
      [[ -z ${ONLY:-} ]] || v+=(-v only="$ONLY")
      run "${v[@]}" -f "$t"
      psql -qX -d "$db" -c "\copy sim.log to '$out/$d-${r//\//-}.csv' csv" -c "\copy sim.people to '$out/people.csv' csv" -c "\copy sim.events to '$out/events.csv' csv"
      [[ -z ${HOLD:-} ]] || trap - EXIT; echo "ran $d $r" ) & done; wait; done
   db="papers_cmp_$$"; createdb "$db"; trap 'dropdb --if-exists "$db"' EXIT
   run -c 'create schema sim; create table sim.people (s int, name text, tags text[], stamped boolean); create table sim.events (id int, s int, at numeric, what text, a text, b jsonb); create table sim.log (db text, run text, s int, loan text, action text, step numeric, held text)'
   run -c "\copy sim.people from '$out/people.csv' csv" -c "\copy sim.events from '$out/events.csv' csv"
   for f in "$out"/{old,new,release}-*.csv; do [[ ! -e $f ]] || run -c "\copy sim.log from '$f' csv"; done
   [[ -z ${KEEP:-} ]] || { mkdir -p "$KEEP"; cp "$out"/*.csv "$KEEP"/; }
   psql -qXAt -d "$db" -v verdict=1 -f "$t" > "$out/verdict"; cat "$out/verdict"
   tail -1 "$out/verdict" | grep -q '^ok: 0 ' && ok=0 || ok=1
   rm -r "$out"; dropdb "$db"; return $ok
}
if [[ ${1:-} == compare ]]; then shift; [[ $# -gt 0 ]] || set -- on/9 on/17 off/9; compare "$@"; exit; fi
[[ $# -gt 0 ]] || set -- last_check before_send loan_form rule rule_checkins guard signup
for s in "$@"; do
   db="papers_last_$$"; createdb "$db"; trap 'dropdb --if-exists "$db"' EXIT
   echo "== $s"; one "$s"; dropdb "$db"
done
