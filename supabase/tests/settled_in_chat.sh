#!/bin/bash
# Runs settled_in_chat.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of
# ask_until_settled, that migration, then 20261228190000 twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=settled_in_chat_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db" -v stand_ins=1 -f supabase/tests/ask_until_settled.test.sql
for m in 20261224220000_ask_until_settled 20261228190000_settled_in_chat 20261228190000_settled_in_chat; do
   psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/$m.sql 2>&1 | grep -v NOTICE || true
done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/settled_in_chat.test.sql 2>&1 | grep -v '^|*$'
