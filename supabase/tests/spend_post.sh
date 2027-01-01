#!/bin/bash
# Runs spend_post.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): the stand-ins of
# spend_clock.test.sql, 20270102150000_spend_clock.sql, then 20270102170000_spend_post.sql twice.
set -euo pipefail
export PGOPTIONS='--client-min-messages=notice'
cd "$(dirname "$0")/../.."
db=spend_post_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
M=supabase/migrations; T=supabase/tests
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
run -v stand_ins=1 -f $T/spend_clock.test.sql
run --single-transaction -f $M/20270102150000_spend_clock.sql
for _ in 1 2; do run --single-transaction -f $M/20270102170000_spend_post.sql; done
run -At -f $T/spend_post.test.sql
echo "spend_post: all passed"
