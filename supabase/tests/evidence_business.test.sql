-- Behaviour tests for 20261207160000_evidence_business, on ONE throwaway database: this file's stand-ins (the \else
-- block), then 20261207100000_evidence_switches_and_record, 20261207120000_evidence_signup_save, 20261207150000_evidence_followups,
-- then 20261207160000 (twice: it must be safe to re-run), then this file with -v run_tests=1. Expected last line "N/N passed".
-- Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Save as a signed-in person (null = anonymous visitor), through the authenticated role.
create or replace function pg_temp.biz(p_as uuid, p_key text, p_value jsonb) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  r := public.evidence_business_save(p_key, p_value);
  reset role;
  return r;
end $$;
create or replace function pg_temp.row_of(p_user uuid, p_key text) returns public.borrower_evidence language sql as $$
  select * from public.borrower_evidence where user_id = p_user and key = p_key $$;
create or replace function pg_temp.reason(p jsonb) returns text language sql as $$ select p ->> 'reason' $$;
create or replace function pg_temp.ok(p jsonb) returns boolean language sql as $$ select coalesce((p ->> 'ok')::boolean, false) $$;
-- What the server's photo reader writes (service role, source 'system').
create or replace function pg_temp.photo(p_user uuid, p_slot text, p_value jsonb) returns void language sql as $$
  insert into public.borrower_evidence (user_id, claim, key, value, source)
  values (p_user, 'business', 'business:photo:' || p_slot, p_value, 'system')
  on conflict (user_id, key) do update set value = excluded.value, source = 'system' $$;

-- Switches off (the default): nothing is written
select pg_temp.check('off: refused', pg_temp.biz(pg_temp.u(1), 'business:type', '{"type": "food"}') = '{"ok": false, "reason": "off"}'::jsonb);
select pg_temp.check('off: no row', not exists (select 1 from public.borrower_evidence));
select pg_temp.check('signed out: refused', pg_temp.reason(pg_temp.biz(null, 'business:type', '{"type": "food"}')) = 'signed_out');
select pg_temp.sw('evidence_signup', 'on');
select pg_temp.check('sign-up evidence on, business off: refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:type', '{"type": "food"}')) = 'off'
  and not exists (select 1 from public.borrower_evidence));
select pg_temp.sw('evidence_signup', 'off');
select pg_temp.sw('evidence_business', 'on');
select pg_temp.check('business on, sign-up evidence off: refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:type', '{"type": "food"}')) = 'off');
select pg_temp.sw('evidence_signup', 'on');

-- Q-BIZ
select pg_temp.check('an answer before the kind of business refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:ask:plates', '{"n": 40}')) = 'no_type');
select pg_temp.check('permit before the kind refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:permit', '{"permit": "dti"}')) = 'no_type');
select pg_temp.check('type: saved', pg_temp.ok(pg_temp.biz(pg_temp.u(1), 'business:type', '{"type": "food"}'))
  and (select r.claim = 'business' and r.source = 'signup' and r.value = '{"type": "food"}'::jsonb
         and r.pre_screening_id = '00000000-0000-0000-0000-00000000bb02'::uuid
       from pg_temp.row_of(pg_temp.u(1), 'business:type') r));
select pg_temp.check('type: a made-up kind refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:type', '{"type": "casino"}')) = 'bad_value');
select pg_temp.check('type: an extra key refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:type', '{"type": "food", "x": 1}')) = 'bad_value');
select pg_temp.check('type: a number refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:type', '{"type": 3}')) = 'bad_value');
select pg_temp.check('an unknown key refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:story', '{"type": "food"}')) = 'bad_value');
select pg_temp.check('not an object refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:type', '"food"')) = 'bad_value');

-- The questions for food
select pg_temp.check('plates: a number saved', pg_temp.ok(pg_temp.biz(pg_temp.u(1), 'business:ask:plates', '{"n": 40}'))
  and (select r.value = '{"n": 40}'::jsonb from pg_temp.row_of(pg_temp.u(1), 'business:ask:plates') r));
select pg_temp.check('plates: answered again = one row', pg_temp.ok(pg_temp.biz(pg_temp.u(1), 'business:ask:plates', '{"n": 35}'))
  and (select count(*) from public.borrower_evidence where user_id = pg_temp.u(1) and key = 'business:ask:plates') = 1);
