#!/bin/bash
# Runs 20261223150000_betting_business_proof.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), on
# the real betting and proof-hold functions, then checks: who is asked for proof, who signs, and that everybody else is
# treated as before. Made-up people only.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=betting_business_proof_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
val() { psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -c "$1" 2>&1 || true; }
M=supabase/migrations
cut_fn() { awk -v f="create or replace function $2(" 'index(tolower($0), f) == 1 { on = 1 } on { print } on && /^\$(function)?\$;$/ { exit }' "$M/$1" | run; }

run -f supabase/tests/request_decline.test.sql
run <<'SQL'
alter table public.users add column username text, add column display_name text, add column video_call_starts_at timestamptz, add column whatsapp_number text;
alter table public.borrower_statements add column id uuid primary key default gen_random_uuid(), add column status text default 'open',
  add column bet_total_php numeric, add column page_capped boolean default false, add column files jsonb default '[]',
  add column files_count int, add column income_in_php int, add column date_from date, add column date_to date, add column days_covered smallint,
  add column gaps jsonb, add column bet_days smallint, add column bet_hold boolean, add column lender_out_php int, add column lender_names text[],
  add column holder_match boolean, add column unlock text, add column unlock_surname_match boolean, add column source_app text, add column route text,
  add column problems text[], add column first_try_days_covered smallint;
alter table public.pre_screenings add column team_decided_at timestamptz;
alter table public.loans add column funded_at timestamptz, add column reason text, add column market text, add column refunded_at timestamptz;
alter table public.income_documents add column id uuid default gen_random_uuid(), add column status text default 'done', add column verdict text, add column risk text, add column score numeric;
create table public.linked_account_alerts (user_id uuid primary key, team_cleared_at timestamptz);
create table public.loan_request_drafts (user_id uuid, reason text);
create table public.loan_cap_overrides (loan_id uuid);
create table public.video_call_no_shows (user_id uuid, kind text, recorded_at timestamptz default now(), active boolean default true);
create table public.kyc_identities (user_id uuid, session_status text, full_name text, session_created_at timestamptz default now());
create table public.admin_users (user_id uuid, display_name text, active boolean);
create function private.current_user_is_admin() returns boolean language sql as $$ select coalesce(current_setting('test.admin', true), '') = 'yes' $$;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select private.current_user_is_admin() $$;
create function app_private.papers_rule_on() returns boolean language sql as $$ select false $$;
create function app_private.papers_pass(uuid) returns boolean language sql as $$ select false $$;
create function app_private.paper_states(uuid, text) returns jsonb language sql as $$ select '[]'::jsonb $$;
create function public.papers_pass_set(uuid, text) returns void language sql as $$ select $$;
create function app_private.papers_recheck(p_loan public.loans) returns void language sql as $$ select $$;
create table public.proof_requests (id uuid primary key default gen_random_uuid(), token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  user_id uuid not null, items jsonb not null, message text, status text not null default 'open', answers jsonb not null default '{}', files jsonb not null default '[]',
  created_by text, created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '14 days', sent_at timestamptz,
  sent_via text[], opened_at timestamptz, submitted_at timestamptz, submit_count int not null default 0, review text, review_note text, reviewed_at timestamptz,
  reviewed_by text, papers jsonb, funded_anyway_loan uuid, funded_anyway_before uuid[] not null default '{}', next_to uuid);
create table public.calls (key text, id uuid, at timestamptz default clock_timestamp());
create function app_private.proof_request_call(p_key text, p_id uuid) returns void language sql as $$ insert into public.calls values (p_key, p_id) $$;
insert into public.telegram_bot_settings values ('proof_guard', '{"on": true, "last_h": 20, "remind_h": 4, "remove_h": 24}');
create or replace function public.admin_request_pipeline(p_days integer) returns jsonb language sql as $$
  select jsonb_agg(x) from (select jsonb_build_object('id', l.id,
             'hold', l.on_hold_reason, 'hold_since', l.on_hold_since), 1 as n from public.loans l) as t(x, n) $$;
