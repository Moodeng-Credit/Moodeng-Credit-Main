#!/bin/bash
# The two pay cards' own tests with 20261224000000_pay_currency_by_country.sql on top, then its own (pay_currency.test.sql),
# on throwaway local databases (PGHOST / PGPORT / PGUSER point at the server).
set -euo pipefail
cd "$(dirname "$0")/../.."
M=supabase/migrations
a=pay_currency_a_$$ b=pay_currency_b_$$
createdb "$a"; createdb "$b"
trap 'dropdb "$a"; dropdb "$b"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$@"; }
fn() { awk -v f="create or replace function $1(" 'index(tolower($0), f) == 1 { on = 1 } on { print } on && /^\$\$;$/ { exit }' "$2"; }
rates() { fn app_private.php_per_unit $M/20261223233000_foreign_pay.sql; }
log='create table public.auth_ip_log (user_id uuid, ip_hash text, country_iso text, last_seen_at timestamptz not null default now(), is_hosting boolean not null default false);'

# A: "How do you get paid?", set up as pay_route_card.sh does, plus the "Your pay" functions
run "$a" -f supabase/tests/pay_route_card.test.sql
for f in app_private.pay_history_covers app_private.pay_lands_from public.say_paid_in_cash app_private.papers_check app_private.paper_states; do fn "$f" $M/20261215250000_papers_gaps.sql; done | run "$a"
run "$a" -c "revoke all on function public.say_paid_in_cash() from public, anon; grant execute on function public.say_paid_in_cash() to authenticated; revoke all on function app_private.papers_check(uuid, text), app_private.paper_states(uuid, text) from public, anon, authenticated;" -c "$log"
run "$a" -f $M/20261216130000_pay_route_card.sql -f $M/20261217200000_change_pay_account.sql
{ rates; fn public.pay_card_state $M/20261214190000_pay_card.sql; fn public.save_pay_answers $M/20261214190000_pay_card.sql; } | run "$a"
if [ -n "${SHOW_MD5:-}" ]; then run "$a" -Atc "select proname, md5(btrim(prosrc, E' \n')) from pg_proc where proname in ('pay_card_state','pay_route_state','save_pay_answers','save_pay_route') order by 1"; fi
for i in 1 2; do run "$a" -f $M/20261224000000_pay_currency_by_country.sql; done
psql -qXAt -d "$a" -v run_tests=1 -v names="$(cat supabase/functions/_shared/payRouteNames.json)" -f supabase/tests/pay_route_card.test.sql | grep -v '^|*$' | tail -30

# B: "Your pay", set up as pay_card.test.sql says
run "$b" -f supabase/tests/pay_card.test.sql
run "$b" -c "create schema if not exists app_private; alter table public.users add column if not exists market text;" -c "$log"
run "$b" -f $M/20261124230000_about_you_card.sql -f $M/20261214180000_about_family_size.sql -f $M/20261214190000_pay_card.sql
rates | run "$b"
# pay_route_state / save_pay_route are made here too; bodies are not checked: this database has no route card.
{ echo 'set check_function_bodies = off;'; cat $M/20261224000000_pay_currency_by_country.sql; } | run "$b"
psql -qXAt -d "$b" -v run_tests=1 -f supabase/tests/pay_card.test.sql | grep -v '^|*$' | tail -30

psql -qXAt -d "$a" -f supabase/tests/pay_currency.test.sql | grep -v '^|*$' | tail -30
