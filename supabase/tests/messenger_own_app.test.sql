-- Behaviour tests for 20261214030000_messenger_own_app, on ONE throwaway LOCAL database: this file's stand-ins
-- (the \else block), then the migration (twice: it must be safe to re-run), then this file with -v run_tests=1.
-- Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.taken(n int, p_id text) returns text language sql as $$
  select coalesce(public.messenger_taken_by(pg_temp.u(n), p_id)->>'username', '-') $$;

-- The switch ships off, and re-running the migration never flips a value someone set.
select pg_temp.check('switch is off by default', (select value from public.telegram_bot_settings where key = 'messenger_own_app') = 'off');

-- Backfill (ran with the migration): u1 was confirmed through SendPulse and our event log knows their PSID.
select pg_temp.check('backfill: PSID stored next to the SendPulse id',
  (select meta_psid || '/' || source from public.messenger_meta_links where user_id = pg_temp.u(1)) = '11111111111111111/backfill');
select pg_temp.check('backfill: the SendPulse id on file is untouched',
  (select messenger_psid from public.users where id = pg_temp.u(1)) = 'sp-contact-one');
select pg_temp.check('backfill: nobody without a known PSID gets a row',
  not exists (select 1 from public.messenger_meta_links where user_id in (pg_temp.u(2), pg_temp.u(5))));

-- Lookups both ways.
select pg_temp.check('PSID of a SendPulse id', public.messenger_psid_for('sp-contact-one') = '11111111111111111');
select pg_temp.check('PSID of a PSID is itself', public.messenger_psid_for('99999999999999999') = '99999999999999999');
select pg_temp.check('PSID of an unknown SendPulse id is null', public.messenger_psid_for('sp-contact-two') is null);
select pg_temp.check('SendPulse contact of a PSID', public.messenger_contact_for_psid('11111111111111111') = 'sp-contact-one');
select pg_temp.check('no SendPulse contact for a PSID SendPulse never saw', public.messenger_contact_for_psid('33333333333333333') is null);
select pg_temp.check('contact lookup ignores non-PSIDs', public.messenger_contact_for_psid('sp-contact-one') is null);

-- One Facebook = one account, as before, on the same kind of id.
select pg_temp.check('same SendPulse id: taken (unchanged behaviour)', pg_temp.taken(3, 'sp-contact-one') = 'one');
select pg_temp.check('own id: not taken by yourself', pg_temp.taken(1, 'sp-contact-one') = '-');
select pg_temp.check('unrelated id: free', pg_temp.taken(3, 'sp-contact-nine') = '-');
-- ...and now across the two kinds: u1 holds the SendPulse id, the newcomer arrives with the PSID.
select pg_temp.check('PSID of someone linked by SendPulse id: taken', pg_temp.taken(3, '11111111111111111') = 'one');

-- u3 is confirmed through our own app; SendPulse never saw them, so the PSID is the id on file.
update public.users set messenger_psid = '33333333333333333', messenger_verified_at = now() where id = pg_temp.u(3);
insert into public.messenger_meta_links (user_id, meta_psid) values (pg_temp.u(3), '33333333333333333');
select pg_temp.check('own-app link is kept', (select messenger_psid from public.users where id = pg_temp.u(3)) = '33333333333333333');
select pg_temp.check('PSID on file: taken for the next account', pg_temp.taken(4, '33333333333333333') = 'three');
-- SendPulse later sees the same person under its own contact id.
insert into public.messenger_contact_events (contact_id, payload)
values ('sp-contact-three', '{"info":{"message":{"channel_data":{"sender_id":"33333333333333333"}}}}');
select pg_temp.check('their SendPulse id, on a second account: taken', pg_temp.taken(4, 'sp-contact-three') = 'three');
-- The backstop trigger refuses it too, quietly.
set client_min_messages = error;
update public.users set messenger_psid = 'sp-contact-three', messenger_verified_at = now() where id = pg_temp.u(4);
reset client_min_messages;
select pg_temp.check('trigger: second account on the same Facebook stays unverified',
  (select messenger_psid is null and messenger_verified_at is null from public.users where id = pg_temp.u(4)));
-- u3 themselves moving from the PSID to their SendPulse id is fine (the hand-over once SendPulse reports them).
update public.users set messenger_psid = 'sp-contact-three' where id = pg_temp.u(3);
select pg_temp.check('hand-over: PSID → own SendPulse id allowed',
  (select messenger_psid = 'sp-contact-three' and messenger_verified_at is not null from public.users where id = pg_temp.u(3)));