-- The text message.
create schema extensions; create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('UNISMS_SECRET_KEY', 'k'), ('UNISMS_SENDER_ID', 's');
create type extensions.http_header as (field text, value text);
create type extensions.http_request as (method text, uri text, headers extensions.http_header[], content_type text, content text);
create type extensions.http_response as (status int, content_type text, headers extensions.http_header[], content text);
create table public.texts (body text);
create function extensions.http_header(text, text) returns extensions.http_header language sql as $$ select row($1, $2)::extensions.http_header $$;
create function extensions.http_set_curlopt(text, text) returns boolean language sql as $$ select true $$;
create function extensions.http(r extensions.http_request) returns extensions.http_response language plpgsql as $$
begin insert into public.texts values ((r.content::jsonb)->>'content'); return row(200, '', null, '')::extensions.http_response; end $$;
create function private.call_sms_enabled() returns boolean language sql as $$ select true $$;
create function private.call_sms_digits(uuid) returns text language sql as $$ select '639170000000' $$;
create function private.call_sms_normalize(text) returns text language sql as $$ select $1 $$;
SQL
sed -n '/^create or replace function app_private.journey_income_check/,/^\$function\$;/p' $M/20261216223000_photo_gambling_checks.sql | run
cut_fn 20261215170000_proof_guard.sql app_private.proof_guard_settings
cut_fn 20261216170000_papers_last_check.sql app_private.loan_funded_anyway
cut_fn 20261215250000_papers_gaps.sql app_private.proof_link_holds
cut_fn 20261216101000_proof_hold_late_papers.sql app_private.proof_hold_needed
cut_fn 20261215250000_papers_gaps.sql app_private.sync_proof_holds
cut_fn 20261219000000_papers_forgotten.sql app_private.proof_request_syncs_holds
cut_fn 20261215170000_proof_guard.sql app_private.hold_request_awaiting_proof
cut_fn 20261106120000_proof_requests.sql public.submit_proof_request
run -f $M/20261221100000_request_decline.sql
run -c "insert into public.telegram_bot_settings values ('request_decline', '{\"mode\": \"on\"}') on conflict (key) do update set value = excluded.value"
run -f $M/20261223100000_small_betting_hold.sql
run -f $M/20261223130000_proof_link_betting.sql
run <<'SQL'
create trigger proof_request_syncs_holds after insert or update of status, sent_at, expires_at, funded_anyway_loan on public.proof_requests
  for each row execute function app_private.proof_request_syncs_holds();
create trigger zz_hold_request_proof before insert or update of on_hold_since on public.loans for each row execute function app_private.hold_request_awaiting_proof();
SQL
run -f $M/20261223150000_betting_business_proof.sql
run -f $M/20261223150000_betting_business_proof.sql

ok=0
n=0
check() { # name, sql, expected
  n=$((n + 1))
  local got
  got=$(val "$2")
  if [ "$got" = "$3" ]; then ok=$((ok + 1)); else echo "FAIL $1: got [$got], want [$3]"; fi
}
has() { # name, sql, text it must contain
  n=$((n + 1))
  local got
  got=$(val "$2")
  if [[ "$got" == *"$3"* ]]; then ok=$((ok + 1)); else echo "FAIL $1: got [$got], want something with [$3]"; fi
}
id() { printf '00000000-0000-0000-0000-0000000000%s' "$1"; }
user() { run -c "insert into public.users (id, loan_access_status) values ('$(id "$1")', 'approved')"; }
paid() { run -c "insert into public.loans (tracking_id, loan_amount, loan_status, borrower_user_id, funded_at, created_at) values ('old-$1', 20, 'Lent', '$(id "$1")', now() - interval '60 days', now() - interval '61 days')"; }
ins() { run -c "insert into public.loans (tracking_id, loan_amount, loan_status, borrower_user_id) values ('$1', ${3:-20}, 'Requested', '$(id "$2")')"; }
gone() { run -c "delete from public.loans where tracking_id = '$1'"; }
held() { echo "select coalesce(on_hold_reason, '-') from public.loans where tracking_id = '$1'"; }
bets() { # user, pesos, days as json or null, name
  run -c "insert into public.borrower_statements (user_id, created_at, bet_names, bet_total_php, bet_by_day) values ('$(id "$1")', clock_timestamp(), '{${4:-Play Zone}}', $2, $3)"; }
