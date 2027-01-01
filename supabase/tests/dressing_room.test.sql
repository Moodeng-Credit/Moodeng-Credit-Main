-- Behaviour tests for 20270102160000_dressing_room.sql, on ONE throwaway local database. Never against production.
-- RUN IT ON 20270102160000 ALONE. After 20270103030000_photo_booth.sql nine of its checks no longer fit (60 pieces instead of 50, the
-- answers carry colours, the wear functions have one more argument): the newer behaviour is tested in photo_booth.test.sql.
-- The REAL ledger, races, Morning Rush and wardrobe stand under it. Order (M = supabase/migrations; fn FILE NAME = that
-- function's own text, from "create or replace function app_private.NAME" to its closing line):
--   1. supabase/tests/points_and_prizes.test.sql (no variables)                     the stand-ins for what is older
--   2. this file (no variables)                                                     one more stand-in: the on-time streak
--   3. sed -n '/^-- ── settings ──/,/^-- ── rewards that replace vouchers/p' M/20261130150500_pandesal_economy_ledger.sql
--   4. M/20261130152000_pandesal_economy_games.sql
--   5. fn M/20261130153000_pandesal_economy_hub.sql for pe_day pe_week play_days_week feed_streak_at
--   6. fn M/20261201190000_daily_pandesal_loop.sql for daily_defaults daily_cfg daily_active_days
--   7. M/20261201203000_moodeng_wardrobe.sql, M/20270101200000_moodengs_room.sql, M/20270102100000_morning_rush.sql,
--      M/20270102130000_points_and_prizes.sql
--   8. M/20270102160000_dressing_room.sql                                           once and twice
--   9. this file with -v run_tests=1                                                expected final line: "N/N passed"
-- Everyone here is made up. Clocks are passed in.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (id serial, name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.k(n int) returns uuid language sql immutable as $$
  select ('33333333-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.bal(n int) returns int language sql as $$ select (app_private.pandesal_balance(pg_temp.u(n)) / 1000000)::int $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.page(n int, p_at timestamptz) returns jsonb language sql as $$ select app_private.dress_at(pg_temp.u(n), p_at) $$;
create or replace function pg_temp.piece(n int, p_id text, p_at timestamptz) returns jsonb language sql as $$
  select i from jsonb_array_elements(pg_temp.page(n, p_at)->'pieces') i where i->>'id' = p_id $$;
create or replace function pg_temp.buy(n int, p_id text, p_key int, p_at timestamptz) returns jsonb language sql as $$
  select app_private.dress_buy_at(pg_temp.u(n), p_id, pg_temp.k(p_key), p_at) $$;
create or replace function pg_temp.wear(n int, p_slot text, p_id text, p_at timestamptz) returns jsonb language sql as $$
  select app_private.dress_wear_at(pg_temp.u(n), p_slot, p_id, p_at) $$;
create or replace function pg_temp.open(n int, p_at timestamptz) returns jsonb language sql as $$ select app_private.dress_box_open_at(pg_temp.u(n), p_at) $$;
create or replace function pg_temp.star(n int, p_level int, p_parts int default 3) returns void language sql as $$
  insert into public.rush_earned (user_id, level, part, amount) select pg_temp.u(n), p_level, g, 1 from generate_series(1, p_parts) g $$;
create or replace function pg_temp.fed(n int, variadic p_days date[]) returns void language sql as $$
  insert into public.moodeng_feeds (user_id, day, streak) select pg_temp.u(n), d, 1 from unnest(p_days) d $$;
\set jan '''2027-01-10 08:00+08'''

insert into public.users (id, loan_access_status) select pg_temp.u(n), 'approved' from generate_series(1, 9) n;
insert into public.users (id, loan_access_status, market) values (pg_temp.u(10), 'approved', 'ID');
insert into public.user_trust_points (user_id, points_total) select pg_temp.u(n), 60000000 from generate_series(1, 10) n;
update public.users set loan_access_status = 'pending' where id = pg_temp.u(9);
select pg_temp.sw('pandesal_spend', 'on'), pg_temp.sw('games', 'on'), pg_temp.sw('hub', 'on'), pg_temp.sw('rush', 'on');

-- ── the switch ──
select pg_temp.check('the migration leaves it off, and starts counting weeks on a Monday', (select value from public.telegram_bot_settings where key = 'dress') = 'off'
  and (select extract(isodow from value::date) = 1 from public.telegram_bot_settings where key = 'dress_boxes_from'));
select pg_temp.check('off: every function says off and writes nothing', pg_temp.page(1, :jan) = '{"ok": false, "reason": "off"}' and pg_temp.buy(1, 'top-ph_kimona', 1, :jan)->>'reason' = 'off'
  and pg_temp.wear(1, 'top', 'top-ph_camisa', :jan)->>'reason' = 'off' and app_private.dress_name_at(pg_temp.u(1), 'Bituin', :jan)->>'reason' = 'off'
  and app_private.dress_wear_all_at(pg_temp.u(1), '{}', :jan)->>'reason' = 'off' and pg_temp.open(1, :jan)->>'reason' = 'off'
  and not exists (select 1 from public.dress_worn) and not exists (select 1 from public.dress_names) and pg_temp.bal(1) = 60);
select pg_temp.sw('dress', 'test'), pg_temp.sw('dress_test_user_ids', ' ' || pg_temp.u(1)::text || ', ');
select pg_temp.check('test: only the listed person', (pg_temp.page(1, :jan)->>'ok')::boolean and not (pg_temp.page(2, :jan)->>'ok')::boolean);
select pg_temp.sw('dress', 'on'), pg_temp.sw('dress_boxes_from', '2027-01-04');
select pg_temp.check('on, but never without spending, and never Indonesia', not app_private.dress_on(pg_temp.u(10)) and app_private.dress_on(pg_temp.u(2)));

-- ── the catalogue ──
select pg_temp.check('50 pieces: 4 free, 4 gold, 9 only in boxes, 33 with a price', (select count(*) = 50 and count(*) filter (where how = 'free') = 4
  and count(*) filter (where how = 'gold') = 4 and count(*) filter (where how = 'box') = 9 and count(*) filter (where how = 'buy') = 33 from public.dress_pieces));
select pg_temp.check('a new user has the four free ones and no other', (select array_agg(i->>'id' order by i->>'id') from jsonb_array_elements(pg_temp.page(1, :jan)->'pieces') i where (i->>'owned')::boolean)
  = array['bottom-ph_saya','feet-ph_tsinelas','head-ph_flowers','top-ph_camisa']);
select pg_temp.check('a new user''s page: bare, no name, no box', pg_temp.page(1, :jan) - 'pieces' =
  '{"ok": true, "to_spend": 60, "name": null, "worn": {}, "boxes": {"waiting": 0, "stars": {"n": 0, "of": 10}, "week": {"n": 0, "of": 5}}}', (pg_temp.page(1, :jan) - 'pieces')::text);

-- ── wearing ──
select pg_temp.check('a free piece goes on', pg_temp.wear(1, 'top', 'top-ph_camisa', :jan) = '{"ok": true, "worn": {"top": "top-ph_camisa"}}');
select pg_temp.check('the bottom changes alone', pg_temp.wear(1, 'bottom', 'bottom-ph_saya', :jan)->'worn' = '{"top": "top-ph_camisa", "bottom": "bottom-ph_saya"}');
select pg_temp.check('not hers, another place''s, unknown, no place: refused', pg_temp.wear(1, 'top', 'top-ph_baro', :jan)->>'reason' = 'not_owned' and pg_temp.wear(1, 'head', 'top-ph_camisa', :jan)->>'reason' = 'unknown_piece'
  and pg_temp.wear(1, 'top', 'top-tuxedo', :jan)->>'reason' = 'unknown_piece' and pg_temp.wear(1, 'tail', null, :jan)->>'reason' = 'unknown_piece' and pg_temp.wear(1, null, null, :jan)->>'reason' = 'unknown_piece');

-- ── buying ──
create temp table b as select pg_temp.buy(1, 'top-ph_kimona', 1, :jan) as r;
select pg_temp.check('60 - 12 = 48', (select r = '{"ok": true, "piece": "top-ph_kimona", "price": 12, "to_spend": 48, "repeat": false}' from b) and pg_temp.bal(1) = 48, (select r::text from b));
select pg_temp.check('the ledger says spend, for dress', (select count(*) = 1 and sum(delta) = -12000000 from public.pandesal_ledger where user_id = pg_temp.u(1) and kind = 'spend' and ref_type = 'dress' and note = 'top-ph_kimona'));
select pg_temp.check('the same key again: the first answer, nothing taken', (pg_temp.buy(1, 'top-ph_kimona', 1, :jan)->>'repeat')::boolean and (pg_temp.buy(1, 'top-ph_baro', 1, :jan)->>'piece') = 'top-ph_kimona' and pg_temp.bal(1) = 48);
select pg_temp.check('owned', pg_temp.buy(1, 'top-ph_kimona', 2, :jan)->>'reason' = 'owned');
select pg_temp.check('a new top takes the old one''s place, one piece per place', pg_temp.wear(1, 'top', 'top-ph_kimona', :jan)->'worn' = '{"top": "top-ph_kimona", "bottom": "bottom-ph_saya"}' and (select count(*) = 2 from public.dress_worn));
select pg_temp.check('free, gold and box-only pieces have no price', pg_temp.buy(1, 'top-ph_camisa', 3, :jan)->>'reason' = 'unknown_piece' and pg_temp.buy(1, 'hands-th_belt', 4, :jan)->>'reason' = 'unknown_piece'
  and pg_temp.buy(1, 'held-ph_parol', 5, :jan)->>'reason' = 'unknown_piece' and pg_temp.buy(1, 'top-tuxedo', 6, :jan)->>'reason' = 'unknown_piece' and pg_temp.bal(1) = 48);
select pg_temp.buy(1, 'top-ph_baro', 7, :jan);
select pg_temp.check('short, with how many more', pg_temp.buy(1, 'top-id_kebaya', 8, :jan) = '{"ok": false, "reason": "short", "need": 2}' and pg_temp.bal(1) = 18);
select pg_temp.check('an account that is not approved: not now', pg_temp.buy(9, 'top-ph_kimona', 9, :jan)->>'reason' = 'not_now' and pg_temp.bal(9) = 60);
select pg_temp.check('take off', pg_temp.wear(1, 'top', null, :jan)->'worn' = '{"bottom": "bottom-ph_saya"}');
select pg_temp.check('a whole outfit', app_private.dress_wear_all_at(pg_temp.u(1), '{"top": "top-ph_baro", "feet": "feet-ph_tsinelas", "head": null}', :jan)->'worn' = '{"top": "top-ph_baro", "feet": "feet-ph_tsinelas"}');
select pg_temp.check('an outfit with one piece that is not hers changes nothing', app_private.dress_wear_all_at(pg_temp.u(1), '{"top": "top-ph_kimona", "head": "head-th_chada"}', :jan)->>'reason' = 'not_owned'
  and app_private.dress_wear_all_at(pg_temp.u(1), '{"head": "top-ph_kimona"}', :jan)->>'reason' = 'unknown_piece' and app_private.dress_wear_all_at(pg_temp.u(1), '[1]', :jan)->>'reason' = 'unknown_piece'
  and app_private.dress_worn_at(pg_temp.u(1)) = '{"top": "top-ph_baro", "feet": "feet-ph_tsinelas"}');

-- ── gold: read from the on-time streak ──
select pg_temp.check('no streak: not hers, with its step', pg_temp.piece(2, 'neck-ph_tamborin', :jan) = '{"id": "neck-ph_tamborin", "slot": "neck", "country": "ph", "how": "gold", "price": null, "gold": 1, "owned": false}'
  and pg_temp.wear(2, 'neck', 'neck-ph_tamborin', :jan)->>'reason' = 'not_owned');
insert into public.test_streaks values (pg_temp.u(2), 5), (pg_temp.u(3), 10);
select pg_temp.check('best run 5: steps 1, 3 and 5 are hers, 10 is not', (select array_agg(i->>'id' order by (i->>'gold')::int) from jsonb_array_elements(pg_temp.page(2, :jan)->'pieces') i where i->>'how' = 'gold' and (i->>'owned')::boolean)
  = array['neck-ph_tamborin','hands-gold_bangles','hands-th_belt'] and (pg_temp.piece(3, 'head-th_chada', :jan)->>'owned')::boolean);
select pg_temp.check('a gold piece can be worn and is never written down as owned', (pg_temp.wear(2, 'hands', 'hands-th_belt', :jan)->>'ok')::boolean and not exists (select 1 from public.dress_owned where user_id = pg_temp.u(2)));

-- ── her name ──
create or replace function pg_temp.nm(p text) returns jsonb language sql as $$ select app_private.dress_name_at(pg_temp.u(1), p, now()) $$;
create temp table n1 as select pg_temp.nm('  Mutya   Ng  ') as r;
select pg_temp.check('trimmed and kept', (select r = '{"ok": true, "name": "Mutya Ng"}' from n1) and pg_temp.page(1, :jan)->>'name' = 'Mutya Ng');
select pg_temp.check('ñ, apostrophes (also the phone''s curly one) and hyphens', pg_temp.nm('Niña')->>'name' = 'Niña' and pg_temp.nm(U&'D\2019Bee')->>'name' = 'D''Bee' and pg_temp.nm('Moo-Moo')->>'name' = 'Moo-Moo');
select pg_temp.check('digits, links, signs, one letter, 15 letters, no letter first: refused', (select bool_and(pg_temp.nm(x)->>'reason' = 'bad_name')
  from unnest(array['Moo2', 'moo.app', 'a/b', '<b>', 'M', 'Abcdefghijklmno', '--', ' ''', 'Moo😀', 'Moo_x']) x) and pg_temp.page(1, :jan)->>'name' = 'Moo-Moo');
create temp table n2 as select pg_temp.nm('Abcdefghijklmn') as long;
create temp table n3 as select pg_temp.nm('  ') as none;
select pg_temp.check('14 letters fit; empty takes the name away', (select long->>'name' = 'Abcdefghijklmn' from n2) and (select none = '{"ok": true, "name": null}' from n3) and pg_temp.page(1, :jan)->'name' = 'null');

-- ── boxes from stars ──
select pg_temp.star(4, l) from generate_series(1, 3) l;
select pg_temp.check('9 stars: none yet, 9 of 10', pg_temp.page(4, :jan)->'boxes' = '{"waiting": 0, "stars": {"n": 9, "of": 10}, "week": {"n": 0, "of": 5}}' and pg_temp.open(4, :jan)->>'reason' = 'none');
insert into public.rush_earned (user_id, day, part, amount) values (pg_temp.u(4), '2027-01-04', 1, 1);
select pg_temp.check('a star of the day''s rush is not a level star', (pg_temp.page(4, :jan)->'boxes'->>'waiting')::int = 0);
select pg_temp.star(4, l) from generate_series(4, 7) l;
select pg_temp.check('21 stars: two boxes, 1 of 10', pg_temp.page(4, :jan)->'boxes' = '{"waiting": 2, "stars": {"n": 1, "of": 10}, "week": {"n": 0, "of": 5}}');
create temp table o1 as select pg_temp.open(4, :jan) as r;
select pg_temp.check('the first: a piece that is now hers, nothing paid', (select (r->>'ok')::boolean and (r->>'waiting')::int = 1 and (r->>'points')::int = 0 and (pg_temp.piece(4, r->>'piece', :jan)->>'owned')::boolean from o1) and pg_temp.bal(4) = 60, (select r::text from o1));
create temp table o2 as select pg_temp.open(4, :jan) as r;
select pg_temp.check('the second: another piece; the third: none', (select o2.r->>'piece' <> o1.r->>'piece' from o1, o2) and pg_temp.open(4, :jan)->>'reason' = 'none'
  and (select array_agg(number order by number) from public.dress_boxes where user_id = pg_temp.u(4)) = array[1, 2]);
do $$ begin
  insert into public.dress_boxes (user_id, reason, number, piece_id) values (pg_temp.u(4), 'stars', 1, 'top-ph_baro');
  perform pg_temp.check('a box can never be written down twice', false);
exception when unique_violation then perform pg_temp.check('a box can never be written down twice', true); end $$;
select pg_temp.check('what came out can be worn', (select (pg_temp.wear(4, split_part(r->>'piece', '-', 1), r->>'piece', :jan)->>'ok')::boolean from o1));

-- ── boxes from weeks (Monday 4 to Sunday 10 January, then 11 to 17) ──
select pg_temp.fed(5, '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07');
select pg_temp.check('a full week before the start does not count; 4 days is not enough', pg_temp.page(5, :jan)->'boxes'->'week' = '{"n": 4, "of": 5}' and (pg_temp.page(5, :jan)->'boxes'->>'waiting')::int = 0);
insert into public.daily_spins (user_id, day, kind, drawn, prize) values (pg_temp.u(5), '2027-01-07', 'daily', 2, 2), (pg_temp.u(5), '2027-01-10', 'daily', 2, 2);
select pg_temp.check('two things on one day are one day; the fifth day brings the box', pg_temp.page(5, :jan)->'boxes'->'week' = '{"n": 5, "of": 5}' and (pg_temp.page(5, :jan)->'boxes'->>'waiting')::int = 1);
select pg_temp.fed(5, '2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15', '2027-01-16', '2027-01-17');
select pg_temp.check('an unopened one waits, the next week brings its own; seven days are still one', (pg_temp.page(5, '2027-01-17 12:00+08')->'boxes'->>'waiting')::int = 2 and pg_temp.page(5, '2027-01-18 00:00+08')->'boxes'->'week' = '{"n": 0, "of": 5}');
select pg_temp.open(5, '2027-01-18 09:00+08'), pg_temp.open(5, '2027-01-18 09:00+08');
select pg_temp.check('each week once, the oldest first', (select array_agg(number order by opened_at, number) from public.dress_boxes where user_id = pg_temp.u(5)) = array[20270104, 20270111] and pg_temp.open(5, '2027-01-18 09:00+08')->>'reason' = 'none');
select pg_temp.sw('dress_boxes_from', 'soon');
select pg_temp.check('an unreadable start: no week boxes, and the page still stands', (pg_temp.page(5, :jan)->>'ok')::boolean and not exists (select 1 from app_private.dress_boxes_earned(pg_temp.u(5), :jan) where reason = 'week'));
select pg_temp.sw('dress_boxes_from', '2027-01-04');

-- ── what a box can give ──
select pg_temp.star(6, l) from generate_series(1, 157) l;
do $$ begin for i in 1..42 loop perform pg_temp.open(6, '2027-01-10 08:00+08'); end loop; end $$;
select pg_temp.check('42 boxes: all 42 pieces with a price or only in boxes, no free or gold one, none twice', (select count(distinct piece_id) = 42 and count(*) = 42 from public.dress_boxes where user_id = pg_temp.u(6))
  and not exists (select 1 from public.dress_owned o join public.dress_pieces p on p.id = o.piece_id where o.user_id = pg_temp.u(6) and p.how in ('free', 'gold')));
create temp table o3 as select pg_temp.open(6, :jan) as r;
select pg_temp.check('everything is hers: 5 Pandesal instead, and the box is used', (select r->'piece' = 'null' and (r->>'points')::int = 5 and (r->>'to_spend')::int = 65 and (r->>'waiting')::int = 4 from o3) and pg_temp.bal(6) = 65, (select r::text from o3));
select pg_temp.star(9, l) from generate_series(1, 4) l;
select pg_temp.check('an account that is not approved: the box waits', pg_temp.open(9, :jan)->>'reason' = 'not_now' and (pg_temp.page(9, :jan)->'boxes'->>'waiting')::int = 1);
select pg_temp.sw('rush', 'off');
select pg_temp.check('Morning Rush off: no star line for who has none, the count for who has', pg_temp.page(2, :jan)->'boxes'->'stars' = 'null' and pg_temp.page(4, :jan)->'boxes'->'stars'->>'n' = '1');
select pg_temp.sw('rush', 'on');

-- ── what the app calls, and who may ──
do $$ begin perform public.my_dress(); perform pg_temp.check('signed out: refused', false); exception when invalid_authorization_specification then perform pg_temp.check('signed out: refused', true); end $$;
select set_config('request.jwt.claim.sub', pg_temp.u(1)::text, false);
select pg_temp.check('the public read is hers', public.my_dress() = app_private.dress_at(pg_temp.u(1), now()) and public.my_dress_look() = '{"ok": true, "worn": {"top": "top-ph_baro", "feet": "feet-ph_tsinelas"}}', public.my_dress_look()::text);
select pg_temp.check('the public actions work', (public.dress_wear('feet')->'worn') = '{"top": "top-ph_baro"}' and public.dress_name('Ligaya')->>'name' = 'Ligaya' and public.dress_box_open()->>'reason' = 'none'
  and public.dress_wear_all('{}')->'worn' = '{}' and public.dress_buy('head-ph_tubao', pg_temp.k(50))->>'to_spend' = '8');
select set_config('request.jwt.claim.sub', '', false);
update public.dress_pieces set active = false where id = 'hands-th_belt';
select pg_temp.check('a piece taken out of the catalogue: gone from the page and from her', pg_temp.piece(2, 'hands-th_belt', :jan) is null and app_private.dress_worn_at(pg_temp.u(2)) = '{}');
update public.dress_pieces set active = true where id = 'hands-th_belt';
select pg_temp.check('no table can be read or written by app users', (select bool_and(not has_table_privilege(r, t, 'select') and not has_table_privilege(r, t, 'insert') and not has_table_privilege(r, t, 'update') and not has_table_privilege(r, t, 'delete'))
  from unnest(array['anon', 'authenticated']) r, unnest(array['public.dress_pieces', 'public.dress_owned', 'public.dress_worn', 'public.dress_names', 'public.dress_boxes']) t)
  and (select bool_and(relrowsecurity) from pg_class where relname like 'dress\_%' and relkind = 'r'));
select pg_temp.check('the seven public functions for signed-in people only, the inner ones for nobody', (select count(*) filter (where n.nspname = 'public') = 7
    and bool_and(has_function_privilege('authenticated', p.oid, 'execute') = (n.nspname = 'public')) and bool_and(not has_function_privilege('anon', p.oid, 'execute'))
    and bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname like 'dress\_%' or p.proname like 'my\_dress%'));
select pg_temp.sw('dress', 'off');
select pg_temp.check('the way back: off, and what she has is kept', pg_temp.page(1, :jan)->>'reason' = 'off' and (select count(*) = 3 from public.dress_owned where user_id = pg_temp.u(1)));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as result from results;
\else
\set ON_ERROR_STOP 1
-- the on-time streak by its shape (repay_reward_preview reads loans, which this database does not have)
create table public.test_streaks (user_id uuid primary key, best integer);
create function app_private.repay_reward_preview(p_user_id uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('current', 0, 'best', coalesce((select s.best from public.test_streaks s where s.user_id = p_user_id), 0)) $$;
\endif
