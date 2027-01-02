-- Behaviour tests for 20270104090000_guest_messenger_moves, on ONE throwaway LOCAL database: the stand-ins of
-- messenger_refused_is_proof.test.sql (run that file without run_tests), then this file without run_tests, then
-- migrations 20261201110000, 20261202010000, 20261221150000 and 20270104090000 (twice: safe to re-run), then this
-- file with -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean);
create or replace function pg_temp.check(p_name text, p_ok boolean) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false)) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- A guest (n) and a Google account (n + 1) with the same email.
create or replace function pg_temp.pair(n int) returns void language sql as $$
  insert into auth.users (id, email, email_confirmed_at, is_anonymous, email_change, raw_user_meta_data) values
    (pg_temp.u(n), null, null, true, 'P' || n || '@example.com', jsonb_build_object('guest_email', 'p' || n || '@example.com')),
    (pg_temp.u(n + 1), 'p' || n || '@example.com', now(), false, '', '{}');
  insert into public.users (id, email, messenger_psid, messenger_verified_at, loan_access_status) values
    (pg_temp.u(n), 'guest_' || n || '@moodeng.app', 'm-' || n, now(), 'none'), (pg_temp.u(n + 1), 'p' || n || '@example.com', null, null, 'none');
  insert into public.messenger_contact_events (user_id) values (pg_temp.u(n));
  insert into public.pre_screenings (user_id, status) values (pg_temp.u(n), 'open') $$;
create or replace function pg_temp.kept(n int) returns boolean language sql as $$
  select not public.messenger_guest_yield(pg_temp.u(n + 1), pg_temp.u(n))
     and (select messenger_psid = 'm-' || n and messenger_verified_at is not null from public.users where id = pg_temp.u(n))
     and exists (select 1 from public.messenger_contact_events where user_id = pg_temp.u(n)) $$;

select pg_temp.pair(n) from generate_series(10, 120, 10) n;

select pg_temp.check('same confirmed email: moves', public.messenger_guest_yield(pg_temp.u(11), pg_temp.u(10)));
select pg_temp.check('the guest has no Messenger left', (select messenger_psid is null and messenger_verified_at is null from public.users where id = pg_temp.u(10)));
select pg_temp.check('the messages went along', exists (select 1 from public.messenger_contact_events where user_id = pg_temp.u(11)) and not exists (select 1 from public.messenger_contact_events where user_id = pg_temp.u(10)));
select pg_temp.check('the move is on record', exists (select 1 from public.duplicate_account_events where user_id = pg_temp.u(11) and other_user_id = pg_temp.u(10) and kind = 'messenger_moved'));

update auth.users set email = 'other@example.com' where id = pg_temp.u(21);
select pg_temp.check('another email: refused', pg_temp.kept(20));
update auth.users set email_confirmed_at = null where id = pg_temp.u(31);
select pg_temp.check('email not confirmed: refused', pg_temp.kept(30));
update auth.users set is_anonymous = false where id = pg_temp.u(40);
select pg_temp.check('the first account is no guest: refused', pg_temp.kept(40));
insert into public.income_documents (user_id) values (pg_temp.u(50));
select pg_temp.check('the guest sent papers: refused', pg_temp.kept(50));
insert into public.loans (borrower_user_id) values (pg_temp.u(60));
select pg_temp.check('the guest has a loan: refused', pg_temp.kept(60));
update public.pre_screenings set status = 'graded' where user_id = pg_temp.u(70);
select pg_temp.check('the guest sent the interview: refused', pg_temp.kept(70));
update public.users set loan_access_status = 'rejected' where id = pg_temp.u(81);
select pg_temp.check('the new account is turned down: refused', pg_temp.kept(80));
update public.users set loan_access_status = 'rejected' where id = pg_temp.u(90);
select pg_temp.check('the guest is turned down: refused', pg_temp.kept(90));
update public.users set video_call_starts_at = now() where id = pg_temp.u(100);
select pg_temp.check('the guest has a call: refused', pg_temp.kept(100));
select pg_temp.check('an account with itself, or nobody: refused',
  not public.messenger_guest_yield(pg_temp.u(110), pg_temp.u(110)) and not public.messenger_guest_yield(null, pg_temp.u(110)));

select pg_temp.check('guest whose email is taken: no sign-in named', public.messenger_taken_record(pg_temp.u(51), pg_temp.u(50)) ->> 'method' is null);
update auth.users set email = 'x120@example.com' where id = pg_temp.u(121);
select pg_temp.check('guest that can be signed in to: "email"', public.messenger_taken_record(pg_temp.u(121), pg_temp.u(120)) ->> 'method' = 'email');
select pg_temp.check('only the server can call it',
  not has_function_privilege('anon', 'public.messenger_guest_yield(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.messenger_guest_yield(uuid, uuid)', 'execute')
  and has_function_privilege('service_role', 'public.messenger_guest_yield(uuid, uuid)', 'execute'));

select name from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
alter table auth.users add column is_anonymous boolean default false, add column email_change text default '',
  add column email_confirmed_at timestamptz, add column raw_user_meta_data jsonb, add column deleted_at timestamptz;
alter table public.users add column video_call_starts_at timestamptz;
create table public.messenger_contact_events (user_id uuid);
create table public.messenger_attachments (user_id uuid);
create table public.income_documents (user_id uuid);
create table public.pre_screenings (user_id uuid, status text);
create function public.guest_awaiting_email(p_email text) returns boolean language sql stable security definer set search_path = '' as $$
  select length(trim(coalesce(p_email, ''))) > 3
     and exists (select 1 from auth.users g where g.is_anonymous and g.deleted_at is null and lower(g.email_change) = lower(trim(p_email)))
     and not exists (select 1 from auth.users u where lower(u.email) = lower(trim(p_email))) $$;
\endif
