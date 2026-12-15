#!/bin/sh
# 20261216190000_send_links.sql on a throwaway local Postgres (stand-ins, the migration twice, the checks).
set -e
cd "$(dirname "$0")"
db="send_links_$$"
createdb "$db"
trap 'dropdb --if-exists "$db"; for r in anon authenticated service_role; do dropuser --if-exists "$r" 2>/dev/null || true; done' EXIT
psql -qX -d "$db" -f send_links.test.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f ../migrations/20261216190000_send_links.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f ../migrations/20261216190000_send_links.sql 2>&1 | grep -v NOTICE || true
psql -qXAt -v run_tests=1 -d "$db" -f send_links.test.sql
