#!/bin/sh
# Runs statement_misread_year.test.sql against a throwaway local database (needs a local Postgres: PGHOST/PGPORT).
set -e
here=$(cd "$(dirname "$0")" && pwd)
db=misread_year_test_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
psql -X -q -v ON_ERROR_STOP=1 -d "$db" -v migration="$here/../migrations/20261221110000_statement_misread_year.sql" -f "$here/statement_misread_year.test.sql"
