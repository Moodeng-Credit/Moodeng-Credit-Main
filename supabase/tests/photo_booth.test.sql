-- Behaviour tests for 20270103030000_photo_booth.sql, on ONE throwaway local database. Never against production.
-- The REAL ledger, races, Morning Rush, wardrobe and dressing room stand under it. Order (M = supabase/migrations; fn FILE NAME
-- = that function's own text, from "create or replace function app_private.NAME" to its closing line):
--   1. to 7. exactly as in dressing_room.test.sql, and
--      fn M/20261201190000_daily_pandesal_loop.sql for daily_room daily_earned_today daily_grant too,
--      and that file's block "do $kinds$"
--   8. M/20270102160000_dressing_room.sql
--   9. this file (no variables)                                                     someone who was dressed before
--  10. M/20270103030000_photo_booth.sql                                             once and twice
--  11. this file with -v run_tests=1                                                expected final line: "N/N passed"
-- Everyone here is made up. Clocks are passed in. (bal, page, look and room_left are plpgsql so that they see what the call beside
-- them in the same line has just written.)

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (id serial, name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.k(n int) returns uuid language sql immutable as $$
  select ('44444444-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.bal(n int) returns int language plpgsql as $$ begin return (app_private.pandesal_balance(pg_temp.u(n)) / 1000000)::int; end $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.page(n int, p_at timestamptz) returns jsonb language plpgsql as $$ begin return app_private.dress_at(pg_temp.u(n), p_at); end $$;
create or replace function pg_temp.look() returns jsonb language plpgsql as $$ begin return public.my_dress_look(); end $$;
create or replace function pg_temp.room_left(n int, p_at timestamptz) returns int language plpgsql as $$ begin return app_private.daily_room(pg_temp.u(n), p_at); end $$;
create or replace function pg_temp.piece(n int, p_id text, p_at timestamptz) returns jsonb language sql as $$
  select i from jsonb_array_elements(pg_temp.page(n, p_at)->'pieces') i where i->>'id' = p_id $$;
create or replace function pg_temp.buy(n int, p_id text, p_key int, p_at timestamptz) returns jsonb language sql as $$
  select app_private.dress_buy_at(pg_temp.u(n), p_id, pg_temp.k(p_key), p_at) $$;
create or replace function pg_temp.wear(n int, p_slot text, p_id text, p_at timestamptz, p_color text default null) returns jsonb language sql as $$
  select app_private.dress_wear_at(pg_temp.u(n), p_slot, p_id, p_at, p_color) $$;
create or replace function pg_temp.all_on(n int, p_outfit jsonb, p_at timestamptz, p_colors jsonb default null) returns jsonb language sql as $$
  select app_private.dress_wear_all_at(pg_temp.u(n), p_outfit, p_at, p_colors) $$;
create or replace function pg_temp.share(n int, p_at timestamptz) returns jsonb language sql as $$ select app_private.dress_share_at(pg_temp.u(n), p_at) $$;
create or replace function pg_temp.given(n int, p_kind text, p_ref text, p_amount int, p_at timestamptz) returns void language sql as $$
  insert into public.pandesal_rewards (user_id, kind, ref, amount, created_at) values (pg_temp.u(n), p_kind, p_ref, app_private.pe_units(p_amount), p_at) $$;
\set jan '''2027-01-13 08:00+08'''

insert into public.users (id, loan_access_status) select pg_temp.u(n), 'approved' from generate_series(1, 8) n on conflict do nothing;
insert into public.users (id, loan_access_status) values (pg_temp.u(9), 'pending');
insert into public.user_trust_points (user_id, points_total) select pg_temp.u(n), 60000000 from generate_series(1, 9) n;
select pg_temp.sw('pandesal_spend', 'on'), pg_temp.sw('games', 'on'), pg_temp.sw('hub', 'on'), pg_temp.sw('rush', 'on'), pg_temp.sw('dress', 'on'), pg_temp.sw('dress_boxes_from', '2026-12-28');

-- ── who was dressed before this file ──
select pg_temp.check('what she wore and owned before is as it was, in its own colour', (pg_temp.page(1, :jan)->'worn') = '{"top": "top-ph_kimona", "feet": "feet-ph_tsinelas"}' and pg_temp.page(1, :jan)->'colors' = '{}'
  and (pg_temp.piece(1, 'top-ph_kimona', :jan)->>'owned')::boolean and pg_temp.page(1, :jan)->>'name' = 'Bituin');

-- ── the catalogue ──
select pg_temp.check('the 50 pieces of before keep how they are got and their price', (select count(*) = 50 and count(*) filter (where how = 'free') = 4 and count(*) filter (where how = 'gold') = 4
  and count(*) filter (where how = 'box') = 9 and sum(price) = 524 from public.dress_pieces where slot <> 'pose'), (select sum(price)::text from public.dress_pieces where slot <> 'pose'));
select pg_temp.check('ten poses: two free, one gold (2 in a row), seven with a price', (select count(*) = 10 and count(*) filter (where how = 'free') = 2 and count(*) filter (where how = 'gold' and gold_step = 2) = 1
  and sum(price) = 52 from public.dress_pieces where slot = 'pose'));
select pg_temp.check('colours: only cloth, one to three, never its own twice', (select bool_and(slot in ('head', 'top', 'bottom') and cardinality(colors) between 1 and 3
  and cardinality(colors) = (select count(distinct x) from unnest(colors) x)) and count(*) = 27 from public.dress_pieces where colors <> '{}')
  and (select bool_and(colors <> '{}') from public.dress_pieces where slot in ('top', 'bottom')));
select pg_temp.check('a new user has the four free pieces and the two free poses', (select array_agg(i->>'id' order by i->>'id') from jsonb_array_elements(pg_temp.page(2, :jan)->'pieces') i where (i->>'owned')::boolean)
  = array['bottom-ph_saya', 'feet-ph_tsinelas', 'head-ph_flowers', 'pose-finger_heart', 'pose-smile', 'top-ph_camisa']);

-- ── the old places, as before (an old page sends no colour) ──
select pg_temp.check('on, off, refused: as before', pg_temp.wear(2, 'top', 'top-ph_camisa', :jan) = '{"ok": true, "worn": {"top": "top-ph_camisa"}, "colors": {}}'
  and pg_temp.wear(2, 'bottom', 'bottom-ph_saya', :jan)->'worn' = '{"top": "top-ph_camisa", "bottom": "bottom-ph_saya"}'
  and pg_temp.wear(2, 'top', 'top-ph_baro', :jan)->>'reason' = 'not_owned' and pg_temp.wear(2, 'head', 'top-ph_camisa', :jan)->>'reason' = 'unknown_piece'
  and pg_temp.wear(2, 'tail', null, :jan)->>'reason' = 'unknown_piece' and pg_temp.wear(2, 'top', null, :jan)->'worn' = '{"bottom": "bottom-ph_saya"}');
select pg_temp.check('buying: the same price, the same ledger line', pg_temp.buy(2, 'top-ph_kimona', 1, :jan) = '{"ok": true, "piece": "top-ph_kimona", "price": 12, "to_spend": 48, "repeat": false}');
select pg_temp.check('(the ledger)', (select count(*) = 1 from public.pandesal_ledger where user_id = pg_temp.u(2) and kind = 'spend' and ref_type = 'dress' and delta = -12000000));
select pg_temp.check('an outfit: as before', pg_temp.all_on(2, '{"top": "top-ph_kimona", "feet": "feet-ph_tsinelas", "head": null}', :jan)->'worn' = '{"top": "top-ph_kimona", "feet": "feet-ph_tsinelas"}'
  and pg_temp.all_on(2, '{"head": "head-th_chada"}', :jan)->>'reason' = 'not_owned' and pg_temp.all_on(2, '{"head": "top-ph_kimona"}', :jan)->>'reason' = 'unknown_piece' and pg_temp.all_on(2, '[1]', :jan)->>'reason' = 'unknown_piece');

-- ── colours ──
select pg_temp.check('a colour goes with the piece, and comes back with the page', pg_temp.wear(2, 'top', 'top-ph_kimona', :jan, 'blue')->'colors' = '{"top": "blue"}' and pg_temp.page(2, :jan)->'colors' = '{"top": "blue"}'
  and pg_temp.page(2, :jan)->'worn'->>'top' = 'top-ph_kimona');
select pg_temp.check('a colour the piece does not have, or nobody has: refused, nothing changes', pg_temp.wear(2, 'top', 'top-ph_kimona', :jan, 'red')->>'reason' = 'unknown_color' and pg_temp.wear(2, 'top', 'top-ph_kimona', :jan, 'gold')->>'reason' = 'unknown_color'
  and pg_temp.wear(2, 'feet', 'feet-ph_tsinelas', :jan, 'blue')->>'reason' = 'unknown_color' and pg_temp.page(2, :jan)->'colors' = '{"top": "blue"}');
select pg_temp.check('a colour does not make a piece hers', pg_temp.wear(2, 'top', 'top-ph_baro', :jan, 'blue')->>'reason' = 'not_owned');
select pg_temp.check('without a colour: its own again', pg_temp.wear(2, 'top', 'top-ph_kimona', :jan)->'colors' = '{}');
select pg_temp.check('an outfit with colours', pg_temp.all_on(2, '{"top": "top-ph_kimona", "bottom": "bottom-ph_saya"}', :jan, '{"top": "rose", "bottom": "yellow"}')->'colors' = '{"top": "rose", "bottom": "yellow"}');
select pg_temp.check('one wrong colour refuses the whole outfit', pg_temp.all_on(2, '{"top": "top-ph_kimona"}', :jan, '{"top": "red"}')->>'reason' = 'unknown_color' and pg_temp.all_on(2, '{"top": "top-ph_kimona"}', :jan, '{"head": "blue"}')->>'reason' = 'unknown_color'
  and pg_temp.all_on(2, '{}', :jan, '[1]')->>'reason' = 'unknown_color' and pg_temp.page(2, :jan)->'colors' = '{"top": "rose", "bottom": "yellow"}');
update public.dress_pieces set colors = '{blue}' where id = 'bottom-ph_saya';
select pg_temp.check('a colour taken out of the catalogue: the piece stays, in its own', pg_temp.page(2, :jan)->'colors' = '{"top": "rose"}' and pg_temp.page(2, :jan)->'worn'->>'bottom' = 'bottom-ph_saya');
update public.dress_pieces set colors = '{rose,green,yellow}' where id = 'bottom-ph_saya';

-- ── poses ──
select pg_temp.check('a free pose is worn beside the clothes', pg_temp.wear(2, 'pose', 'pose-finger_heart', :jan)->'worn' = '{"top": "top-ph_kimona", "bottom": "bottom-ph_saya", "pose": "pose-finger_heart"}');
select pg_temp.check('a pose she does not have: refused; a pose is no top', pg_temp.wear(2, 'pose', 'pose-kiss', :jan)->>'reason' = 'not_owned' and pg_temp.wear(2, 'top', 'pose-smile', :jan)->>'reason' = 'unknown_piece' and pg_temp.wear(2, 'pose', 'top-ph_camisa', :jan)->>'reason' = 'unknown_piece');
select pg_temp.check('bought for 8, then worn', pg_temp.buy(2, 'pose-kiss', 2, :jan)->>'to_spend' = '40' and pg_temp.wear(2, 'pose', 'pose-kiss', :jan)->'worn'->>'pose' = 'pose-kiss');
select pg_temp.check('the gold pose has no price and follows her best run', pg_temp.buy(2, 'pose-cheer', 3, :jan)->>'reason' = 'unknown_piece' and pg_temp.wear(2, 'pose', 'pose-cheer', :jan)->>'reason' = 'not_owned');
insert into public.test_streaks values (pg_temp.u(2), 2);
select pg_temp.check('two in a row: hers', pg_temp.wear(2, 'pose', 'pose-cheer', :jan)->'worn'->>'pose' = 'pose-cheer');
select pg_temp.check('an old page''s whole outfit leaves her pose; a new page can take it away', pg_temp.all_on(2, '{"top": "top-ph_camisa"}', :jan)->'worn' = '{"top": "top-ph_camisa", "pose": "pose-cheer"}'
  and pg_temp.all_on(2, '{"top": "top-ph_camisa", "pose": null}', :jan)->'worn' = '{"top": "top-ph_camisa"}');
insert into public.rush_earned (user_id, level, part, amount) select pg_temp.u(3), l, p, 1 from generate_series(1, 170) l, generate_series(1, 3) p;
do $$ begin for i in 1..49 loop perform app_private.dress_box_open_at(pg_temp.u(3), '2027-01-13 08:00+08'); end loop; end $$;
select pg_temp.check('boxes give poses too: 49 pieces, the seven poses with a price among them, no free or gold one', (select count(distinct b.piece_id) = 49 and count(*) filter (where d.slot = 'pose') = 7 and bool_and(d.how in ('buy', 'box'))
  from public.dress_boxes b join public.dress_pieces d on d.id = b.piece_id where b.user_id = pg_temp.u(3)) and app_private.dress_box_open_at(pg_temp.u(3), :jan)->>'points' = '5');

select pg_temp.check('the reward kinds of before are all still allowed, plus one', (select count(*) = 13 and bool_and(pg_get_constraintdef(c.oid) like '%' || k || '%') from pg_constraint c,
  unnest(array['first_on_time', 'streak_3', 'streak_5', 'tier_prime', 'tier_apex', 'spin_prize', 'feed_7', 'invite_friend', 'invite_card', 'daily_spin', 'come_back', 'waited_out', 'dress_share']) k
  where c.conname = 'pandesal_rewards_kind_check'));

-- ── sharing (Monday 11 to Sunday 17 January) ──
select pg_temp.check('before: what the page may promise', pg_temp.page(4, :jan)->'share' = '{"amount": 5, "done": false}', pg_temp.page(4, :jan)->>'share');
select pg_temp.check('the first share of the week pays 5', pg_temp.share(4, :jan) = '{"ok": true, "paid": 5, "to_spend": 65}' and pg_temp.bal(4) = 65);
select pg_temp.check('in the ledger as the daily spin is: a reward, claimed at once', (select count(*) = 1 from public.pandesal_rewards r join public.pandesal_ledger l on l.id = r.ledger_id
  where r.user_id = pg_temp.u(4) and r.kind = 'dress_share' and r.ref = '2027-01-11' and r.claimed_at is not null and l.kind = 'claim' and l.ref_type = 'pandesal_reward' and l.delta = 5000000 and l.note = 'dress_share'));
select pg_temp.check('again in the week, until Sunday night: nothing', pg_temp.share(4, :jan) = '{"ok": true, "paid": 0}' and pg_temp.share(4, '2027-01-17 23:59+08')->>'paid' = '0' and pg_temp.bal(4) = 65 and pg_temp.page(4, :jan)->'share' = '{"amount": 5, "done": true}');
select pg_temp.check('the next Monday, Manila time: 5 again', pg_temp.page(4, '2027-01-18 00:00+08')->'share' = '{"amount": 5, "done": false}' and pg_temp.share(4, '2027-01-18 00:01+08')->>'paid' = '5' and pg_temp.bal(4) = 70);
select pg_temp.check('it takes its place in the day''s ceiling', app_private.daily_room(pg_temp.u(4), '2027-01-18 09:00+08') = app_private.daily_room(pg_temp.u(5), '2027-01-18 09:00+08') - 5 and app_private.daily_earned_today(pg_temp.u(4), '2027-01-18 09:00+08') = 5);
select pg_temp.given(5, 'daily_spin', 's1', app_private.daily_room(pg_temp.u(5), :jan) - 4, :jan);
select pg_temp.check('4 left today: nothing is promised, paid or written down', app_private.daily_room(pg_temp.u(5), :jan) = 4 and pg_temp.page(5, :jan)->'share' = 'null' and pg_temp.share(5, :jan) = '{"ok": true, "paid": 0}'
  and pg_temp.bal(5) = 60 and not exists (select 1 from public.pandesal_rewards where user_id = pg_temp.u(5) and kind = 'dress_share'));
select pg_temp.check('the next day there is room', pg_temp.share(5, '2027-01-14 08:00+08')->>'paid' = '5');
select pg_temp.given(6, 'daily_spin', 's1', app_private.daily_room(pg_temp.u(6), :jan) - 5, :jan);
select pg_temp.check('just enough room: paid, and the day is full', pg_temp.share(6, :jan)->>'paid' = '5' and pg_temp.room_left(6, :jan) = 0);
select pg_temp.sw('dress_share_pay', '0');
select pg_temp.check('the setting 0, empty or unreadable: nothing promised, nothing paid', pg_temp.page(7, :jan)->'share' = 'null' and pg_temp.share(7, :jan) = '{"ok": true, "paid": 0}');
select pg_temp.sw('dress_share_pay', 'five');
select pg_temp.check('(unreadable)', pg_temp.page(7, :jan)->'share' = 'null' and pg_temp.share(7, :jan)->>'paid' = '0' and pg_temp.bal(7) = 60);
select pg_temp.check('what was paid is still said as it was paid', pg_temp.page(6, :jan)->'share' = '{"amount": 5, "done": true}');
select pg_temp.sw('dress_share_pay', '3');
select pg_temp.check('another amount', pg_temp.share(7, :jan)->>'paid' = '3' and pg_temp.bal(7) = 63);
select pg_temp.sw('dress_share_pay', '5');
select pg_temp.check('an account that is not approved: not now', pg_temp.share(9, :jan)->>'reason' = 'not_now' and pg_temp.page(9, :jan)->'share' = 'null');
do $$ begin for i in 1..12 loop perform app_private.dress_share_at(pg_temp.u(8), '2027-01-13 08:00+08'); end loop; end $$;
select pg_temp.check('twelve taps are paid once', pg_temp.share(8, :jan)->>'paid' = '0' and pg_temp.bal(8) = 65);

-- ── the weeks that are over: the same boxes, before and after ──
create or replace function pg_temp.boxes_before(p_user uuid, p_now timestamptz)
returns table (reason text, number integer) language plpgsql stable security definer set search_path to '' as $function$
declare
  v_from date;
begin
  return query
    select 'stars'::text, g from generate_series(1, (
      select (count(*) / 10)::integer from public.rush_earned e where e.user_id = p_user and e.level is not null)) g;
  begin
    v_from := date_trunc('week', app_private.pe_setting('dress_boxes_from')::date)::date;
  exception when others then
    return;                                                     -- no readable start: no week boxes
  end;
  return query
    select 'week'::text, to_char(x.mon, 'YYYYMMDD')::integer
    from (select date_trunc('week', d)::date as mon from app_private.daily_active_days(p_user, v_from, app_private.pe_day(p_now)) d) x
    group by x.mon having count(*) >= 5;
end;
$function$;
insert into public.users (id, loan_access_status) select pg_temp.u(n), 'approved' from generate_series(100, 139) n;
select setseed(0.42);
insert into public.moodeng_feeds (user_id, day, streak) select pg_temp.u(n), d::date, 1 from generate_series(100, 139) n, generate_series('2026-12-14'::date, '2027-04-25', '1 day') d where random() < 0.25 + (n % 8) * 0.09;
insert into public.daily_spins (user_id, day, kind, drawn, prize) select pg_temp.u(n), d::date, 'daily', 2, 2 from generate_series(100, 139) n, generate_series('2026-12-14'::date, '2027-04-25', '1 day') d where random() < 0.3;
create or replace function pg_temp.same(p_at timestamptz) returns boolean language sql as $$
  select not exists (select 1 from generate_series(100, 139) n where
    (select array_agg(row(e.reason, e.number)::text order by e.reason, e.number) from app_private.dress_boxes_earned(pg_temp.u(n), p_at) e) is distinct from
    (select array_agg(row(e.reason, e.number)::text order by e.reason, e.number) from pg_temp.boxes_before(pg_temp.u(n), p_at) e)) $$;
create temp table walk (at timestamptz, same_before boolean, same_after boolean);
do $$ declare d timestamptz; begin
  for d in select generate_series('2026-12-29 09:00+08'::timestamptz, '2027-04-26 09:00+08', '3 days') loop
    insert into walk (at, same_before) values (d, pg_temp.same(d));
    perform app_private.dress_weeks_settle(pg_temp.u(n), d) from generate_series(100, 139) n;
    update walk set same_after = pg_temp.same(d) where at = d;
  end loop; end $$;
select pg_temp.check('40 people, 40 visits over 4 months: the same boxes as the old function, before and after each keeping', (select bool_and(same_before and same_after) and count(*) >= 39 from walk));
select pg_temp.check('there was something to compare', (select count(*) > 200 from generate_series(100, 139) n, pg_temp.boxes_before(pg_temp.u(n), '2027-04-26 09:00+08')));
select app_private.dress_weeks_settle(pg_temp.u(n), '2027-04-26 09:00+08') from generate_series(100, 139) n;
select pg_temp.check('kept up to the last whole week, so at most two weeks are read', (select bool_and(from_week = '2026-12-28' and next_week = '2027-04-19') and count(*) = 40 from public.dress_weeks));
select pg_temp.check('a second visit in the week writes nothing', (select xmin::text from public.dress_weeks where user_id = pg_temp.u(100)) = (select xmin::text from public.dress_weeks, app_private.dress_weeks_settle(pg_temp.u(100), '2027-04-27 09:00+08') where user_id = pg_temp.u(100)));
select pg_temp.sw('dress_boxes_from', '2027-02-01');
select pg_temp.check('the start moved on: the same', pg_temp.same('2027-04-26 09:00+08'));
select pg_temp.sw('dress_boxes_from', '2026-12-14');
select pg_temp.check('the start moved back: the same, also once kept again', pg_temp.same('2027-04-26 09:00+08'));
select app_private.dress_weeks_settle(pg_temp.u(n), '2027-04-26 09:00+08') from generate_series(100, 139) n;
select pg_temp.check('(kept again)', pg_temp.same('2027-04-26 09:00+08') and (select bool_and(from_week = '2026-12-14') from public.dress_weeks));
select pg_temp.sw('dress_boxes_from', 'soon');
select pg_temp.check('an unreadable start: no week boxes, nothing breaks', pg_temp.same('2027-04-26 09:00+08') and (pg_temp.page(100, :jan)->>'ok')::boolean);
select pg_temp.sw('dress_boxes_from', '2026-12-28');

-- ── what the app calls, and who may ──
do $$ begin perform public.dress_share(); perform pg_temp.check('signed out: refused', false); exception when invalid_authorization_specification then perform pg_temp.check('signed out: refused', true); end $$;
select set_config('request.jwt.claim.sub', pg_temp.u(1)::text, false);
select pg_temp.check('a call as the page of before makes it, by name', public.dress_wear(p_slot => 'top', p_piece => 'top-ph_camisa')->'worn'->>'top' = 'top-ph_camisa' and (public.dress_wear_all(p_outfit => '{"top": "top-ph_kimona"}')->>'ok')::boolean);
select pg_temp.check('with a colour', public.dress_wear(p_slot => 'top', p_piece => 'top-ph_kimona', p_color => 'purple')->'colors' = '{"top": "purple"}' and pg_temp.look() = '{"ok": true, "worn": {"top": "top-ph_kimona"}, "colors": {"top": "purple"}}');
select pg_temp.check('the page, and the share', (public.my_dress()->>'ok')::boolean and (public.dress_share()->>'paid')::int = 5 and (public.my_dress()->'share'->>'done')::boolean);
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check('the eight public functions for signed-in people only, the inner ones for nobody, one of each name', (select count(*) filter (where n.nspname = 'public') = 8 and count(*) = count(distinct (n.nspname, p.proname))
    and bool_and(has_function_privilege('authenticated', p.oid, 'execute') = (n.nspname = 'public')) and bool_and(not has_function_privilege('anon', p.oid, 'execute'))
    and bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'app_private') and (p.proname like 'dress\_%' or p.proname like 'my\_dress%' or p.proname in ('daily_room', 'daily_earned_today'))));
select pg_temp.check('no table can be read or written by app users', (select bool_and(not has_table_privilege(r, t, 'select') and not has_table_privilege(r, t, 'insert') and not has_table_privilege(r, t, 'update') and not has_table_privilege(r, t, 'delete'))
  from unnest(array['anon', 'authenticated']) r, unnest(array['public.dress_pieces', 'public.dress_worn', 'public.dress_weeks']) t) and (select relrowsecurity from pg_class where oid = 'public.dress_weeks'::regclass));
select pg_temp.sw('dress', 'off');
select pg_temp.check('off: everything says off, nothing is paid', pg_temp.page(1, :jan)->>'reason' = 'off' and pg_temp.share(2, :jan)->>'reason' = 'off' and pg_temp.wear(1, 'pose', 'pose-smile', :jan)->>'reason' = 'off' and pg_temp.bal(2) = 40);

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as result from results;
\else
\set ON_ERROR_STOP 1
-- someone who bought, dressed and named her with the functions of before
insert into public.users (id, loan_access_status) values ('00000000-0000-0000-0000-000000000001', 'approved');
insert into public.dress_owned (user_id, piece_id, got, price) values ('00000000-0000-0000-0000-000000000001', 'top-ph_kimona', 'buy', 12000000);
insert into public.dress_worn (user_id, slot, piece_id) values ('00000000-0000-0000-0000-000000000001', 'top', 'top-ph_kimona'), ('00000000-0000-0000-0000-000000000001', 'feet', 'feet-ph_tsinelas');
insert into public.dress_names (user_id, name) values ('00000000-0000-0000-0000-000000000001', 'Bituin');
\endif
