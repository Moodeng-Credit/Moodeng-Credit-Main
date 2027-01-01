#!/bin/bash
# Runs not_a_document_first.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): read_kind from 20261231200000 and
# 20270101120000 (kept as read_kind_before), then 20270101230000 twice.
set -euo pipefail
export PGOPTIONS='--client-min-messages=error'
cd "$(dirname "$0")/../.."
db=not_document_first_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
read_kind() { awk '/^create or replace function app_private.read_kind/ { on = 1 } on { print } on && /^\$\$;/ { exit }' supabase/migrations/20261231200000_*.sql; }
{ echo 'create schema app_private;'
  echo "do \$\$ begin create role anon; exception when duplicate_object then null; end \$\$; do \$\$ begin create role authenticated; exception when duplicate_object then null; end \$\$;"
  read_kind; } | run
run -1 -f supabase/migrations/20270101120000_reader_says_no_paper.sql
run -At -c "select replace(pg_get_functiondef('app_private.read_kind(text)'::regprocedure), 'app_private.read_kind(', 'app_private.read_kind_before(')" | run
for _ in 1 2; do run -1 -f supabase/migrations/20270101230000_not_a_document_first.sql; done
run -At -f supabase/tests/not_a_document_first.test.sql
