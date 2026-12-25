#!/bin/bash
# Runs 20261223100000_small_betting_hold.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), after
# 20261221100000_request_decline.sql and on its stand-ins, twice, then checks who waits, who is turned down, and Approve.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=small_betting_hold_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
val() { psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -c "$1"; }

run -f supabase/tests/request_decline.test.sql
run <<'SQL'
alter table public.borrower_statements add column bet_total_php numeric, add column page_capped boolean default false, add column files jsonb default '[]';
alter table public.pre_screenings add column team_decided_at timestamptz;
alter table public.loans add column funded_at timestamptz, add column reason text;
create table public.linked_account_alerts (user_id uuid primary key, team_cleared_at timestamptz);
create table public.proof_requests (id uuid primary key default gen_random_uuid(), user_id uuid, status text, review text, reviewed_by text, reviewed_at timestamptz);
create table public.loan_request_drafts (user_id uuid, reason text);
create function private.current_user_is_admin() returns boolean language sql as $$ select coalesce(current_setting('test.admin', true), '') = 'yes' $$;
create function app_private.papers_rule_on() returns boolean language sql as $$ select false $$;
create function app_private.papers_pass(uuid) returns boolean language sql as $$ select false $$;
create function app_private.paper_states(uuid, text) returns jsonb language sql as $$ select '[]'::jsonb $$;
create function public.papers_pass_set(uuid, text) returns void language sql as $$ select $$;
create function public.review_proof_request(uuid, text, text) returns void language sql as $$ select $$;
create function app_private.sync_proof_holds(uuid) returns uuid[] language sql as $$ select '{}'::uuid[] $$;
SQL
# Only the line the change adds to.
run <<'SQL'
create or replace function public.admin_request_pipeline(p_days integer) returns jsonb language sql as $$
  select jsonb_agg(x) from (select jsonb_build_object('id', l.id,
             'hold', l.on_hold_reason, 'hold_since', l.on_hold_since), 1 as n from public.loans l) as t(x, n) $$;
SQL
run -c "alter table public.income_documents add column id uuid default gen_random_uuid(), add column status text default 'done', add column verdict text, add column risk text, add column score numeric"
# journey_income_check as in 20261216223000 (its second function).
sed -n '/^create or replace function app_private.journey_income_check/,/^\$function\$;/p' supabase/migrations/20261216223000_photo_gambling_checks.sql | run
run -f supabase/migrations/20261221100000_request_decline.sql
run -c "insert into public.telegram_bot_settings values ('request_decline', '{\"mode\": \"on\"}') on conflict (key) do update set value = excluded.value"
run -f supabase/migrations/20261223100000_small_betting_hold.sql
run -f supabase/migrations/20261223100000_small_betting_hold.sql
# ... and histories on a proof link on top of it.
run -f supabase/migrations/20261223130000_proof_link_betting.sql
run -f supabase/migrations/20261223130000_proof_link_betting.sql

ok=0
n=0
check() { # name, sql, expected
  n=$((n + 1))
  local got
  got=$(val "$2")
  if [ "$got" = "$3" ]; then ok=$((ok + 1)); else echo "FAIL $1: got [$got], want [$3]"; fi
}
id() { printf '00000000-0000-0000-0000-0000000000%s' "$1"; }
user() { run -c "insert into public.users (id, loan_access_status) values ('$(id "$1")', 'approved')"; }
ins() { run -c "insert into public.loans (tracking_id, loan_amount, loan_status, borrower_user_id) values ('$1', ${3:-20}, 'Requested', '$(id "$2")')"; }
held() { echo "select coalesce(on_hold_reason, '-') from public.loans where tracking_id = '$1'"; }

check 'setting has the line' "select value::jsonb->>'gambling_hold_under' from public.telegram_bot_settings where key = 'request_decline'" '1000'

for u in 0a 0b 0c 0d 0e 0f 10 11 12 13 14 15 16 17; do user $u; done
run -c "insert into public.borrower_statements (user_id, bet_names, bet_total_php) values
  ('$(id 0a)', '{Play Zone}', 100), ('$(id 0b)', '{Play Zone}', 1000), ('$(id 0c)', '{Play Zone}', null), ('$(id 0d)', '{}', null)"
