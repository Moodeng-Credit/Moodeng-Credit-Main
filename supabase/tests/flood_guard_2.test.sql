-- Behaviour tests for migration 20261201140500_flood_guard_2.sql: push subscriptions (10 newest devices per
-- account, length caps), creator applications (per-IP / overall caps, video_path cap) and the sweep's
-- unverified-application retention.
--
-- Run against a THROWAWAY Postgres only (never production), e.g. PGlite or:
--   createdb fg2test
--   psql -d fg2test -f supabase/tests/base_lessons.test.sql         -- stand-ins part 1 (roles, users, settings)
--   psql -d fg2test -f supabase/tests/flood_guard.test.sql          -- stand-ins part 2
--   psql -d fg2test -f supabase/tests/flood_guard_2.test.sql        -- stand-ins part 3 (vault, net, storage)
--   psql -d fg2test -f supabase/migrations/20260810000000_web_push_subscriptions.sql
--   psql -d fg2test -f supabase/migrations/20261128070000_creator_applications.sql
--   psql -d fg2test -f supabase/migrations/20261128080000_creator_videos_ai.sql
--   psql -d fg2test -f supabase/migrations/20261130170500_flood_guard.sql
--   psql -d fg2test -f supabase/migrations/20261201140500_flood_guard_2.sql   (twice, to prove that is safe)
--   psql -d fg2test -v run_tests=1 -f supabase/tests/flood_guard_2.test.sql
--
-- Expected final line: "N/N passed". Every person here is made up (numbered ids, example.com, documentation IPs).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(n int) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', case when n is null then '' else pg_temp.u(n)::text end, false); end $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.headers(p text) returns void language sql as $$
  select set_config('request.headers', coalesce(p, ''), false) $$;
-- a new minute for every creator bucket (PGlite runs the file in one transaction: now() does not move)
create or replace function pg_temp.next_minute() returns void language sql as $$
  update app_private.flood_guard_counters set minute_at = now() - interval '2 minutes' where bucket like 'creator_apply%' $$;
create or replace function pg_temp.apply(p_email text) returns text language plpgsql as $$
declare v uuid;
begin
  v := public.creator_apply_start(jsonb_build_object('full_name', 'Test Creator', 'address', '1 Example Street, Example City',
         'phone', '+63 900 000 0000', 'email', p_email, 'tiktok_url', 'https://www.tiktok.com/@example', 'consent', true));
  return case when v is null then 'null id' else 'ok' end;
exception when others then return sqlerrm;
end $$;
create or replace function pg_temp.reg(p_endpoint text, p_p256dh text default null, p_auth text default null,
  p_locale text default 'fil', p_ua text default 'Mozilla/5.0 test') returns uuid language sql as $$
  select public.register_push_subscription(p_endpoint, coalesce(p_p256dh, 'B' || repeat('x', 86)), coalesce(p_auth, repeat('a', 22)), p_locale, p_ua) $$;
create or replace function pg_temp.ep(p text) returns text language sql immutable as $$
  select 'https://fcm.googleapis.com/fcm/send/' || p || ':' || repeat('k', 140) $$;

insert into public.users (id, market) select pg_temp.u(n), 'PH' from generate_series(1, 20) n on conflict (id) do nothing;

-- ════ A. grants, definer, triggers ═════════════════════════════════════════════════════════════════════════
select pg_temp.check('A: anon / authenticated cannot run the new trigger functions or the sweep',
  not has_function_privilege('anon', 'app_private.fg2_creator_applications()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.fg2_push_subscriptions()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.fg2_push_subscriptions_keep()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.flood_guard_sweep()', 'execute')
  and has_function_privilege('service_role', 'app_private.flood_guard_sweep()', 'execute'));
select pg_temp.check('A: the new functions and the sweep are SECURITY DEFINER with an empty search_path',
  (select count(*) = 4 and bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
   from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'app_private' and (p.proname like 'fg2\_%' or p.proname = 'flood_guard_sweep')));
