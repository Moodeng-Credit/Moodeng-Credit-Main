-- Behaviour tests for 20261213230000_gambling_merchants_drop_pinduoduo, on ONE throwaway database:
--   createdb x && psql -d x -f supabase/tests/gambling_merchants_drop_pinduoduo.test.sql
-- Expected last line "N/N passed".
\set ON_ERROR_STOP 1
create table if not exists public.telegram_bot_settings (key text primary key, value text not null, description text, updated_at timestamptz not null default now());
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;

delete from public.telegram_bot_settings;
\ir ../migrations/20261213230000_gambling_merchants_drop_pinduoduo.sql
select pg_temp.check('absent row stays absent', not exists (select 1 from public.telegram_bot_settings where key = 'gambling_merchants'));

insert into public.telegram_bot_settings (key, value) values ('gambling_merchants', '["BingoPlus","Pinduoduo","OKBet","PINDUODUO","Playmate"]');
\ir ../migrations/20261213230000_gambling_merchants_drop_pinduoduo.sql
select pg_temp.check('removed, order kept',
  (select value::jsonb from public.telegram_bot_settings where key = 'gambling_merchants') = '["BingoPlus","OKBet","Playmate"]'::jsonb,
  (select value from public.telegram_bot_settings where key = 'gambling_merchants'));
update public.telegram_bot_settings set updated_at = '2026-01-01' where key = 'gambling_merchants';
\ir ../migrations/20261213230000_gambling_merchants_drop_pinduoduo.sql
select pg_temp.check('second run: row untouched', (select updated_at = '2026-01-01' from public.telegram_bot_settings where key = 'gambling_merchants'));

update public.telegram_bot_settings set value = 'Pinduoduo, OKBet' where key = 'gambling_merchants';
\ir ../migrations/20261213230000_gambling_merchants_drop_pinduoduo.sql
select pg_temp.check('not JSON: untouched', (select value from public.telegram_bot_settings where key = 'gambling_merchants') = 'Pinduoduo, OKBet');

select name, ok, detail from results where not ok;
select (select count(*) filter (where ok) from results) || '/' || (select count(*) from results) || ' passed' as summary;
