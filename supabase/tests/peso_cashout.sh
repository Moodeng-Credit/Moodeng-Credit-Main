#!/bin/bash
# Runs 20270104010000_peso_cashout.sql twice on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), then
# checks when the 5-minute look calls the server and when it does not. Made-up rows only.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=peso_cashout_$$
trap 'dropdb --if-exists "$db" 2>/dev/null' EXIT
quiet() { PGOPTIONS="-c client_min_messages=error" psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
createdb "$db"
quiet <<'SQL'
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema vault; create schema net; create schema private;
create table vault.decrypted_secrets (name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('SUPABASE_PROJECT_URL', 'http://x'), ('SUPABASE_SECRET_KEY', 'k'), ('ADMIN_API_TOKEN', 't');
create table public.calls (url text, token text, body jsonb);
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as $$ insert into public.calls values (url, headers ->> 'X-Admin-Token', body); select 1::bigint $$;
create table public.telegram_bot_settings (key text primary key, value text, description text);
create table public.stableyard_qr_quotes (id bigserial primary key, user_id uuid default gen_random_uuid(), payment_id text, sent_tx_hash text,
  payout_state text, payout_alerted text, created_at timestamptz default now());
create table public.team_post_rules (position int, pattern text, level text, label text, urgent boolean, active boolean, area text, note text);
SQL
quiet -f supabase/migrations/20270104010000_peso_cashout.sql
quiet -f supabase/migrations/20270104010000_peso_cashout.sql
quiet <<'SQL'
do $$
declare r record; n int;
begin
  assert (select value from public.telegram_bot_settings where key = 'peso_cashout') = 'off', 'starts off';
  assert (select count(*) from public.team_post_rules) = 1, 'one rule, also after a second run';
  assert '🚨 Cash-out FAILED: ₱1' ~ (select pattern from public.team_post_rules), 'the rule knows the post';
  assert '🚨 Cash-out check-in' !~ (select pattern from public.team_post_rules), 'and no other';
  for r in select * from (values
    ('nothing at all', null, null, interval '0', 0), ('a fresh price', null, null, interval '1 hour', 1), ('an old price', null, null, interval '3 hours', 0),
    ('sent', '0x1', null, interval '2 days', 1), ('sent, arrived', '0x1', 'succeeded', interval '1 hour', 0), ('sent, back', '0x1', 'refunded', interval '1 hour', 0),
    ('sent, failed: still coming back', '0x1', 'failed', interval '1 day', 1), ('on hold', '0x1', 'on_hold', interval '6 days', 1),
    ('sent after the price ran out', '0x1', 'expired', interval '1 hour', 1), ('a price that ran out', null, 'expired', interval '1 hour', 0),
    ('too old', '0x1', null, interval '8 days', 0)
  ) as v(what, tx, state, age, calls) loop
    delete from public.calls; delete from public.stableyard_qr_quotes;
    if r.what <> 'nothing at all' then
      insert into public.stableyard_qr_quotes (payment_id, sent_tx_hash, payout_state, created_at) values ('payment_x', r.tx, r.state, now() - r.age);
    end if;
    perform private.peso_cashout_watch();
    select count(*) into n from public.calls where url = 'http://x/functions/v1/stableyard-deposit-address' and token = 't' and body = '{"cashOutTick": "payouts"}';
    assert n = r.calls, format('%s: %s calls, expected %s', r.what, n, r.calls);
  end loop;
end $$;
SQL
echo "peso_cashout: ok"
