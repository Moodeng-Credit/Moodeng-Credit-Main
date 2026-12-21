-- Checks for migrations 20261211120000_affiliate_due_soon_contacts.sql and 20261211140000_affiliate_overdue_contacts.sql
-- (the overdue list gets the WhatsApp number too). Throwaway database only.
--
--   createdb duesoon
--   psql -d duesoon -f supabase/tests/affiliate_due_soon_contacts.test.sql                       -- stand-ins
--   psql -d duesoon -f supabase/migrations/20261211120000_affiliate_due_soon_contacts.sql
--   psql -d duesoon -f supabase/migrations/20261211120000_affiliate_due_soon_contacts.sql        -- again
--   psql -d duesoon -f supabase/migrations/20261211140000_affiliate_overdue_contacts.sql
--   psql -d duesoon -f supabase/migrations/20261211140000_affiliate_overdue_contacts.sql         -- again
--   psql -d duesoon -v run_tests=1 -f supabase/tests/affiliate_due_soon_contacts.test.sql
--
-- Expected final line: "N/N passed". Everyone here is made up (numbered ids, 6391700000xx numbers).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', case when n is null then '' else pg_temp.u(n)::text end, false) $$;
create or replace function pg_temp.person(n int, p_name text, p_code uuid default null, p_wa text default null) returns void language sql as $$
  insert into public.users (id, username, display_name, facebook_name, whatsapp_number, redeemed_referral_code_id)
  values (pg_temp.u(n), 'user' || n, p_name, p_name, p_wa, p_code) $$;
-- A funded loan whose deadline is p_in from now.
create or replace function pg_temp.loan(n int, p_in interval, p_total numeric default 16.5, p_repaid numeric default 0,
  p_status text default 'Unpaid', p_test boolean default false, p_refunded boolean default false) returns void language sql as $$
  insert into public.loans (borrower_user_id, loan_status, repayment_status, total_repayment_amount, repaid_amount, due_date, due_timezone, is_test, refunded_at)
  values (pg_temp.u(n), 'Lent', p_status, p_total, p_repaid, now() + p_in, 'Asia/Manila', p_test, case when p_refunded then now() end) $$;
create or replace function pg_temp.names(p jsonb) returns text language sql as $$
  select coalesce(string_agg(e->>'full_name', ',' order by e->>'full_name'), '') from jsonb_array_elements(p) e $$;

-- Two partners with the switch (A on, B on), one without (C), one admin (90).
insert into public.users (id, username, display_name) values
  (pg_temp.u(1), 'partnera', 'Partner A'), (pg_temp.u(2), 'partnerb', 'Partner B'), (pg_temp.u(3), 'partnerc', 'Partner C'),
  (pg_temp.u(90), 'teamadmin', 'Team Admin');
insert into public.admins (user_id) values (pg_temp.u(90));
insert into public.referral_codes (id, code, owner_user_id, share_due_contacts) values
  (pg_temp.u(101), 'CODEA', pg_temp.u(1), true),
  (pg_temp.u(102), 'CODEB', pg_temp.u(2), true),
  (pg_temp.u(103), 'CODEC', pg_temp.u(3), false);

-- A's friends.
select pg_temp.person(11, 'Ana Cruz', pg_temp.u(101), '+63 917 000 0011');   select pg_temp.loan(11, interval '2 days');
select pg_temp.person(12, 'Ben Dizon', pg_temp.u(101), null);                 select pg_temp.loan(12, interval '9 days', 22, 5, 'Partial');
select pg_temp.person(13, 'Cora Late', pg_temp.u(101), '639170000013');       select pg_temp.loan(13, interval '11 days');
select pg_temp.person(14, 'Dan Paid', pg_temp.u(101), '639170000014');        select pg_temp.loan(14, interval '3 days', 16.5, 16.5, 'Paid');
select pg_temp.person(15, 'Eva Test', pg_temp.u(101), '639170000015');        select pg_temp.loan(15, interval '3 days', 16.5, 0, 'Unpaid', true);
select pg_temp.person(16, 'Fe Refund', pg_temp.u(101), '639170000016');       select pg_temp.loan(16, interval '3 days', 16.5, 0, 'Unpaid', false, true);
select pg_temp.person(17, 'Gil Overdue', pg_temp.u(101), '639170000017');     select pg_temp.loan(17, - interval '2 days');
select pg_temp.person(18, 'Hana Two', pg_temp.u(101), '639170000018');        select pg_temp.loan(18, interval '6 days', 10); select pg_temp.loan(18, interval '4 days', 20);
select pg_temp.person(19, 'Ivy Noloan', pg_temp.u(101), '639170000019');
-- A team-approved claim: joined without the code.
select pg_temp.person(20, 'Jo Claimed', null, '639170000020');                select pg_temp.loan(20, interval '1 day');
insert into public.referral_claims (referral_code_id, matched_user_id, friend_name, friend_facebook_url, status)
values (pg_temp.u(101), pg_temp.u(20), 'Jo', 'https://www.facebook.com/jo.claimed', 'approved');
-- B's and C's friends.
select pg_temp.person(21, 'Kit Bfriend', pg_temp.u(102), '639170000021');     select pg_temp.loan(21, interval '2 days');
select pg_temp.person(31, 'Lia Cfriend', pg_temp.u(103), '639170000031');     select pg_temp.loan(31, interval '2 days');
-- Nobody's friend.
select pg_temp.person(41, 'Max Nobody', null, '639170000041');                select pg_temp.loan(41, interval '2 days');