# A link with betting on it that a person said ok to, ten days ago: the first yes.
said_yes() { run -c "insert into public.proof_requests (user_id, items, status, review, reviewed_by, reviewed_at, sent_at, created_at, bet_find) values
  ('$(id "$1")', '[{\"id\": \"wallet\", \"kind\": \"proof\", \"label\": \"GCash\"}]', 'reviewed', 'ok', 'Mia', now() - interval '10 days', now() - interval '11 days', now() - interval '11 days',
   jsonb_build_object('at', now() - interval '11 days', 'counts', true, 'php', 1390, 'open', 0, 'names', '[{\"name\": \"Play Zone\", \"count\": 9}]'::jsonb))"; }
line() { echo "select string_agg(i->>'id', ',') from public.proof_requests p, jsonb_array_elements(p.items) i where p.user_id = '$(id "$1")' and p.status = 'open'"; }
tok() { val "select token from public.proof_requests where user_id = '$(id "$1")' and status = 'open' order by coalesce(sent_at, created_at) desc limit 1"; }
day() { val "select ((now() at time zone 'Asia/Manila')::date - $1)::text"; }

# --- Off until the setting has the line.
user 01; paid 01; said_yes 01; bets 01 700 null
ins off1 01
check 'off: a little waits for a person, as before' "$(held off1)" 'team_check'
gone off1
run -c "update public.telegram_bot_settings set value = '{\"mode\": \"on\", \"gambling_proof_over\": 500}' where key = 'request_decline'"

# --- Over ₱500 after we said yes once: asked, not turned down.
ins a 01
check 'over 500: waits for their proof' "$(held a)" 'awaiting_proof'
check 'asked for one thing' "$(line 01)" 'bet_business'
has 'names what we saw' "select items->0->>'hint' from public.proof_requests where user_id = '$(id 01)' and status = 'open'" 'payments to Play Zone in your history'
check 'told once' "select count(*) from public.calls c join public.proof_requests p on p.id = c.id where c.key = 'proof_request_send' and p.user_id = '$(id 01)'" '1'
check 'not in the turned-down list' "select count(*) from public.request_declines where tracking_id = 'a'" '0'
user 02; paid 02; said_yes 02; bets 02 5000 null; ins b 02
check '₱5,000: asked too, not turned down' "$(held b)" 'awaiting_proof'

# --- They send it; a person says ok; then the promise.
run -c "update public.proof_requests set status = 'submitted', submitted_at = now(), answers = '{\"bet_business\": {\"text\": \"my buyers\"}}' where user_id = '$(id 01)' and status = 'open'"
check 'sent: still waits for a person' "$(held a)" 'awaiting_proof'
run -c "set test.admin = 'yes'; select public.review_proof_request((select id from public.proof_requests where user_id = '$(id 01)' and status = 'submitted'), 'ok')" > /dev/null
check 'proof ok: still waits' "$(held a)" 'awaiting_proof'
check 'proof ok: now the promise' "$(line 01)" 'bet_promise'
T=$(tok 01)
has 'page has the words' "select public.get_proof_request('$T')->'promise'->>'en'" 'I do not gamble'
has 'page has the words in Filipino' "select public.get_proof_request('$T')->'promise'->>'fil'" 'Hindi ako nagsusugal'
has 'nobody can ok it for them' "set test.admin = 'yes'; select public.review_proof_request((select id from public.proof_requests where token = '$T'), 'ok')" 'sign this one themselves'
check 'Approve does not sign for them' "set test.admin = 'yes'; select public.admin_request_approve('$(id 01)', 'fine by me')->'request'->>'hold'" 'awaiting_proof'
has 'cannot be sent like a paper' "select public.submit_proof_request('$T', '{}', '[]')" 'add a file'
run -c "insert into public.kyc_identities (user_id, session_status, full_name) values ('$(id 01)', 'Approved', 'ANA MARIE PEÑA CRUZ')"
has 'one word is not a name' "select public.sign_proof_promise('$T', 'Ana')" 'full name needed'
has 'another name' "select public.sign_proof_promise('$T', 'Juan Santos')" 'not the name on the ID'
has 'one word right' "select public.sign_proof_promise('$T', 'Ana Santos')" 'not the name on the ID'
has 'bad link' "select public.sign_proof_promise('00000000000000000000000', 'Ana Cruz')" 'link not found'
check 'nothing signed yet' "select count(*) from public.borrower_promises" '0'
check 'signed' "set role anon; select public.sign_proof_promise('$T', '  ana   pena ', 'fil')->>'ok'" 'true'
check 'on the board' "$(held a)" '-'
check 'what we keep' "select signed_name || '|' || id_name || '|' || lang || '|' || loan_amount || '|' || (body = app_private.bet_promise_text('fil')) || '|' || (signed_at is not null) from public.borrower_promises" 'ana pena|ANA MARIE PEÑA CRUZ|fil|20|true|true'
has 'signed once' "select public.sign_proof_promise('$T', 'Ana Cruz')" 'link closed'
gone a; ins a2 01
check 'next request, nothing new: free' "$(held a2)" '-'

# --- Bets they were already cleared for, in the same history sent again, are not new. Later ones are.
gone a2
bets 01 1500 "'[{\"d\": \"$(day 3)\", \"php\": 1500}]'"
ins a3 01
check 'same old bets: free' "$(held a3)" '-'
gone a3
bets 01 2100 "'[{\"d\": \"$(day 3)\", \"php\": 1500}, {\"d\": \"$(day -1)\", \"php\": 600}]'"
ins a4 01
check 'new bets of 600: asked again' "$(held a4)" 'awaiting_proof'
check 'asked for proof again' "$(line 01)" 'bet_business'
user 03; paid 03; said_yes 03
bets 03 1800 "'[{\"d\": \"$(day 20)\", \"php\": 1300}, {\"d\": \"$(day 2)\", \"php\": 500}]'"
ins c 03
check 'exactly 500 new: a person looks, no ask' "$(held c)" 'team_check'
check 'exactly 500 new: no link' "select count(*) from public.proof_requests where user_id = '$(id 03)' and created_by = 'Betting rule'" '0'
check '500 is what the team reads, not 1,800' "select facts->>'bet_php' from public.request_declines where tracking_id = 'c'" '500'
user 04; paid 04; said_yes 04; bets 04 null null; ins d 04
check 'amount not read: a person looks' "$(held d)" 'team_check'

# --- A paper with the days on its flag, and a proof link.
user 05; paid 05; said_yes 05
run -c "insert into public.income_documents (user_id, flags) values ('$(id 05)', '[{\"code\": \"gambling\", \"severity\": \"red\", \"bet\": {\"php\": 1400, \"open\": 0, \"days\": [{\"d\": \"$(day 15)\", \"php\": 1400}]}}]')"
ins e 05
check 'paper with old bets only: free' "$(held e)" '-'
run -c "insert into public.proof_requests (user_id, items, status, review, reviewed_by, reviewed_at, sent_at, bet_find) values ('$(id 05)', '[{\"id\": \"wallet\", \"kind\": \"proof\"}]', 'reviewed', 'ok', 'Mia', now() + interval '1 minute', now(),
  jsonb_build_object('at', now(), 'counts', true, 'php', 900, 'open', 0, 'names', '[{\"name\": \"Play Zone\"}]'::jsonb))"