ins a 0a; ins b 0b; ins c 0c; ins d 0d
check '₱100: waits for a person' "$(held a)" 'team_check'
check '₱1,000: turned down as before' "$(held b)" 'not_sent'
check 'amount not read: waits' "$(held c)" 'team_check'
check 'no betting: on the board' "$(held d)" '-'
check 'the facts' "select facts->>'bet_php' || ' ' || (facts->'bet_names'->>0) || ' ' || mode || ' ' || reasons[1] from public.request_declines where tracking_id = 'a'" '100 Play Zone hold small_betting'
check 'one row each' "select count(*) from public.request_declines" '3'

# An old paper flag has its amount only in its words; a new one has it as a number.
run -c "insert into public.income_documents (user_id, flags) values
  ('$(id 0e)', '[{\"code\": \"gambling\", \"severity\": \"red\", \"detail\": \"1 line. PHP 80 out\"}]'),
  ('$(id 0f)', '[{\"code\": \"gambling\", \"severity\": \"red\", \"detail\": \"9 lines. PHP 9,420.50 out\"}]'),
  ('$(id 10)', '[{\"code\": \"gambling\", \"severity\": \"red\", \"detail\": \"10 lines\"}]'),
  ('$(id 11)', '[{\"code\": \"gambling\", \"severity\": \"red\", \"bet\": {\"php\": 1200, \"open\": 1}}]')"
ins e 0e; ins f 0f; ins g 10; ins h 11
check 'old words, ₱80' "$(held e)" 'team_check'
check 'old words, ₱9,420' "$(held f)" 'not_sent'
check 'old words, no amount' "$(held g)" 'team_check'
check 'number, ₱1,200' "$(held h)" 'not_sent'

# The same history twice is not added up; a bigger paper wins; files count when the rows have less.
run -c "insert into public.borrower_statements (user_id, bet_names, bet_total_php) values ('$(id 12)', '{Play Zone}', 600), ('$(id 12)', '{Play Zone}', 600);
  insert into public.borrower_statements (user_id, bet_names, bet_total_php, files) values ('$(id 13)', '{Play Zone}', 100, '[{\"bet\": {\"php\": 1500, \"open\": 0}}]');
  insert into public.pre_screenings (user_id, grade) values ('$(id 14)', '{\"gambling\": {\"count\": 2, \"bet\": {\"php\": 10, \"open\": 0}}}')"
ins i 12; ins j 13; ins k 14
check '₱600 sent twice is ₱600' "$(held i)" 'team_check'
check 'photos show ₱1,500' "$(held j)" 'not_sent'
check 'sign-up ₱10' "$(held k)" 'team_check'
check 'betting_size' "select public.betting_size('$(id 12)')::text || public.betting_size('$(id 0d)')::text" '{"php": 600, "open": 0}{"php": null, "open": 0}'

# Approve: on the board, lenders told once, and the next request is not held for the same find.
check 'pipeline carries what was bet' "select x->'check'->>'bet_php' from jsonb_array_elements(public.admin_request_pipeline(30)) x where x->>'hold' = 'team_check' and x->'check'->>'bet_php' = '100'" '100'
check 'not an admin' "do \$\$ begin perform public.admin_request_approve('$(id 0a)', 'looks fine'); raise notice 'let in'; exception when insufficient_privilege then null; end \$\$; $(held a)" 'team_check'
check 'approve' "set test.admin = 'yes'; select (public.admin_request_approve('$(id 0a)', 'one bet, steady pay')->'request'->>'hold') is null" 't'
check 'approved: on the board' "$(held a)" '-'
check 'approved: lenders told once' "select count(*) from private.t_announced a join public.loans l on l.id = a.loan where l.tracking_id = 'a'" '1'
check 'approved: who and why' "select approved_note from public.request_declines where tracking_id = 'a'" 'one bet, steady pay'
ins a2 0a
check 'next request, same find: not held' "$(held a2)" '-'
run -c "insert into public.borrower_statements (user_id, bet_names, bet_total_php) values ('$(id 0a)', '{Play Zone}', 300)"
ins a3 0a
check 'a new find: held again' "$(held a3)" 'team_check'

# Let back in by the team before: the old small find does not count, big ones still do.
run -c "insert into public.borrower_statements (user_id, created_at, bet_names, bet_total_php) values ('$(id 15)', now() - interval '5 days', '{Play Zone}', 100), ('$(id 16)', now() - interval '5 days', '{Play Zone}', 3000);
  insert into public.linked_account_alerts values ('$(id 15)', now() - interval '1 day'), ('$(id 16)', now() - interval '1 day')"
ins l 15; ins m 16
check 'let back in after ₱100' "$(held l)" '-'
check 'let back in after ₱3,000: the rule as before' "$(held m)" 'not_sent'

