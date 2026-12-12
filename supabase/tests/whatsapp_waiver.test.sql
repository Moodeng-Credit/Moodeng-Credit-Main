-- Checks for 20261212090000_whatsapp_waiver.sql. Throwaway database only, made-up people.
--
--   createdb wawaiver
--   psql -d wawaiver -f supabase/tests/whatsapp_waiver.test.sql                    -- stand-ins
--   psql -d wawaiver -f supabase/migrations/20261212090000_whatsapp_waiver.sql
--   psql -d wawaiver -f supabase/migrations/20261212090000_whatsapp_waiver.sql     -- again
--   psql -d wawaiver -v run_tests=1 -f supabase/tests/whatsapp_waiver.test.sql
-- Expected final line: "9/9 passed".

\if :{?run_tests}
create temp table results (name text, ok boolean);
grant all on results to authenticated;
create or replace function pg_temp.try_loan(p_user uuid) returns text language plpgsql as $$
begin
  insert into public.loans (borrower_user_id) values (p_user);
  return 'ok';
exception when others then return sqlerrm; end $$;
create or replace function pg_temp.try_self_waive(p_user uuid) returns text language plpgsql as $$
begin
  update public.users set whatsapp_waived_until = now() + interval '1 year' where id = p_user;
  return 'ok';
exception when others then return sqlerrm; end $$;

insert into public.users (id, messenger_psid, messenger_verified_at, whatsapp_verified_at, market) values
  ('00000000-0000-0000-0000-0000000000a1', 'p1', now(), null, null),   -- no WhatsApp, no pass
  ('00000000-0000-0000-0000-0000000000a2', 'p2', now(), null, null),   -- no WhatsApp, pass still good
  ('00000000-0000-0000-0000-0000000000a3', 'p3', now(), null, null),   -- no WhatsApp, pass lapsed
  ('00000000-0000-0000-0000-0000000000a4', 'p4', now(), now(), null),  -- WhatsApp confirmed
  ('00000000-0000-0000-0000-0000000000a5', null, null, null, null),    -- no Messenger, pass still good
  ('00000000-0000-0000-0000-0000000000a6', null, null, null, 'ID');    -- Indonesia
update public.users set whatsapp_waived_until = now() + interval '14 days', whatsapp_waived_note = 'test'
  where id in ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a5');
update public.users set whatsapp_waived_until = now() - interval '1 minute' where id = '00000000-0000-0000-0000-0000000000a3';

set role authenticated;
insert into results select '1 no WhatsApp, no pass: refused', pg_temp.try_loan('00000000-0000-0000-0000-0000000000a1') like 'contact_lines_missing: confirm your WhatsApp%';
insert into results select '2 no WhatsApp, pass still good: sent', pg_temp.try_loan('00000000-0000-0000-0000-0000000000a2') = 'ok';
insert into results select '3 no WhatsApp, pass lapsed: refused', pg_temp.try_loan('00000000-0000-0000-0000-0000000000a3') like 'contact_lines_missing: confirm your WhatsApp%';
insert into results select '4 WhatsApp confirmed: sent', pg_temp.try_loan('00000000-0000-0000-0000-0000000000a4') = 'ok';
insert into results select '5 pass does not cover a missing Messenger', pg_temp.try_loan('00000000-0000-0000-0000-0000000000a5') like 'contact_lines_missing: connect Facebook Messenger%';
insert into results select '6 Indonesia: sent as before', pg_temp.try_loan('00000000-0000-0000-0000-0000000000a6') = 'ok';
insert into results select '7 a borrower cannot give themselves the pass', pg_temp.try_self_waive('00000000-0000-0000-0000-0000000000a1') like '%can only be set by the team%';
reset role;
update public.telegram_bot_settings set value = 'false' where key = 'borrower_whatsapp_card_enabled';
set role authenticated;
insert into results select '8 WhatsApp rule switched off: sent', pg_temp.try_loan('00000000-0000-0000-0000-0000000000a1') = 'ok';
reset role;
insert into results select '9 the team (not a borrower) can set the pass', pg_temp.try_self_waive('00000000-0000-0000-0000-0000000000a1') = 'ok';

select name, ok from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- Stand-ins for what the migration touches.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
end $$;
create schema if not exists private;
create table public.users (
  id uuid primary key, messenger_psid text, messenger_verified_at timestamptz, whatsapp_verified_at timestamptz, market text
);
create table public.loans (id bigserial primary key, borrower_user_id uuid);
create table public.telegram_bot_settings (key text primary key, value text);
insert into public.telegram_bot_settings values ('borrower_whatsapp_card_enabled', 'true');
create or replace function public.get_whatsapp_reminders_enabled() returns boolean language sql stable security definer set search_path to 'public' as
  $$ select coalesce((select value = 'true' from public.telegram_bot_settings where key = 'borrower_whatsapp_card_enabled'), false) $$;
create or replace function private.enforce_loan_request_contact_lines() returns trigger language plpgsql as $$ begin return new; end $$;
create trigger trg_enforce_loan_request_contact_lines before insert on public.loans
  for each row execute function private.enforce_loan_request_contact_lines();
grant usage on schema public, private to authenticated;
grant all on public.users, public.loans to authenticated;
grant usage on all sequences in schema public to authenticated;
\endif
