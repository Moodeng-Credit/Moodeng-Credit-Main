#!/bin/bash
# Runs 20270103220000_proof_while_reader_off.sql on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it). Made-up rows.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=reader_off_$$
trap 'dropdb --if-exists "$db" 2>/dev/null' EXIT
quiet() { PGOPTIONS="-c client_min_messages=error" psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
createdb "$db"
quiet <<'SQL'
create schema app_private;
create table public.telegram_bot_settings (key text primary key, value text);
create table public.pre_screenings (id uuid primary key, user_id uuid, intake_reads jsonb, created_at timestamptz default now());
create table public.borrower_statements (user_id uuid, pre_screening_id uuid, status text default 'open', days_covered int, submitted_at timestamptz, problems text[] default '{}');
create table public.income_documents (user_id uuid, status text, doc_type text, verdict text, error text, created_at timestamptz default now());
SQL
quiet -f supabase/migrations/20270103220000_proof_while_reader_off.sql
quiet <<'SQL'
create function public.st(n int) returns text language sql as $$
  select app_private.prescreen_proof(p) from public.pre_screenings p where p.id = ('00000000-0000-0000-0000-00000000000' || n)::uuid $$;
insert into public.pre_screenings (id, user_id) select ('00000000-0000-0000-0000-00000000000' || n)::uuid, ('00000000-0000-0000-0000-0000000000a' || n)::uuid from generate_series(1, 5) n;
-- 1 sent nothing, 2 a paper that waits for Claude, 3 the history step gave up reading, 4 a locked PDF, 5 one being read
insert into public.income_documents (user_id, status, error) values
  ('00000000-0000-0000-0000-0000000000a2', 'failed', 'read failed, our AI will try again by itself: photo reader: gemini 529: waits'),
  ('00000000-0000-0000-0000-0000000000a4', 'failed', 'password-protected PDF'),
  ('00000000-0000-0000-0000-0000000000a5', 'processing', null);
insert into public.borrower_statements (user_id, pre_screening_id, problems) values
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000003', '{read_failed}');
do $$
begin
  -- Gemini on (no switch row): exactly as before
  if (st(1), st(2), st(3), st(4), st(5)) is distinct from ('none', 'unreadable', 'none', 'unreadable', 'checking') then
    raise exception 'on: %', (st(1), st(2), st(3), st(4), st(5)); end if;
  insert into public.telegram_bot_settings values ('gemini_via', 'off');
  if (st(1), st(2), st(3), st(4), st(5)) is distinct from ('none', 'readable', 'readable', 'unreadable', 'readable') then
    raise exception 'off: %', (st(1), st(2), st(3), st(4), st(5)); end if;
end $$;
SQL
echo "proof_while_reader_off: all checks passed"
