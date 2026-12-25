#!/bin/bash
# Runs users_server_only_marks.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
# Covers 20261225210210_users_server_only_marks.sql and 20261225210230_anon_grants_and_avatars.sql, each applied twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=users_marks_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
# cut <migration> <function>: one function as it is in its own migration
cut_fn() { awk -v f="create or replace function $2(" 'index(tolower($0), f) == 1 { on = 1 } on { print } on && /^\$\$( language .*)?;$/ { exit }' "supabase/migrations/$1"; }
run -f supabase/tests/users_server_only_marks.test.sql
{
   cut_fn 20261002170000_security_round_3.sql public.borrower_has_active_loan
   cut_fn 20261002170000_security_round_3.sql public.lock_borrower_wallet_with_active_loan
   cut_fn 20260925100000_public_credit_limit.sql public.get_public_credit_limit
   cut_fn 20261202190000_whatsapp_one_account.sql public.whatsapp_taken_by
   cut_fn 20261202190000_whatsapp_one_account.sql public.keep_whatsapp_one_account
   cut_fn 20261121210000_whatsapp_follows_blocked_only.sql public.reject_when_whatsapp_rejected
   cut_fn 20260922000000_messenger_contact_verification.sql public.start_contact_verification
   cut_fn 20260922000000_messenger_contact_verification.sql public.start_whatsapp_verification
   cut_fn 20261025150000_reuse_messenger_code.sql public.start_or_reuse_messenger_code
   cut_fn 20261203120000_username_from_facebook_name.sql app_private.username_from_name
   cut_fn 20261203120000_username_from_facebook_name.sql app_private.username_from_facebook_name
} | run
run -v wire=1 -f supabase/tests/users_server_only_marks.test.sql
for i in 1 2; do
   run -f supabase/migrations/20261225210210_users_server_only_marks.sql
   run -f supabase/migrations/20261225210230_anon_grants_and_avatars.sql
done
psql -qXAt -d "$db" -v run_tests=1 -f supabase/tests/users_server_only_marks.test.sql 2>&1 | grep -v '^|*$' | grep -v 'WARNING' | tail -60
