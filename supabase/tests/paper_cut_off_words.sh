#!/bin/sh
# Runs paper_cut_off_words.test.sql against a throwaway local database (needs a local Postgres: PGHOST/PGPORT).
set -e
here=$(cd "$(dirname "$0")" && pwd)
db=paper_cut_off_test_$$
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
psql -X -q -v ON_ERROR_STOP=1 -d "$db" -v migration="$here/../migrations/20261221120000_paper_cut_off_words.sql" -f "$here/paper_cut_off_words.test.sql"
