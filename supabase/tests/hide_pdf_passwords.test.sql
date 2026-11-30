-- Tests for migration 20261201130000_hide_pdf_passwords.sql (locked-PDF passwords typed in Messenger).
--
-- Run against a THROWAWAY Postgres database only (never production). The \else part creates minimal stand-ins for the
-- tables the migration reads. Then apply the migration (twice, to show it is safe to re-run) and run the tests:
--
--   createdb pwtest
--   psql -d pwtest -f supabase/tests/hide_pdf_passwords.test.sql                    -- creates the stand-ins
--   psql -d pwtest -f supabase/migrations/20261201130000_hide_pdf_passwords.sql
--   psql -d pwtest -f supabase/migrations/20261201130000_hide_pdf_passwords.sql
--   psql -d pwtest -v run_tests=1 -f supabase/tests/hide_pdf_passwords.test.sql
--
-- Also runs on the full migration chain (every table real). Expected final line: "N/N passed". Everyone here is made
-- up. The examples for app_private.pdf_password_like are the SAME list as pdfPasswordShape.test.ts.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);

-- 1. The SQL twin agrees with the TypeScript one on every shared example.
with v(t, expected) as (values
  ('Juan1990', true), ('delacruz1234', true), ('password: abc123', true), ('Password is Delacruz1234 po', true),
  ('ito po 01011990', true), ('01011990', true), ('DELACRUZ 1234', true), ('1234 delacruz', true),
  ('pw: Maria@2020', true), ('sandi saya budi1990', true), ('"abc12345"', true), ('ok po Juan1990', true),
  ('password: delacruz', true), ('password ko po ay delacruz', true),
  ('delacruz', false), ('Jollibee', false), ('Cashier', false), ('GCrypto', false), ('Accountant', false), ('about 15000', false),
  ('php 12000', false), ('php 1200', false), ('9171234567', false), ('150000', false), ('juan@gmail.com', false),
  ('what password?', false), ('password please', false),
  ('ok', false), ('okay po', false), ('thank you', false), ('Salamat po', false), ('Thankyou', false), ('PROOF', false),
  ('SPIN', false), ('DOCS', false), ('menu', false), ('REWARD', false), ('1', false), ('3', false), ('15000', false),
  ('15,000', false), ('1234', false), ('09171234567', false), ('+639171234567', false), ('0917-123-4567', false),
  ('I forgot my password', false), ('When is my call?', false), ('hindi ko alam', false),
  ('https://www.ilovepdf.com/unlock_pdf', false), ('About the 15,000. Thru cash.', false), ('👍', false), ('mdng 3d66ad', false),
  ('I will send the unlocked file later po', false), ('🔒 password sent (hidden)', false), ('', false))
insert into results
select 'pdf_password_like: shared examples', count(*) filter (where app_private.pdf_password_like(t) is distinct from expected) = 0,
       string_agg(t || ' → ' || app_private.pdf_password_like(t)::text, '; ') filter (where app_private.pdf_password_like(t) is distinct from expected)
  from v;

-- 2. Fixture: two borrowers asked for a password, one never asked; one asked long ago.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000b1', 'pw1@example.test'), ('00000000-0000-4000-8000-0000000000b2', 'pw2@example.test'),
  ('00000000-0000-4000-8000-0000000000b3', 'pw3@example.test')
on conflict (id) do nothing;
insert into public.users (id, email, username) values
  ('00000000-0000-4000-8000-0000000000b1', 'pw1@example.test', 'test_pw1'), ('00000000-0000-4000-8000-0000000000b2', 'pw2@example.test', 'test_pw2'),
  ('00000000-0000-4000-8000-0000000000b3', 'pw3@example.test', 'test_pw3')
on conflict (id) do nothing;
update public.users set messenger_psid = 'psid-pw-' || right(id::text, 2) where id::text like '00000000-0000-4000-8000-0000000000b_';