# Coming off another hold with a paper that shows it; an over-cap override is left alone.
ins o 17 77
check 'waiting for papers first' "$(held o)" 'awaiting_proof'
run -c "insert into public.borrower_statements (user_id, bet_names, bet_total_php) values ('$(id 17)', '{Play Zone}', 50);
  update public.loans set on_hold_since = null, on_hold_reason = null where tracking_id = 'o'"
check 'off the papers hold: now a person' "$(held o)" 'team_check'
ins q 17 2000
run -c "update public.loans set on_hold_since = null, on_hold_reason = null where tracking_id = 'q'"
check 'cap override goes through' "$(held q)" '-'

# On the board already, a new paper shows it.
check 'held from the board' "select public.hold_request_for_bets('$(id 0d)', '{\"bet_php\": 90}')->>'amount'" '20'
check 'held from the board: reason' "$(held d)" 'team_check'
check 'nothing on the board: null' "select public.hold_request_for_bets('$(id 0d)') is null" 't'
check 'approve it: back up, lenders not told twice' "set test.admin = 'yes'; select public.admin_request_approve('$(id 0d)', 'fine')->>'ok'; select count(*) from private.t_announced a join public.loans l on l.id = a.loan where l.tracking_id = 'd'" 'true
0'
check 'back on the board' "$(held d)" '-'

# A history on a proof link: the same rule; another person's (counts false) or one a person said ok to is not a find.
for u in 30 31 32 33 34 35; do user $u; done
bets() { run -c "insert into public.proof_requests (user_id, status, review, reviewed_by, reviewed_at, bet_find) values
  ('$(id $1)', 'submitted', ${4:-null}, ${5:-null}, now(), jsonb_build_object('at', now() - interval '1 hour', 'counts', $3, 'php', $2, 'open', 0, 'names', '[{\"name\": \"Play Zone\", \"count\": 9}]'::jsonb))"; }
bets 30 1390 true; bets 31 200 true; bets 32 1390 false; bets 33 1390 true "'ok'" "'Mia'"; bets 34 1390 true "'ok'" "'Papers pass'"; bets 35 1390 true
run -c "insert into public.linked_account_alerts values ('$(id 35)', now())"
ins p0 30; ins p1 31; ins p2 32; ins p3 33; ins p4 34; ins p5 35
check 'proof link ₱1,390: turned down' "$(held p0)" 'not_sent'
check 'proof link ₱1,390: named' "select facts->'bet_names'->>0 from public.request_declines where tracking_id = 'p0'" 'Play Zone'
check 'proof link ₱200: waits' "$(held p1)" 'team_check'
check 'another name: not a find' "$(held p2)" '-'
check 'a person said ok' "$(held p3)" '-'
check 'papers pass is not a look' "$(held p4)" 'not_sent'
check 'let back in after it' "$(held p5)" '-'
check 'no new loans: off the board' "select public.hold_request_for_bets('$(id 32)', '{\"bet_php\": 1390}')->>'amount'; select on_hold_reason || ' ' || (select reasons[1] from public.request_declines d where d.loan_id = l.id) from public.loans l where tracking_id = 'p2'" '20
team_check gambling'

# Sign-up step: a score of 80 passes; not with a little betting on it.
run -c "insert into public.income_documents (user_id, flags, score) values ('$(id 21)', '[]', 80), ('$(id 22)', '[{\"code\": \"gambling\", \"severity\": \"orange\"}]', 80)"
check 'sign-up step' "select app_private.journey_income_check('$(id 21)') || ' ' || app_private.journey_income_check('$(id 22)')" 'pass hold'

# 0 = the old rule; a broken check never stops a request; the borrower cannot call any of it.
run -c "update public.telegram_bot_settings set value = '{\"mode\": \"on\", \"gambling_hold_under\": 0}' where key = 'request_decline'"
ins z 14
check 'line at 0: turned down as before' "$(held z)" 'not_sent'
run -c "update public.telegram_bot_settings set value = '{\"mode\": \"off\"}' where key = 'request_decline'"
ins y 14
check 'switch off: nothing' "$(held y)" '-'
check 'grants' "select has_function_privilege('authenticated', 'public.betting_size(uuid)', 'execute')::text || has_function_privilege('authenticated', 'public.hold_request_for_bets(uuid, jsonb)', 'execute')::text || has_function_privilege('service_role', 'public.hold_request_for_bets(uuid, jsonb)', 'execute')::text" 'falsefalsetrue'

echo "small_betting_hold: $ok/$n passed"
[ "$ok" = "$n" ]