select pg_temp.check('after hand-over the PSID still collides (links table)', pg_temp.taken(4, '33333333333333333') = 'three');

-- Kill switch and test accounts behave as before.
update public.telegram_bot_settings set value = 'off' where key = 'messenger_one_account';
select pg_temp.check('messenger_one_account off: nothing is taken', pg_temp.taken(4, '33333333333333333') = '-');
update public.telegram_bot_settings set value = 'on' where key = 'messenger_one_account';
select pg_temp.check('a test account is never refused', pg_temp.taken(6, '11111111111111111') = '-');

-- A rejected Facebook rejects the next account on it, across both kinds of id. u5 (rejected) holds
-- 'sp-contact-five'; the event log ties it to PSID 555…; u7 arrives through our app with that PSID.
insert into public.messenger_contact_events (contact_id, payload)
values ('sp-contact-five', '{"info":{"message":{"channel_data":{"sender_id":"55555555555555555"}}}}');
update public.users set messenger_psid = '55555555555555555', messenger_verified_at = now() where id = pg_temp.u(7);
select pg_temp.check('rejected Facebook carries over by PSID',
  (select loan_access_status from public.users where id = pg_temp.u(7)) = 'rejected');
update public.users set messenger_psid = 'sp-contact-nine', messenger_verified_at = now() where id = pg_temp.u(8);
select pg_temp.check('an unrelated Facebook is not rejected',
  (select coalesce(loan_access_status, 'none') from public.users where id = pg_temp.u(8)) = 'none');

-- The PSID row follows the id on file. u2 (SendPulse id, PSID unknown at backfill) gets a row at a later
-- confirmation, then: a team reset drops it, so their old Facebook is free for its real owner.
insert into public.messenger_meta_links (user_id, meta_psid, source) values (pg_temp.u(2), '22222222222222222', 'sendpulse');
select pg_temp.check('before the reset the PSID is taken', pg_temp.taken(8, '22222222222222222') = 'two');
update public.users set messenger_psid = null, messenger_verified_at = null where id = pg_temp.u(2);
select pg_temp.check('reset: PSID row dropped', not exists (select 1 from public.messenger_meta_links where user_id = pg_temp.u(2)));
select pg_temp.check('reset: that Facebook is free again', pg_temp.taken(8, '22222222222222222') = '-');
-- An admin moves u1 to another SendPulse contact whose PSID we don't know: the old PSID no longer counts.
update public.users set messenger_psid = 'sp-contact-moved' where id = pg_temp.u(1);
select pg_temp.check('admin move: old PSID row dropped', not exists (select 1 from public.messenger_meta_links where user_id = pg_temp.u(1)));
-- (sp-contact-one is still logged under that PSID, but nobody holds it now.)
select pg_temp.check('admin move: old Facebook is free again', pg_temp.taken(8, '11111111111111111') = '-');
-- Re-linking to a different Facebook whose PSID is known replaces nothing by itself: the row is dropped,
-- and the next confirmation writes the new one.
update public.users set messenger_psid = '77777777777777777' where id = pg_temp.u(3);
select pg_temp.check('re-link to another Facebook: old PSID row dropped', not exists (select 1 from public.messenger_meta_links where user_id = pg_temp.u(3)));
-- A rejected account whose Facebook link was reset no longer rejects the next person on that Facebook.
insert into public.messenger_meta_links (user_id, meta_psid, source) values (pg_temp.u(5), '55555555555555555', 'sendpulse')
on conflict (user_id) do nothing;
update public.users set messenger_psid = null, messenger_verified_at = null where id = pg_temp.u(5);
delete from public.messenger_contact_events where contact_id = 'sp-contact-five';
update public.users set loan_access_status = null where id = pg_temp.u(7);
update public.users set messenger_psid = null where id = pg_temp.u(7);
update public.users set messenger_psid = '55555555555555555', messenger_verified_at = now() where id = pg_temp.u(7);
select pg_temp.check('rejected account, link reset: the next person is not rejected',
  (select coalesce(loan_access_status, 'none') from public.users where id = pg_temp.u(7)) = 'none');
select pg_temp.check('reminders: a PSID on file is its own Meta id', private.messenger_meta_psid('77777777777777777') = '77777777777777777');

-- Server only.
select pg_temp.check('links table: nothing for signed-in or anonymous people',
  not has_table_privilege('authenticated', 'public.messenger_meta_links', 'select')
  and not has_table_privilege('anon', 'public.messenger_meta_links', 'select')
  and (select relrowsecurity from pg_class where oid = 'public.messenger_meta_links'::regclass));
