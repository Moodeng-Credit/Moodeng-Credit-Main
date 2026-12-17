-- Behaviour tests for 20261215110000_messenger_refused_is_proof, on ONE throwaway LOCAL database: this file's
-- stand-ins (the \else block), then migrations 20261201110000, 20261202010000 and 20261215110000 (twice: it must be
-- safe to re-run), then this file with -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.card(n int) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, false);
  r := public.my_other_account('signup');
  perform set_config('request.jwt.claim.sub', '', false);
  return r;
end $$;

update public.telegram_bot_settings set value = 'on' where key = 'duplicate_account_help';
-- u(1): phone account, Messenger connected, not approved. u(2): the empty Facebook account made a day later.
-- u(3): someone else's phone account. u(4): rejected, Messenger connected. u(5), u(6): more empty Facebook accounts.
-- u(7): guest account, Messenger connected.
insert into auth.users (id, email, phone, phone_confirmed_at) values
  (pg_temp.u(1), null, '639170001234', now()), (pg_temp.u(2), 'two@example.com', null, null),
  (pg_temp.u(3), null, '639170009999', now()), (pg_temp.u(4), null, '639170004444', now()),
  (pg_temp.u(5), 'five@example.com', null, null), (pg_temp.u(6), 'six@example.com', null, null),
  (pg_temp.u(7), 'guest_7@moodeng.app', null, null);
insert into auth.identities (user_id, provider) values (pg_temp.u(2), 'facebook'), (pg_temp.u(5), 'facebook'), (pg_temp.u(6), 'facebook');
insert into public.users (id, email, messenger_psid, messenger_verified_at, loan_access_status, created_at) values
  (pg_temp.u(1), 'phone_1@example.com', 'm-1', now(), 'none', now() - interval '2 days'),
  (pg_temp.u(2), 'two@example.com', null, null, 'none', now() - interval '1 day'),
  (pg_temp.u(3), 'phone_3@example.com', 'm-3', now(), 'none', now() - interval '2 days'),
  (pg_temp.u(4), 'phone_4@example.com', 'm-4', now(), 'rejected', now() - interval '2 days'),
  (pg_temp.u(5), 'five@example.com', null, null, 'none', now()),
  (pg_temp.u(6), 'six@example.com', null, null, 'none', now()),
  (pg_temp.u(7), 'guest_7@moodeng.app', 'm-7', now(), 'none', now() - interval '2 days');

select pg_temp.check('before a refusal: no card', (pg_temp.card(2) ->> 'has_other')::boolean = false);
select pg_temp.check('recording says how the other account signs in',
  public.messenger_taken_record(pg_temp.u(2), pg_temp.u(1)) = '{"method": "phone", "phone_last4": "1234"}'::jsonb);
select pg_temp.check('recording twice keeps one row',
  public.messenger_taken_record(pg_temp.u(2), pg_temp.u(1)) is not null
  and (select count(*) from public.duplicate_account_events where kind = 'messenger_refused') = 1);
select pg_temp.check('the stuck account now sees the card', pg_temp.card(2) @> '{"has_other": true, "method": "phone", "phone_last4": "1234"}'::jsonb, pg_temp.card(2)::text);
select pg_temp.check('the account that holds the Messenger never sees it', (pg_temp.card(1) ->> 'has_other')::boolean = false);
select pg_temp.check('nobody else sees it', (pg_temp.card(3) ->> 'has_other')::boolean = false and (pg_temp.card(5) ->> 'has_other')::boolean = false);
select pg_temp.check('the proof reads as same Messenger, once', app_private.dup_proven_via(pg_temp.u(2), pg_temp.u(1)) = array['same Messenger']);

update public.users set messenger_verified_at = null where id = pg_temp.u(1);
select pg_temp.check('no proof once the other account has no Messenger', app_private.dup_proven_via(pg_temp.u(2), pg_temp.u(1)) = '{}');
update public.users set messenger_verified_at = now() where id = pg_temp.u(1);

select public.messenger_taken_record(pg_temp.u(5), pg_temp.u(4));
select pg_temp.check('never points at a rejected account', (pg_temp.card(5) ->> 'has_other')::boolean = false);
select pg_temp.check('guest account: no sign-in named, no card',
  public.messenger_taken_record(pg_temp.u(6), pg_temp.u(7)) ->> 'method' is null and (pg_temp.card(6) ->> 'has_other')::boolean = false);

insert into public.duplicate_account_events (user_id, other_user_id, kind) values (pg_temp.u(2), pg_temp.u(1), 'not_me');
select pg_temp.check('"This isn''t me" still hides it', (pg_temp.card(2) ->> 'has_other')::boolean = false);
select pg_temp.check('a pair with itself records nothing',
  public.messenger_taken_record(pg_temp.u(1), pg_temp.u(1)) ->> 'method' is null
  and not exists (select 1 from public.duplicate_account_events where user_id = other_user_id));
select pg_temp.check('only the server can record',
  not has_function_privilege('anon', 'public.messenger_taken_record(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.messenger_taken_record(uuid, uuid)', 'execute')
  and has_function_privilege('service_role', 'public.messenger_taken_record(uuid, uuid)', 'execute'));
select pg_temp.check('nothing moved: every Facebook sign-in is where it was', (select count(*) from auth.identities where provider = 'facebook') = 3);

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
do $$ begin
  create role anon; create role authenticated; create role service_role;
exception when duplicate_object then null; end $$;
create schema auth; create schema app_private; create schema extensions; create extension pgcrypto schema extensions;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table auth.users (id uuid primary key, email text, phone text, phone_confirmed_at timestamptz, raw_app_meta_data jsonb, updated_at timestamptz);
create table auth.identities (id uuid default gen_random_uuid(), user_id uuid, provider text, provider_id text, identity_data jsonb, created_at timestamptz default now());
create table auth.sessions (user_id uuid);
create table public.users (id uuid primary key, email text, username text, display_name text, facebook_name text, user_role text,
  account_status text, messenger_psid text, messenger_verified_at timestamptz, whatsapp_verified_at timestamptz, loan_access_status text,
  ghosted_at timestamptz, blocked_for_good_at timestamptz, is_test boolean, created_at timestamptz default now());
create table public.telegram_bot_settings (key text primary key, value text);
create table public.contact_verification_codes (user_id uuid, channel text, verified_at timestamptz, sender_wa_id text);
create table public.kyc_blacklist (user_id uuid);
create table public.kyc_identity_matches (kind text, user_a uuid, user_b uuid);
create table public.loans (borrower_user_id uuid, lender_user_id uuid, loan_amount numeric, funded_at timestamptz, loan_status text, repayment_status text, refunded_at timestamptz);
create table public.withdrawals (borrower_user_id uuid, amount numeric, created_at timestamptz);
create table public.auth_device_log (user_id uuid, device_hash text);
create table public.auth_ip_log (user_id uuid, ip_hash text, seen_on date, is_hosting boolean);
create table public.messenger_contacts (user_id uuid, contact_id text);
create table public.admin_audit_logs (actor_user_id uuid, action text, target_table text, target_user_id uuid, metadata jsonb);
create function public.linked_accounts(p uuid) returns jsonb language sql stable as $$ select '[]'::jsonb $$;
create function app_private.flood_guard_take(a uuid, b text, c int, d int) returns boolean language sql as $$ select true $$;
create function app_private.pre_screening_call(j jsonb) returns void language sql as $$ select $$;
create function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select false $$;
\endif
