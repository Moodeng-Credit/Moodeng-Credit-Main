#!/bin/bash
# Runs what_telegram_did_not_tell.test.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), and the tests of
# rounds 2 and 3 once more with this migration on top: nothing they promise may change.
set -euo pipefail
cd "$(dirname "$0")/../.."
m=supabase/migrations/20270102140000_what_telegram_did_not_tell.sql
db=told_$$
tmp=$(mktemp -d)
trap 'dropdb --if-exists "$db"; dropdb --if-exists "${db}_2"; dropdb --if-exists "${db}_3"; rm -rf "$tmp"' EXIT
export PGOPTIONS='-c client_min_messages=warning'

# Round 2: its own test file, with this migration run right after its own.
mkdir -p "$tmp/supabase/tests" && ln -s "$PWD/supabase/migrations" "$tmp/supabase/migrations"
cp supabase/tests/what_telegram_did_not_tell.stand_ins.sql "$tmp/supabase/tests/"
awk '{ print } /^\\ir \.\.\/migrations\/20270102010000/ { n++ } n == 2 && !done { print "\\ir what_telegram_did_not_tell.stand_ins.sql"; print "\\ir ../migrations/20270102140000_what_telegram_did_not_tell.sql"; done = 1 }' \
  supabase/tests/team_posts_close.test.sql > "$tmp/supabase/tests/round2.sql"
grep -q stand_ins "$tmp/supabase/tests/round2.sql"
createdb "${db}_2"
psql -qX -v ON_ERROR_STOP=1 -d "${db}_2" -f "$tmp/supabase/tests/round2.sql" | tail -1
# Round 3: its own script, with this team_post_plan in place of its own.
awk '/^CREATE OR REPLACE FUNCTION public.team_post_plan/ { on = 1 } on { print } on && /^\$function\$;/ { exit }' "$m" > "$tmp/plan.sql"
grep -q 'only out of a team group' "$tmp/plan.sql"
sed "s#^run -f supabase/tests/team_post_areas.test.sql#run -f $tmp/plan.sql; run -f supabase/tests/team_post_areas.test.sql#; s#\$(dirname \"\$0\")/../..#$PWD#" supabase/tests/team_post_areas.sh > "$tmp/round3.sh"
grep -q plan.sql "$tmp/round3.sh"
bash "$tmp/round3.sh" | tail -1

# The dry run: says what it must, and leaves nothing behind.
createdb "${db}_3"
psql -qX -v ON_ERROR_STOP=1 -d "${db}_3" -f supabase/tests/team_posts_close.test.sql > "$tmp/o"
psql -qX -v ON_ERROR_STOP=1 -d "${db}_3" -f supabase/tests/what_telegram_did_not_tell.stand_ins.sql -f supabase/tests/what_telegram_did_not_tell.dry_run.sql
# team_post_plan as it was before this migration.
awk '/^create or replace function public.team_post_plan/ { on = 1 } on { print } on && /^\$function\$;/ { exit }' supabase/migrations/20270102110000_team_post_areas.sql | psql -qX -v ON_ERROR_STOP=1 -d "${db}_3"
dry=$(psql -qX -d "${db}_3" -f supabase/queries/dryrun_20270102140000_what_telegram_did_not_tell.sql 2>&1 || true)
for must in '"new_rules": 1' '"rules_changed": 0' '"queued": 0' '"called": 0' '"kept": 0' '"money_call_while_off": null' '"levels_changed": 0' '"person": null' '"lenders": null' '"team_group": true' \
  '"board_card_waits": "off"' '"money_day_post": "off"' 'A.C · broke a promise of' 'B.R · approved 5 days ago · limit $15' 'A.C on Messenger: · 2 messages'; do
  grep -qF -- "$must" <<< "$dry" || { echo "FAIL the dry run does not say: $must"; echo "$dry" | cut -c1-3000; exit 1; }
done
[ "$(psql -qXtA -d "${db}_3" -c "select to_regclass('public.reply_cards') is null and not exists (select 1 from public.telegram_bot_settings where key = 'reply_wait_card')")" = t ]
echo 'ok the dry run'

createdb "$db"
psql -qX -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/what_telegram_did_not_tell.test.sql
# Two messages in the same second, from two connections: one card.
(psql -qXtA -d "$db" -c "begin; select public.reply_card_add('race', 'one')->>'do'; select pg_sleep(1); commit" > "$tmp/a") &
sleep 0.4
psql -qXtA -d "$db" -c "select public.reply_card_add('race', 'two')->>'do'" > "$tmp/b"
wait
[ "$(tr -d '\n' < "$tmp/a")" = post ] && [ "$(cat "$tmp/b")" = wait ] || { echo "FAIL two at once: $(cat "$tmp/a" "$tmp/b")"; exit 1; }
echo 'ok two messages in the same second: one posts, the other waits'
# The same after a pause, with a card that still waits: one new card.
psql -qXtA -d "$db" -c "insert into public.admin_message_refs (kind, ref_id, channel, chat_id, message_id, original_text, asks) values ('reply_wait', 'race', 'telegram', '-1', '70', 'x', true); select public.reply_card_done('race', 2, true); update public.reply_cards set last_at = now() - interval '2 hours' where contact_id = 'race'" > /dev/null
(psql -qXtA -d "$db" -c "begin; select public.reply_card_add('race', 'three')->>'do'; select pg_sleep(1); commit" > "$tmp/a") &
sleep 0.4
psql -qXtA -d "$db" -c "select r->>'do' || (r->>'n') from public.reply_card_add('race', 'four') r" > "$tmp/b"
wait
[ "$(tr -d '\n' < "$tmp/a")" = post ] && [ "$(cat "$tmp/b")" = wait4 ] || { echo "FAIL two at once after a pause: $(cat "$tmp/a" "$tmp/b")"; exit 1; }
echo 'ok two at once after a pause: one new card'
