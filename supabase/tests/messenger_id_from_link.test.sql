-- Behaviour tests for 20261216235000_messenger_id_from_link, on ONE throwaway LOCAL database: this file's
-- stand-ins (the \else block), then the migration (twice), then this file with -v run_tests=1.
-- Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;

-- u1: the new sign-up. Their message is logged under the PSID, the account holds the SendPulse id.
select pg_temp.check('the private lookup still knows nothing (one-account rules unchanged)', private.messenger_meta_psid('sp-one') is null);
select pg_temp.check('send: saved PSID is used', public.messenger_psid_for('sp-one') = '11111111111111111');
select pg_temp.check('inbound: filed under the account''s SendPulse id', public.messenger_inbound_route('11111111111111111')->>'contact_id' = 'sp-one');
select pg_temp.check('inbound: the right account', (public.messenger_inbound_route('11111111111111111')->>'user_id')::uuid = pg_temp.u(1));
-- u2: the event log knows better than an older link row.
select pg_temp.check('send: the event log wins over the link row', public.messenger_psid_for('sp-two') = '22222222222222222');
select pg_temp.check('inbound: the event log wins too', public.messenger_inbound_route('22222222222222222')->>'contact_id' = 'sp-two');
-- u3 + u4: one contact, two accounts, two different saved PSIDs.
select pg_temp.check('send: two different saved PSIDs = no guess', public.messenger_psid_for('sp-shared') is null);
-- u5 + u6: one Facebook, two accounts, same contact and same PSID.
select pg_temp.check('send: two accounts that agree', public.messenger_psid_for('sp-same') = '55555555555555555');
select pg_temp.check('inbound: two accounts that agree', public.messenger_inbound_route('55555555555555555')->>'contact_id' = 'sp-same');
-- u7 + u8: one Facebook saved for two accounts on different contacts.
select pg_temp.check('inbound: two different contacts = stays on the PSID', public.messenger_inbound_route('77777777777777777')->>'contact_id' = '77777777777777777');
-- u9: confirmed through our own app only; the PSID is the id on file.
select pg_temp.check('send: a PSID is itself', public.messenger_psid_for('99999999999999999') = '99999999999999999');
select pg_temp.check('inbound: PSID on file stays the PSID', public.messenger_inbound_route('99999999999999999')->>'contact_id' = '99999999999999999');
-- nobody
select pg_temp.check('unknown contact is null', public.messenger_psid_for('sp-nobody') is null);
select pg_temp.check('null in, null out', public.messenger_psid_for(null) is null);
select pg_temp.check('unknown PSID routes to itself, no account',
  public.messenger_inbound_route('12121212121212121') = '{"contact_id":"12121212121212121","user_id":null,"is_test":false}'::jsonb);
select pg_temp.check('not a PSID: null', public.messenger_inbound_route('sp-one') is null);

-- An old Facebook must not stay tied to an account that moved to another contact.
update public.users set messenger_psid = 'sp-moved' where id = pg_temp.u(1);
select pg_temp.check('moved to another contact: the old link row is dropped', not exists (select 1 from public.messenger_meta_links where user_id = pg_temp.u(1)));
select pg_temp.check('moved to another contact: no PSID, not the old one', public.messenger_psid_for('sp-moved') is null);

