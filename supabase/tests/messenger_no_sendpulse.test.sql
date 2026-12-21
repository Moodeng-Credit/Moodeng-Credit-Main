-- Behaviour tests for 20261220120000_messenger_no_sendpulse.sql, on a throwaway database:
--   1. this file (its stand-ins, the \else block)   2. the migration (twice)
--   3. this file with -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.
-- The tables are small stand-ins with only the columns the migration reads.

\if :{?run_tests}
\set ON_ERROR_STOP 1
begin; -- one transaction, so now() stands still
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- an account with Messenger confirmed: SendPulse contact 'sp-N', and (unless said) a known Facebook id 9000N
create or replace function pg_temp.person(n int, p_psid_known boolean default true, p_test boolean default false, p_name text default null) returns void language plpgsql as $$
begin
  insert into public.users (id, messenger_psid, messenger_verified_at, is_test, facebook_name)
  values (pg_temp.u(n), 'sp-' || n, now() - interval '60 days', p_test, p_name);
  insert into public.messenger_contacts (contact_id, user_id, first_seen_at, last_seen_at, message_count) values ('sp-' || n, pg_temp.u(n), now() - interval '60 days', now() - interval '30 days', 4);
  if p_psid_known then insert into public.psid_map (psid, contact_id) values ((90000 + n)::text, 'sp-' || n); end if;
end $$;
create or replace function pg_temp.own(p_id text) returns jsonb language sql stable as $$ select public.messenger_own_contact(p_id) $$;
create or replace function pg_temp.c(p_id text) returns public.messenger_contacts language sql stable as $$
  select c from public.messenger_contacts c where c.contact_id = p_id $$;

-- ── The switch ──────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('switch: there, and off', (select value from public.telegram_bot_settings where key = 'messenger_no_sendpulse') = 'off');
select pg_temp.check('switch: the new columns are on messenger_contacts',
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'messenger_contacts'
     and column_name in ('stopped_at', 'stopped_reason', 'last_out_at', 'team_typed_at')) = 4);

-- ── One person, from our own tables ─────────────────────────────────────────────────────────────────────
select pg_temp.person(1, true, false, 'Ana Reyes');
select pg_temp.check('own: no id = nothing', pg_temp.own(null) is null and pg_temp.own('  ') is null);
select pg_temp.check('own: a linked borrower: their Facebook id, one account, not a test one, not ghosted',
  pg_temp.own('sp-1') @> jsonb_build_object('psid', '90001', 'accounts', 1, 'all_test', false, 'ghosted', false, 'facebook_name', 'Ana Reyes'), pg_temp.own('sp-1')::text);
select pg_temp.check('own: when they last wrote is on it', (pg_temp.own('sp-1')->>'last_seen_at')::timestamptz = now() - interval '30 days');
select pg_temp.check('own: never stopped, nothing sent on record', pg_temp.own('sp-1')->>'stopped_at' is null and pg_temp.own('sp-1')->>'last_out_at' is null and pg_temp.own('sp-1')->>'team_typed_at' is null);

select pg_temp.person(2, false);
select pg_temp.check('own: linked, but no Facebook id anywhere = psid null (nothing can be sent)', pg_temp.own('sp-2')->>'psid' is null and (pg_temp.own('sp-2')->>'accounts')::int = 1);

select pg_temp.person(3, true, true);
select pg_temp.check('own: a test account', (pg_temp.own('sp-3')->>'all_test')::boolean);
insert into public.users (id, messenger_psid, messenger_verified_at, is_test) values (pg_temp.u(33), 'sp-3', now(), false);
select pg_temp.check('own: one Facebook on a test and a real account is not a test one', not (pg_temp.own('sp-3')->>'all_test')::boolean and (pg_temp.own('sp-3')->>'accounts')::int = 2);

select pg_temp.person(4);
update public.users set ghosted_at = now() where id = pg_temp.u(4);
select pg_temp.check('own: ghosted', (pg_temp.own('sp-4')->>'ghosted')::boolean);

