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
run -c 'alter table public.pre_screenings add column if not exists payslip_month jsonb; alter table public.income_documents add column if not exists metrics jsonb, add column if not exists extracted jsonb'
run -f $M/20261223180000_betting_contract.sql
run -f $M/20261223180000_betting_contract.sql
# The papers functions come from live; here only the pieces the next file changes.
run <<'SQL'
alter table public.income_documents add column if not exists decided_at timestamptz;
alter table public.borrower_statements add column if not exists submitted_at timestamptz default now();
create or replace function app_private.evidence_try_date(p text) returns date language sql immutable as $$ select case when p ~ '^\d{4}-\d{2}-\d{2}$' then p::date end $$;
CREATE OR REPLACE FUNCTION app_private.papers_history_ok(p_user uuid) RETURNS boolean LANGUAGE plpgsql STABLE AS $function$
declare
  v_since timestamptz := now() - interval '90 days';
begin
  return exists (select 1 from public.income_documents d where d.user_id = p_user and d.created_at >= v_since
        and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement'))
    or exists (select 1 from public.borrower_statements b where b.user_id = p_user and b.submitted_at >= v_since and b.status = 'complete')
    or exists (select 1 from (select null::text as s_type, null::timestamptz as s_created where false) s
      where s.s_type in ('gcash_history', 'maya_history', 'bank_statement'));
end;
$function$;
CREATE OR REPLACE FUNCTION app_private.papers_check(p_user uuid, p_reason text) RETURNS jsonb LANGUAGE plpgsql STABLE AS $function$
declare
  v_ok text[] := '{}';
  out jsonb := '[]'::jsonb;
begin
  out := out || jsonb_build_array(jsonb_build_object('id', 'papers_history', 'label', 'One month of GCash or bank history',
    'hint', 'The last 30 days, or last month’s full statement, with the dates showing',
    'done', app_private.papers_history_ok(p_user) or 'papers_history' = any(v_ok)));
  return out;
end;
$function$;
SQL
cut_fn 20261216230000_history_days_shown.sql app_private.paper_shown
cut_fn 20261216230000_history_days_shown.sql app_private.paper_unseen_days
run -f $M/20261223190000_betting_explain_contract.sql
run -f $M/20261223190000_betting_explain_contract.sql
run <<'SQL'
create or replace function app_private.paper_held(jsonb, text default null, text default null) returns boolean language sql stable as $$ select false $$;
alter table public.income_documents add column if not exists doc_checks jsonb;
alter table public.borrower_statements add column if not exists date_from date, add column if not exists date_to date, add column if not exists days_covered int,
  add column if not exists submitted_at timestamptz default now(), add column if not exists source_app text, add column if not exists gaps jsonb;
create or replace function app_private.paper_file_held(text) returns boolean language sql stable as $$ select false $$;
create or replace function app_private.evidence_intake_read(jsonb, jsonb, text) returns jsonb language sql stable as $$ select null::jsonb $$;
create or replace function app_private.evidence_read_days(jsonb) returns numeric language sql stable as $$ select 0::numeric $$;
alter table public.pre_screenings add column if not exists intake jsonb, add column if not exists draft_intake jsonb, add column if not exists intake_reads jsonb;
create or replace function app_private.paper_link_state(p_user uuid, p_paper text, p_medical boolean default false) returns jsonb language plpgsql stable as $function$
declare
  v_span int; f record;
begin
        if v_span is not null then
          return null;
        end if;
  return null;
end;
$function$;
create or replace function public.admin_rules_map(p_users uuid[]) returns text language sql stable as $function$ select 'x' where 'a' in ('proof_required', 'papers_rule', 'z') $function$;
create or replace function app_private.paper_link_scans(p_user uuid) returns table(s_slot text, s_paths text[], s_type text, s_extracted jsonb, s_created timestamptz)
  language sql stable as $$ select null::text, null::text[], null::text, null::jsonb, null::timestamptz where false $$;
create or replace function public.my_papers(p_reason text) returns jsonb language sql stable as $$ select app_private.papers_check('00000000-0000-0000-0000-000000000080', p_reason) $$;
CREATE OR REPLACE FUNCTION app_private.paper_states(p_user uuid, p_reason text) RETURNS jsonb LANGUAGE plpgsql STABLE AS $function$
declare
  v_days int; v_code text; v_state text; v_doc uuid; v_link jsonb; x jsonb;
begin
  if p_reason = '' then return '[]'::jsonb; end if;
          v_code := case when coalesce(v_days, 0) >= 28 then 'old_history' else 'short_history' end;
      if v_state in ('missing', 'not_enough') then v_link := app_private.paper_link_state(p_user, x->>'id'); end if;
  return '[]'::jsonb;
end;
$function$;
CREATE OR REPLACE FUNCTION app_private.papers_recheck(p_loan public.loans) RETURNS void LANGUAGE plpgsql AS $function$
begin
  perform set_config('moodeng.papers_recheck', p_loan.borrower_user_id::text, true);
  perform set_config('moodeng.papers_recheck', '', true);
end;
$function$;
SQL
run -f $M/20261223200000_history_two_months.sql
run -f $M/20261223200000_history_two_months.sql
# The screen for it: the days we have, and 10 files a send.
run -c "create or replace function public.submit_income_document(p_files jsonb, p_note text default null, p_amount numeric default null, p_repay numeric default null) returns uuid language plpgsql as \$f\$
begin
  if jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) not between 1 and 6 then
    raise exception 'send 1 to 6 files';
  end if;
  if (select count(*) from public.income_documents where user_id = auth.uid() and created_at > now() - interval '1 day') >= 5 then raise exception 'too many sends today'; end if;
  return gen_random_uuid();
