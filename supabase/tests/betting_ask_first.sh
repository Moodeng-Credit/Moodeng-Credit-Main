#!/bin/bash
# Runs 20261227080000_betting_ask_first.sql twice on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), on the
# real decline, hold and betting-question functions, then checks: off = as before; on = held and asked once; who is due.
# Made-up people only.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=betting_ask_first_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
val() { psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -c "$1" 2>&1 || true; }
M=supabase/migrations
cut_fn() { awk -v f="create or replace function $2(" 'index(tolower($0), f) == 1 { on = 1 } on { print } on && /\$(function)?\$;$/ { exit }' "$M/$1" | run; }

run -f supabase/tests/request_decline.test.sql >/dev/null
run <<'SQL'
alter table public.borrower_statements add column bet_total_php numeric, add column page_capped boolean default false, add column files jsonb default '[]';
alter table public.pre_screenings add column if not exists id uuid default gen_random_uuid(), add column team_decided_at timestamptz, add column status text default 'graded',
  add column graded_at timestamptz default now() - interval '3 days', add column followup_sent_at timestamptz, add column followup_questions jsonb, add column asks jsonb, add column auto_check jsonb;
alter table public.pre_screenings add constraint ps_id unique (id);
alter table public.users add column if not exists blocked_for_good_at timestamptz, add column if not exists ghosted_at timestamptz,
  add column if not exists account_status text default 'active', add column if not exists messenger_psid text;
alter table public.loans add column if not exists funded_at timestamptz, add column if not exists reason text;
create table public.linked_account_alerts (user_id uuid primary key, team_cleared_at timestamptz);
create table public.messenger_contacts (user_id uuid, contact_id text, last_seen_at timestamptz);
create table public.proof_requests (id uuid primary key default gen_random_uuid(), user_id uuid, items jsonb default '[]', status text, review text, reviewed_by text,
  reviewed_at timestamptz, created_at timestamptz default now(), sent_at timestamptz, submitted_at timestamptz, ai_ask jsonb, bet_find jsonb);
create function app_private.link_asks(jsonb, text) returns boolean language sql as $$ select $1 @> jsonb_build_array(jsonb_build_object('id', $2)) $$;
create function app_private.stage_ts(text) returns timestamptz language sql as $$ select $1::timestamptz $$;
create function app_private.take_home_php(uuid) returns numeric language sql as $$ select 21000::numeric $$;
-- Betting a person accepted before: its own rules (betting_business_proof.sh). Here: nobody, but for the user in test.gate.
create function app_private.bet_gate_state(p uuid, b jsonb default null) returns jsonb language sql stable as $$
  select case when p::text = coalesce(current_setting('test.gate', true), '') then '{"stage": "none", "php": 0, "names": []}'::jsonb end $$;
SQL
run -f $M/20261221100000_request_decline.sql
grep '^alter table public.request_declines.*;$' $M/20261223100000_small_betting_hold.sql | run
cut_fn 20261223100000_small_betting_hold.sql app_private.small_bets_under
cut_fn 20261223130000_proof_link_betting.sql app_private.betting_finds
cut_fn 20261223100000_small_betting_hold.sql public.betting_size
cut_fn 20261223150000_betting_business_proof.sql app_private.request_decline_reasons
cut_fn 20261223100000_small_betting_hold.sql app_private.hold_request_team_check
run -c "create trigger zz_hold_request_p1_team_check before insert or update of on_hold_since on public.loans for each row execute function app_private.hold_request_team_check()"
sed -n '/^create table if not exists public.betting_goals/,/^);/p' $M/20261226080000_betting_goal.sql | run
for f in app_private.betting_goal_since app_private.betting_goal_people public.betting_goal_due; do cut_fn 20261226080000_betting_goal.sql $f; done
run -c "insert into public.telegram_bot_settings values ('request_decline', '{\"mode\": \"on\", \"gambling\": true, \"gambling_hold_under\": 1000}'), ('betting_goal_since', '2026-01-01T00:00:00Z')
        on conflict (key) do update set value = excluded.value"
for _ in 1 2; do run -1 -f $M/20261227080000_betting_ask_first.sql; done

ok=0; n=0
check() { n=$((n + 1)); local got; got=$(val "$2"); if [ "$got" = "$3" ]; then ok=$((ok + 1)); else echo "FAIL $1: got [$got], want [$3]"; fi; }
id() { printf '00000000-0000-0000-0000-0000000000%s' "$1"; }
# user <nn> <loan access> <minutes since they wrote, or -> <pesos bet>
user() {
  run -c "insert into public.users (id, loan_access_status) values ('$(id "$1")', '$2');
    insert into public.pre_screenings (user_id, team_decision, team_decided_by, team_decided_at, created_at) values ('$(id "$1")', 'good', 'George', now() - interval '3 days', now() - interval '3 days')"
  [ "$3" = - ] || run -c "insert into public.messenger_contacts values ('$(id "$1")', 'c$1', now() - interval '$3 minutes')"
  run -c "insert into public.borrower_statements (user_id, bet_names, bet_total_php) values ('$(id "$1")', '{Play Zone}', $4)"
}
ins() { run -c "insert into public.loans (tracking_id, loan_amount, loan_status, borrower_user_id) values ('$1', 20, 'Requested', '$(id "$2")')" 2>&1 | grep -v '^WARNING.*test' || true; }
held() { echo "select coalesce(on_hold_reason, '-') from public.loans where tracking_id = '$1'"; }
start() { echo "select public.bet_ask_start('$(id "$1")')"; }
due() { echo "select count(*) from public.betting_goal_due(10) where user_id = '$(id "$1")'"; }
later() { run -c "update public.betting_goals set retry_at = now() - interval '1 minute' where user_id = '$(id "$1")'"; }

