#!/bin/bash
# Runs 20270103222000_history_sent_not_asked_again.sql twice on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
# Made-up people only.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=history_sent_$$
trap 'dropdb --if-exists "$db" 2>/dev/null' EXIT
quiet() { PGOPTIONS="-c client_min_messages=error" psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
createdb "$db"
quiet <<'SQL'
create schema auth; create schema app_private;
create table public.telegram_bot_settings (key text primary key, value text, description text);
create table public.borrower_statements (id uuid primary key default gen_random_uuid(), user_id uuid, status text, submitted_at timestamptz,
  source_app text, problems text[] default '{}', context text default 'registration');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create function app_private.statement_setting_int(text, int, int, int) returns int language sql stable as $$ select $2 $$;
create function app_private.statement_required_for(uuid) returns boolean language sql stable as $$ select true $$;
create function app_private.statement_used_by(public.borrower_statements) returns uuid language sql stable as $$ select null::uuid $$;
create function app_private.statement_mode() returns text language sql stable as $$ select 'on'::text $$;
create function app_private.proof_required_for(uuid) returns boolean language sql stable as $$ select false $$;
SQL
quiet -f supabase/migrations/20270103222000_history_sent_not_asked_again.sql
quiet -f supabase/migrations/20270103222000_history_sent_not_asked_again.sql
quiet <<'SQL'
-- a1: sent, could not be read. a2: nothing open. a3: open, nothing sent yet. a4: an old history, the new one could not be read.
insert into public.borrower_statements (user_id, status, submitted_at, problems) values
  ('00000000-0000-0000-0000-0000000000a1', 'open', null, '{read_failed}'),
  ('00000000-0000-0000-0000-0000000000a3', 'open', null, '{}'),
  ('00000000-0000-0000-0000-0000000000a4', 'ok', now() - interval '60 days', '{}'),
  ('00000000-0000-0000-0000-0000000000a4', 'open', null, '{read_failed}');
-- a5: the same for a loan request, which keeps asking
insert into public.borrower_statements (user_id, status, problems, context) values ('00000000-0000-0000-0000-0000000000a5', 'open', '{read_failed}', 'loan_request');

do $$
declare r record; s jsonb;
begin
  for r in select * from (values
    ('a1', 'off', false, true, null), ('a1', ' OFF ', false, true, null), ('a1', null, true, false, 'never'), ('a1', 'vertex', true, false, 'never'),
    ('a2', 'off', true, false, 'never'), ('a3', 'off', true, false, 'never'),
    ('a5', 'off', true, false, 'never'), ('a4', 'off', false, true, null), ('a4', 'vertex', true, false, 'older_than')
  ) v(who, via, stale, history_in, reason) loop
    delete from public.telegram_bot_settings;
    if r.via is not null then insert into public.telegram_bot_settings (key, value) values ('gemini_via', r.via); end if;
    perform set_config('test.uid', '00000000-0000-0000-0000-0000000000' || r.who, true);
    s := public.my_statement_state();
    if (s ->> 'required')::boolean is distinct from true or (s ->> 'stale')::boolean is distinct from r.stale
      or (s ->> 'history_in')::boolean is distinct from r.history_in or s ->> 'reason' is distinct from r.reason then
      raise exception '% with gemini_via % gave %', r.who, r.via, s;
    end if;
    if (select count(*) from jsonb_object_keys(s)) <> 11 then raise exception 'a key was lost or added: %', s; end if;
  end loop;
end $$;
SQL
echo "history_sent_not_asked_again: all checks passed"