end;
\$f\$"
run -f $M/20261223221000_two_months_screen.sql
run -f $M/20261223221000_two_months_screen.sql
# Batches of one sitting are read together.
run -c "alter table public.income_documents add column if not exists resend_reason text, add column if not exists decision text; create table if not exists public.paper_sends (doc_id uuid primary key, user_id uuid, paper text, created_at timestamptz default now())"
run -f $M/20261223230000_history_batches.sql
run -f $M/20261223230000_history_batches.sql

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

# --- The contract (20261223180000): betting of a family member on a shared account.
user 40; paid 40; bets 40 977 null; ins ct 40
run -c "insert into public.pre_screenings (user_id, payslip_month) values ('$(id 40)', '{\"net\": 9757, \"status\": \"full\", \"agreed\": true, \"months\": 1}')"
run -c "insert into public.kyc_identities (user_id, session_status, full_name) values ('$(id 40)', 'Approved', 'Bea Lim Santos')"
check 'contract: first held for a person' "$(held ct)" 'team_check'
check 'contract: take-home pay' "select app_private.take_home_php('$(id 40)')::int" '9757'
run -c "select app_private.bet_contract_send('$(id 40)', 'My brother plays, we share the GCash.')" > /dev/null
check 'contract: now their turn' "$(held ct)" 'awaiting_proof'
check 'contract: one link, sent once' "select count(*) || ' ' || (select count(*) from public.calls c join public.proof_requests p on p.id = c.id where p.user_id = '$(id 40)') from public.proof_requests where user_id = '$(id 40)'" '1 1'
check 'contract: asking twice is one link' "select app_private.bet_contract_send('$(id 40)', 'x') = (select id from public.proof_requests where user_id = '$(id 40)')" 't'
C=$(tok 40)
has 'contract: limit in pesos' "select public.get_proof_request('$C')->'promise'->>'en'" 'more than ₱487 a month. That is 5% of my take-home pay of ₱9,757'
has 'contract: their own words' "select public.get_proof_request('$C')->'promise'->>'fil'" 'My brother plays, we share the GCash.'
has 'contract: not her name' "select public.sign_proof_promise('$C', 'Juan Cruz')" 'not the name on the ID'
check 'contract: signed' "set role anon; select public.sign_proof_promise('$C', 'Bea Santos')->>'ok'" 'true'
check 'contract: what we keep' "select terms || ' ' || limit_php || ' ' || pay_php || ' ' || (body like '%₱487%') || ' ' || (for_link is null) from public.borrower_promises where user_id = '$(id 40)'" 'limit 487 9757 true true'
check 'contract: signed, not held for the old bets' "$(held ct)" '-'
gone ct; ins ct2 40
check 'contract: next request, nothing new' "$(held ct2)" '-'
user 41; has 'contract: pay not known' "select app_private.bet_contract_text('en', app_private.bet_contract_item('$(id 41)', null))" 'more than 5% of my take-home pay a month'

