#!/bin/bash
# Runs 20261229210000_after_the_call.sql twice on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it), on the
# real hold_request_until_first_call and the real admin_person_checklist. Made-up people only.
set -euo pipefail
cd "$(dirname "$0")/../.."
M=supabase/migrations
db=after_the_call_$$
trap 'dropdb --if-exists "$db" 2>/dev/null' EXIT
quiet() { PGOPTIONS="-c client_min_messages=error" psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
# The newest definition of a function before this migration.
newest() { # name, end line
  awk -v f="create or replace function $1(" 'index(tolower($0), f) == 1 { on = 1 } on { print } on && /^(\$\$|\$function\$|\$fn\$);$/ { exit }' \
    "$(grep -li "function $1(" $M/*.sql | grep -v after_the_call | sort | tail -1)" | quiet
}
createdb "$db"
quiet <<'SQL'
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema auth; create schema private; create schema app_private;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function private.current_user_is_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin', true), '') = 'yes' $$;
create function public.get_loan_flow() returns text language sql stable as $$ select 'open'::text $$;
create type public.loan_access_status as enum ('none', 'pending', 'approved', 'rejected');
create table public.users (id uuid primary key, username text, display_name text, facebook_name text, market text default 'PH', is_test boolean default false,
  account_status text default 'active', ghosted_at timestamptz, blocked_for_good_at timestamptz, redeemed_referral_code_id uuid,
  loan_access_status public.loan_access_status default 'none', loan_access_approved_at timestamptz,
  video_call_outcome text, video_call_outcome_at timestamptz, video_call_starts_at timestamptz, video_call_host text);
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, loan_amount numeric, loan_status text default 'Requested', funded_at timestamptz,
  is_test boolean default false, created_at timestamptz default now(), on_hold_since timestamptz, on_hold_reason text);
create table public.video_call_no_shows (id uuid default gen_random_uuid(), user_id uuid, kind text, active boolean default true, recorded_at timestamptz default now());
create table public.state_events (user_id uuid, kind text, to_state text, created_at timestamptz default now());
create table public.loan_access_requests (id uuid default gen_random_uuid(), user_id uuid, status text, decided_at timestamptz, decided_by text);
create table public.call_screenings (user_id uuid, score smallint, updated_at timestamptz default now());
create table public.pre_screenings (user_id uuid, team_decision text, team_decided_by text, team_decided_at timestamptz, graded_at timestamptz, sent_at timestamptz, created_at timestamptz);
create table public.announced (loan_id uuid);
create function private.announce_loan_request(p_loan uuid, p_ping boolean) returns void language sql as $$ insert into public.announced values (p_loan) $$;
create function app_private.person_checklist(uuid) returns jsonb language sql stable as $$ select '{}'::jsonb $$;
create function app_private.betting_finds(uuid, timestamptz) returns table (src text, at timestamptz, php numeric, open int, names text[]) language sql stable as $$ select null::text, null::timestamptz, null::numeric, null::int, null::text[] where false $$;
create function app_private.stage_team_line(p jsonb) returns text language sql stable as $$ select 'the call is done (today) but the request is still held: a person must look.'::text $$;
-- The stage of a person is made up here; the one called "odd" has data that breaks it.
create function app_private.person_stage(p uuid) returns jsonb language plpgsql stable as $$
begin
  -- v_hold in ('awaiting_call', 'no_show')
  if exists (select 1 from public.users u where u.id = p and u.username = 'odd') then raise exception 'odd'; end if;
  return jsonb_build_object('blocker', 'team_check_papers', 'whose', 'us', 'detail', jsonb_build_object('waiting_on_us', jsonb_build_array('Your electric bill')));
end $$;
create function app_private.hold_requests_on_call_change() returns trigger language plpgsql as $$ begin return new; end $$;
create trigger trg_hold_requests_on_call_change after update of video_call_outcome, video_call_starts_at on public.users for each row execute function app_private.hold_requests_on_call_change();
SQL
newest app_private.hold_request_until_first_call
newest public.admin_person_checklist
quiet -c 'create trigger trg_hold before insert on public.loans for each row execute function app_private.hold_request_until_first_call()'
for _ in 1 2; do quiet -1 -f $M/20261229210000_after_the_call.sql; done
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" -f supabase/tests/after_the_call.test.sql 2>&1 | grep -v '^|*$' | tail -40
