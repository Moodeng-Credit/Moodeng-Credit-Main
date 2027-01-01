-- Tests for 20270102150000_spend_clock.sql. Made-up people only. Run by spend_clock.sh.
-- -v stand_ins=1: the tables it reads and a short stand-in of ads_report that holds the two places the change patches.
\if :{?stand_ins}
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema app_private;
create table public.telegram_bot_settings (key text primary key, value text not null, description text, updated_at timestamptz default now());
create table public.users (id uuid primary key default gen_random_uuid(), created_at timestamptz not null, signup_touched_at timestamptz, messenger_psid text,
  source text default 'unknown', step int default 1, said_no boolean default false, late boolean, signup_campaign text);
create table public.ad_items (id text primary key, name text, campaign_id text, campaign text, updated_at timestamptz default now());
create function app_private.ads_report(p_from date, p_to date) returns jsonb language plpgsql stable as $f$
declare v jsonb;
begin
  with who as materialized (
    select u.id, u.created_at, (u.created_at at time zone 'Asia/Bangkok')::date as day, u.messenger_psid, c.held, c.held_at,
           u.source, u.said_no
      from public.users u cross join lateral (select false as held, null::timestamptz as held_at) c
  ), p as materialized (
    select w.*, u.step, u.late from who w join public.users u on u.id = w.id
  )
  select jsonb_build_object(
    'people', (select count(*) from p),
    -- Who got a loan, and where each of them came from. Newest first.
    'borrowers', coalesce((select jsonb_agg(p.id) from p where p.step >= 6), '[]'::jsonb))
    into v;
  return v;
end;
$f$;
\endif

\if :{?run_tests}
create function pg_temp.is(got text, want text, what text) returns void language plpgsql as $f$
begin
  if got is distinct from want then raise exception 'FAILED %: got %, wanted %', what, coalesce(got, 'null'), coalesce(want, 'null'); end if;
  raise notice 'ok: %', what;
end $f$;
select pg_temp.is((select count(*)::text from regexp_matches(pg_get_functiondef('app_private.ads_report(date, date)'::regprocedure), '20270102150000', 'g')), '2', 'ads_report patched in its two places, once, also after two runs');
select pg_temp.is(app_private.spend_clock_marks()::text, '[{"day": "2027-01-01", "words": "Ads start at 6 pm, not at midnight"}]', 'the first mark is set');

-- 19:30 in the Philippines by the cookie, account a minute later
insert into public.users (created_at, signup_touched_at, source, step, said_no, late) values
  ('2027-01-02 11:31:00+00', '2027-01-02 11:30:00+00', 'ad', 4, false, null),
  -- no cookie: the time of the account, 03:10 in the Philippines
  ('2027-01-02 19:10:00+00', null, 'facebook', 1, true, null),
  -- a cookie from AFTER the account makes no sense: the account's time, 09:00 in the Philippines
  ('2027-01-03 01:00:00+00', '2027-01-03 05:00:00+00', 'other', 6, false, true),
  -- a cookie from two months before: the account's time, 23:59 in the Philippines
  ('2027-01-03 15:59:00+00', '2026-11-01 05:00:00+00', 'unknown', 3, false, false),
  -- the cookie from the evening before, the account in the morning: the cookie's hour, 21
  ('2027-01-04 00:30:00+00', '2027-01-03 13:05:00+00', 'ad', 7, false, false);
select pg_temp.is((app_private.ads_report(null, null) -> 'clock')::text,
  '[[19, "2027-01-02", "ad", 4, false, false], [3, "2027-01-03", "facebook", 1, true, false], [9, "2027-01-03", "other", 6, false, true], [23, "2027-01-03", "unknown", 3, false, false], [21, "2027-01-04", "ad", 7, false, false]]',
  'one row per person: the hour in the Philippines from the cookie, else from the account');
select pg_temp.is((app_private.ads_report(null, null) -> 'people')::text, '5', 'the rest of the report is as it was');
select pg_temp.is((app_private.ads_report(null, null) -> 'clockMarks' -> 0 ->> 'day'), '2027-01-01', 'the marks ride along');

update public.telegram_bot_settings set value = 'not json' where key = 'spend_clock_marks';
select pg_temp.is(app_private.spend_clock_marks()::text, '[]', 'a bad value reads as no marks');
update public.telegram_bot_settings set value = '[{"day":"2027-02-01","words":"Later"},{"day":"soon","words":"x"},{"day":"2027-01-01","words":"  First  "},{"day":"2027-01-05"},7]' where key = 'spend_clock_marks';
select pg_temp.is(app_private.spend_clock_marks()::text, '[{"day": "2027-01-01", "words": "First"}, {"day": "2027-02-01", "words": "Later"}]', 'marks: oldest first, bad ones left out');
delete from public.users;
select pg_temp.is((app_private.ads_report(null, null) -> 'clock')::text, '[]', 'nobody = an empty list, never null');
\endif
