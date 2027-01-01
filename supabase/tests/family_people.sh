#!/bin/bash
# Runs 20270103123000_family_people.sql and 20270103150000_family_people_in_school.sql (twice) on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), on top
# of the "About you" and "Your family" migrations before it, then its tests and the older card's again. Made-up people only.
set -euo pipefail
cd "$(dirname "$0")/../.."
M=supabase/migrations
T=supabase/tests
d=family_people_$$
trap 'dropdb --if-exists "$d" 2>/dev/null' EXIT
quiet() { PGOPTIONS="-c client_min_messages=error" psql -qX -v ON_ERROR_STOP=1 -d "$d" "$@" >/dev/null; }
createdb "$d"
quiet -f $T/about_family_size.test.sql
quiet -f $M/20261124230000_about_you_card.sql
quiet -f $M/20261214180000_about_family_size.sql
quiet -c "create schema if not exists app_private; create schema if not exists private; alter table public.users add column pay_answers jsonb, add column market text, add column about_kids_in_school smallint;
  create function private.loan_checkin_for_team(p uuid) returns jsonb language sql stable as \$\$
    select case when p = '00000000-0000-0000-0000-000000000001' then '{\"answers\":{\"work\":\"job\"},\"sign_up\":{\"billsby\":{\"who\":\"family\"}}}'::jsonb end \$\$;"
for _ in 1 2; do quiet -1 -f $M/20270103123000_family_people.sql; quiet -1 -f $M/20270103150000_family_people_in_school.sql; done
echo 'the two-tap card as before:'
psql -qXAt -d "$d" -v ON_ERROR_STOP=1 -v run_tests=1 -f $T/about_family_size.test.sql | grep -v '^|*$' | tail -3
quiet -c "update public.users set about_kids = null, about_others = null, family = null, family_at = null, pay_answers = null;
  update public.users set about_kids = 2, pay_answers = '{\"remit\": 2000}' where id = '00000000-0000-0000-0000-000000000001'"
echo 'the whole answer:'
psql -qXAt -d "$d" -v ON_ERROR_STOP=1 -f $T/family_people.test.sql | grep -v '^|*$' | tail -12