select pg_temp.check('A: triggers on both tables (2 on push_subscriptions, 1 on creator_applications)',
  (select count(*) = 3 from pg_trigger t where not t.tgisinternal and t.tgname in ('flood_guard_2', 'flood_guard_2_keep')),
  (select string_agg(tgrelid::regclass::text || ':' || tgname, ' ') from pg_trigger where tgname like 'flood_guard_2%'));

-- ════ P. push subscriptions ════════════════════════════════════════════════════════════════════════════════
set role authenticated;
-- P1. the app re-syncs on every mount: the same endpoint 50 times = one row, the same id every time
select pg_temp.as_user(1);
create temp table p1 as select pg_temp.reg(pg_temp.ep('one')) as id from generate_series(1, 50);
-- P2. ten devices, then an eleventh
select pg_temp.as_user(2);
select pg_temp.reg(pg_temp.ep('two-' || i)) from generate_series(1, 10) i;
reset role;
update public.push_subscriptions set last_seen_at = now() - interval '1 minute' * (100 - split_part(split_part(endpoint, 'two-', 2), ':', 1)::int)
 where user_id = pg_temp.u(2);   -- two-1 is the oldest, two-10 the newest
set role authenticated;
select pg_temp.as_user(2);
create temp table p2 as select pg_temp.reg(pg_temp.ep('two-11')) as id;
reset role;
select pg_temp.check('P1: the same endpoint 50 times -> 1 row and the same non-null id every time',
  (select count(distinct id) = 1 and count(*) = 50 and bool_and(id is not null) from p1)
  and (select count(*) = 1 from public.push_subscriptions where user_id = pg_temp.u(1)));
select pg_temp.check('P2: an 11th device -> 10 kept, the oldest (two-1) gone, the new one (two-11) kept',
  (select id is not null from p2)
  and (select count(*) = 10 from public.push_subscriptions where user_id = pg_temp.u(2))
  and not exists (select 1 from public.push_subscriptions where endpoint = pg_temp.ep('two-1'))
  and exists (select 1 from public.push_subscriptions where endpoint = pg_temp.ep('two-11'))
  and exists (select 1 from public.push_subscriptions where endpoint = pg_temp.ep('two-2')),
  (select string_agg(split_part(endpoint, ':', 2), ' ') from public.push_subscriptions where user_id = pg_temp.u(2)));
-- P3. re-registering a device the account already has (10 rows) removes nothing
set role authenticated;
select pg_temp.as_user(2);
create temp table p3 as select pg_temp.reg(pg_temp.ep('two-2'), p_locale => 'id') as id;
reset role;
select pg_temp.check('P3: re-register at 10 devices -> still the same 10, row refreshed (locale), id returned',
  (select id is not null from p3)
  and (select count(*) = 10 from public.push_subscriptions where user_id = pg_temp.u(2))
  and (select locale = 'id' and last_seen_at = now() from public.push_subscriptions where endpoint = pg_temp.ep('two-2')));
-- P4. 1,000 direct inserts (the INSERT policy) from one account
set role authenticated;
select pg_temp.as_user(3);
do $$ begin for i in 1..1000 loop
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (auth.uid(), 'https://push.example.com/' || i, 'p', 'a');
end loop; end $$;
reset role;
select pg_temp.check('P4: 1,000 direct inserts -> 10 rows, the last one kept',
  (select count(*) = 10 from public.push_subscriptions where user_id = pg_temp.u(3))
  and exists (select 1 from public.push_subscriptions where endpoint = 'https://push.example.com/1000'));
-- P5. a shared phone: account 4 takes over account 2's device
set role authenticated;
select pg_temp.as_user(4);
select pg_temp.reg(pg_temp.ep('two-11'));
reset role;
select pg_temp.check('P5: endpoint handover still works (2 -> 9 devices, 4 -> 1), other accounts untouched',
  (select count(*) = 9 from public.push_subscriptions where user_id = pg_temp.u(2))
  and (select count(*) = 1 from public.push_subscriptions where user_id = pg_temp.u(4) and endpoint = pg_temp.ep('two-11'))
  and (select count(*) = 1 from public.push_subscriptions where user_id = pg_temp.u(1)));