# Off, as this file leaves it: the automatic no, and nobody is asked.
user 01 approved 60 5000
ins OFF1 01
check 'off: turned down as before' "$(held OFF1)" 'not_sent'
check 'off: nobody is asked' "$(start 01)" 'no'
check 'off: no list' "select count(*) from public.betting_goals" '0'

run -c "update public.telegram_bot_settings set value = (value::jsonb || '{\"gambling_ask_first\": true}')::text where key = 'request_decline'"
# A borrower with a new request.
user 02 approved 60 5000
ins ON2 02
check 'on: waits for a person' "$(held ON2)" 'team_check'
check 'on: said as a lot, not a little' "select reasons::text || mode from public.request_declines where user_id = '$(id 02)'" '{gambling}hold'
check 'on: the questions start' "select matter || state || held_status from public.betting_goals where user_id = '$(id 02)'" 'heldopenapproved'
check 'due at the next run, though approved' "$(due 02)" '1'
check 'never started twice' "$(start 02)" 'asked'
run -c "update public.request_declines set approved_at = now() + interval '1 second' where user_id = '$(id 02)'"
check 'approved by a person: not asked any more' "$(due 02)" '0'
# A little betting stays what it was.
user 03 approved 60 300
run -c "delete from public.pre_screenings where user_id = '$(id 03)'"
ins ON3 03
check 'a little: waits, said as a little' "select reasons::text from public.request_declines where user_id = '$(id 03)'" '{small_betting}'
check 'a little: these questions do not start' "select count(*) from public.betting_goals where user_id = '$(id 03)'" '0'
# An applicant who passed for the call.
user 04 none 60 5000
check 'applicant: asked' "$(start 04)" 'asking'
later 04
check 'a yes to the call from before does not stop it' "$(due 04)" '1'
run -c "update public.pre_screenings set team_decided_at = now() + interval '1 second' where user_id = '$(id 04)'"
check 'decided after: stops' "$(due 04)" '0'
user 05 none 60 5000
run -c "$(start 05)" >/dev/null
later 05
run -c "update public.users set loan_access_status = 'approved' where id = '$(id 05)'"
check 'approved after: stops' "$(due 05)" '0'
run -c "update public.users set loan_access_status = 'rejected' where id = '$(id 05)'"
check 'rejected: stops' "$(due 05)" '0'
# The chat is closed: asked when they write.
user 06 none 3000 5000
check 'chat closed' "$(start 06)" 'closed'
check 'nothing due while it is' "$(due 06)" '0'
run -c "update public.messenger_contacts set last_seen_at = now() - interval '5 minutes' where user_id = '$(id 06)'"
check 'they wrote: due' "$(due 06)" '1'
user 07 none - 5000
check 'no chat with us' "$(start 07)" 'no'
# A list that was there before.
user 08 none 60 5000
run -c "insert into public.betting_goals (pre_screening_id, user_id, matter, state, rounds) select id, user_id, 'asked', 'done', 3 from public.pre_screenings where user_id = '$(id 08)'"
check 'an old list starts again with the two questions' "$(start 08)" 'asking'
check 'and it is saved so' "select matter || state || rounds || jsonb_array_length(goals) from public.betting_goals where user_id = '$(id 08)'" 'heldopen02'
user 09 none 60 5000
run -c "insert into public.betting_goals (pre_screening_id, user_id, matter, state, rounds) select id, user_id, 'agent', 'done', 1 from public.pre_screenings where user_id = '$(id 09)'"
check 'an agent who answered is not asked again' "$(start 09)" 'asked'
check 'and keeps their list' "select matter || state from public.betting_goals where user_id = '$(id 09)'" 'agentdone'
# Betting accepted before keeps its own rules.
user 10 approved 60 5000
run -c "set test.gate = '$(id 10)'; insert into public.loans (tracking_id, loan_amount, loan_status, borrower_user_id) values ('ON10', 20, 'Requested', '$(id 10)')"
check 'accepted before: not held by this' "$(held ON10)" '-'
check 'facts for the post' "select f->>'php' || ' ' || (f->>'pay') || ' ' || (f->>'days') from public.bet_held_facts('$(id 02)') f" '5000 21000 90'
check 'the look works for anybody' "select count(*) from public.bet_held_look(array['$(id 05)']::uuid[])" '1'
check 'not for visitors or signed-in people' "select has_function_privilege('anon', 'public.bet_ask_start(uuid)', 'execute') or has_function_privilege('authenticated', 'public.bet_held_facts(uuid)', 'execute')" 'f'
echo "$ok/$n passed"
[ "$ok" = "$n" ]
