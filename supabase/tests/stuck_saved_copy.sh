#!/bin/bash
# Runs stuck_saved_copy.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), on top of everything
# stuck_list_once.sh builds: this update twice, the tests, two people at the same moment, then the ROLLBACK at the top of the file.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=stuck_saved_copy_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
export PGOPTIONS='-c client_min_messages=error'
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
new=supabase/migrations/20261229110000_stuck_list_once.sql
# The same people, stand-ins and functions: its own lines, up to where its tests start.
eval "$(sed -n '/^M=/,/^look()/p' supabase/tests/stuck_list_once.sh | sed '$d')"
run -1 -f "$new"
# On live every change to an account stamps it (update_users_updated_at); the stand-in has no such column.
run -c 'alter table public.users add column if not exists updated_at timestamptz default now(), add column if not exists loan_access_approved_at timestamptz'
copy=supabase/migrations/20261229120000_stuck_saved_copy.sql
for _ in 1 2; do run -1 -f $copy; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/stuck_saved_copy.test.sql 2>&1 | grep -v '^|*$'
ask() { psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -c "select set_config('request.jwt.claims', '{\"role\": \"service_role\"}', false)" -c "$1" | tail -1; }
# Two at the same moment. The first one keeps its answer for a second before it is done: the second one must wait for it.
run -c 'delete from app_private.stuck_saved' -c "select setval('public.test_reads', 1, false)"
one="with a as materialized (select public.admin_stuck_now() as x) select jsonb_array_length(x -> 'people') from a, lateral (select pg_sleep(1) where x is not null) s"
ask "$one" >/dev/null & ask "$one" >/dev/null & wait
echo "two at once: papers read $(($(ask "select nextval('public.test_reads')") - 1)) times, want what one answer reads: $(ask "select count(*) from jsonb_array_elements(public.admin_stuck_page()) x where x ? 'path'")"
sed -n '/^-- ROLLBACK/,/^$/p' $copy | sed '1d;s/^--//' | run -1
echo "after the ROLLBACK: $(ask "select count(*) from pg_class where relname = 'stuck_saved'") tables and $(ask "select count(*) from pg_proc where proname in ('admin_stuck_now', 'admin_stuck_saved')") functions left, want 0 and 0; the list still answers: $(ask 'select jsonb_array_length(public.admin_stuck_page()) > 0')"
