#!/bin/bash
# Runs team_post_areas.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
set -euo pipefail
cd "$(dirname "$0")/../.."
m=supabase/migrations
db=team_post_areas_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { PGOPTIONS='-c client_min_messages=notice' psql -qXtA -v ON_ERROR_STOP=1 -d "$db" "$@"; }

run 2>/dev/null <<'SQL'
do $$ begin create role anon; create role authenticated; create role service_role; exception when duplicate_object then null; end $$;
SQL
run <<'SQL'
create schema private;
create table public.telegram_bot_settings (key text primary key, value text, description text, updated_at timestamptz default now());
create table public.team_posts (id bigserial, user_id uuid, chat_id text, message_id bigint, title text, body text, last_at timestamptz, edited_at timestamptz, times int);
create table public.admin_users (user_id uuid, active boolean);
create table public.kinds (n int, id text, grp text, buttons text[], area text, line text);
insert into public.telegram_bot_settings (key, value) values
  ('kyc_alert_chat_id', '-5000001'), ('prescreen_chat_id', '-5000002'), ('team_group_chat_id', '-5000003'), ('loans_due_chat_id', '"-5000004"'), ('messenger_alert_chat_id', '-5000005'),
  ('cashout_alert_chat_id', '-5000006'), ('call_changes_chat_id', '-5000007'), ('booking_bot_alert_chat_id', '-5000008'), ('affiliate_payday_chat_id', '-5000009'),
  ('voucher_alert_chat_id', '-5000010'), ('social_group_chat_id', '-5000011'), ('id_alert_chat_id', '-5000012'), ('id_bot_copy_chat_id', '-5000013');
SQL
# The plan and its rules as they stand on live: each migration that wrote a rule, and the three rows added by hand (2026-12-30, 2027-01-01).
run -f $m/20261230040000_team_post_plan.sql -f $m/20261230050000_discord_post_rules.sql
rules() { awk '/^insert into public.team_post_rules/ { on = 1 } on { print } on && /;$/ { on = 0 }' "$m/$1"; }
{ rules 20261231180000_file_find_posts.sql; rules 20270101130000_cant_get_one_still_asks_the_rest.sql; rules 20270101210000_one_post_per_event.sql; rules 20270102010000_team_posts_close.sql; } | run
run <<'SQL'
insert into public.team_post_rules (position, pattern, level, label, urgent, active) values
  (9, '^🚨 Cash-out check-in', 'act', 'cash-outs that need help', true, true), (13, '^🔴 \[', 'act', 'critical security alerts', true, true),
  (58, '^👀 FOR YOUR EYES · ', 'fyi', 'papers read for the team only', false, true);
update public.team_post_rules set active = true where pattern = '^👉 YOUR DECISION · ';
update public.telegram_bot_settings set value = (value::jsonb || '{"on": true}')::text where key = 'team_post_plan';
-- The same rows as live had on 2027-01-01 (its own sum, read there).
do $$ begin assert (select md5(string_agg(concat_ws('|', position, pattern, level, label, coalesce(chat_key, ''), urgent, active), E'\n' order by position, pattern collate "C")) from public.team_post_rules)
  = '5074ac2fd1be287723cb8282855c15c6', 'not the rules of live'; end $$;
create table public.rules_before as select * from public.team_post_rules;
do $$ begin execute replace(pg_get_functiondef('public.team_post_plan'::regproc), 'FUNCTION public.team_post_plan(', 'FUNCTION public.plan_before('); end $$;
SQL
# The old rules answer in plan_before: it reads its own copy of them.
run -c "do \$\$ begin execute replace(pg_get_functiondef('public.plan_before'::regproc), 'public.team_post_rules', 'public.rules_before'); end \$\$"
# The dry run: says what would happen, and changes nothing.
dry=$(run -f supabase/queries/dryrun_20270102110000_team_post_areas.sql 2>&1 || true)
echo "$dry" | grep -o 'DRYRUN.*' | sed 's/"kinds": \[.*\], "rules"/"rules"/' | cut -c1-900
for must in '"discord_or_night": 0' '"wrong": \[\]' '"areas": \[\]' '"functions": 1' '"other_level": 0' '"moves_while_off": 0' '"changed_but_area": 0' '"new": 110'; do echo "$dry" | grep -q "$must" || { echo "the dry run does not say $must"; exit 1; }; done
run -c "do \$\$ begin assert to_regclass('public.team_post_moves') is null, 'the dry run left something behind'; end \$\$"
# Twice: a second run changes nothing.
run -f $m/20270102110000_team_post_areas.sql
run -c "create table public.rules_once as select * from public.team_post_rules"
run -f $m/20270102110000_team_post_areas.sql
run -c "do \$\$ begin assert not exists ((select * from public.team_post_rules except select * from public.rules_once) union all (select * from public.rules_once except select * from public.team_post_rules)), 'a second run changed the rules'; end \$\$"
run -f supabase/tests/team_post_areas.test.sql
# The replay runs, and says that no post gets louder or quieter.
run -c "update public.telegram_bot_settings set value = '{\"on\": true}' where key = 'team_post_plan'; truncate public.team_posts; insert into public.team_posts (chat_id, title, last_at, times) select grp, line, now(), 1 from public.kinds"
run -c "$(cat supabase/queries/replay_team_post_areas.sql)" > "${TMPDIR:-/tmp}/$db.txt"
head -12 "${TMPDIR:-/tmp}/$db.txt"
grep -q 'level_changes: 0' "${TMPDIR:-/tmp}/$db.txt"
rm "${TMPDIR:-/tmp}/$db.txt"
# A database where nobody added "FOR YOUR EYES" by hand gets that row too, with its area.
run -c "delete from public.team_post_rules where pattern like '%FOR YOUR EYES%'; update public.telegram_bot_settings set value = '{\"on\": true}' where key = 'team_post_plan'"
run -f $m/20270102110000_team_post_areas.sql 2>/dev/null
run -c "do \$\$ begin assert (select level || area from public.team_post_rules where pattern like '%FOR YOUR EYES%') = 'fyidecisions'; end \$\$"
echo ok
