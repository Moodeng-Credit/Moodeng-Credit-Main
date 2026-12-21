#!/bin/sh
# 20261217190000_proof_and_signup_questions on a throwaway local Postgres: stand-ins, the migration twice, the checks
# (and the older sign-up question checks again). Made-up people only.
set -e
cd "$(dirname "$0")"
db="proof_signup_q_$$"
createdb "$db"
trap 'dropdb --if-exists "$db"; for r in anon authenticated service_role; do dropuser --if-exists "$r" 2>/dev/null || true; done' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
run -f evidence_followups.test.sql
for m in 20261207100000_evidence_switches_and_record 20261207120000_evidence_signup_save 20261207150000_evidence_followups; do run -f "../migrations/$m.sql"; done
run -f proof_signup_questions.test.sql
run -f ../migrations/20261217190000_proof_and_signup_questions.sql
run -f ../migrations/20261217190000_proof_and_signup_questions.sql
psql -qXAt -v run_tests=1 -d "$db" -f proof_signup_questions.test.sql
psql -qXAt -v run_tests=1 -d "$db" -f evidence_followups.test.sql | tail -3