# --- Explanation, contract, limit, hidden (20261223190000).
stage() { echo "select app_private.bet_gate_state('$(id "$1")')->>'stage'"; }
hist() { # user, sent (interval ago), from day, to day (days ago), bets json or null, open
  run -c "insert into public.income_documents (user_id, created_at, doc_type, status, extracted, flags) values ('$(id "$1")', clock_timestamp() - interval '$2', 'gcash_history', 'done',
    jsonb_build_object('period_start', '$(day "$3")', 'period_end', '$(day "$4")'),
    case when $5 is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('code', 'gambling', 'bet', jsonb_build_object('php', (select sum((x->>'php')::numeric) from jsonb_array_elements($5) x), 'open', ${6:-0}, 'days', $5))) end)"; }
one() { echo "jsonb_build_array(jsonb_build_object('d', '$(day "$1")', 'php', $2))"; }
pay() { run -c "insert into public.pre_screenings (user_id, payslip_month) values ('$(id "$1")', '{\"net\": 10000, \"status\": \"full\", \"agreed\": true, \"months\": 1}')"; }
signed() { # user, days ago
  run -c "insert into public.borrower_promises (user_id, signed_on, signed_name, lang, body, signed_at, terms, pay_php, percent, limit_php) values ('$(id "$1")', gen_random_uuid(), 'A B', 'en', 'x', now() - interval '$2 days', 'limit', 10000, 5, 500)"; }
user 50; paid 50; bets 50 300 null; ins e0 50
check 'switch off: a person looks, as before' "$(held e0)" 'team_check'
run -c "update public.telegram_bot_settings set value = '{\"mode\": \"on\", \"gambling_proof_over\": 500, \"gambling_pay_percent\": 5, \"gambling_contract_from\": \"2026-01-01T00:00:00Z\"}' where key = 'request_decline'"

user 51; paid 51; pay 51; bets 51 600 null; ins e1 51
check 'little betting: waits' "$(held e1)" 'awaiting_proof'
check 'little betting: the question' "$(line 51)" 'bet_explain'
T=$(tok 51)
run -c "select public.submit_proof_request('$T', '{\"bet_explain\": {\"text\": \"My husband uses it too\"}}', '[]')" > /dev/null
check 'answered: still waits' "$(held e1)" 'awaiting_proof'
E=$(val "select id from public.proof_requests where token = '$T'")
check 'not clear: stays with a person' "select public.bet_explain_review('$E', false, 'says nothing')" 't'
check 'not clear: no contract yet' "$(line 51)" ''
check 'accepted' "select public.bet_explain_review('$E', true, 'husband')" 't'
check 'accepted: contract next' "$(line 51)" 'bet_promise'
check 'accepted: still waits' "$(held e1)" 'awaiting_proof'
T=$(tok 51)
has 'contract: their words and limit' "select public.get_proof_request('$T')->'promise'->>'en'" 'My husband uses it too'
has 'contract: 5 percent' "select public.get_proof_request('$T')->'promise'->>'en'" '₱500 a month'
check 'contract: signed' "select public.sign_proof_promise('$T', 'Ana Cruz')->>'ok'" 'true'
check 'signed: goes up' "$(held e1)" '-'
check 'signed: nothing new' "$(stage 51)" 'none'

user 52; paid 52; bets 52 1500 null; ins xe2 52
check 'a lot of betting: turned down, as before' "$(held xe2)" 'not_sent'
user 53; paid 53; ins e3 53
check 'no betting: not asked' "$(held e3)" '-'
user 54; run -c "insert into public.pre_screenings (user_id, grade, team_decision, team_decided_by, team_decided_at) values ('$(id 54)', '{\"gambling\": {\"count\": 2, \"bet\": {\"php\": 90, \"open\": 0}}}', 'good', 'Mia', now())"
ins e4 54
check 'let in by a person with betting: still asked' "$(line 54)" 'bet_explain'
user 55; run -c "insert into public.pre_screenings (user_id, grade, team_decision, team_decided_by, team_decided_at) values ('$(id 55)', '{\"gambling\": {\"count\": 2, \"bet\": {\"php\": 90, \"open\": 0}}}', 'good', 'Mia', '2025-12-01')"
ins e5 55
check 'let in before the rule: left alone' "$(held e5)" '-'
user 56; bets 56 200 null; run -c "insert into public.paper_passes (user_id, ends_at) values ('$(id 56)', now() + interval '1 day')"; ins e6 56
check 'team pass: not asked' "$(held e6)" '-'

