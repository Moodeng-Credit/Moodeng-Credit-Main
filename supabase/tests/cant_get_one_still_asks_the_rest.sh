#!/bin/bash
# Runs cant_get_one_still_asks_the_rest.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): small stand-ins for
# what the four functions call, then the migration, twice. Every line must begin with "ok".
set -euo pipefail
export PGOPTIONS='--client-min-messages=error'
cd "$(dirname "$0")/../.."
db=cant_get_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
t=supabase/tests/cant_get_one_still_asks_the_rest.test.sql
run -v stand_ins=1 -f $t
for _ in 1 2; do run --single-transaction -f supabase/migrations/20270101130000_cant_get_one_still_asks_the_rest.sql; done
run -At -f $t | grep .
