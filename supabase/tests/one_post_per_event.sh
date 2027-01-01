#!/bin/bash
# Runs one_post_per_event.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
set -euo pipefail
cd "$(dirname "$0")/../.."
db=one_post_per_event_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/one_post_per_event.test.sql