user 57; paid 57; signed 57 40; hist 57 '1 hour' 30 0 "$(one 10 400)"
check 'signed, under the limit: fine' "$(stage 57)" 'within'
ins f1 57; check 'signed, under the limit: goes up' "$(held f1)" '-'
user 58; paid 58; signed 58 40; hist 58 '1 hour' 30 0 "$(one 10 501)"
check 'signed, over the limit' "$(stage 58)" 'over'
ins f2 58; check 'over the limit: turned down' "$(held f2)" 'not_sent'
check 'over the limit: the team is told the limit' "select facts->>'bet_limit' || ' ' || mode from public.request_declines where user_id = '$(id 58)'" '500 on'
user 59; paid 59; signed 59 80; hist 59 '1 hour' 70 0 "$(one 60 400) || $(one 5 400)"
check 'two months, each under the limit' "$(stage 59)" 'within'
user 60; paid 60; signed 60 80; hist 60 '1 hour' 70 0 "$(one 20 400) || $(one 5 400)"
check 'same month together over the limit' "$(stage 60)" 'over'
user 61; paid 61; signed 61 5; hist 61 '1 hour' 30 0 "$(one 20 900)"
check 'bets from before they signed do not count' "$(stage 61)" 'none'
user 62; paid 62; signed 62 40; hist 62 '1 hour' 30 0 "$(one 10 100)" 2; ins f6 62
check 'amounts not read: a person' "$(held f6)" 'team_check'
user 63; paid 63; signed 63 40; ins f7 63
check 'on the board' "$(held f7)" '-'
hist 63 '0 hours' 30 0 "$(one 10 800)"
check 'over while on the board: asked result' "select public.betting_proof_ask('$(id 63)')->>'stage'" 'over'
check 'over while on the board: off, turned down' "$(held f7)" 'not_sent'
user 64; paid 64; signed 64 40
run -c "insert into public.loans (tracking_id, loan_amount, loan_status, borrower_user_id, on_hold_since, on_hold_reason) values ('f8', 20, 'Requested', '$(id 64)', now(), 'awaiting_proof')"
hist 64 '0 hours' 30 0 "$(one 10 800)"
run -c "select app_private.sync_proof_holds('$(id 64)')" > /dev/null
check 'over, found while it waited: turned down' "$(held f8)" 'not_sent'

user 65; paid 65; hist 65 '20 days' 50 20 "$(one 30 100) || $(one 25 60)"; signed 65 19; hist 65 '1 hour' 35 0 null
check 'hidden: gone from the newer history' "$(stage 65)" 'hidden'
check 'hidden: which days' "select app_private.bet_gate_state('$(id 65)')->'hidden'->0->>'php'" '100'
ins g1 65; check 'hidden: off the board, a person decides' "$(held g1)" 'team_check'
check 'hidden: the team sees it' "select jsonb_array_length(facts->'bet_hidden') from public.request_declines where user_id = '$(id 65)'" '2'
user 66; paid 66; hist 66 '20 days' 50 20 "$(one 30 100)"; signed 66 19; hist 66 '1 hour' 35 0 "$(one 30 100)"
check 'shown again: not hidden' "$(stage 66)" 'none'
user 67; paid 67; hist 67 '20 days' 50 20 "$(one 30 100)"; signed 67 19; hist 67 '1 hour' 30 0 null
check 'first day may be cut: not hidden' "$(stage 67)" 'none'
user 68; paid 68; hist 68 '20 days' 50 20 "$(one 30 100)"; signed 68 19; hist 68 '1 hour' 35 0 null
run -c "update public.income_documents set flags = '[{\"code\": \"gambling_not_checked\"}]' where user_id = '$(id 68)' and flags = '[]'"
check 'our check failed: not hidden' "$(stage 68)" 'none'
user 69; paid 69; hist 69 '20 days' 50 20 "$(one 30 100)"; signed 69 19; hist 69 '1 hour' 35 0 null
run -c "update public.income_documents set extracted = extracted || jsonb_build_object('unseen', jsonb_build_array(jsonb_build_object('from', '$(day 31)', 'to', '$(day 29)'))) where user_id = '$(id 69)' and flags = '[]'"
check 'day they did not show: not hidden' "$(stage 69)" 'none'

