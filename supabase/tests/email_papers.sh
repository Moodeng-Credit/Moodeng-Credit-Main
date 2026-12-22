#!/bin/bash
# Runs 20261223170000_email_papers.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it): whose email
# counts, one pickup per email, the daily limit, the tries, and that nobody signed in can touch any of it. Made-up people.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=email_papers_$$
createdb "$db"
trap 'dropdb "$db"' EXIT
run() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
val() { psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -c "$1" 2>&1 || true; }
n=0; bad=0
is() { n=$((n + 1)); if [ "$2" = "$3" ]; then echo "ok $n $1"; else bad=$((bad + 1)); echo "NOT OK $n $1: got [$2] want [$3]"; fi; }

run <<'SQL'
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema auth; create schema app_private; create schema private; create schema cron;
create table cron.job (jobname text, schedule text, command text);
create function cron.schedule(text, text, text) returns bigint language sql as $$ insert into cron.job values ($1, $2, $3); select 1::bigint $$;
create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz default now(), deleted_at timestamptz);
create table public.users (id uuid primary key, user_role text default 'borrower', is_test boolean default false, market text, loan_access_status text);
create table public.admin_users (user_id uuid);
create table public.unproven (user_id uuid);
create function public.email_proven(p_user_id uuid) returns boolean language sql as $$ select not exists (select 1 from public.unproven where user_id = p_user_id) $$;
create function app_private.send_link_owner_open(p_user uuid) returns boolean language sql as $$ select exists (select 1 from public.users u where u.id = p_user and u.loan_access_status is distinct from 'rejected') $$;
create function app_private.canonical_email(addr text) returns text language sql immutable as $$
  select case when addr is null or btrim(addr) = '' then null
    when lower(split_part(addr, '@', 2)) in ('gmail.com', 'googlemail.com')
      then regexp_replace(split_part(split_part(lower(addr), '@', 1), '+', 1), '\.', '', 'g') || '@gmail.com'
    else lower(addr) end $$;
create table public.telegram_bot_settings (key text primary key, value text);
create table public.calls (key text, id uuid);
create function app_private.proof_request_call(p_key text, p_id uuid) returns void language sql as $$ insert into public.calls values (p_key, p_id) $$;
create function public.admin_rules_map(p_users uuid[] default '{}'::uuid[]) returns jsonb language plpgsql as $$
begin return (select jsonb_object_agg(s.key, s.value) from public.telegram_bot_settings s where s.key in ('papers_rule', 'garbled_words')); end $$;
SQL
run -f supabase/migrations/20261223170000_email_papers.sql
run -f supabase/migrations/20261223170000_email_papers.sql   # twice: safe to run again
u() { echo "0000000$1-0000-4000-8000-000000000000"; }
run <<SQL
insert into auth.users (id, email) values ('$(u 1)', 'Jane.Doe@gmail.com'), ('$(u 2)', 'lender@x.com'), ('$(u 3)', 'admin@x.com'), ('$(u 4)', 'test@x.com'),
  ('$(u 5)', 'no@x.com'), ('$(u 6)', 'twin.one@gmail.com'), ('$(u 7)', 'twinone@gmail.com'), ('$(u 8)', 'unproven@x.com'), ('$(u 9)', 'indo@x.com');
insert into auth.users (id, email, email_confirmed_at) values ('$(u a)', 'unconfirmed@x.com', null);
insert into public.users (id) select id from auth.users;
update public.users set user_role = 'lender' where id = '$(u 2)';
insert into public.admin_users values ('$(u 3)');
update public.users set is_test = true where id = '$(u 4)';
update public.users set loan_access_status = 'rejected' where id = '$(u 5)';
insert into public.unproven values ('$(u 8)');
update public.users set market = 'ID' where id = '$(u 9)';
SQL
own() { val "select coalesce(public.email_paper_owner('$1')::text, 'nobody')"; }
is "their own address" "$(own ' jane.doe@GMAIL.com')" "$(u 1)"
is "the same Gmail box written another way is not the address on the account" "$(own janedoe@gmail.com)" nobody
for e in lender@x.com admin@x.com test@x.com no@x.com unproven@x.com indo@x.com unconfirmed@x.com stranger@x.com ''; do is "not picked up: [$e]" "$(own "$e")" nobody; done
is "two accounts on one Gmail box: neither" "$(own twin.one@gmail.com) $(own twinone@gmail.com)" "nobody nobody"
note() { val "select coalesce(public.email_papers_note('$1', '<m>', '$(u 1)')::text, 'no')"; }
is "switched off: nothing" "$(note e0) $(val 'select count(*) from public.email_paper_pickups')" "no 0"
run -c "insert into public.telegram_bot_settings values ('email_papers', 'on'), ('papers_rule', 'on')"
first=$(note e1)
is "the same email twice is one pickup and one call" "$(note e1) $(val 'select count(*) from public.calls')" "$first 1"
for i in 2 3 4 5; do note e$i > /dev/null; done
is "a sixth in one day is not taken" "$(note e6)" no
claim() { val "select coalesce((public.email_papers_claim('$first'))->>'$1', 'none')"; }
is "first to come takes it" "$(claim tries)" 1
is "nobody else while it runs" "$(claim tries)" none
stale() { run -c "update public.email_paper_pickups set started_at = now() - interval '5 minutes', created_at = now() - interval '5 minutes' where id = '$first'"; }
run -c "truncate public.calls"; stale; run -c "select app_private.email_papers_retry()" > /dev/null
is "the retry job calls the stuck one only" "$(val "select string_agg(id::text, ',') from public.calls")" "$first"
is "second try" "$(claim tries)" 2; stale
is "third try" "$(claim tries)" 3; stale
is "then it gives up" "$(claim give_up) $(val "select status from public.email_paper_pickups where id = '$first'")" "true failed"
is "and is not taken again" "$(claim tries)" none
for r in anon authenticated; do
   is "$r cannot read pickups" "$(val "select has_table_privilege('$r', 'public.email_paper_pickups', 'select')")" f
   is "$r cannot call the functions" "$(val "select bool_or(has_function_privilege('$r', p.oid, 'execute')) from pg_proc p where p.proname like 'email_paper%'")" f
done
is "service_role can" "$(val "select bool_and(has_function_privilege('service_role', p.oid, 'execute')) from pg_proc p where p.proname in ('email_paper_owner', 'email_papers_note', 'email_papers_claim')")" t
is "the rules map shows the switch" "$(val "select public.admin_rules_map()->>'email_papers'")" on
is "one job" "$(val "select count(distinct jobname) from cron.job")" 1
echo "$((n - bad))/$n passed"; [ "$bad" = 0 ]