gone e; ins e2 05
check 'a plain ok on a later link is not proof of a business' "$(held e2)" 'awaiting_proof'

# --- Found while a request is on the board / already waiting / no request.
user 06; paid 06; said_yes 06; ins f 06
check 'on the board first' "$(held f)" '-'
check 'found now, not saved yet: off the board and asked' "select x->>'stage' || ' ' || (x->>'asked') || ' ' || (x->'request'->>'amount') from public.betting_proof_ask('$(id 06)', '{\"php\": 800, \"open\": 0}') x" 'proof true 20'
check 'held' "$(held f)" 'awaiting_proof'
check 'asked' "$(line 06)" 'bet_business'
check 'asked once' "select (public.betting_proof_ask('$(id 06)', '{\"php\": 800, \"open\": 0}')->>'asked') || ' ' || (select count(*) from public.proof_requests where user_id = '$(id 06)' and created_by = 'Betting rule')" 'false 1'
user 07; paid 07; said_yes 07
check 'no request: nobody is messaged' "select x->>'stage' || ' ' || (x->>'asked') || ' ' || (select count(*) from public.proof_requests where user_id = '$(id 07)' and status = 'open') from public.betting_proof_ask('$(id 07)', '{\"php\": 800, \"open\": 0}') x" 'proof false 0'
check 'a little: the team is told' "select public.betting_proof_ask('$(id 07)', '{\"php\": 80, \"open\": 0}')->>'stage'" 'small'
check 'only old bets' "select public.betting_proof_ask('$(id 07)', '{\"php\": 900, \"open\": 0, \"days\": [{\"d\": \"$(day 12)\", \"php\": 900}]}')->>'stage'" 'none'

