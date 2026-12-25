-- Tests for 20261225210210_users_server_only_marks.sql and 20261225210230_anon_grants_and_avatars.sql.
-- Run with supabase/tests/users_server_only_marks.sh on a throwaway local Postgres, never on a real one.
-- Three parts: stand-ins (no variable), the triggers around them (-v wire=1), the tests (-v run_tests=1).
-- Everyone here is made up. Expected last line: "N/N passed".

\if :{?run_tests}
\set ON_ERROR_STOP 1
set client_min_messages = error;
create temp table results (n serial, name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
-- Runs p_sql as a role with a user id; returns 'ok' or the error code.
create or replace function pg_temp.as_who(p_role text, p_uid text, p_sql text) returns text language plpgsql as $$
begin
  perform set_config('test.uid', coalesce(p_uid, ''), true);
  execute format('set local role %I', p_role);
  begin
    execute p_sql;
  exception when others then
    reset role;
    return sqlstate;
  end;
  reset role;
  return 'ok';
end $$;
create or replace function pg_temp.marks(p_id uuid) returns text language sql as $$
  select concat_ws('|', blocked_for_good_at is not null, ghosted_at is not null, coalesce(ghosted_by, '-'),
                   coalesce(loan_access_reject_reason, '-'), coalesce(whatsapp_number, '-')) from public.users where id = p_id $$;

-- Is this true of the person now? In plpgsql, so it sees what the call before it (same statement) just saved.
create or replace function pg_temp.has(p_id uuid, p_cond text) returns boolean language plpgsql as $$
declare v boolean;
begin
  execute format('select %s from public.users where id = %L', p_cond, p_id) into v;
  return coalesce(v, false);
end $$;

-- a = blocked for good, confirmed number; b = ordinary, number not confirmed; c = ordinary
\set a '''aaaaaaaa-0000-4000-8000-000000000001'''
\set b '''bbbbbbbb-0000-4000-8000-000000000002'''
\set c '''cccccccc-0000-4000-8000-000000000003'''
\set d '''dddddddd-0000-4000-8000-000000000004'''

-- 1. A signed-in person saving their own row.
select pg_temp.check('blocked person: every mark change is accepted',
  pg_temp.as_who('authenticated', :a, 'update public.users set blocked_for_good_at = null, ghosted_at = null, ghosted_by = null,
    loan_access_reject_reason = null, whatsapp_number = ''+63 900 000 0099'', display_name = ''New Name'' where id = auth.uid()') = 'ok');
select pg_temp.check('blocked person: every mark is as it was', pg_temp.marks(:a) = 't|t|team|scam|639000000001', pg_temp.marks(:a));
select pg_temp.check('blocked person: the name in the same save is stored', pg_temp.has(:a, 'display_name = ''New Name'''));
do $$
declare col text; r text;
begin
  foreach col in array array['blocked_for_good_at', 'ghosted_at', 'ghosted_by', 'loan_access_reject_reason', 'whatsapp_number'] loop
    r := pg_temp.as_who('authenticated', 'aaaaaaaa-0000-4000-8000-000000000001', format('update public.users set %I = null where id = auth.uid()', col));
    perform pg_temp.check('one column alone is kept: ' || col, r = 'ok' and pg_temp.marks('aaaaaaaa-0000-4000-8000-000000000001') = 't|t|team|scam|639000000001', r);
  end loop;
end $$;
select pg_temp.check('a number cannot be planted before it is confirmed',
  pg_temp.as_who('authenticated', :c, 'update public.users set whatsapp_number = ''639000000077'' where id = auth.uid()') = 'ok'
  and pg_temp.marks(:c) = 'f|f|-|-|-', pg_temp.marks(:c));
select pg_temp.check('sign-up: a row that carries marks is stored without them',
  pg_temp.as_who('authenticated', :d, 'insert into public.users (id, username, email, blocked_for_good_at, ghosted_at, ghosted_by, loan_access_reject_reason, whatsapp_number)
    values (auth.uid(), ''maria2'', ''d@example.com'', now(), now(), ''x'', ''x'', ''639000000088'')') = 'ok'
  and pg_temp.marks(:d) = 'f|f|-|-|-', pg_temp.marks(:d));
select pg_temp.check('an upsert from the browser changes nothing either',
  pg_temp.as_who('authenticated', :a, 'insert into public.users (id, username, email, whatsapp_number) values (auth.uid(), ''usera'', ''a@example.com'', ''639000000066'')
    on conflict (id) do update set whatsapp_number = excluded.whatsapp_number, blocked_for_good_at = null') = 'ok'
  and pg_temp.marks(:a) = 't|t|team|scam|639000000001', pg_temp.marks(:a));

-- 2. Server code still writes them all.
select pg_temp.check('service key: /unghost and a number change go through',
  pg_temp.as_who('service_role', null, format('update public.users set ghosted_at = null, ghosted_by = null, blocked_for_good_at = null,
    loan_access_reject_reason = null, whatsapp_number = ''639000000055'' where id = %L', :a)) = 'ok'
  and pg_temp.marks(:a) = 'f|f|-|-|639000000055', pg_temp.marks(:a));
select pg_temp.check('a server function called by a signed-in person writes them (account merge)',
  pg_temp.as_who('authenticated', :c, format('select public.stand_in_merge(%L)', :a)) = 'ok'
  and pg_temp.marks(:a) = 't|t|merge|merged|639000000001', pg_temp.marks(:a));

-- 3. The automatic block still works, because the new trigger runs before users_*.
select pg_temp.check('service key confirms a blocked number on another account: that account is blocked',
  pg_temp.as_who('service_role', null, format('update public.users set whatsapp_number = ''639000000001'', whatsapp_verified_at = now() where id = %L', :b)) = 'ok'
  and pg_temp.has(:b, 'loan_access_status = ''rejected'' and blocked_for_good_at is not null and ghosted_at is not null and ghosted_by = ''auto: same WhatsApp as a blocked account'''), pg_temp.marks(:b));
select pg_temp.check('the new trigger runs before every users_* trigger',
  (select bool_and('trg_keep_block_marks_server_only' < tgname::text collate "C") from pg_trigger
    where tgrelid = 'public.users'::regclass and tgname like 'users\_%'));
select pg_temp.check('the guard runs as the caller, with an empty search path',
  (select not prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'app_private.keep_user_block_marks_server_only()'::regprocedure));

-- 3b. A blocked person cannot move the account to another WhatsApp or Facebook with a new code.
\set e '''eeeeeeee-0000-4000-8000-000000000005'''
\set f '''ffffffff-0000-4000-8000-000000000006'''
insert into public.users (id, username, email, blocked_for_good_at, ghosted_at, whatsapp_verified_at, messenger_verified_at) values
  (:e, 'usere', 'e@example.com', now(), now(), now(), now()), (:f, 'userf', 'f@example.com', null, null, now(), now());
create or replace function pg_temp.codes(p_id uuid) returns int language sql as $$ select count(*)::int from public.contact_verification_codes where user_id = p_id $$;
create or replace function pg_temp.asks(p_id text, p_call text) returns text language sql as $$ select pg_temp.as_who('authenticated', p_id, 'select public.' || p_call) $$;
select pg_temp.check('blocked and confirmed: no new code, whichever way it is asked for',
  (select bool_and(pg_temp.asks(:e, c) = 'P0001') from unnest(array['start_contact_verification(''whatsapp'')', 'start_contact_verification(''messenger'')',
    'start_whatsapp_verification()', 'start_or_reuse_messenger_code()']) c) and pg_temp.codes(:e) = 0);
select pg_temp.check('confirmed and not blocked: a new code, as before',
  pg_temp.asks(:f, 'start_whatsapp_verification()') = 'ok' and pg_temp.asks(:f, 'start_contact_verification(''messenger'')') = 'ok' and pg_temp.codes(:f) = 2);
select pg_temp.check('asking again replaces the unused code', pg_temp.asks(:f, 'start_whatsapp_verification()') = 'ok' and pg_temp.codes(:f) = 2);
select pg_temp.check('nothing confirmed yet: a code', pg_temp.asks(:c, 'start_whatsapp_verification()') = 'ok' and pg_temp.codes(:c) = 1);
update public.users set whatsapp_verified_at = null where id = :e;
select pg_temp.check('blocked, this channel never confirmed: still a code there, not on the other one',
  pg_temp.asks(:e, 'start_whatsapp_verification()') = 'ok' and pg_temp.asks(:e, 'start_contact_verification(''messenger'')') = 'P0001' and pg_temp.codes(:e) = 1);
update public.users set blocked_for_good_at = null where id = :e;
select pg_temp.check('unblocked: codes work again', pg_temp.asks(:e, 'start_contact_verification(''messenger'')') = 'ok');
select pg_temp.check('visitors still cannot ask for a code',
  not has_function_privilege('anon', 'public.start_contact_verification(text)', 'EXECUTE') and has_function_privilege('authenticated', 'public.start_contact_verification(text)', 'EXECUTE'));

-- 4. Usernames.
create or replace function pg_temp.name_in(p_id text, p_name text) returns text language plpgsql as $$
declare r text;
begin
  r := pg_temp.as_who('authenticated', p_id, format('insert into public.users (id, username, email) values (auth.uid(), %L, %L)', p_name, p_id || '@example.com'));
  return case when r = 'ok' then (select username from public.users where id = p_id::uuid) else r end;
end $$;
select pg_temp.check('ordinary name unchanged', pg_temp.has(:d, 'username = ''maria2'''));
select pg_temp.check('handle unchanged', pg_temp.name_in('10000000-0000-4000-8000-000000000001', 'moodeng-ab12cd') = 'moodeng-ab12cd');
select pg_temp.check('accents, spaces, & and quotes unchanged', pg_temp.name_in('10000000-0000-4000-8000-000000000002', 'José & "Ana" ''x''') = 'José & "Ana" ''x''');
select pg_temp.check('brackets are taken out', pg_temp.name_in('10000000-0000-4000-8000-000000000003', 'a<b>c') = 'abc');
select pg_temp.check('only brackets: a plain handle', pg_temp.name_in('20000000-0000-4000-8000-000000000004', '<>') = 'user-200000');
select pg_temp.check('a clash after that is the usual "taken" code', pg_temp.name_in('30000000-0000-4000-8000-000000000005', '<maria2>') = '23505');
select pg_temp.check('and the page''s second try with a suffix works', pg_temp.name_in('30000000-0000-4000-8000-000000000005', '<maria2>-300000') = 'maria2-300000');
select pg_temp.check('a rename is cleaned too',
  pg_temp.as_who('authenticated', :d, 'update public.users set username = ''<img src=x>'' where id = auth.uid()') = 'ok'
  and pg_temp.has(:d, 'username = ''img src=x'''));
select pg_temp.check('server code is cleaned too',
  pg_temp.as_who('service_role', null, format('update public.users set username = ''<b>'' where id = %L', :d)) = 'ok' and pg_temp.has(:d, 'username = ''b'''));
select pg_temp.check('a Facebook name still replaces a moodeng- handle',
  pg_temp.as_who('service_role', null, 'update public.users set facebook_name = ''Juan Halimbawa'' where id = ''10000000-0000-4000-8000-000000000001''') = 'ok'
  and pg_temp.has('10000000-0000-4000-8000-000000000001', 'username = ''juanhalimbawa'''));

-- 5. The two functions a signed-out visitor no longer runs, and the wallet lock that needs one of them.
select pg_temp.check('visitor: both refused, signed-in and service key: both allowed',
  (select bool_and(not has_function_privilege('anon', f, 'EXECUTE') and has_function_privilege('authenticated', f, 'EXECUTE') and has_function_privilege('service_role', f, 'EXECUTE'))
     from unnest(array['public.borrower_has_active_loan(uuid)', 'public.get_public_credit_limit(uuid)']) f));
select pg_temp.check('visitor calling the credit limit gets "permission denied"',
  pg_temp.as_who('anon', null, 'select * from public.get_public_credit_limit(''cccccccc-0000-4000-8000-000000000003'')') = '42501');
select pg_temp.check('signed-in person still reads a credit limit',
  pg_temp.as_who('authenticated', :b, 'select * from public.get_public_credit_limit(''cccccccc-0000-4000-8000-000000000003'')') = 'ok');
select pg_temp.check('no active loan: the wallet can be changed',
  pg_temp.as_who('authenticated', :c, 'update public.users set wallet_address = ''0xmadeup2'' where id = auth.uid()') = 'ok'
  and pg_temp.has(:c, 'wallet_address = ''0xmadeup2'''));
insert into public.loans (borrower_user_id, loan_status, repayment_status) values (:c, 'Lent', 'Unpaid');
select pg_temp.check('active loan: the wallet is still locked, with the usual refusal',
  pg_temp.as_who('authenticated', :c, 'update public.users set wallet_address = ''0xmadeup3'' where id = auth.uid()') = 'P0001');

-- 6. The pictures bucket.
select pg_temp.check('avatars: 5 MB, three picture types, still public',
  (select public and file_size_limit = 5242880 and allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'] from storage.buckets where id = 'avatars'));
select pg_temp.check('other buckets are untouched', (select file_size_limit is null and allowed_mime_types is null from storage.buckets where id = 'income-docs'));

select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ' [' || coalesce(detail, '') || ']' end from results order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

\elif :{?wire}
create trigger trg_lock_borrower_wallet_with_active_loan before update on public.users
  for each row execute function public.lock_borrower_wallet_with_active_loan();
create trigger users_keep_whatsapp_one_account before insert or update of whatsapp_number, whatsapp_verified_at on public.users
  for each row execute function public.keep_whatsapp_one_account();
create trigger users_reject_when_whatsapp_rejected before insert or update of whatsapp_number, whatsapp_verified_at on public.users
  for each row execute function public.reject_when_whatsapp_rejected();
create trigger zz_username_from_facebook_name before insert or update of facebook_name on public.users
  for each row when (new.facebook_name is not null and new.username like 'moodeng-%') execute function app_private.username_from_facebook_name();
revoke all on function public.borrower_has_active_loan(uuid), public.get_public_credit_limit(uuid) from public;
revoke all on function public.start_contact_verification(text), public.start_whatsapp_verification(), public.start_or_reuse_messenger_code() from public;
grant execute on function public.start_contact_verification(text), public.start_whatsapp_verification(), public.start_or_reuse_messenger_code() to authenticated, service_role;
grant execute on function public.borrower_has_active_loan(uuid), public.get_public_credit_limit(uuid) to anon, authenticated, service_role;
-- Stands in for the merge functions: security definer, owned by the database owner, called by a signed-in person.
create function public.stand_in_merge(p_id uuid) returns void language sql security definer set search_path = '' as $$
  update public.users set blocked_for_good_at = now(), ghosted_at = now(), ghosted_by = 'merge',
    loan_access_reject_reason = 'merged', whatsapp_number = '639000000001' where id = p_id $$;
insert into public.users (id, username, email, loan_access_status, blocked_for_good_at, ghosted_at, ghosted_by, loan_access_reject_reason, whatsapp_number, whatsapp_verified_at) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'usera', 'a@example.com', 'rejected', now(), now(), 'team', 'scam', '639000000001', now());
insert into public.users (id, username, email, wallet_address) values
  ('bbbbbbbb-0000-4000-8000-000000000002', 'userb', 'b@example.com', null),
  ('cccccccc-0000-4000-8000-000000000003', 'userc', 'c@example.com', '0xmadeup1');

\else
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
alter role service_role bypassrls;
create schema auth;
create schema app_private; -- no usage for the client roles, as on the real one
create schema storage;
grant usage on schema auth, public to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.telegram_bot_settings (key text primary key, value text);
create table public.users (
  id uuid primary key, username text not null unique, email text not null, display_name text, facebook_name text, wallet_address text,
  cs integer default 15, credit_progression_paused boolean, is_test boolean default false,
  loan_access_status text default 'none', loan_access_retry_at timestamptz, loan_access_reject_reason text,
  blocked_for_good_at timestamptz, ghosted_at timestamptz, ghosted_by text,
  whatsapp_number text, whatsapp_verified_at timestamptz, whatsapp_contact_id text, notif_whatsapp boolean, messenger_verified_at timestamptz);
create table public.contact_verification_codes (id uuid primary key default gen_random_uuid(), user_id uuid not null, channel text not null, code text not null,
  created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '30 minutes', verified_at timestamptz);
create unique index on public.contact_verification_codes (user_id, channel) where verified_at is null;
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, loan_status text, repayment_status text, created_at timestamptz default now());
create table storage.buckets (id text primary key, public boolean, file_size_limit bigint, allowed_mime_types text[]);
insert into storage.buckets (id, public) values ('avatars', true), ('income-docs', false);
alter table public.users enable row level security;
create policy "Users can insert own profile" on public.users for insert to authenticated with check ((select auth.uid()) = id);
create policy "Users can read own data" on public.users for select using ((select auth.uid()) = id);
create policy "Users can update own data" on public.users for update using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
grant select, insert, update on public.users to anon, authenticated, service_role;
\endif