select pg_temp.check('own: someone no account has: no accounts, and never a test account',
  pg_temp.own('sp-nobody') @> jsonb_build_object('accounts', 0, 'all_test', false, 'ghosted', false) and pg_temp.own('sp-nobody')->>'psid' is null);
select pg_temp.check('own: an id on file that is all digits is the Facebook id itself, with no log or link row needed', pg_temp.own('55555555555')->>'psid' = '55555555555');
select pg_temp.check('own: … but never the Page''s own id', pg_temp.own('1148756028310286')->>'psid' is null);
select pg_temp.check('own: … and never something that only looks close', pg_temp.own('5555')->>'psid' is null and pg_temp.own('5555a55555')->>'psid' is null);

-- a message that was filed under their Facebook id counts for the id on file too
select pg_temp.person(5);
insert into public.messenger_contacts (contact_id, facebook_name, first_seen_at, last_seen_at, message_count) values ('90005', 'Eli Santos', now() - interval '2 days', now() - interval '3 hours', 1);
select pg_temp.check('own: the newest "last wrote" of both rows (SendPulse id and Facebook id)', (pg_temp.own('sp-5')->>'last_seen_at')::timestamptz = now() - interval '3 hours');
select pg_temp.check('own: the name falls back to the one on the contact row', pg_temp.own('sp-5')->>'facebook_name' = 'Eli Santos');
update public.users set facebook_name = 'Eli S.' where id = pg_temp.u(5);
select pg_temp.check('own: the name on the account wins', pg_temp.own('sp-5')->>'facebook_name' = 'Eli S.');

-- ── "They were here": a tap moves last seen, and nothing else ───────────────────────────────────────────
select public.messenger_contact_touch('sp-1', now() - interval '2 hours');
select pg_temp.check('touch: moves last seen forward', (pg_temp.c('sp-1')).last_seen_at = now() - interval '2 hours');
select pg_temp.check('touch: is not a message (the count stays)', (pg_temp.c('sp-1')).message_count = 4);
select public.messenger_contact_touch('sp-1', now() - interval '5 days');
select pg_temp.check('touch: never moves it back', (pg_temp.c('sp-1')).last_seen_at = now() - interval '2 hours');
select public.messenger_contact_touch('sp-1', now() + interval '3 days');
select pg_temp.check('touch: a time in the future is now', (pg_temp.c('sp-1')).last_seen_at = now());
select public.messenger_contact_touch('66666666666', now() - interval '1 hour');
select pg_temp.check('touch: someone we have never seen gets a row, with no messages', (pg_temp.c('66666666666')).last_seen_at = now() - interval '1 hour' and (pg_temp.c('66666666666')).message_count = 0);
select public.messenger_contact_touch('77777777777');
select pg_temp.check('touch: no time given = now', (pg_temp.c('77777777777')).last_seen_at = now());
select public.messenger_contact_touch('  ');
select public.messenger_contact_touch(null);
select pg_temp.check('touch: no id = nothing', not exists (select 1 from public.messenger_contacts where btrim(coalesce(contact_id, '')) = ''));

-- ── Our own stop flag ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.person(6);
select public.messenger_stop_set('sp-6', 'typed_stop');
select pg_temp.check('stop: set from now, with the reason', (pg_temp.c('sp-6')).stopped_at = now() and (pg_temp.c('sp-6')).stopped_reason = 'typed_stop');
select pg_temp.check('stop: when they last wrote is left alone (so they are stopped: not later than the flag)', (pg_temp.c('sp-6')).last_seen_at = now() - interval '30 days');
select pg_temp.check('stop: it is on what a send reads', (pg_temp.own('sp-6')->>'stopped_at')::timestamptz = now());
select public.messenger_stop_set('sp-new', 'sendpulse_unsubscribed');
select pg_temp.check('stop: someone with no row gets one, stopped (last seen is not later than the flag)',
  (pg_temp.c('sp-new')).stopped_at = now() and (pg_temp.c('sp-new')).last_seen_at <= (pg_temp.c('sp-new')).stopped_at and (pg_temp.c('sp-new')).stopped_reason = 'sendpulse_unsubscribed');