# --- Their papers link waits for a person too: that one comes after, the promise last.
user 08; paid 08; said_yes 08
run -c "insert into public.proof_requests (user_id, items, status, created_by, sent_at, submitted_at) values ('$(id 08)', '[{\"id\": \"papers_wallet\", \"kind\": \"proof\"}]', 'submitted', 'Papers rule', now() - interval '1 minute', now())"
bets 08 700 null; ins g 08
check 'both wait: one link out' "$(line 08)" 'bet_business'
run -c "set test.admin = 'yes'; select public.review_proof_request((select id from public.proof_requests where user_id = '$(id 08)' and status = 'open'), 'ok')" > /dev/null
check 'the papers link is next' "select on_hold_reason || ' ' || (select created_by from public.proof_requests where user_id = '$(id 08)' order by coalesce(sent_at, created_at) desc, created_at desc limit 1) from public.loans where tracking_id = 'g'" 'awaiting_proof Papers rule'
run -c "set test.admin = 'yes'; select public.review_proof_request((select id from public.proof_requests where user_id = '$(id 08)' and status = 'submitted'), 'ok')" > /dev/null
check 'then the promise' "$(line 08)" 'bet_promise'
check 'still off the board' "$(held g)" 'awaiting_proof'
# Something else landed on the promise link: signing leaves it.
run -c "update public.proof_requests set items = items || '[{\"id\": \"papers_bill\", \"kind\": \"proof\", \"label\": \"A bill\"}]'::jsonb where user_id = '$(id 08)' and status = 'open'"
check 'no ID name on file: two words are enough' "select public.sign_proof_promise('$(tok 08)', 'Bea Lim')->>'more'" 'true'
check 'the rest is still asked' "$(line 08)" 'papers_bill'
check 'and still holds' "$(held g)" 'awaiting_proof'

