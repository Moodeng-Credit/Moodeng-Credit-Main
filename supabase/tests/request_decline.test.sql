-- Stand-ins for 20261221100000_request_decline.sql: only the columns it reads. Run by request_decline.sh.
create extension if not exists pgcrypto;
create schema if not exists app_private;
create schema if not exists auth;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select false $$;

create table public.telegram_bot_settings (key text primary key, value text);
create table public.users (id uuid primary key, is_test boolean, market text, loan_access_status text);
create table public.paper_passes (id uuid primary key default gen_random_uuid(), user_id uuid, ends_at timestamptz, cancelled_at timestamptz);
create table public.borrower_statements (user_id uuid, created_at timestamptz default now(), bet_names text[] default '{}');
create table public.income_documents (user_id uuid, created_at timestamptz default now(), flags jsonb, doc_type text, decision text, decided_by text);
create table public.pre_screenings (user_id uuid, created_at timestamptz default now(), grade jsonb, team_decision text, team_decided_by text);
create table public.pay_landings (user_id uuid primary key, status text, checked_at timestamptz, payday date);
create table public.paid_in_cash_says (user_id uuid, said_at timestamptz);
create table public.loans (
  id uuid primary key default gen_random_uuid(),
  tracking_id text, loan_amount numeric, loan_status text, borrower_user_id uuid, lender_user_id uuid,
  on_hold_since timestamptz, on_hold_reason text, is_test boolean, created_at timestamptz default now());
-- The holds around ours, by name: over_cap sets a hold before us; the papers hold only acts on an unheld request.
create or replace function app_private.t_over_cap() returns trigger language plpgsql as $$
begin if new.loan_amount > 1000 then new.on_hold_since := now(); new.on_hold_reason := 'over_cap'; end if; return new; end $$;
create or replace function app_private.t_papers() returns trigger language plpgsql as $$
begin if new.on_hold_since is null and new.loan_amount = 77 then new.on_hold_since := now(); new.on_hold_reason := 'awaiting_proof'; end if; return new; end $$;
create trigger zz_hold_request_over_cap before insert on public.loans for each row execute function app_private.t_over_cap();
create trigger zz_hold_request_papers before insert on public.loans for each row execute function app_private.t_papers();
-- A person accepted papers on a link (stand-in: from a table the test fills).
create table app_private.t_link_ok (user_id uuid, paper text);
create or replace function app_private.paper_link_ok(p_user uuid) returns text[] language sql stable as $$
  select coalesce(array_agg(paper), '{}') from app_private.t_link_ok where user_id = p_user $$;
-- The notification call the sweep makes.
create schema if not exists private;
create table private.t_announced (loan uuid, at timestamptz default now());
create or replace function private.announce_loan_request(p_loan uuid, p_ping boolean) returns void language sql as $$
  insert into private.t_announced (loan) values (p_loan) $$;