select pg_temp.check('plates: not a whole number refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:ask:plates', '{"n": 4.5}')) = 'bad_amount');
select pg_temp.check('plates: below zero refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:ask:plates', '{"n": -1}')) = 'bad_amount');
select pg_temp.check('plates: over 100,000 refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:ask:plates', '{"n": 100001}')) = 'bad_amount');
select pg_temp.check('plates: words refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:ask:plates', '{"n": "40"}')) = 'bad_value');
select pg_temp.check('buy: a tap saved', pg_temp.ok(pg_temp.biz(pg_temp.u(1), 'business:ask:buy', '{"v": "few_days"}')));
select pg_temp.check('buy: an option of another question refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:ask:buy', '{"v": "monthly"}')) = 'bad_option');
select pg_temp.check('buy: "Something else" where the question has none refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:ask:buy', '{"v": "other", "text": "Sometimes"}')) = 'bad_option');
select pg_temp.check('buy: words with a tap refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:ask:buy', '{"v": "daily", "text": "x"}')) = 'bad_option');
select pg_temp.check('another kind''s question refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:ask:restock', '{"v": "weekly"}')) = 'unknown_ask');
select pg_temp.check('a made-up question refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:ask:profit', '{"n": 1}')) = 'unknown_ask');

-- Photos: written by the server only; "I can't" for a photo
select pg_temp.check('a borrower cannot write a photo row', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:photo:0', '{"photo": "menu", "matches_ask": true}')) = 'bad_value'
  and pg_temp.row_of(pg_temp.u(1), 'business:photo:0') is null);
select pg_temp.check('can''t: saved for a person', pg_temp.ok(pg_temp.biz(pg_temp.u(1), 'business:call:3', '{"status": "cant"}'))
  and (select r.value = '{"status": "cant", "shown_in_call_needed": true}'::jsonb from pg_temp.row_of(pg_temp.u(1), 'business:call:3') r));
select pg_temp.check('can''t: a slot past the kind''s photos refused', pg_temp.biz(pg_temp.u(2), 'business:type', '{"type": "stall"}') ->> 'ok' = 'true'
  and pg_temp.reason(pg_temp.biz(pg_temp.u(2), 'business:call:2', '{"status": "cant"}')) = 'bad_value');
select pg_temp.check('can''t: a made-up slot refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:call:9', '{"status": "cant"}')) = 'bad_value');
select pg_temp.check('can''t: a made-up status refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:call:0', '{"status": "read"}')) = 'bad_value');
select pg_temp.check('skip: the cash notebook', pg_temp.ok(pg_temp.biz(pg_temp.u(1), 'business:call:cash', '{"status": "skip"}')));

-- Permit
select pg_temp.check('permit: saved', pg_temp.ok(pg_temp.biz(pg_temp.u(1), 'business:permit', '{"permit": "barangay"}')));
select pg_temp.check('permit: a made-up one refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:permit', '{"permit": "bir"}')) = 'bad_value');
select pg_temp.photo(pg_temp.u(1), 'permit', '{"photo": "permit", "matches_ask": true}');
select pg_temp.check('permit: the same answer again keeps the photo', pg_temp.ok(pg_temp.biz(pg_temp.u(1), 'business:permit', '{"permit": "barangay"}'))
  and (pg_temp.row_of(pg_temp.u(1), 'business:photo:permit')).key is not null);
select pg_temp.check('permit: a different answer clears the photo', pg_temp.ok(pg_temp.biz(pg_temp.u(1), 'business:permit', '{"permit": "none"}'))
  and pg_temp.row_of(pg_temp.u(1), 'business:photo:permit') is null);

-- Online selling: the orders figure comes from the server's photo row, never from the phone
select pg_temp.photo(pg_temp.u(1), '0', '{"photo": "menu", "matches_ask": true}');
select pg_temp.check('the same kind again keeps the answers', pg_temp.ok(pg_temp.biz(pg_temp.u(1), 'business:type', '{"type": "food"}'))
  and (pg_temp.row_of(pg_temp.u(1), 'business:ask:plates')).key is not null and (pg_temp.row_of(pg_temp.u(1), 'business:photo:0')).key is not null);
select pg_temp.check('online: a new kind saved', pg_temp.ok(pg_temp.biz(pg_temp.u(1), 'business:type', '{"type": "online"}')));
select pg_temp.check('online: the old kind''s answers, photos and can''t rows are gone; permit and cash stay',
  not exists (select 1 from public.borrower_evidence where user_id = pg_temp.u(1)
                   and (key like 'business:ask:%' or key in ('business:photo:0', 'business:call:3')))
  and (pg_temp.row_of(pg_temp.u(1), 'business:permit')).key is not null
  and (pg_temp.row_of(pg_temp.u(1), 'business:call:cash')).key is not null);
select pg_temp.check('keep: no photo figure → just their number', pg_temp.ok(pg_temp.biz(pg_temp.u(1), 'business:ask:keep', '{"n": 6000}'))
  and (select r.value = '{"n": 6000}'::jsonb from pg_temp.row_of(pg_temp.u(1), 'business:ask:keep') r));