-- P6. lengths
set role authenticated;
select pg_temp.as_user(5);
create temp table p6 as select
  pg_temp.reg('https://e.example/' || repeat('e', 2031)) as too_long_endpoint,           -- 2,049 bytes
  pg_temp.reg(pg_temp.ep('five-a'), p_p256dh => repeat('p', 257)) as too_long_p256dh,
  pg_temp.reg(pg_temp.ep('five-b'), p_auth => repeat('a', 129)) as too_long_auth,
  pg_temp.reg('https://e.example/' || repeat('f', 2030)) as max_endpoint,                -- 2,048 bytes
  pg_temp.reg('https://wns2-par02p.notify.windows.com/w/?token=' || repeat('W', 700), p_ua => repeat('u', 5000), p_locale => repeat('l', 100)) as real_wns;
reset role;
select pg_temp.check('P6: endpoint > 2,048 / p256dh > 256 / auth > 128 -> skipped (NULL, no error, no row)',
  (select too_long_endpoint is null and too_long_p256dh is null and too_long_auth is null from p6)
  and (select count(*) = 2 from public.push_subscriptions where user_id = pg_temp.u(5)),
  (select string_agg(octet_length(endpoint)::text, ' ') from public.push_subscriptions where user_id = pg_temp.u(5)));
select pg_temp.check('P6: a 2,048-byte endpoint and a long Windows endpoint are kept; user_agent cut to 512, locale to 16',
  (select max_endpoint is not null and real_wns is not null from p6)
  and (select octet_length(user_agent) = 512 and octet_length(locale) = 16 from public.push_subscriptions where endpoint like 'https://wns2%'));
-- P7. updates: the service role's bookkeeping always lands, even on an old over-long row; an owner cannot
--     grow a row past the caps
alter table public.push_subscriptions disable trigger flood_guard_2;
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (pg_temp.u(6), 'https://legacy.example/1', repeat('p', 1000), 'a');
alter table public.push_subscriptions enable trigger flood_guard_2;
update public.push_subscriptions set last_success_at = now(), failure_count = 0 where user_id = pg_temp.u(6);
set role authenticated;
select pg_temp.as_user(1);
update public.push_subscriptions set endpoint = 'https://e.example/' || repeat('g', 2100) where user_id = pg_temp.u(1);
update public.push_subscriptions set p256dh = 'B' || repeat('y', 86) where user_id = pg_temp.u(1);
reset role;
select pg_temp.check('P7: last_success_at lands on a legacy over-long row; an over-long endpoint update is skipped, a normal one lands',
  (select last_success_at is not null from public.push_subscriptions where user_id = pg_temp.u(6))
  and (select endpoint = pg_temp.ep('one') and p256dh = 'B' || repeat('y', 86) from public.push_subscriptions where user_id = pg_temp.u(1)));

-- ════ C. creator applications ══════════════════════════════════════════════════════════════════════════════
set role anon;
select pg_temp.headers('{"cf-connecting-ip":"203.0.113.7","x-forwarded-for":"203.0.113.7, 10.0.0.1"}');
create temp table c1 (i int, st text);
grant all on c1 to anon;
-- C1. one address: 5 in a minute, then the 6th refused
insert into c1 select i, pg_temp.apply('ip7-' || i || '@example.com') from generate_series(1, 6) i;
reset role;
select pg_temp.check('C1: one IP, one minute: 5 accepted, the 6th refused with creator_too_many',
  (select array_agg(st order by i) = array['ok', 'ok', 'ok', 'ok', 'ok', 'creator_too_many'] from c1)
  and (select count(*) = 5 from public.creator_applications where email like 'ip7-%'),
  (select string_agg(st, ',' order by i) from c1));
-- C2. over many minutes the same address gets 20 a day
do $$ begin for i in 7..30 loop
  perform pg_temp.next_minute();
  set local role anon;
  insert into c1 values (i, pg_temp.apply('ip7-' || i || '@example.com'));
  reset role;