select pg_temp.check('lookups: service role only',
  not has_function_privilege('authenticated', 'public.messenger_contact_for_psid(text)', 'execute')
  and not has_function_privilege('anon', 'public.messenger_psid_for(text)', 'execute')
  and has_function_privilege('service_role', 'public.messenger_psid_for(text)', 'execute'));
select pg_temp.check('app secret is readable by name, other names are not',
  public.read_meta_secret('META_APP_SECRET') = 'app-secret' and public.read_meta_secret('SOMETHING_ELSE') is null);

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

\else
-- Stand-ins: just enough of the live schema for the migration to apply.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema private;
create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('META_APP_SECRET', 'app-secret'), ('SOMETHING_ELSE', 'nope');
create table public.telegram_bot_settings (key text primary key, value text);
insert into public.telegram_bot_settings values ('messenger_one_account', 'on');
create table public.users (
  id uuid primary key,
  username text,
  display_name text,
  messenger_psid text,
  messenger_verified_at timestamptz,
  is_test boolean,
  loan_access_status text,
  loan_access_retry_at timestamptz,
  ghosted_at timestamptz,
  blocked_for_good_at timestamptz,
  account_status text
);
create table public.messenger_contact_events (
  id bigserial primary key,
  contact_id text not null,
  payload jsonb,
  created_at timestamptz not null default now()
);
-- As live (migration 20261125120000).
create function private.messenger_meta_psid(p_contact_id text)
returns text language sql stable security definer set search_path = ''
as $$
   select e.payload->'info'->'message'->'channel_data'->>'sender_id'
     from public.messenger_contact_events e
    where e.contact_id = p_contact_id
      and e.payload->'info'->'message'->'channel_data'->>'sender_id' ~ '^[0-9]{5,25}$'
      and e.payload->'info'->'message'->'channel_data'->>'sender_id' <> '1148756028310286'
    order by e.created_at desc
    limit 1;
$$;
-- Placeholders the migration replaces; the triggers are the live ones.
create function public.messenger_taken_by(p_user uuid, p_psid text) returns jsonb language sql stable as $$ select null::jsonb $$;
create function public.reject_when_facebook_rejected() returns trigger language plpgsql as $$ begin return new; end $$;
create function public.keep_messenger_one_account() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.messenger_psid is null or new.messenger_verified_at is null then return new; end if;
  if tg_op = 'UPDATE' and new.messenger_psid is not distinct from old.messenger_psid and old.messenger_verified_at is not null then return new; end if;
  if public.messenger_taken_by(new.id, new.messenger_psid) is null then return new; end if;
  raise warning 'messenger_one_account: % tried a Messenger already on another account', new.id;
  if tg_op = 'INSERT' then
    new.messenger_verified_at := null; new.messenger_psid := null;
  else
    new.messenger_verified_at := old.messenger_verified_at; new.messenger_psid := old.messenger_psid;
  end if;
  return new;
end $$;
create trigger users_keep_messenger_one_account before insert or update on public.users for each row execute function public.keep_messenger_one_account();
create trigger users_reject_when_facebook_rejected before insert or update on public.users for each row execute function public.reject_when_facebook_rejected();

insert into public.users (id, username, messenger_psid, messenger_verified_at, is_test, loan_access_status) values
  ('00000000-0000-0000-0000-000000000001', 'one',   'sp-contact-one',  now() - interval '30 days', false, 'approved'),
  ('00000000-0000-0000-0000-000000000002', 'two',   'sp-contact-two',  now() - interval '20 days', false, 'approved'),
  ('00000000-0000-0000-0000-000000000003', 'three', null, null, false, null),
  ('00000000-0000-0000-0000-000000000004', 'four',  null, null, false, null),
  ('00000000-0000-0000-0000-000000000005', 'five',  'sp-contact-five', now() - interval '10 days', false, 'rejected'),
  ('00000000-0000-0000-0000-000000000006', 'six',   null, null, true,  null),
  ('00000000-0000-0000-0000-000000000007', 'seven', null, null, false, null),
  ('00000000-0000-0000-0000-000000000008', 'eight', null, null, false, null);
-- Our event log knows u1's PSID (and the Page's own id never counts); u2 and u5 were never logged.
insert into public.messenger_contact_events (contact_id, payload) values
  ('sp-contact-one', '{"info":{"message":{"channel_data":{"sender_id":"11111111111111111"}}}}'),
  ('sp-contact-one', '{"info":{"message":{"channel_data":{"sender_id":"1148756028310286"}}}}'),
  ('sp-contact-two', null);
\endif