select pg_temp.check('keep: the phone cannot send the figure', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:ask:keep', '{"n": 6000, "orders_total": 99999}')) = 'bad_value');
select pg_temp.photo(pg_temp.u(1), '1', '{"photo": "orders", "matches_ask": true, "numbers": {"orders_total": 12000}}');
select pg_temp.photo(pg_temp.u(1), '0', '{"photo": "dashboard", "matches_ask": true, "numbers": {"orders_total": 18500}}');
select pg_temp.check('keep: the dashboard''s figure copied in', pg_temp.ok(pg_temp.biz(pg_temp.u(1), 'business:ask:keep', '{"n": 6000}'))
  and (select r.value = '{"n": 6000, "orders_total": 18500, "from_slot": "0"}'::jsonb from pg_temp.row_of(pg_temp.u(1), 'business:ask:keep') r));
-- A borrower-written row that looks like a photo row is never used (source must be 'system').
insert into public.borrower_evidence (user_id, claim, key, value, source) values
  (pg_temp.u(3), 'business', 'business:type', '{"type": "online"}', 'signup'),
  (pg_temp.u(3), 'business', 'business:photo:0', '{"photo": "dashboard", "matches_ask": true, "numbers": {"orders_total": 99999}}', 'signup');
select pg_temp.check('keep: only the server''s photo rows count', pg_temp.ok(pg_temp.biz(pg_temp.u(3), 'business:ask:keep', '{"n": 1000}'))
  and (select r.value = '{"n": 1000}'::jsonb from pg_temp.row_of(pg_temp.u(3), 'business:ask:keep') r));

-- Farming: "Something else" with a short line
select pg_temp.biz(pg_temp.u(5), 'business:type', '{"type": "farm"}');
select pg_temp.check('between: "Something else" keeps their words',
  pg_temp.ok(pg_temp.biz(pg_temp.u(5), 'business:ask:between', '{"v": "other", "text": "  Odd jobs at the port  "}'))
  and (select r.value = '{"v": "other", "text": "Odd jobs at the port"}'::jsonb from pg_temp.row_of(pg_temp.u(5), 'business:ask:between') r));
select pg_temp.check('between: no words refused', pg_temp.reason(pg_temp.biz(pg_temp.u(5), 'business:ask:between', '{"v": "other", "text": "   "}')) = 'bad_text');
select pg_temp.check('between: over 80 characters refused', pg_temp.reason(pg_temp.biz(pg_temp.u(5), 'business:ask:between', jsonb_build_object('v', 'other', 'text', repeat('a', 81)))) = 'bad_text');
select pg_temp.check('between: a tap saved', pg_temp.ok(pg_temp.biz(pg_temp.u(5), 'business:ask:between', '{"v": "savings"}')));
select pg_temp.check('no open pre-screening: saved without one', (select r.pre_screening_id is null from pg_temp.row_of(pg_temp.u(5), 'business:type') r));

-- Test mode and the Indonesia track
select pg_temp.sw('evidence_business', 'test');
select pg_temp.sw('evidence_business_test_user_ids', ' ' || upper(pg_temp.u(2)::text) || ' ');
select pg_temp.check('test mode: not listed refused', pg_temp.reason(pg_temp.biz(pg_temp.u(1), 'business:type', '{"type": "food"}')) = 'off');
select pg_temp.check('test mode: listed saved', pg_temp.ok(pg_temp.biz(pg_temp.u(2), 'business:ask:days', '{"v": "weekends"}')));
select pg_temp.sw('evidence_business', 'on');
select pg_temp.check('Indonesia track refused', pg_temp.reason(pg_temp.biz(pg_temp.u(4), 'business:type', '{"type": "food"}')) = 'off'
  and not exists (select 1 from public.borrower_evidence where user_id = pg_temp.u(4)));

-- A photo sent again clears that photo's rows (and a figure copied from it), nothing else
select pg_temp.biz(pg_temp.u(1), 'business:call:2', '{"status": "cant"}');
select pg_temp.check('a photo read: saved', public.intake_save_read('00000000-0000-0000-0000-00000000bb02', 'biz0', '{"path": "t/intake-biz0-2.jpg"}'));
select pg_temp.check('photo 0 again: its row and the answer copied from it are gone',
  pg_temp.row_of(pg_temp.u(1), 'business:photo:0') is null and pg_temp.row_of(pg_temp.u(1), 'business:ask:keep') is null);
select pg_temp.check('photo 0 again: photo 1, the other can''t rows, the kind and permit stay',
  (pg_temp.row_of(pg_temp.u(1), 'business:photo:1')).key is not null and (pg_temp.row_of(pg_temp.u(1), 'business:call:2')).key is not null
  and (pg_temp.row_of(pg_temp.u(1), 'business:type')).key is not null and (pg_temp.row_of(pg_temp.u(1), 'business:permit')).key is not null);
select pg_temp.check('photo 2 sent: its can''t row goes', public.intake_save_read('00000000-0000-0000-0000-00000000bb02', 'biz2', '{"path": "t/intake-biz2-1.jpg"}')
  and pg_temp.row_of(pg_temp.u(1), 'business:call:2') is null);
select pg_temp.check('cash notebook sent: its skip row goes', public.intake_save_read('00000000-0000-0000-0000-00000000bb02', 'bizc', '{"path": "t/intake-bizc-1.jpg"}')
  and pg_temp.row_of(pg_temp.u(1), 'business:call:cash') is null);
select pg_temp.check('the reads are kept on the pre-screening',
  (select p.intake_reads ? 'biz0' and p.intake_reads ? 'biz2' and p.intake_reads ? 'bizc' from public.pre_screenings p where p.id = '00000000-0000-0000-0000-00000000bb02'));
select pg_temp.check('someone else''s rows stay', (pg_temp.row_of(pg_temp.u(3), 'business:photo:0')).key is not null);
select pg_temp.check('an income card read still works', public.intake_save_read('00000000-0000-0000-0000-00000000bb02', 'proof', '{"path": "t/intake-proof-1.jpg"}'));
do $$ begin
  perform public.intake_save_read('00000000-0000-0000-0000-00000000bb02', 'biz4', '{}');
  perform pg_temp.check('intake_save_read refuses a made-up business card', false);
exception when others then
  perform pg_temp.check('intake_save_read refuses a made-up business card', sqlerrm = 'bad_read');
end $$;
do $$ begin
  perform public.intake_save_read('00000000-0000-0000-0000-00000000bb02', 'biz0', jsonb_build_object('path', repeat('a', 8000)));
  perform pg_temp.check('intake_save_read still refuses a read over 8000', false);
exception when others then
  perform pg_temp.check('intake_save_read still refuses a read over 8000', sqlerrm = 'bad_read');
end $$;

-- Grants
select pg_temp.check('anon cannot save', not has_function_privilege('anon', 'public.evidence_business_save(text, jsonb)', 'execute'));
select pg_temp.check('authenticated can save', has_function_privilege('authenticated', 'public.evidence_business_save(text, jsonb)', 'execute'));
select pg_temp.check('a borrower cannot read the list functions', not has_function_privilege('authenticated', 'app_private.evidence_business_asks()', 'execute'));
select pg_temp.check('a borrower still cannot save a read', not has_function_privilege('authenticated', 'public.intake_save_read(uuid, text, jsonb)', 'execute'));
select pg_temp.check('a borrower still cannot write the table directly', not has_table_privilege('authenticated', 'public.borrower_evidence', 'insert'));

select * from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
\else
-- Stand-ins for Supabase: roles with Supabase's DEFAULT grants, auth.uid() from the JWT claim, the settings table, the
-- users table (with market), pre_screenings (the columns used here) and an admin check. intake_save_read is granted
-- to the service role only, as in 20261129200000.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create schema if not exists auth;
grant usage on schema auth to anon, authenticated;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create schema if not exists app_private;
grant usage on schema app_private to anon, authenticated;
alter default privileges in schema app_private grant all on functions to anon, authenticated;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable as $$
  select coalesce(current_setting('test.admin', true), '') = 'on' $$;
create table public.telegram_bot_settings (key text primary key, value text not null);
revoke all on public.telegram_bot_settings from anon, authenticated;
create table public.users (id uuid primary key, market text);
insert into public.users (id, market) values
  ('00000000-0000-0000-0000-000000000001', null), ('00000000-0000-0000-0000-000000000002', null),
  ('00000000-0000-0000-0000-000000000003', null), ('00000000-0000-0000-0000-000000000004', 'ID'),
  ('00000000-0000-0000-0000-000000000005', null);
create table public.pre_screenings (
  id uuid primary key, user_id uuid, status text not null default 'open', created_at timestamptz not null default now(),
  intake_flow boolean not null default true, intake_reads jsonb);
revoke all on public.pre_screenings from anon, authenticated;
-- Ana Reyes (u1) has an older and a newer open pre-screening; Lito Cruz (u5) has only a sent one.
insert into public.pre_screenings (id, user_id, status, created_at, intake_flow, intake_reads) values
  ('00000000-0000-0000-0000-00000000bb01', '00000000-0000-0000-0000-000000000001', 'open', now() - interval '3 days', true, null),
  ('00000000-0000-0000-0000-00000000bb02', '00000000-0000-0000-0000-000000000001', 'open', now() - interval '1 hour', true, null),
  ('00000000-0000-0000-0000-00000000bb03', '00000000-0000-0000-0000-000000000002', 'open', now(), true, null),
  ('00000000-0000-0000-0000-00000000bb05', '00000000-0000-0000-0000-000000000005', 'sent', now(), true, null);
\endif
