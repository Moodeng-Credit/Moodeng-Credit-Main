#!/bin/bash
# Runs wrong_paper_four_more_kinds.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): read_kind as 20261230140000 has it
# (kept as read_kind_before), then 20261231170000 twice.
set -euo pipefail
export PGOPTIONS='--client-min-messages=warning'
cd "$(dirname "$0")/../.."
db=more_kinds_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
{ echo 'create schema app_private;'; for r in anon authenticated; do echo "do \$\$ begin create role $r; exception when duplicate_object then null; end \$\$;"; done
  awk '/^create or replace function app_private.read_kind/ { on = 1 } on { print } on && /^\$\$;/ { exit }' supabase/migrations/20261230140000_*.sql | sed 's/read_kind(/read_kind_before(/'; } | run
for _ in 1 2; do run --single-transaction -f supabase/migrations/20261231170000_wrong_paper_four_more_kinds.sql; done
run -At -f supabase/tests/wrong_paper_four_more_kinds.test.sql