create temp table a as select app_private.affiliate_due_soon_for(pg_temp.u(1)) as j;
grant select on a to authenticated, anon;

select pg_temp.check('A sees only their own friends due in the next 10 days',
  (select pg_temp.names(j) = 'Ana Cruz,Ben Dizon,Hana Two,Jo Claimed' from a), (select pg_temp.names(j) from a));
select pg_temp.check('soonest first',
  (select j->0->>'full_name' = 'Jo Claimed' and j->1->>'full_name' = 'Ana Cruz' and j->3->>'full_name' = 'Ben Dizon' from a), (select j::text from a));
select pg_temp.check('WhatsApp comes back as digits only',
  (select e->>'whatsapp' = '639170000011' from a, jsonb_array_elements(j) e where e->>'full_name' = 'Ana Cruz'));
select pg_temp.check('a friend with no WhatsApp is still listed, with a null number',
  (select e->'whatsapp' = 'null'::jsonb from a, jsonb_array_elements(j) e where e->>'full_name' = 'Ben Dizon'));
select pg_temp.check('owed is what is left (22 - 5 = 17)',
  (select (e->>'owed')::numeric = 17 from a, jsonb_array_elements(j) e where e->>'full_name' = 'Ben Dizon'));
select pg_temp.check('two loans in the window: one row, both owed, soonest day',
  (select (e->>'owed')::numeric = 30 and (e->>'loans')::int = 2 and (e->>'days_left')::int in (3, 4, 5)
   from a, jsonb_array_elements(j) e where e->>'full_name' = 'Hana Two'), (select j::text from a));
select pg_temp.check('a claimed friend shows the name and Facebook the partner gave',
  (select e->>'first_name' = 'Jo' and e->>'facebook_url' = 'https://www.facebook.com/jo.claimed'
   from a, jsonb_array_elements(j) e where e->>'full_name' = 'Jo Claimed'));
select pg_temp.check('days_left is never negative and due_date is set',
  (select bool_and((e->>'days_left')::int between 0 and 10 and e->>'due_date' ~ '^\d{4}-\d{2}-\d{2}$') from a, jsonb_array_elements(j) e));

-- The overdue list (20261211140000): same people as before, now with the number when the code's switch is on.
select pg_temp.check('overdue: A sees the late friend, with WhatsApp',
  (select j->0->>'full_name' = 'Gil Overdue' and j->0->>'whatsapp' = '639170000017' and jsonb_array_length(j) = 1
   from (select app_private.affiliate_overdue_for(pg_temp.u(1)) j) x), app_private.affiliate_overdue_for(pg_temp.u(1))::text);
select pg_temp.loan(31, - interval '3 days');
select pg_temp.check('overdue: C (switch off) still sees the late friend, but no number',
  (select j->0->>'full_name' = 'Lia Cfriend' and j->0->'whatsapp' = 'null'::jsonb and (j->0->>'days_late')::int >= 1
   from (select app_private.affiliate_overdue_for(pg_temp.u(3)) j) x), app_private.affiliate_overdue_for(pg_temp.u(3))::text);
select pg_temp.check('overdue: B sees nobody else''s late friend', app_private.affiliate_overdue_for(pg_temp.u(2)) = '[]'::jsonb);
select pg_temp.check('overdue: the private function stays closed',
  not has_function_privilege('authenticated', 'app_private.affiliate_overdue_for(uuid)', 'execute')
  and not has_function_privilege('anon', 'app_private.affiliate_overdue_for(uuid)', 'execute'));

select pg_temp.check('B sees only B''s friend', pg_temp.names(app_private.affiliate_due_soon_for(pg_temp.u(2))) = 'Kit Bfriend');
select pg_temp.check('C (switch off) sees nothing', app_private.affiliate_due_soon_for(pg_temp.u(3)) = '[]'::jsonb);
select pg_temp.check('someone with no code sees nothing', app_private.affiliate_due_soon_for(pg_temp.u(41)) = '[]'::jsonb);
select pg_temp.check('null caller sees nothing', app_private.affiliate_due_soon_for(null) = '[]'::jsonb);