user 70; paid 70; hist 70 '70 days' 100 70 "$(one 80 100)"; signed 70 69
check 'signed: a history from before the last loan is too old' "select app_private.papers_history_ok('$(id 70)')" 'f'
has 'signed: asked for the same app' "select app_private.papers_check('$(id 70)', '')->0->>'hint'" 'same GCash'
run -c "insert into public.income_documents (user_id, doc_type, flags) values ('$(id 70)', 'bank_statement', '[]')"
check 'signed: another account does not do' "select app_private.papers_history_ok('$(id 70)')" 'f'
hist 70 '0 hours' 30 0 null
check 'signed: a new one from the same app' "select app_private.papers_history_ok('$(id 70)')" 't'
user 71; paid 71; hist 71 '70 days' 100 70 null
check 'not signed: as before' "select app_private.papers_history_ok('$(id 71)')" 't'
check 'nobody else may call it' "set role authenticated; select public.bet_explain_review('$E', true, 'x')" 'ERROR:  permission denied for function bet_explain_review'

# --- Two months over $20, for everybody (20261223200000).
two() { echo "select app_private.history_two_months('$(id "$1")')"; }
hok() { echo "select app_private.papers_history_ok('$(id "$1")')"; }
together() { echo "select app_private.history_days_together('$(id "$1")')"; }
user 72; paid 72; hist 72 '0 hours' 30 0 null; ins h1 72 25
check 'two months: off without the setting' "$(two 72)" 'f'
run -c "insert into public.telegram_bot_settings (key, value) values ('history_two_months', '{\"over\": 20, \"from\": \"2026-01-01T00:00:00Z\"}')"
check 'over 20: two months' "$(two 72)" 't'
check 'over 20: one month is not enough' "$(hok 72)" 'f'
check 'over 20: 31 days so far' "$(together 72)" '31'
has 'over 20: says two months' "select app_private.papers_check('$(id 72)', '')->0->>'label'" 'Two months'
has 'over 20: says from when' "select app_private.papers_check('$(id 72)', '')->0->>'hint'" 'to today, or the last two months'
hist 72 '0 hours' 61 31 null
check 'a month each: together they do' "$(hok 72)" 't'
user 73; paid 73; hist 73 '0 hours' 30 0 null; ins h2 73 20
check '20 exactly: one month' "$(two 73)" 'f'
check '20 exactly: one month is enough' "$(hok 73)" 't'
user 74; paid 74; hist 74 '0 hours' 30 0 null; ins h3 74 20.5
check 'a little over 20: two months' "$(two 74)" 't'
user 75; hist 75 '0 hours' 30 0 null; ins h4 75 40
check 'a first loan too' "$(hok 75)" 'f'
user 76; paid 76; hist 76 '0 hours' 61 0 null; ins h5 76 25
check 'one file of two months' "$(hok 76)" 't'
user 77; paid 77; hist 77 '9 days' 70 9 null; ins h6 77 25
check 'sent nine days ago: still enough' "$(hok 77)" 't'
user 78; paid 78; hist 78 '0 hours' 30 0 null; hist 78 '0 hours' 61 31 null; ins h7 78 25
run -c "update public.income_documents set doc_type = 'bank_statement' where user_id = '$(id 78)' and extracted->>'period_end' = '$(day 0)'"
check 'a month of one account and an older one of another: no' "$(hok 78)" 'f'
user 79; paid 79; ins h8 79 25
run -c "insert into public.income_documents (user_id, doc_type, status, extracted, flags) select '$(id 79)', 'bank_statement', 'done', jsonb_build_object('period_start', (date_trunc('month', current_date) - interval '2 months')::date, 'period_end', date_trunc('month', current_date)::date - 1), '[]'"
check 'the last two full monthly statements' "$(hok 79)" 't'
user 80; paid 80; hist 80 '0 hours' 30 0 null
has 'the form, 25 typed' "select public.my_papers_for('', 25)->0->>'label'" 'Two months'
has 'the form, 20 typed' "select public.my_papers_for('', 20)->0->>'label'" 'One month'
check 'the amount does not stay behind' "select public.my_papers_for('', 25) is not null and app_private.history_two_months('$(id 80)')" 'f'
seen() { echo "select app_private.history_two_months_seen('$(id "$1")')$2"; }
check 'the days we have: one run' "$(seen 72 "->'seen'")" "[{\"to\": \"$(day 0)\", \"from\": \"$(day 61)\"}]"
check 'one month: from the 62nd day back' "$(seen 80 "->>'from'")" "$(day 61)"
check 'one month: the days we have' "$(seen 80 "->'seen'")" "[{\"to\": \"$(day 0)\", \"from\": \"$(day 30)\"}]"
check 'nothing sent: nothing to draw' "$(seen 99 " is null")" 't'
sub() { echo "select public.submit_income_document((select jsonb_agg(jsonb_build_object('path', i)) from generate_series(1, $1) i)) is not null"; }
check '10 files in one send' "$(sub 10)" 't'
check '11 files: refused' "select pg_get_functiondef('public.submit_income_document(jsonb,text,numeric,numeric)'::regprocedure) like '%between 1 and 10 then%'" 't'
user 90
batch() { # doc number, seconds ago, status, verdict, reason
  run -c "insert into public.income_documents (id, user_id, doc_type, status, verdict, resend_reason, created_at, extracted, flags) values ('$(id "$1")', '$(id 90)', 'gcash_history', '$3', nullif('$4', ''), nullif('$5', ''), now() - interval '$2 seconds', '{}', '[]');
          insert into public.paper_sends (doc_id, user_id, paper, created_at) values ('$(id "$1")', '$(id 90)', 'papers_history', now() - interval '$2 seconds')"
}
hb() { echo "select state || ' ' || coalesce(code, '-') || ' ' || right(doc::text, 2) from app_private.history_batch('$(id 90)', '$(id "$1")', '$2', nullif('$3', ''))"; }
batch 91 40 processing '' ''; batch 92 38 done needs_review ''
check 'the first batch is still being read: wait' "$(hb 92 not_enough short_history)" 'reading - 92'
run -c "update public.income_documents set status = 'done' where id = '$(id 91)'"
check 'both read, days missing: as it says' "$(hb 92 not_enough short_history)" 'not_enough short_history 92'
run -c "update public.income_documents set verdict = 'resend', resend_reason = 'unreadable' where id = '$(id 91)'"
check 'the first was blurry: named' "$(hb 92 not_enough short_history)" 'not_enough unreadable 91'
run -c "update public.income_documents set resend_reason = 'password_protected' where id = '$(id 91)'"
check 'a locked PDF in the first: its password is asked' "$(hb 92 not_enough short_history)" 'not_enough locked_pdf 91'
check 'the newest has its own fault: that one' "$(hb 92 not_enough cut_off)" 'not_enough cut_off 92'
run -c "update public.paper_sends set created_at = now() - interval '10 minutes' where doc_id = '$(id 91)'"
check 'an older sitting does not count' "$(hb 92 not_enough short_history)" 'not_enough short_history 92'
check 'the list asks for all batches' "select pg_get_functiondef('app_private.paper_states(uuid,text)'::regprocedure) like '%history_batch(p_user, v_doc%'" 't'
check '10 sends a day' "select pg_get_functiondef('public.submit_income_document(jsonb,text,numeric,numeric)'::regprocedure) like '%1 day'') >= 10 then%'" 't'
user 81; paid 81; hist 81 '0 hours' 61 0 null; ins h9 81 25
run -c "update public.income_documents set extracted = extracted || jsonb_build_object('unseen', jsonb_build_array(jsonb_build_object('from', '$(day 40)', 'to', '$(day 30)'))) where user_id = '$(id 81)'"
check 'days left out do not count' "$(together 81)" '51'
user 82; paid 82; signed 82 70; hist 82 '80 days' 110 80 "$(one 85 100)"; hist 82 '61 days' 122 61 null; hist 82 '0 hours' 30 0 null; ins k1 82 25
check 'signed a limit: only what came after the last loan' "$(together 82)" '31'
has 'signed a limit: the same app' "select app_private.papers_check('$(id 82)', '')->0->>'hint'" 'same GCash as last time, from'
user 83; paid 83; run -c "insert into public.borrower_statements (user_id, status, source_app, date_from, date_to, days_covered, submitted_at) values ('$(id 83)', 'complete', 'bdo', current_date - 61, current_date, 30, now())"; ins k2 83 25
check 'a statement on file with two months' "$(hok 83)" 't'
run -c "update public.telegram_bot_settings set value = jsonb_build_object('over', 20, 'from', now() + interval '1 hour')::text where key = 'history_two_months'"
check 'a request from before the rule is not asked again' "$(hok 74)" 't'

echo "betting_business_proof: $ok/$n passed"
[ "$ok" = "$n" ]
