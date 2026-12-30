#!/bin/bash
# Runs messenger_no_repeat.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): stand-ins, then
# 20261230110000 twice, the checks, and two claims of the same message at the same moment from two connections.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=messenger_no_repeat_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
t=supabase/tests/messenger_no_repeat.test.sql
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
run -v stand_ins=1 -f $t
for _ in 1 2; do run -f supabase/migrations/20261230110000_messenger_no_repeat.sql; done
run -At -v run_tests=1 -f $t
# The first keeps its transaction open for a second; the second has to wait for it, and then sees it.
run -c "update public.telegram_bot_settings set value = 'on' where key = 'messenger_no_repeat'"
first=$(mktemp); second=$(mktemp)
run -At -c "begin" -c "select public.messenger_same_claim('55555', 'both', 'auto')" -c "select pg_sleep(1)" -c "commit" > "$first" &
sleep 0.4
run -At -c "select public.messenger_same_claim('55555', 'both', 'auto')" > "$second"
wait
[[ "$(grep -v '^$' "$first") $(cat "$second")" == "send same" ]] || { echo "FAILED: two at the same moment: $(cat "$first" "$second")"; exit 1; }
rm "$first" "$second"
echo "ok - two at the same moment: one goes out"
