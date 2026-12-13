-- Behaviour tests for 20261213200000_gambling_merchants_george_list, on ONE throwaway database:
--   createdb x && psql -d x -f supabase/tests/gambling_merchants_george_list.test.sql
-- It runs the migration itself (\ir) in each case. Expected last line "N/N passed".
\set ON_ERROR_STOP 1
create table if not exists public.telegram_bot_settings (key text primary key, value text not null, description text, updated_at timestamptz not null default now());
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;

-- 1. No row: nothing is created.
delete from public.telegram_bot_settings;
\ir ../migrations/20261213200000_gambling_merchants_george_list.sql
select pg_temp.check('absent row stays absent', not exists (select 1 from public.telegram_bot_settings where key = 'gambling_merchants'));

-- 2. A list with some of them: only the missing ones appended, in order; a second run changes nothing.
insert into public.telegram_bot_settings (key, value) values ('gambling_merchants', '["Bingo Plus","OK Bet","Nustar Online","PlayZone"]');
\ir ../migrations/20261213200000_gambling_merchants_george_list.sql
select pg_temp.check('missing ones appended, no duplicate',
  (select value::jsonb from public.telegram_bot_settings where key = 'gambling_merchants')
    = '["Bingo Plus","OK Bet","Nustar Online","PlayZone","NuStar","ArionPlay","Solaire Online","Game Zone","Gamemaster","Play Zone","PT Gaming","Playtime","Pinduoduo","Playmate"]'::jsonb,
  (select value from public.telegram_bot_settings where key = 'gambling_merchants'));
update public.telegram_bot_settings set updated_at = '2026-01-01' where key = 'gambling_merchants';
\ir ../migrations/20261213200000_gambling_merchants_george_list.sql
select pg_temp.check('second run: row untouched',
  (select updated_at = '2026-01-01' and jsonb_array_length(value::jsonb) = 14 from public.telegram_bot_settings where key = 'gambling_merchants'));

-- 3. Not JSON, or JSON but not a list: left exactly as it is.
update public.telegram_bot_settings set value = 'BingoPlus, OKBet' where key = 'gambling_merchants';
\ir ../migrations/20261213200000_gambling_merchants_george_list.sql
select pg_temp.check('not JSON: untouched', (select value from public.telegram_bot_settings where key = 'gambling_merchants') = 'BingoPlus, OKBet');
update public.telegram_bot_settings set value = '{"a":1}' where key = 'gambling_merchants';
\ir ../migrations/20261213200000_gambling_merchants_george_list.sql
select pg_temp.check('not a list: untouched', (select value from public.telegram_bot_settings where key = 'gambling_merchants') = '{"a":1}');

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
