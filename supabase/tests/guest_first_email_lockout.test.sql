-- Tests for 20261225210400_guest_first_email_lockout.sql. On a throwaway local Postgres, never on a real one:
--   createdb scratch && psql -qX -d scratch -f supabase/tests/guest_first_email_lockout.test.sql; dropdb scratch
-- It makes small stand-ins, runs the migration twice, then the tests. Made-up people only. Last line: "N/N passed".
\set ON_ERROR_STOP 1
set client_min_messages = warning;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email varchar(255), email_change varchar(255) default '', encrypted_password varchar(255),
  phone_change text default '', phone_change_token varchar(255) default '', phone_confirmed_at timestamptz, is_anonymous boolean not null default false, email_confirmed_at timestamptz);
create table auth.sessions (id text primary key, user_id uuid not null);
create table auth.refresh_tokens (session_id text references auth.sessions (id) on delete cascade);
create table auth.identities (user_id uuid not null, provider text not null);
create table auth.webauthn_credentials (user_id uuid not null);
create table auth.flow_state (id text primary key, user_id uuid, linking_target_id uuid);

begin; \i supabase/migrations/20261225210400_guest_first_email_lockout.sql
commit;
begin; \i supabase/migrations/20261225210400_guest_first_email_lockout.sql
commit;

create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- A person with an earlier session, password and passkey, a started Facebook link and phone change, and an emailed-link row.
create function pg_temp.person(n int, p_email text, p_change text, p_phone boolean default false) returns void language sql as $$
  insert into auth.users (id, email, email_change, encrypted_password, phone_change, phone_change_token, phone_confirmed_at, is_anonymous)
  values (pg_temp.u(n), p_email, p_change, 'made-up-hash', '639000000000', 'made-up-code', case when p_phone then now() end, p_email is null);
  insert into auth.sessions values ('old-' || n, pg_temp.u(n));
  insert into auth.refresh_tokens values ('old-' || n);
  insert into auth.flow_state values ('link-' || n, null, pg_temp.u(n)), ('mail-' || n, pg_temp.u(n), null);
  insert into auth.webauthn_credentials values (pg_temp.u(n)) $$;
-- What is left: sessions | has a password | passkeys.
create function pg_temp.left_over(n int) returns text language sql as $$
  select concat_ws('|', coalesce((select string_agg(s.id, ',' order by s.id) from auth.sessions s where s.user_id = pg_temp.u(n)), '-'),
    (select u.encrypted_password <> '' from auth.users u where u.id = pg_temp.u(n)),
    (select count(*) from auth.webauthn_credentials w where w.user_id = pg_temp.u(n))) $$;
-- Started but not finished: flow_state rows | phone change | its code.
create function pg_temp.started(n int) returns text language sql as $$
  select concat_ws('|', coalesce((select string_agg(f.id, ',' order by f.id) from auth.flow_state f where pg_temp.u(n) in (f.user_id, f.linking_target_id)), '-'),
    u.phone_change, u.phone_change_token) from auth.users u where u.id = pg_temp.u(n) $$;
-- The auth server's confirm step, in its order: identity, is_anonymous, email, then the new session.
create function pg_temp.confirm(n int) returns void language plpgsql as $$
begin
  if not exists (select 1 from auth.identities where user_id = pg_temp.u(n) and provider = 'email') then
    insert into auth.identities values (pg_temp.u(n), 'email');
  end if;
  update auth.users set is_anonymous = false where id = pg_temp.u(n);
  update auth.users set email = email_change, email_change = '' where id = pg_temp.u(n);
  update auth.users set email_confirmed_at = now() where id = pg_temp.u(n);
  insert into auth.sessions values ('new-' || n, pg_temp.u(n));
end $$;