-- Turning the switch off empties A's list; turning C's on fills C's.
update public.referral_codes set share_due_contacts = false where code = 'CODEA';
select pg_temp.check('switch off: A sees nothing', app_private.affiliate_due_soon_for(pg_temp.u(1)) = '[]'::jsonb);
select pg_temp.check('switch off: A''s overdue friend loses the number',
  (select j->0->>'full_name' = 'Gil Overdue' and j->0->'whatsapp' = 'null'::jsonb from (select app_private.affiliate_overdue_for(pg_temp.u(1)) j) x));
update public.referral_codes set share_due_contacts = true where code in ('CODEA', 'CODEC');
select pg_temp.check('switch on: C sees C''s friend', pg_temp.names(app_private.affiliate_due_soon_for(pg_temp.u(3))) = 'Lia Cfriend');
update public.referral_codes set share_due_contacts = false where code = 'CODEC';

-- The signed-in wrappers.
select pg_temp.as_user(1);
select pg_temp.check('my_…: A gets A''s list', pg_temp.names(public.my_affiliate_due_soon_friends()) = 'Ana Cruz,Ben Dizon,Hana Two,Jo Claimed');
select pg_temp.as_user(3);
select pg_temp.check('my_…: C gets nothing', public.my_affiliate_due_soon_friends() = '[]'::jsonb);
select pg_temp.as_user(null);
select pg_temp.check('my_…: signed out gets nothing', public.my_affiliate_due_soon_friends() = '[]'::jsonb);

create or replace function pg_temp.admin_try(p_who text) returns text language plpgsql as $$
begin
  return pg_temp.names(public.admin_affiliate_due_soon_friends(p_who));
exception when others then return sqlstate; end $$;
select pg_temp.as_user(2);
select pg_temp.check('admin_…: a partner cannot read another partner''s list', pg_temp.admin_try('@partnera') = '42501', pg_temp.admin_try('@partnera'));
select pg_temp.as_user(90);
select pg_temp.check('admin_…: an admin reads A''s list by @username', pg_temp.admin_try('@PartnerA') = 'Ana Cruz,Ben Dizon,Hana Two,Jo Claimed', pg_temp.admin_try('@PartnerA'));
select pg_temp.check('admin_…: and by id', pg_temp.admin_try(pg_temp.u(2)::text) = 'Kit Bfriend');
select pg_temp.check('admin_…: unknown person', pg_temp.admin_try('@nobodyhere') = 'P0002');

-- Who may call what.
select pg_temp.check('grants: the private function is closed; anon cannot call the public ones',
  not has_function_privilege('authenticated', 'app_private.affiliate_due_soon_for(uuid)', 'execute')
  and not has_function_privilege('anon', 'app_private.affiliate_due_soon_for(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.my_affiliate_due_soon_friends()', 'execute')
  and not has_function_privilege('anon', 'public.admin_affiliate_due_soon_friends(text)', 'execute')
  and has_function_privilege('authenticated', 'public.my_affiliate_due_soon_friends()', 'execute')
  and has_function_privilege('authenticated', 'public.admin_affiliate_due_soon_friends(text)', 'execute'));
select pg_temp.check('the switch is off unless set',
  (select column_default = 'false' and is_nullable = 'NO' from information_schema.columns
   where table_schema = 'public' and table_name = 'referral_codes' and column_name = 'share_due_contacts'));

select * from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- Stand-ins for the live objects the migration reads (minimal, made up).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema if not exists auth;
create schema if not exists app_private;
grant usage on schema auth, app_private to anon, authenticated;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (
  id uuid primary key, username text, display_name text, facebook_name text, facebook_profile_url text, facebook_contact text,
  whatsapp_number text, redeemed_referral_code_id uuid, created_at timestamptz not null default now());
create table public.referral_codes (id uuid primary key, code text not null, owner_user_id uuid);
create table public.referral_claims (
  id uuid primary key default gen_random_uuid(), referral_code_id uuid not null, matched_user_id uuid,
  friend_name text, friend_facebook_url text, status text not null default 'pending');
create table public.loans (
  id uuid primary key default gen_random_uuid(), borrower_user_id uuid, loan_status text, repayment_status text,
  total_repayment_amount numeric, repaid_amount numeric, due_date timestamptz, due_timezone text,
  is_test boolean default false, refunded_at timestamptz);
create table public.admins (user_id uuid primary key);
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable security definer as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid()) $$;
grant execute on function app_private.is_moodeng_admin() to authenticated, anon;
-- Live: the next part's due time for two-part loans, else the end of the due day. Here: the due time itself.
create or replace function app_private.loan_past_due_at(p_loan public.loans) returns timestamptz language sql stable as $$
  select p_loan.due_date $$;
\endif