# --- All in one transaction (the clock stands still): the proof is ok, the promise is made, and nothing trips over itself.
user 09; paid 09; said_yes 09; ins r 09
one() { val "begin; set local test.admin = 'yes'; select public.betting_proof_ask('$(id 09)', '{\"php\": 800, \"open\": 0}');
  update public.proof_requests set status = 'submitted', submitted_at = now() where user_id = '$(id 09)' and status = 'open';
  select public.review_proof_request((select id from public.proof_requests where user_id = '$(id 09)' and status = 'submitted'), 'ok');
  select 'end ' || (select on_hold_reason from public.loans where tracking_id = 'r') || ' ' || ($(line 09)); commit;" | grep '^end'; }
n=$((n + 1)); got=$(one || true)
if [ "$got" = 'end awaiting_proof bet_promise' ]; then ok=$((ok + 1)); else echo "FAIL one transaction: got [$got]"; fi
check 'then signed: on the board' "select public.sign_proof_promise('$(tok 09)', 'Cara Lim')->>'ok'" 'true'
check 'on the board after signing' "$(held r)" '-'

# --- They came back after the 24 hours: the same link, sent again.
gone b
run -c "update public.proof_requests set expires_at = now() - interval '1 day', sent_at = now() - interval '9 days' where user_id = '$(id 02)' and created_by = 'Betting rule'"
ins b2 02
check 'ran out: waits again' "$(held b2)" 'awaiting_proof'
check 'one link, not two' "select count(*) || ' ' || bool_and(expires_at > now()) from public.proof_requests where user_id = '$(id 02)' and created_by = 'Betting rule'" '1 true'
run -c "update public.proof_requests set funded_anyway_loan = (select id from public.loans where tracking_id = 'b2') where user_id = '$(id 02)' and created_by = 'Betting rule'"
check 'Fund anyway still works' "$(held b2)" '-'

# --- Everyone else: as before.
user 20; bets 20 1390 null; ins h 20
check 'never accepted: turned down' "$(held h)" 'not_sent'
user 21; paid 21; bets 21 1390 null; ins i 21
check 'borrowed before, never accepted: turned down' "$(held i)" 'not_sent'
user 22; paid 22; bets 22 600 null; ins j 22
check 'never accepted, a little: a person looks' "$(held j)" 'team_check'
check 'Approve is the first yes' "set test.admin = 'yes'; select public.admin_request_approve('$(id 22)', 'loads for buyers')->'request'->>'hold' is null" 't'
gone j; ins j2 22
check 'same find: free' "$(held j2)" '-'
gone j2; bets 22 1200 null; ins j3 22
check 'the next time: asked for proof' "$(held j3)" 'awaiting_proof'
user 23; run -c "insert into public.linked_account_alerts values ('$(id 23)', now())"; bets 23 3000 null; ins k 23
check 'let back in, never had a loan: the usual rule' "$(held k)" 'not_sent'
user 24; paid 24; run -c "insert into public.borrower_statements (user_id, created_at, bet_names, bet_total_php) values ('$(id 24)', now() - interval '5 days', '{Play Zone}', 3000); insert into public.linked_account_alerts values ('$(id 24)', now() - interval '1 day')"
ins l 24
check 'let back in after it, with a loan behind them: free' "$(held l)" '-'
user 25; paid 25; run -c "insert into public.linked_account_alerts values ('$(id 25)', now() - interval '1 day')"; bets 25 3000 null; ins m 25
check 'let back in for something else: the usual rule' "$(held m)" 'not_sent'
user 26; paid 26; said_yes 26; ins o 26
check 'accepted, no new betting: free' "$(held o)" '-'
user 27; paid 27; said_yes 27; run -c "update public.users set market = 'ID' where id = '$(id 27)'"; bets 27 900 null; ins p 27
check 'Indonesia: not this rule' "$(held p)" '-'
run -c "update public.telegram_bot_settings set value = '{\"on\": false}' where key = 'proof_guard'"
user 28; paid 28; said_yes 28; bets 28 1900 null; ins q 28
check 'proof guard off: this rule is off, the usual one runs' "$(held q)" 'not_sent'
run -c "update public.telegram_bot_settings set value = '{\"on\": true}' where key = 'proof_guard'"

# --- The statement keeps its days; who may call what; the text message.
run -c "insert into public.borrower_statements (id, user_id) values ('$(id 90)', '$(id 26)')"
check 'days saved' "select public.statement_save_read('$(id 90)', '[]', '{\"bet_total_php\": 50, \"bet_by_day\": [{\"d\": \"2026-12-01\", \"php\": 50}]}'); select bet_by_day->0->>'d' from public.borrower_statements where id = '$(id 90)'" 't
2026-12-01'
check 'grants' "select has_function_privilege('authenticated', 'public.betting_proof_ask(uuid, jsonb)', 'execute')::text || has_function_privilege('service_role', 'public.betting_proof_ask(uuid, jsonb)', 'execute')::text || has_function_privilege('anon', 'public.sign_proof_promise(text, text, text)', 'execute')::text || has_table_privilege('anon', 'public.borrower_promises', 'select')::text" 'falsetruetruefalse'
check 'a borrower reads no promises' "set role authenticated; select count(*) from public.borrower_promises" '0'
user 30; user 31; paid 31; user 32; paid 32; ins t 32 29
has 'text: new' "select private.approved_sms('$(id 30)'); select body from public.texts order by ctid desc limit 1" 'ask for your first loan'
has 'text: borrowed before' "select private.approved_sms('$(id 31)'); select body from public.texts order by ctid desc limit 1" 'Welcome back!'
has 'text: request waiting' "select private.approved_sms('$(id 32)'); select body from public.texts order by ctid desc limit 1" 'We have your $29 loan request'

echo "betting_business_proof: $ok/$n passed"
[ "$ok" = "$n" ]