-- The reminder claim hands out the saved PSID (the stand-in candidate is u5's loan).
select pg_temp.check('only the server may run these',
  not has_function_privilege('authenticated', 'public.messenger_psid_for(text)', 'execute')
  and not has_function_privilege('anon', 'public.messenger_inbound_route(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.meta_reminder_claim()', 'execute')
  and has_function_privilege('service_role', 'public.messenger_psid_for(text)', 'execute')
  and has_function_privilege('service_role', 'public.meta_reminder_claim()', 'execute'));
do $$
declare v text;
begin
  select psid into v from public.meta_reminder_claim();
  if extract(hour from now() at time zone 'Asia/Manila') between 8 and 20 then
    perform pg_temp.check('reminder: saved PSID', v = '55555555555555555', v);
    perform pg_temp.check('reminder: marked as sending', (select status = 'sending' and attempts = 1 from public.messenger_reminder_sends));
  else
    perform pg_temp.check('reminder: outside 08:00-20:59 Manila nothing goes out', v is null);
  end if;
end $$;

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;

\else
-- Stand-ins: only what the migration touches. Function bodies copied from 20261214030000.
do $$ begin
  create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema private;
create table public.users (id uuid primary key, username text, messenger_psid text, messenger_verified_at timestamptz default now(), is_test boolean default false);
create table public.messenger_meta_links (user_id uuid primary key references public.users(id), meta_psid text not null, source text, linked_at timestamptz default now());
create table public.messenger_contact_events (id bigserial primary key, contact_id text, payload jsonb, created_at timestamptz default now());
create table public.telegram_bot_settings (key text primary key, value text);
insert into public.telegram_bot_settings values ('meta_reminders_enabled', 'true');
create table public.messenger_reminder_sends (id bigserial primary key, loan_id int, user_id uuid, due_on date, kind text, contact_id text, status text, attempts int, claimed_at timestamptz, unique (loan_id, due_on, kind));
create function private.messenger_reminder_candidates()
returns table(loan_id int, user_id uuid, due_on date, kind text, contact_id text, first_name text, facebook_name text, amount_text text, due_text text)
language sql as $$ select 1, '00000000-0000-0000-0000-000000000005'::uuid, date '2026-12-20', 'due_2d', 'sp-same', 'Five', 'Five Five', '$20', 'Sunday' $$;
create function private.messenger_meta_psid(p_contact_id text) returns text language sql stable security definer set search_path = '' as $$
   select case when p_contact_id ~ '^[0-9]{5,25}$' and p_contact_id <> '1148756028310286' then p_contact_id
   else (select e.payload->'info'->'message'->'channel_data'->>'sender_id' from public.messenger_contact_events e
       where e.contact_id = p_contact_id and e.payload->'info'->'message'->'channel_data'->>'sender_id' ~ '^[0-9]{5,25}$'
         and e.payload->'info'->'message'->'channel_data'->>'sender_id' <> '1148756028310286' order by e.created_at desc limit 1) end $$;
create function public.messenger_contact_for_psid(p_psid text) returns text language sql stable security definer set search_path = '' as $$
   select e.contact_id from public.messenger_contact_events e
    where p_psid ~ '^[0-9]{5,25}$' and e.payload is not null
      and e.payload->'info'->'message'->'channel_data'->>'sender_id' = p_psid and e.contact_id !~ '^[0-9]{5,25}$'
    order by e.created_at desc limit 1 $$;
create function public.keep_messenger_meta_link() returns trigger language plpgsql security definer set search_path = public as $$
declare v_meta text := private.messenger_meta_psid(new.messenger_psid);
begin
  delete from public.messenger_meta_links l where l.user_id = new.id
     and (new.messenger_psid is null or (v_meta is not null and v_meta <> l.meta_psid) or (v_meta is null and old.messenger_psid is distinct from l.meta_psid));
  return null;
end $$;
create trigger users_keep_messenger_meta_link after update of messenger_psid on public.users
  for each row when (old.messenger_psid is distinct from new.messenger_psid) execute function public.keep_messenger_meta_link();
insert into public.users (id, username, messenger_psid) values
  ('00000000-0000-0000-0000-000000000001', 'one', 'sp-one'), ('00000000-0000-0000-0000-000000000002', 'two', 'sp-two'),
  ('00000000-0000-0000-0000-000000000003', 'three', 'sp-shared'), ('00000000-0000-0000-0000-000000000004', 'four', 'sp-shared'),
  ('00000000-0000-0000-0000-000000000005', 'five', 'sp-same'), ('00000000-0000-0000-0000-000000000006', 'six', 'sp-same'),
  ('00000000-0000-0000-0000-000000000007', 'seven', 'sp-seven'), ('00000000-0000-0000-0000-000000000008', 'eight', 'sp-eight'),
  ('00000000-0000-0000-0000-000000000009', 'nine', '99999999999999999');
insert into public.messenger_meta_links (user_id, meta_psid) values
  ('00000000-0000-0000-0000-000000000001', '11111111111111111'), ('00000000-0000-0000-0000-000000000002', '20202020202020202'),
  ('00000000-0000-0000-0000-000000000003', '33333333333333333'), ('00000000-0000-0000-0000-000000000004', '44444444444444444'),
  ('00000000-0000-0000-0000-000000000005', '55555555555555555'), ('00000000-0000-0000-0000-000000000006', '55555555555555555'),
  ('00000000-0000-0000-0000-000000000007', '77777777777777777'), ('00000000-0000-0000-0000-000000000008', '77777777777777777'),
  ('00000000-0000-0000-0000-000000000009', '99999999999999999');
insert into public.messenger_contact_events (contact_id, payload) values
  ('11111111111111111', '{"info":{"message":{"channel_data":{"sender_id":"11111111111111111"}}}}'), ('sp-one', null),
  ('sp-two', '{"info":{"message":{"channel_data":{"sender_id":"22222222222222222"}}}}');
\endif