end loop; end $$;
select pg_temp.check('C2: one IP: 20 a day, then refused; refused tries leave no row',
  (select count(*) = 20 from public.creator_applications where email like 'ip7-%')
  and (select count(*) filter (where st = 'ok') = 20 and count(*) filter (where st = 'creator_too_many') = 10 from c1)
  and not exists (select 1 from public.creator_applications where email = 'ip7-30@example.com'),
  (select string_agg(st, ',' order by i) from c1));
-- C3. another address is unaffected; x-forwarded-for's first entry is the client
select pg_temp.next_minute();
create temp table c3 (k text, st text);
grant all on c3 to anon;
set role anon;
select pg_temp.headers('{"x-forwarded-for":"198.51.100.9, 10.0.0.1"}');
insert into c3 values ('other_ip', pg_temp.apply('other-1@example.com'));
select pg_temp.headers('{"x-forwarded-for":"203.0.113.7, 10.0.0.2"}');
insert into c3 values ('same_ip_via_xff', pg_temp.apply('other-2@example.com'));
select pg_temp.headers('');
insert into c3 values ('no_headers', pg_temp.apply('noip-1@example.com'));
select pg_temp.headers('not json');
insert into c3 values ('bad_headers', pg_temp.apply('noip-2@example.com'));
reset role;
select pg_temp.check('C3: another IP passes; the first x-forwarded-for entry counts; no / bad headers still pass',
  (select jsonb_object_agg(k, st) = '{"other_ip":"ok","same_ip_via_xff":"creator_too_many","no_headers":"ok","bad_headers":"ok"}'::jsonb from c3),
  (select jsonb_object_agg(k, st)::text from c3));
-- C4. everyone together: 300 a day
update app_private.flood_guard_counters set day_n = 300 where subject = md5('creator_apply:all')::uuid;
set role anon;
select pg_temp.headers('{"cf-connecting-ip":"192.0.2.44"}');
create temp table c4 as select pg_temp.apply('all-1@example.com') as at_cap;
reset role;
update app_private.flood_guard_counters set day_n = 10 where subject = md5('creator_apply:all')::uuid;
select pg_temp.next_minute();
set role anon;
insert into c4 select pg_temp.apply('all-2@example.com');
reset role;
select pg_temp.check('C4: overall 300 a day reached -> refused; under it -> accepted',
  (select array_agg(at_cap) = array['creator_too_many', 'ok'] from c4),
  (select string_agg(at_cap, ',') from c4));
-- C5. the rest of the flow is unchanged: code -> number; long text still cut by creator_apply_start
create temp table c5 as select id from public.creator_applications where email = 'other-1@example.com';
update public.creator_applications set code_hash = private.creator_app_hash(id, '123456'), code_expires_at = now() + interval '10 minutes'
 where id = (select id from c5);
grant select on c5 to anon;
set role anon;
create temp table c5r as select public.creator_apply_verify((select id from c5), '123456') as num;
reset role;
select pg_temp.check('C5: the right code still gives an application number and status pending',
  (select num ~ '^MDG-\d{4}-\d{4}$' from c5r)
  and (select status = 'pending' from public.creator_applications where id = (select id from c5)),
  (select num from c5r));
-- C6. video_path: the page's own path lands; an over-long one is ignored
insert into storage.objects (bucket_id, name) select 'creator-videos', a.id || '/' || repeat('v', 400) || '.mp4' from public.creator_applications a where a.email = 'all-2@example.com';
insert into storage.objects (bucket_id, name) select 'creator-videos', a.id || '/why-' || gen_random_uuid() || '.mp4' from public.creator_applications a where a.email = 'all-2@example.com';
create temp table c6 as select a.id, (select o.name from storage.objects o where o.name like a.id || '/v%') as long_path,
  (select o.name from storage.objects o where o.name like a.id || '/why-%') as short_path
  from public.creator_applications a where a.email = 'all-2@example.com';
