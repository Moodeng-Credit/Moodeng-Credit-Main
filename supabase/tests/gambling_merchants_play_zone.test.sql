-- Behaviour tests for 20261213120000_gambling_merchants_play_zone, on ONE throwaway database:
--   createdb x && psql -d x -f supabase/tests/gambling_merchants_play_zone.test.sql
-- It runs the migration itself (\ir) in each case. Expected last line "N/N passed".
\set ON_ERROR_STOP 1
create table if not exists public.telegram_bot_settings (key text primary key, value text not null, description text, updated_at timestamptz not null default now());
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;

-- 1. No row: nothing is created.
delete from public.telegram_bot_settings;
\ir ../migrations/20261213120000_gambling_merchants_play_zone.sql
select pg_temp.check('absent row stays absent', not exists (select 1 from public.telegram_bot_settings where key = 'gambling_merchants'));

-- 2. A list without them: appended at the end, existing entries and order kept; a second run changes nothing.
insert into public.telegram_bot_settings (key, value) values ('gambling_merchants', '["BingoPlus","Casino Plus","GameZone"]');
\ir ../migrations/20261213120000_gambling_merchants_play_zone.sql
select pg_temp.check('appended in order',
  (select value::jsonb from public.telegram_bot_settings where key = 'gambling_merchants')
    = '["BingoPlus","Casino Plus","GameZone","Play Zone","PlayZone","PT Gaming"]'::jsonb,
  (select value from public.telegram_bot_settings where key = 'gambling_merchants'));
update public.telegram_bot_settings set updated_at = '2026-01-01' where key = 'gambling_merchants';
\ir ../migrations/20261213120000_gambling_merchants_play_zone.sql
select pg_temp.check('second run: same list, row untouched',
  (select value::jsonb = '["BingoPlus","Casino Plus","GameZone","Play Zone","PlayZone","PT Gaming"]'::jsonb and updated_at = '2026-01-01'
     from public.telegram_bot_settings where key = 'gambling_merchants'));

-- 3. One already there (the team added it): only the other two are added, no duplicate.
update public.telegram_bot_settings set value = '["PT Gaming","OKBet"]' where key = 'gambling_merchants';
\ir ../migrations/20261213120000_gambling_merchants_play_zone.sql
select pg_temp.check('no duplicate',
  (select value::jsonb from public.telegram_bot_settings where key = 'gambling_merchants') = '["PT Gaming","OKBet","Play Zone","PlayZone"]'::jsonb);

-- 4. Not JSON, or JSON but not a list: left exactly as it is.
update public.telegram_bot_settings set value = 'BingoPlus, OKBet' where key = 'gambling_merchants';
\ir ../migrations/20261213120000_gambling_merchants_play_zone.sql
select pg_temp.check('not JSON: untouched', (select value from public.telegram_bot_settings where key = 'gambling_merchants') = 'BingoPlus, OKBet');
update public.telegram_bot_settings set value = '{"a":1}' where key = 'gambling_merchants';
\ir ../migrations/20261213120000_gambling_merchants_play_zone.sql
select pg_temp.check('not a list: untouched', (select value from public.telegram_bot_settings where key = 'gambling_merchants') = '{"a":1}');

select name, ok, detail from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
