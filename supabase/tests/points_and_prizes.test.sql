-- Behaviour tests for 20270102130000_points_and_prizes.sql, on ONE throwaway local database. Never against production.
-- The REAL ledger, races, Morning Rush and wardrobe stand under it. Order (M = supabase/migrations; fn FILE NAME = that
-- function's own text, from "create or replace function app_private.NAME" to its closing line):
--   1. this file (no variables)                                                     the stand-ins for what is older
--   2. sed -n '/^-- ── settings ──/,/^-- ── rewards that replace vouchers/p' M/20261130150500_pandesal_economy_ledger.sql
--   3. M/20261130152000_pandesal_economy_games.sql
--   4. fn M/20261130153000_pandesal_economy_hub.sql for pe_day pe_week play_days_week feed_streak_at
--   5. fn M/20261201190000_daily_pandesal_loop.sql for daily_defaults daily_cfg daily_active_days
--   6. M/20261201203000_moodeng_wardrobe.sql, M/20270101200000_moodengs_room.sql, M/20270102100000_morning_rush.sql
--   7. M/20270102130000_points_and_prizes.sql                                       once and twice
--   8. this file with -v run_tests=1                                                expected final line: "N/N passed"
-- Everyone here is made up. Clocks are passed in.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (id serial, name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.k(n int) returns uuid language sql immutable as $$
  select ('22222222-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.bal(n int) returns int language sql as $$ select (app_private.pandesal_balance(pg_temp.u(n)) / 1000000)::int $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.room(n int, p_at timestamptz) returns jsonb language sql as $$ select app_private.wardrobe_at(pg_temp.u(n), p_at)->'room' $$;
create or replace function pg_temp.thing(n int, p_id text, p_at timestamptz) returns jsonb language sql as $$
  select i from jsonb_array_elements(pg_temp.room(n, p_at)) i where i->>'id' = p_id $$;
create or replace function pg_temp.buy(n int, p_id text, p_key int, p_at timestamptz) returns jsonb language sql as $$
  select app_private.wardrobe_buy_at(pg_temp.u(n), p_id, pg_temp.k(p_key), p_at) $$;
create or replace function pg_temp.star(n int, p_level int, p_parts int default 1) returns void language sql as $$
  insert into public.rush_earned (user_id, level, part, amount) select pg_temp.u(n), p_level, g, 1 from generate_series(1, p_parts) g $$;
create or replace function pg_temp.race(n int, p_day date, p_place int, p_status text default 'done') returns void language sql as $$
  insert into public.game_plays (user_id, game, play_day, started_at, seed, duration_s, rivals, status, place)
  values (pg_temp.u(n), 'tug', p_day, (p_day + time '09:00') at time zone 'Asia/Manila', 1, 8, '[]', p_status, p_place) $$;
create or replace function pg_temp.week(n int, p_at timestamptz) returns jsonb language sql as $$ select app_private.today_week(pg_temp.u(n), p_at) $$;
\set jan '''2027-01-10 08:00+08'''
\set feb '''2027-02-01 00:00+08'''

insert into public.users (id, loan_access_status) select pg_temp.u(n), 'approved' from generate_series(1, 9) n;
insert into public.user_trust_points (user_id, points_total) select pg_temp.u(n), 60000000 from generate_series(1, 9) n;
select pg_temp.sw('pandesal_spend', 'on'), pg_temp.sw('games', 'on'), pg_temp.sw('hub', 'on'), pg_temp.sw('rush', 'on');

-- ── the catalogue ──
select pg_temp.check('22 room things: ten of before, eight new, one of the month, three gifts; eight outfits untouched',
  (select count(*) = 22 and count(*) filter (where gift_level is not null) = 3 and count(*) filter (where sale_to is not null) = 1
     from public.wardrobe_items where place = 'room') and (select count(*) = 8 and bool_and(gift_level is null and sale_from is null) from public.wardrobe_items where place = 'wear'));
select pg_temp.check('wardrobe off: off, as before', app_private.wardrobe_at(pg_temp.u(1), :jan) = '{"ok": false, "reason": "off"}');
select pg_temp.sw('wardrobe', 'on');
select pg_temp.check('the order: by price, the gifts last by level',
  (select array_agg(i->>'id' order by n) from jsonb_array_elements(pg_temp.room(1, :jan)) with ordinality r(i, n))
   = array['wateringcan','mat','sampaguita','plant','cushion','curtains','fruits','clock','fan','lights','radio','guitar','capiz','kitten','rattan','alkansya','painting','sewing','fishbowl','breadbasket','pugon','goldpin'],
  pg_temp.room(1, :jan)::text);
select pg_temp.check('an old thing reads exactly as before', pg_temp.thing(1, 'mat', :jan) = '{"id": "mat", "price": 8, "owned": false}');
select pg_temp.check('"items" still only the outfits', (select jsonb_array_length(app_private.wardrobe_at(pg_temp.u(1), :jan)->'items')) = 8);

-- ── the sale window ──
select pg_temp.check('in January: there, with its last day', pg_temp.thing(1, 'fruits', :jan) = '{"id": "fruits", "price": 15, "owned": false, "until": "2027-01-31"}');
select pg_temp.check('the edges, in Manila days', pg_temp.thing(1, 'fruits', '2026-12-31 23:59+08') is null and pg_temp.thing(1, 'fruits', '2027-01-01 00:00+08') is not null
  and pg_temp.thing(1, 'fruits', '2027-01-31 23:59+08') is not null and pg_temp.thing(1, 'fruits', :feb) is null);
select pg_temp.check('buy outside its days: refused, nothing taken', pg_temp.buy(1, 'fruits', 1, :feb) = '{"ok": false, "reason": "unknown_item"}' and pg_temp.bal(1) = 60);
create temp table f as select pg_temp.buy(1, 'fruits', 2, '2027-01-31 23:59+08') as r;
select pg_temp.check('buy inside its days: 60 -> 45', (select (r->>'to_spend')::int = 45 from f) and pg_temp.bal(1) = 45, (select r::text from f));
select pg_temp.check('hers stays hers in February, and nobody else sees it',
  (pg_temp.thing(1, 'fruits', :feb)->>'owned')::boolean and pg_temp.thing(2, 'fruits', :feb) is null);
select pg_temp.check('the lost answer of that purchase, asked again in February: repeat, nothing taken',
  (pg_temp.buy(1, 'fruits', 2, :feb)->>'repeat')::boolean and pg_temp.bal(1) = 45);

-- ── buying as before ──
select pg_temp.check('a new thing: 45 -> 39', (pg_temp.buy(1, 'wateringcan', 3, :jan)->>'to_spend')::int = 39);
select pg_temp.check('owned / short / unknown: as before, nothing taken', pg_temp.buy(1, 'wateringcan', 4, :jan)->>'reason' = 'owned'
  and pg_temp.buy(1, 'sewing', 5, :jan) = '{"ok": false, "reason": "short", "need": 1}' and pg_temp.buy(1, 'sofa', 6, :jan)->>'reason' = 'unknown_item' and pg_temp.bal(1) = 39);
select pg_temp.check('an outfit still can be bought and worn, a new room thing cannot be worn', (pg_temp.buy(1, 'salakot', 7, :jan)->>'ok')::boolean
  and app_private.wardrobe_wear_at(pg_temp.u(1), 'salakot', :jan)->>'worn' = 'salakot' and app_private.wardrobe_wear_at(pg_temp.u(1), 'wateringcan', :jan)->>'reason' = 'not_owned');

-- ── gifts ──
select pg_temp.check('a gift before its star: no price, its level, not hers', pg_temp.thing(2, 'breadbasket', :jan) = '{"id": "breadbasket", "price": null, "owned": false, "gift": 10}');
select pg_temp.check('a gift can never be bought', pg_temp.buy(2, 'breadbasket', 8, :jan)->>'reason' = 'unknown_item' and pg_temp.bal(2) = 60);
select pg_temp.star(2, 9, 3);
select pg_temp.check('a star on level 9 gives nothing', not (pg_temp.thing(2, 'breadbasket', :jan)->>'owned')::boolean);
create temp table g as select app_private.rush_start_at(pg_temp.u(2), 10, false, 'x', :jan, 7) as s;
create temp table g2 as select app_private.rush_finish_at(pg_temp.u(2), (s->>'run')::uuid, 23, 0, null, :jan::timestamptz + interval '70 seconds') as r from g;
select pg_temp.check('clearing level 10: the basket is hers, the finish answers and pays as before', (pg_temp.thing(2, 'breadbasket', :jan)->>'owned')::boolean
  and (select r - 'left_today' - 'to_spend' = '{"ok": true, "stars": 3, "served": 23, "n": 23, "new_stars": 3, "paid": 6, "owed": 0}' from g2)
  and not (pg_temp.thing(2, 'pugon', :jan)->>'owned')::boolean and not exists (select 1 from public.wardrobe_owned where user_id = pg_temp.u(2)), (select r::text from g2));
select pg_temp.check('for her only', not (pg_temp.thing(3, 'breadbasket', :jan)->>'owned')::boolean);
select pg_temp.sw('rush', 'off');
select pg_temp.check('Morning Rush off: hers stays, the ones she cannot earn are not promised', (pg_temp.thing(2, 'breadbasket', :jan)->>'owned')::boolean
  and pg_temp.thing(2, 'pugon', :jan) is null and pg_temp.thing(3, 'breadbasket', :jan) is null);
select pg_temp.check('prizes with Morning Rush off: no stars for who has none, the count for who has', app_private.play_prizes_at(pg_temp.u(3)) = '{"ok": true, "stars": null, "wins": 0}'
  and (app_private.play_prizes_at(pg_temp.u(2))->>'stars')::int = 6);
select pg_temp.sw('rush', 'on');

-- ── earned by playing ──
select pg_temp.race(3, '2027-01-02', 1), pg_temp.race(3, '2027-01-02', 1), pg_temp.race(3, '2027-01-03', 2), pg_temp.race(3, '2027-01-03', 1, 'rejected'), pg_temp.race(4, '2027-01-03', 1);
select pg_temp.star(3, 1, 3), pg_temp.star(3, 2, 2);
insert into public.rush_earned (user_id, day, part, amount) values (pg_temp.u(3), '2027-01-03', 1, 1);
select pg_temp.check('level stars only (never the day''s rush), finished first places only', app_private.play_prizes_at(pg_temp.u(3)) = '{"ok": true, "stars": 5, "wins": 2}', app_private.play_prizes_at(pg_temp.u(3))::text);
select pg_temp.sw('games', 'off');
select pg_temp.check('games off: off', app_private.play_prizes_at(pg_temp.u(3)) = '{"ok": false, "reason": "off"}');
select pg_temp.sw('games', 'on');

-- ── this week (Monday 4 to Sunday 10 January 2027) ──
select pg_temp.check('nobody yet: no day, the real bonuses, 0 played, 7 days to the feeding reward', pg_temp.week(5, :jan) =
  '{"days": [], "steps": [{"at": 3, "amount": 3}, {"at": 7, "amount": 6}, {"at": 14, "amount": 10}], "play": {"days": 0, "today": false, "luck": 3}, "feed": {"every": 7, "amount": 5, "to": 7}}', pg_temp.week(5, :jan)::text);
insert into public.daily_spins (user_id, day, kind, drawn, prize) values (pg_temp.u(5), '2027-01-03', 'daily', 2, 2), (pg_temp.u(5), '2027-01-04', 'daily', 2, 2);
insert into public.moodeng_feeds (user_id, day, streak) values (pg_temp.u(5), '2027-01-05', 5), (pg_temp.u(5), '2027-01-06', 6);
select pg_temp.race(5, '2027-01-06', 3), pg_temp.race(5, '2027-01-08', 4), pg_temp.race(5, '2027-01-09', 4, 'abandoned');
select pg_temp.check('a spin, a feed or a finished race fills its day; last Sunday and a given-up race do not',
  pg_temp.week(5, '2027-01-09 10:00+08')->'days' = '["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-08"]', pg_temp.week(5, '2027-01-09 10:00+08')::text);
select pg_temp.check('played: two days, today not one of them on Saturday, and it was on Friday',
  pg_temp.week(5, '2027-01-09 10:00+08')->'play' = '{"days": 2, "today": false, "luck": 3}' and pg_temp.week(5, '2027-01-08 10:00+08')->'play' = '{"days": 2, "today": true, "luck": 3}');
select pg_temp.check('fed six days, on the seventh: one more; a missed day starts over', (pg_temp.week(5, '2027-01-07 10:00+08')->'feed'->>'to')::int = 1 and (pg_temp.week(5, '2027-01-09 10:00+08')->'feed'->>'to')::int = 7);
select pg_temp.check('a new week is empty from Monday 00:00 in Manila', pg_temp.week(5, '2027-01-11 00:00+08')->'days' = '[]' and (pg_temp.week(5, '2027-01-11 00:00+08')->'play'->>'days')::int = 0);
select pg_temp.race(6, '2027-01-04', 2);
select pg_temp.check('a race on a Monday counts as today', pg_temp.week(6, '2027-01-04 12:00+08')->'play' = '{"days": 1, "today": true, "luck": 3}');
select pg_temp.sw('hub', 'off');
select pg_temp.check('hub off: no feeding, no luck', pg_temp.week(5, :jan)->'feed' = 'null' and pg_temp.week(5, :jan)->'play'->'luck' = 'null');
select pg_temp.sw('hub', 'on');

select set_config('request.jwt.claim.sub', pg_temp.u(5)::text, false);
select pg_temp.check('today_state: what today_at says, plus "week"', public.today_state() - 'week' = app_private.today_at(pg_temp.u(5), now()) and public.today_state()->'week' ? 'days', public.today_state()::text);
select pg_temp.check('the public read of the prizes', public.my_play_prizes() = app_private.play_prizes_at(pg_temp.u(5)));
alter function app_private.daily_active_days(uuid, date, date) rename to daily_active_days_gone;
select pg_temp.check('the strip''s read breaks: the card is the one of before, never none', public.today_state() = app_private.today_at(pg_temp.u(5), now()));
alter function app_private.daily_active_days_gone(uuid, date, date) rename to daily_active_days;
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check('reading wrote nothing', not exists (select 1 from public.pandesal_wallets where user_id = pg_temp.u(5)));

-- ── the way back ──
update public.wardrobe_items set active = false where sort between 201 and 223;
select pg_temp.check('rollback: the ten things of before, and only those', jsonb_array_length(pg_temp.room(1, :jan)) = 10 and pg_temp.buy(1, 'cushion', 9, :jan)->>'reason' = 'unknown_item');
update public.wardrobe_items set active = true where sort between 201 and 223;
select pg_temp.check('grants: app users reach only the two public functions',
  not has_function_privilege('authenticated', 'app_private.wardrobe_at(uuid, timestamptz)', 'execute') and not has_function_privilege('authenticated', 'app_private.wardrobe_buy_at(uuid, text, uuid, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.today_week(uuid, timestamptz)', 'execute') and not has_function_privilege('authenticated', 'app_private.play_prizes_at(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.my_play_prizes()', 'execute') and not has_function_privilege('anon', 'public.my_play_prizes()', 'execute') and not has_function_privilege('anon', 'public.today_state()', 'execute'));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as result from results;
\else
\set ON_ERROR_STOP 1
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema if not exists app_private;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (id uuid primary key, market text, loan_access_status text, account_status text default 'active', ghosted_at timestamptz, blocked_for_good_at timestamptz);
create table public.telegram_bot_settings (key text primary key, value text);
create table public.user_trust_points (user_id uuid primary key, points_total bigint);
create table public.trust_point_events (id bigint generated always as identity primary key, user_id uuid, delta bigint, source_type text, created_at timestamptz default now());
create function app_private.random_unit() returns double precision language sql as $$ select random() $$;
create function app_private.flood_guard_take(u uuid, b text, m integer, d integer) returns boolean language sql as $$ select true $$;
-- what the hub and the daily loop read, by shape
create table public.chomp_sessions (user_id uuid, last_level integer, started_at timestamptz);
create table public.base_lesson_attempts (user_id uuid, replay boolean, status text, kind text, started_at timestamptz);
create table public.moodeng_feeds (user_id uuid, day date, streak integer);
create table public.daily_spins (user_id uuid, day date, kind text, drawn integer, prize integer, limit_usd numeric default 0);
create function app_private.today_at(u uuid, n timestamptz) returns jsonb language sql stable as $$ select '{"ok": true, "on": true, "spin": {"left": 1}}'::jsonb $$;
create function app_private.dsl_on(u uuid) returns boolean language sql stable as $$ select false $$;
create function public.today_state() returns jsonb language sql as $$ select null::jsonb $$;
\endif