grant select on c6 to anon;
set role anon;
select public.creator_apply_attach_video((select id from c6), (select long_path from c6));
reset role;
create temp table c6a as select video_path from public.creator_applications where id = (select id from c6);
set role anon;
select public.creator_apply_attach_video((select id from c6), (select short_path from c6));
reset role;
select pg_temp.check('C6: an over-long video_path is ignored, the normal one lands',
  (select video_path is null from c6a)
  and (select video_path = (select short_path from c6) from public.creator_applications where id = (select id from c6)));

-- ════ S. retention sweep ═══════════════════════════════════════════════════════════════════════════════════
alter table public.creator_applications disable trigger flood_guard_2;
insert into public.creator_applications (full_name, address, phone, email, consent_at, status, app_number, video_path, created_at) values
  ('Old Unverified', '1 Example Street', '+63 900 000 0001', 'old-unv@example.com', now(), 'unverified', null, null, now() - interval '31 days'),
  ('Old Unverified Clip', '1 Example Street', '+63 900 000 0002', 'old-clip@example.com', now(), 'unverified', null, 'x/why.mp4', now() - interval '45 days'),
  ('Recent Unverified', '1 Example Street', '+63 900 000 0003', 'new-unv@example.com', now(), 'unverified', null, null, now() - interval '29 days'),
  ('Old Pending', '1 Example Street', '+63 900 000 0004', 'old-pend@example.com', now(), 'pending', 'MDG-2026-0001', null, now() - interval '400 days'),
  ('Old Approved', '1 Example Street', '+63 900 000 0005', 'old-appr@example.com', now(), 'approved', 'MDG-2026-0002', null, now() - interval '400 days'),
  ('Old Rejected', '1 Example Street', '+63 900 000 0006', 'old-rej@example.com', now(), 'rejected', 'MDG-2026-0003', null, now() - interval '400 days');
alter table public.creator_applications enable trigger flood_guard_2;
create temp table s0 as select app_private.flood_guard_sweep() as r;
select pg_temp.check('S: owner switch off (the default) -> no creator rows deleted',
  (select r ->> 'existing_tables' = 'off' and not (r ? 'creator_applications_unverified') from s0)
  and (select count(*) = 6 from public.creator_applications where email like 'old-%' or email = 'new-unv@example.com'),
  (select r::text from s0));
update public.telegram_bot_settings set value = 'on' where key = 'flood_guard_sweep_existing';
create temp table s1 as select app_private.flood_guard_sweep() as r;
select pg_temp.check('S: switch on -> the 2 unverified rows older than 30 days are deleted, no errors',
  (select (r ->> 'creator_applications_unverified')::int = 2
          and not exists (select 1 from jsonb_object_keys(r) k where k like '%error') from s1),
  (select r::text from s1));
select pg_temp.check('S: kept = recent unverified, old pending / approved / rejected, and every application from today',
  (select array_agg(status order by email) = array['unverified', 'approved', 'pending', 'rejected']
   from public.creator_applications where email like 'old-%' or email = 'new-unv@example.com')
  and (select count(*) = 24 from public.creator_applications where created_at = now()),
  (select string_agg(email || ':' || status, ' ' order by email) from public.creator_applications where email like 'old-%' or email like 'new-%'));
select pg_temp.check('S: a second sweep finds nothing more',
  (select (app_private.flood_guard_sweep() ->> 'creator_applications_unverified')::int = 0));

select name, ok, detail from results where not ok;
select (count(*) filter (where ok)) || '/' || count(*) || ' passed' as summary from results;
\else
-- ── part 3 of the stand-ins (run base_lessons.test.sql's part 1 and flood_guard.test.sql's part 2 first) ──
create schema if not exists vault;
create table if not exists vault.decrypted_secrets (name text primary key, decrypted_secret text);
create schema if not exists net;
create or replace function net.http_post(url text, headers jsonb default '{}'::jsonb, body jsonb default '{}'::jsonb,
  timeout_milliseconds integer default 5000) returns bigint language sql as $$ select 1::bigint $$;
create schema if not exists storage;
create table if not exists storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid,
  created_at timestamptz not null default now());
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:greatest(array_length(string_to_array(name, '/'), 1) - 1, 0)] $$;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable as $$ select false $$;
grant usage on schema app_private, storage to anon, authenticated;
\endif
