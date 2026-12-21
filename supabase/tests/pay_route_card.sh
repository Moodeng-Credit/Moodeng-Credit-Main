#!/bin/bash
# Runs pay_route_card.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
set -euo pipefail
cd "$(dirname "$0")/../.."
db=pay_route_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/pay_route_card.test.sql
# The real functions this migration patches, as they are in their own migration (up to the next blank line after "$$;").
for fn in app_private.pay_history_covers app_private.pay_lands_from public.say_paid_in_cash app_private.papers_check app_private.paper_states; do
   awk -v f="create or replace function $fn(" 'index($0, f) == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' supabase/migrations/20261215250000_papers_gaps.sql
done | psql -qX -v ON_ERROR_STOP=1 -d "$db"
psql -qX -d "$db" -c "revoke all on function public.say_paid_in_cash() from public, anon; grant execute on function public.say_paid_in_cash() to authenticated; revoke all on function app_private.papers_check(uuid, text), app_private.paper_states(uuid, text) from public, anon, authenticated;"
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261216130000_pay_route_card.sql
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261216130000_pay_route_card.sql
for i in 1 2; do psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/migrations/20261217200000_change_pay_account.sql; done
psql -qXAt -d "$db" -v run_tests=1 -v names="$(cat supabase/functions/_shared/payRouteNames.json)" -f supabase/tests/pay_route_card.test.sql | grep -v '^|*$' | tail -30
