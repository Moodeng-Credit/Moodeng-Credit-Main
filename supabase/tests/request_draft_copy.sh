#!/bin/bash
# Runs request_draft_copy.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of
# request_status_card, the real drafts and card migrations, then 20261231080000 twice. The card's own tests run again on top.
set -euo pipefail
export PGOPTIONS='--client-min-messages=warning'
cd "$(dirname "$0")/../.."
db=request_draft_copy_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
M=supabase/migrations; T=supabase/tests
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
run -v stand_ins=1 -f $T/request_status_card.test.sql
run -c "alter table public.users add column redeemed_referral_code_id uuid; create table public.referral_codes (id uuid primary key default gen_random_uuid(), code text, is_active boolean default true)"
run -f $M/20261115200000_loan_request_drafts.sql
# 20261115220000 has the live save function (and the alerts it was made for, which need more tables)
run -c 'alter table public.loan_request_drafts add column if not exists alerted_at timestamptz'
awk '/^create or replace function public.save_loan_request_draft/ { on = 1 } on { print } on && /^\$\$;/ { exit }' $M/20261115220000_*.sql | run
run -f $M/20261221170000_request_status_card.sql
run -v before=1 -f $T/request_draft_copy.test.sql > /dev/null
for _ in 1 2; do run --single-transaction -f $M/20261231080000_request_draft_server_copy.sql; done
run -At -v run_tests=1 -f $T/request_draft_copy.test.sql
run -At -c 'delete from public.loan_request_drafts; delete from public.loans; delete from public.users' -c "update public.telegram_bot_settings set value = 'off' where key = 'request_status_card'"
run -At -v run_tests=1 -f $T/request_status_card.test.sql | grep -v '^|*$' | tail -3