select pg_temp.person(1, null, 'ana@example.com');
select pg_temp.person(9, null, 'other@example.com');
select pg_temp.confirm(1);
select pg_temp.check('guest confirms: only the new session is left, no password, no passkey', pg_temp.left_over(1) = 'new-1|f|0', pg_temp.left_over(1));
select pg_temp.check('the old refresh token is gone', not exists (select 1 from auth.refresh_tokens where session_id = 'old-1'));
select pg_temp.check('the email is in place', (select email = 'ana@example.com' from auth.users where id = pg_temp.u(1)));
select pg_temp.check('nobody else is touched', pg_temp.left_over(9) = 'old-9|t|1', pg_temp.left_over(9));
select pg_temp.check('the started Facebook link and phone change are gone, the emailed-link row stays', pg_temp.started(1) = 'mail-1||', pg_temp.started(1));
select pg_temp.check('nobody else''s started sign-ins are touched', pg_temp.started(9) = 'link-9,mail-9|639000000000|made-up-code', pg_temp.started(9));

-- No password: the phone change is cleared all the same.
select pg_temp.person(10, null, 'ina@example.com');
update auth.users set encrypted_password = null where id = pg_temp.u(10);
select pg_temp.confirm(10);
select pg_temp.check('no password: the started phone change still goes', pg_temp.started(10) = 'mail-10||', pg_temp.started(10));

select pg_temp.person(2, null, 'Ben@Example.com');
update auth.users set email = lower(email_change), email_change = '' where id = pg_temp.u(2);
select pg_temp.check('letter case does not matter', pg_temp.left_over(2) = '-|f|0', pg_temp.left_over(2));

select pg_temp.person(3, null, '');
update auth.users set email = 'carla@example.com' where id = pg_temp.u(3);
select pg_temp.check('email written alone (link Google, admin): nothing', pg_temp.left_over(3) = 'old-3|t|1', pg_temp.left_over(3));

select pg_temp.person(4, null, 'dino@example.com');
update auth.users set email = 'other-dino@example.com' where id = pg_temp.u(4);
select pg_temp.check('email written alone while a change waits: nothing', pg_temp.left_over(4) = 'old-4|t|1', pg_temp.left_over(4));

select pg_temp.person(5, null, 'ella@example.com', true);
select pg_temp.confirm(5);
select pg_temp.check('confirmed phone: nothing', pg_temp.left_over(5) = 'new-5,old-5|t|1', pg_temp.left_over(5));
select pg_temp.check('confirmed phone: started sign-ins stay', pg_temp.started(5) = 'link-5,mail-5|639000000000|made-up-code', pg_temp.started(5));

select pg_temp.person(6, null, 'fe@example.com');
insert into auth.identities values (pg_temp.u(6), 'facebook');
select pg_temp.confirm(6);
select pg_temp.check('Facebook login: nothing', pg_temp.left_over(6) = 'new-6,old-6|t|1', pg_temp.left_over(6));

select pg_temp.person(7, 'gil@example.com', 'gil.new@example.com');
select pg_temp.confirm(7);
select pg_temp.check('one real email to another: nothing', pg_temp.left_over(7) = 'new-7,old-7|t|1', pg_temp.left_over(7));

drop table auth.webauthn_credentials cascade;
create function pg_temp.no_passkey_table() returns text language plpgsql as $$
begin
  insert into auth.users (id, email_change, encrypted_password) values (pg_temp.u(8), 'hana@example.com', 'made-up-hash');
  insert into auth.sessions values ('old-8', pg_temp.u(8));
  set local client_min_messages = error;
  perform pg_temp.confirm(8);
  return (select string_agg(id, ',') from auth.sessions where user_id = pg_temp.u(8)) || '|' || (select encrypted_password from auth.users where id = pg_temp.u(8));
end $$;
select pg_temp.check('passkey table missing: the confirm still works', v = 'new-8|', v) from pg_temp.no_passkey_table() v;
select pg_temp.check('nobody outside may call the function', not has_function_privilege('anon', 'public.lock_out_before_first_email()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.lock_out_before_first_email()', 'EXECUTE'));

\pset tuples_only on
select 'FAILED: ' || name || coalesce(' -- ' || detail, '') from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