select public.messenger_stop_set('sp-6', 'sendpulse_disabled');
select pg_temp.check('stop: setting it again keeps one row, newest reason', (select count(*) from public.messenger_contacts where contact_id = 'sp-6') = 1 and (pg_temp.c('sp-6')).stopped_reason = 'sendpulse_disabled');
select public.messenger_stop_set(null, 'typed_stop');
select pg_temp.check('stop: no id = nothing', not exists (select 1 from public.messenger_contacts where contact_id is null));

-- ── Echoes: what the Page sent ──────────────────────────────────────────────────────────────────────────
select pg_temp.check('echo: junk and the Page itself are ignored', public.messenger_echo_seen('abc', now(), true) = 'unknown' and public.messenger_echo_seen('1148756028310286', now(), true) = 'unknown' and public.messenger_echo_seen(null, now(), false) = 'unknown');
select pg_temp.check('echo: … and do not count as "echoes reach us"', not exists (select 1 from public.telegram_bot_settings where key = 'messenger_echoes_since'));
select pg_temp.person(7);
select pg_temp.check('echo: a send from our own app is saved', public.messenger_echo_seen('90007', now() - interval '2 hours', false) = 'saved');
select pg_temp.check('echo: … as "the Page sent", not as "the team typed"', (pg_temp.c('sp-7')).last_out_at = now() - interval '2 hours' and (pg_temp.c('sp-7')).team_typed_at is null);
select pg_temp.check('echo: the first one records that echoes reach us', (select value from public.telegram_bot_settings where key = 'messenger_echoes_since') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$');
select pg_temp.check('echo: one a person typed is saved', public.messenger_echo_seen('90007', now() - interval '1 hour', true) = 'saved');
select pg_temp.check('echo: … and moves both times', (pg_temp.c('sp-7')).last_out_at = now() - interval '1 hour' and (pg_temp.c('sp-7')).team_typed_at = now() - interval '1 hour');
select public.messenger_echo_seen('90007', now() - interval '9 hours', true);
select pg_temp.check('echo: an older one never moves a time back', (pg_temp.c('sp-7')).last_out_at = now() - interval '1 hour' and (pg_temp.c('sp-7')).team_typed_at = now() - interval '1 hour');
select public.messenger_echo_seen('90007', now() - interval '10 minutes', false);
select pg_temp.check('echo: a later send from our app does not hide that the team typed', (pg_temp.c('sp-7')).last_out_at = now() - interval '10 minutes' and (pg_temp.c('sp-7')).team_typed_at = now() - interval '1 hour');
select pg_temp.check('echo: … and a send reads both', (pg_temp.own('sp-7')->>'team_typed_at')::timestamptz = now() - interval '1 hour' and (pg_temp.own('sp-7')->>'last_out_at')::timestamptz = now() - interval '10 minutes');
select public.messenger_echo_seen('90007', now() + interval '2 days', false);
select pg_temp.check('echo: a time in the future is now', (pg_temp.c('sp-7')).last_out_at = now());
select pg_temp.check('echo: someone we hold no row for is not given one', public.messenger_echo_seen('88888888888', now(), true) = 'unknown' and not exists (select 1 from public.messenger_contacts where contact_id = '88888888888'));
-- known only through their link row (the event log never saw them)
select pg_temp.person(8, false);
insert into public.messenger_meta_links (user_id, meta_psid) values (pg_temp.u(8), '90008');
select pg_temp.check('echo: found through the link row when the log cannot name them', public.messenger_echo_seen('90008', now() - interval '1 hour', true) = 'saved');
select pg_temp.check('echo: … and saved on the row under the id on file', (pg_temp.c('sp-8')).team_typed_at = now() - interval '1 hour');
-- a row filed under the Facebook id itself
select pg_temp.check('echo: a row under the Facebook id itself is found', public.messenger_echo_seen('66666666666', now() - interval '5 minutes', true) = 'saved');
select pg_temp.check('echo: … and kept up too', (pg_temp.c('66666666666')).team_typed_at = now() - interval '5 minutes');

-- ── Which Confirm-Facebook link the website builds ──────────────────────────────────────────────────────
select pg_temp.check('link: switch off = the old link, signed in or not', public.messenger_link_style() = 'sendpulse');
update public.telegram_bot_settings set value = 'test' where key = 'messenger_no_sendpulse';
select pg_temp.check('link: test, nobody signed in = the old link', public.messenger_link_style() = 'sendpulse');
select set_config('test.uid', pg_temp.u(1)::text, true);
select pg_temp.check('link: test, a real borrower signed in = the old link', public.messenger_link_style() = 'sendpulse');
select set_config('test.uid', pg_temp.u(3)::text, true);
select pg_temp.check('link: test, a test account signed in = the new link', public.messenger_link_style() = 'own');
update public.telegram_bot_settings set value = '"ON"' where key = 'messenger_no_sendpulse';
select set_config('test.uid', '', true);
select pg_temp.check('link: on (plain or JSON-quoted, any case) = the new link for everyone', public.messenger_link_style() = 'own');
update public.telegram_bot_settings set value = 'yes' where key = 'messenger_no_sendpulse';
select pg_temp.check('link: a word that is not a mode = the old link', public.messenger_link_style() = 'sendpulse');
delete from public.telegram_bot_settings where key = 'messenger_no_sendpulse';
select pg_temp.check('link: no switch row at all = the old link', public.messenger_link_style() = 'sendpulse');

-- ── Who may call what ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('grants: the website (signed in or not) may ask which link to build',
  has_function_privilege('anon', 'public.messenger_link_style()', 'execute') and has_function_privilege('authenticated', 'public.messenger_link_style()', 'execute'));
select pg_temp.check('grants: only the server reads a person or writes the flags',
  not has_function_privilege('anon', 'public.messenger_own_contact(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.messenger_own_contact(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.messenger_stop_set(text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.messenger_contact_touch(text, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.messenger_echo_seen(text, timestamptz, boolean)', 'execute')
  and has_function_privilege('service_role', 'public.messenger_own_contact(text)', 'execute')
  and has_function_privilege('service_role', 'public.messenger_stop_set(text, text)', 'execute')
  and has_function_privilege('service_role', 'public.messenger_contact_touch(text, timestamptz)', 'execute')
  and has_function_privilege('service_role', 'public.messenger_echo_seen(text, timestamptz, boolean)', 'execute'));

select name, detail from results where not ok;
select (count(*) filter (where ok)) || '/' || count(*) || ' passed' from results;
rollback;

\else
\set ON_ERROR_STOP 1
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
-- Who is signed in: the test sets test.uid.
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;

create table public.users (id uuid primary key, messenger_psid text, messenger_verified_at timestamptz, is_test boolean, ghosted_at timestamptz, facebook_name text);
create table public.messenger_contacts (
  contact_id text primary key, facebook_name text, first_seen_at timestamptz not null default now(), last_seen_at timestamptz not null default now(),
  message_count integer not null default 0, user_id uuid, linked_at timestamptz);
create table public.messenger_meta_links (user_id uuid primary key, meta_psid text not null);
create table public.telegram_bot_settings (key text primary key, value text);

-- Stand-ins for the two lookups from 20261214030000 / 20261216235000 (there: the event log, then the link row).
-- Like the real one, messenger_psid_for knows nothing about an all-digit id that never wrote to us.
create table public.psid_map (psid text primary key, contact_id text not null);
create function public.messenger_contact_for_psid(p_psid text) returns text language sql stable as $$
  select contact_id from public.psid_map where psid = p_psid $$;
create function public.messenger_psid_for(p_id text) returns text language sql stable as $$
  select coalesce(
    (select psid from public.psid_map where contact_id = p_id),
    (select min(l.meta_psid) from public.users u join public.messenger_meta_links l on l.user_id = u.id where u.messenger_psid = p_id having count(distinct l.meta_psid) = 1)) $$;
\endif