-- b1: the 🔒 pre-screening ask 10 hours ago. b2: an income document returned as password-protected 5 hours ago.
-- b3: never asked. b1 was also asked once 9 days ago (its window is long closed).
insert into public.pre_screenings (id, name, user_id, grade, created_at) values
  ('00000000-0000-4000-8000-0000000000c1', 'Test One', '00000000-0000-4000-8000-0000000000b1',
   jsonb_build_object('pdf_locked', true, 'pdf_unlock_asked_at', to_char((now() - interval '10 hours') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), now() - interval '11 hours'),
  ('00000000-0000-4000-8000-0000000000c2', 'Test One', '00000000-0000-4000-8000-0000000000b1',
   jsonb_build_object('pdf_locked', true, 'pdf_unlock_asked_at', to_char((now() - interval '9 days') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), now() - interval '9 days');
insert into public.income_documents (id, user_id, files, verdict, resend_reason, notified_at, status)
values ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000b2', '[]'::jsonb, 'resend', 'password_protected', now() - interval '5 hours', 'done');

create temp table ev (tag text primary key, id bigint);
create or replace function pg_temp.msg(p_tag text, p_user uuid, p_psid text, p_at timestamptz, p_text text, p_shape text default 'both')
returns void language plpgsql as $$
declare v bigint;
begin
  insert into public.messenger_contact_events (user_id, contact_id, kind, source, occurred_at, payload)
  values (p_user, p_psid, 'message', 'webhook', p_at,
          case p_shape
            when 'both' then jsonb_build_object('info', jsonb_build_object('message', jsonb_build_object('channel_data', jsonb_build_object('message', jsonb_build_object('text', p_text)))), 'last_message', p_text)
            when 'info' then jsonb_build_object('info', jsonb_build_object('message', jsonb_build_object('text', p_text)), 'last_message', null)
            else jsonb_build_object('last_message', p_text) end)
  returning id into v;
  insert into ev values (p_tag, v);
end $$;
select pg_temp.msg('b1_pw', '00000000-0000-4000-8000-0000000000b1', 'psid-pw-b1', now() - interval '9 hours', 'ito po Juan1990');
select pg_temp.msg('b1_pw_info_only', '00000000-0000-4000-8000-0000000000b1', 'psid-pw-b1', now() - interval '8 hours', 'delacruz1234', 'info');
select pg_temp.msg('b1_unlinked_pw', null, 'psid-pw-b1', now() - interval '7 hours', 'Maria@2020');
select pg_temp.msg('b1_chat', '00000000-0000-4000-8000-0000000000b1', 'psid-pw-b1', now() - interval '6 hours', 'When is my call?');
select pg_temp.msg('b1_before_ask', '00000000-0000-4000-8000-0000000000b1', 'psid-pw-b1', now() - interval '12 hours', 'Juan1990');
select pg_temp.msg('b1_old_window', '00000000-0000-4000-8000-0000000000b1', 'psid-pw-b1', now() - interval '5 days', 'Juan1990');
select pg_temp.msg('b2_pw', '00000000-0000-4000-8000-0000000000b2', 'psid-pw-b2', now() - interval '4 hours', 'password: santos5678');
select pg_temp.msg('b2_spin', '00000000-0000-4000-8000-0000000000b2', 'psid-pw-b2', now() - interval '3 hours', 'SPIN');
select pg_temp.msg('b3_pw', '00000000-0000-4000-8000-0000000000b3', 'psid-pw-b3', now() - interval '2 hours', 'Juan1990');

-- The support ticket (only where the widget's tables exist: the stand-ins have them).
do $$ begin
  if to_regclass('public.widget_messages') is not null then
    insert into public.widget_conversations (id, messenger_contact_id) values
      ('00000000-0000-4000-8000-0000000000e1', 'psid-pw-b1'), ('00000000-0000-4000-8000-0000000000e3', 'psid-pw-b3');
    insert into public.widget_messages (id, conversation_id, sender, body, created_at) values
      ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e1', 'visitor', 'ito po Juan1990' || E'\n— income doc: resend', now() - interval '9 hours'),
      ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000e1', 'visitor', 'When is my call?', now() - interval '6 hours'),
      ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000e1', 'agent', 'Juan1990', now() - interval '6 hours'),
      ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-0000000000e3', 'visitor', 'Juan1990', now() - interval '2 hours');
  end if;
end $$;
insert into public.team_posts (user_id, chat_id, title, body, fingerprint) values
  ('00000000-0000-4000-8000-0000000000b1', '-100', '🔒 Test One replied after the locked-PDF ask (maybe the password):',
   '🔒 Test One replied after the locked-PDF ask (maybe the password):' || E'\n' || '“Juan1990”', 'fp1'),
  ('00000000-0000-4000-8000-0000000000b1', '-100', '💬 Test One', '💬 Test One replied on Messenger:' || E'\n' || '“Juan1990”', 'fp2');

-- 3. The scrub.
create temp table first_run as select * from app_private.hide_pdf_passwords();
create temp table second_run as select * from app_private.hide_pdf_passwords();
create or replace function pg_temp.payload(p_tag text) returns jsonb language sql as $$
  select e.payload from public.messenger_contact_events e join ev on ev.id = e.id where ev.tag = p_tag $$;
create or replace function pg_temp.hidden(p_tag text) returns boolean language sql as $$
  select pg_temp.payload(p_tag) = '{"redacted":"pdf_password","last_message":"🔒 password sent (hidden)"}'::jsonb $$;

insert into results values
  ('contact events: the reply after the ask is overwritten', pg_temp.hidden('b1_pw'), pg_temp.payload('b1_pw')::text),
  ('contact events: text found only under info is overwritten too', pg_temp.hidden('b1_pw_info_only'), pg_temp.payload('b1_pw_info_only')::text),
  ('contact events: a row not yet linked to the account (same Messenger contact) is overwritten', pg_temp.hidden('b1_unlinked_pw'), pg_temp.payload('b1_unlinked_pw')::text),
  ('contact events: an income-document password ask counts', pg_temp.hidden('b2_pw'), pg_temp.payload('b2_pw')::text),
  ('contact events: a normal question in the window is kept', not pg_temp.hidden('b1_chat') and pg_temp.payload('b1_chat')->>'last_message' = 'When is my call?', null),
  ('contact events: a bot keyword in the window is kept', pg_temp.payload('b2_spin')->>'last_message' = 'SPIN', null),
  ('contact events: before the ask is kept', pg_temp.payload('b1_before_ask')->>'last_message' = 'Juan1990', null),
  ('contact events: outside every window is kept', pg_temp.payload('b1_old_window')->>'last_message' = 'Juan1990', null),
  ('contact events: someone never asked is kept', pg_temp.payload('b3_pw')->>'last_message' = 'Juan1990', null),
  ('nothing is deleted', (select count(*) from public.messenger_contact_events e join ev using (id)) = 9, null),
  ('team posts: the old card''s quote is replaced',
   (select body from public.team_posts where fingerprint = 'fp1') = '🔒 Test One replied after the locked-PDF ask:' || E'\n' || '🔒 password sent (hidden)',
   (select body from public.team_posts where fingerprint = 'fp1')),
  ('team posts: other posts are not touched (listed for review instead)',
   (select body from public.team_posts where fingerprint = 'fp2') like '%Juan1990%', null),
  ('first run: counts', (select contact_events = 4 and team_posts = 1 from first_run), (select row_to_json(f)::text from first_run f)),
  ('second run changes nothing', (select contact_events = 0 and ticket_messages = 0 and team_posts = 0 from second_run), (select row_to_json(s)::text from second_run s));

do $$ begin
  if to_regclass('public.widget_messages') is not null then
    insert into results values
      ('ticket: the visitor''s password line is replaced, the rest kept',
       (select body from public.widget_messages where id = '00000000-0000-4000-8000-0000000000f1') = '🔒 password sent (hidden)' || E'\n— income doc: resend',
       (select body from public.widget_messages where id = '00000000-0000-4000-8000-0000000000f1')),
      ('ticket: other visitor lines, the team''s own lines and people never asked are kept',
       (select count(*) from public.widget_messages where id in ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-0000000000f4')
          and body in ('When is my call?', 'Juan1990')) = 3, null),
      ('ticket: first run count', (select ticket_messages = 1 from first_run), null);
  end if;
end $$;

-- 4. The review query is read-only and lists what was left (the kept rows in the windows).
create temp table review as
  select * from (
    with asks as (select * from app_private.pdf_password_asks())
    select e.id from public.messenger_contact_events e
     where e.kind = 'message' and coalesce(e.payload->>'redacted', '') <> 'pdf_password'
       and exists (select 1 from asks a where (e.user_id = a.user_id or (a.contact_id is not null and e.contact_id = a.contact_id))
                     and e.occurred_at >= a.asked_at and e.occurred_at < a.asked_at + interval '3 days')
  ) x;
insert into results values
  ('review list: the kept messages in the windows', (select count(*) from review) = 2, (select string_agg(id::text, ',') from review));

-- 5. Nobody but the service role runs any of it.
insert into results values
  ('functions: not executable by anon / authenticated',
   not has_function_privilege('authenticated', 'app_private.hide_pdf_passwords()', 'execute')
   and not has_function_privilege('anon', 'app_private.hide_pdf_passwords()', 'execute')
   and not has_function_privilege('authenticated', 'app_private.pdf_password_like(text)', 'execute')
   and not has_function_privilege('authenticated', 'app_private.pdf_password_asks()', 'execute'), null);

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- Minimal stand-ins: only the columns the migration and these tests use.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists auth;
create schema if not exists app_private;
create table if not exists auth.users (id uuid primary key, email text);
create table if not exists public.users (id uuid primary key, email text, username text, messenger_psid text);
create table if not exists public.pre_screenings (
  id uuid primary key default gen_random_uuid(), name text not null, user_id uuid, grade jsonb, created_at timestamptz not null default now(),
  followup_answers jsonb not null default '[]'::jsonb, asks jsonb not null default '{}'::jsonb);
create table if not exists public.income_documents (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, files jsonb not null, status text, verdict text, resend_reason text,
  created_at timestamptz not null default now(), analyzed_at timestamptz, notified_at timestamptz);
create table if not exists public.messenger_contact_events (
  id bigserial primary key, user_id uuid, contact_id text not null, kind text not null, source text not null,
  sendpulse_message_id text unique, occurred_at timestamptz not null, created_at timestamptz not null default now(), payload jsonb);
create table if not exists public.widget_conversations (id uuid primary key default gen_random_uuid(), messenger_contact_id text);
create table if not exists public.widget_messages (
  id uuid primary key default gen_random_uuid(), conversation_id uuid not null, sender text, body text, created_at timestamptz not null default now());
create table if not exists public.team_posts (
  id bigint generated always as identity primary key, user_id uuid not null, chat_id text not null, message_id bigint, title text not null,
  body text not null, fingerprint text not null, times integer not null default 1, first_at timestamptz not null default now(),
  last_at timestamptz not null default now(), edited_at timestamptz);
\endif
