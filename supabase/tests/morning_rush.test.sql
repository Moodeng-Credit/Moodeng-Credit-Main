-- Behaviour tests for 20270102100000_morning_rush.sql, on ONE throwaway local database. Never against production.
-- The REAL ledger and the REAL races stand under it, not copies. Order (M = supabase/migrations):
--   1. this file (no variables)                                                     the stand-ins for what is older
--   2. sed -n '/^-- ── settings ──/,/^-- ── rewards that replace vouchers/p' M/20261130150500_pandesal_economy_ledger.sql
--   3. M/20261130152000_pandesal_economy_games.sql
--   4. M/20270102100000_morning_rush.sql                                            once and twice
--   5. this file with -v run_tests=1                                                expected final line: "N/N passed"
-- Everyone here is made up. Clocks are passed in: the day is 10 January 2027 in Manila unless a line says otherwise.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (id serial, name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.bal(n int) returns int language sql as $$ select (app_private.pandesal_balance(pg_temp.u(n)) / 1000000)::int $$;
create or replace function pg_temp.t(p_min numeric, p_day int default 0) returns timestamptz language sql immutable as $$
  select '2027-01-10 08:00+08'::timestamptz + make_interval(days => p_day, secs => p_min * 60) $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.start(n int, p_level text, p_at timestamptz) returns jsonb language sql as $$
  select app_private.rush_start_at(pg_temp.u(n), case when p_level ~ '^\d+$' then p_level::int end, p_level = 'daily', 'android-facebook', p_at, 7) $$;
-- Play one level: start at p_at, finish 70 seconds later with that share served.
create or replace function pg_temp.play(n int, p_level text, p_at timestamptz, p_share numeric default 1) returns jsonb language plpgsql as $$
declare s jsonb; k int; v int;
begin
  s := pg_temp.start(n, p_level, p_at);
  if not (s->>'ok')::boolean then return s; end if;
  k := (s->'level'->>'n')::int; v := ceil(k * p_share);
  return app_private.rush_finish_at(pg_temp.u(n), (s->>'run')::uuid, v, k - v, '{"v":1,"taps":30}', p_at + interval '70 seconds');
end $$;
create or replace function pg_temp.raises(p_sql text, p_code text) returns boolean language plpgsql as $$
begin execute p_sql; return false; exception when others then return sqlstate = p_code; end $$;

insert into public.users (id, loan_access_status) select pg_temp.u(n), 'approved' from generate_series(1, 20) n;
update public.users set market = 'ID' where id = pg_temp.u(18);
update public.users set loan_access_status = 'rejected' where id = pg_temp.u(19);
insert into public.user_trust_points (user_id, points_total) select pg_temp.u(n), 50000000 from generate_series(1, 20) n;

-- ── the switch ──
select pg_temp.check('off by default: every function says off and nothing is written',
  app_private.rush_state_at(pg_temp.u(1), pg_temp.t(0)) = '{"ok": false, "reason": "off"}'
  and pg_temp.start(1, '1', pg_temp.t(0)) = '{"ok": false, "reason": "off"}'
  and app_private.rush_finish_at(pg_temp.u(1), gen_random_uuid(), 1, 1, null, pg_temp.t(0)) = '{"ok": false, "reason": "off"}'
  and app_private.rush_collect_at(pg_temp.u(1), pg_temp.t(0)) = '{"ok": false, "reason": "off"}'
  and not exists (select 1 from public.rush_runs) and not exists (select 1 from public.pandesal_wallets));
select pg_temp.sw('rush', 'on');
select pg_temp.check('rush on, games off: still off', app_private.rush_state_at(pg_temp.u(1), pg_temp.t(0))->>'reason' = 'off');
select pg_temp.sw('games', 'on');
select pg_temp.check('games on, spending off: still off', app_private.rush_state_at(pg_temp.u(1), pg_temp.t(0))->>'reason' = 'off');
select pg_temp.sw('pandesal_spend', 'on');
select pg_temp.sw('rush', 'test'), pg_temp.sw('rush_test_user_ids', pg_temp.u(2)::text || ', ' || pg_temp.u(18)::text);
select pg_temp.check('test: only the listed people', not app_private.rush_on(pg_temp.u(1)) and app_private.rush_on(pg_temp.u(2)));
select pg_temp.check('never Indonesia, also when listed', not app_private.rush_on(pg_temp.u(18)));
select pg_temp.sw('rush', 'banana');
select pg_temp.check('an unreadable switch is off', not app_private.rush_on(pg_temp.u(2)));
select pg_temp.sw('rush', 'on');
select pg_temp.check('a turned-down person: not_now everywhere, nothing written',
  app_private.rush_state_at(pg_temp.u(19), pg_temp.t(0))->>'reason' = 'not_now' and pg_temp.start(19, '1', pg_temp.t(0))->>'reason' = 'not_now'
  and app_private.rush_collect_at(pg_temp.u(19), pg_temp.t(0))->>'reason' = 'not_now'
  and not exists (select 1 from public.rush_runs) and not exists (select 1 from public.pandesal_wallets where user_id = pg_temp.u(19)));

-- ── the levels ──
select pg_temp.check('thirty levels, 1 to 30, and the shortest end is the schedule''s own less one second',
  (select count(*) = 30 and min(level) = 1 and max(level) = 30
     and bool_and(min_s = floor((1200 + (n - 1 - (twos > 0)::int) * gap_ms * 0.85 + 450 + 800 - 1000) / 1000)) from app_private.rush_levels()));
create temp table s0 as select app_private.rush_state_at(pg_temp.u(1), pg_temp.t(0)) as s;
select pg_temp.check('state for a newcomer: level 1 open, no stars, today''s rush closed, 12 left, and min_s is not sent',
  (select jsonb_array_length(s->'levels') = 30 and (s->>'open_level')::int = 1 and s->'stars' = '{}' and not (s->'daily'->>'open')::boolean
     and (s->>'left_today')::int = 12 and (s->>'owed')::int = 0 and (s->>'to_spend')::int = 50 and not (s->'levels'->0) ? 'min_s' from s0), (select s::text from s0));
select pg_temp.check('state writes nothing', not exists (select 1 from public.pandesal_wallets));

-- ── unlocking ──
select pg_temp.check('level 2 is locked at first', pg_temp.start(1, '2', pg_temp.t(0))->>'reason' = 'locked');
select pg_temp.check('level 31, 0 and nothing at all: unknown', pg_temp.start(1, '31', pg_temp.t(0))->>'reason' = 'unknown_level'
  and pg_temp.start(1, '0', pg_temp.t(0))->>'reason' = 'unknown_level' and pg_temp.start(1, 'x', pg_temp.t(0))->>'reason' = 'unknown_level');
select pg_temp.check('today''s rush is locked before level 5', pg_temp.start(1, 'daily', pg_temp.t(0))->>'reason' = 'locked');
create temp table a0 as select pg_temp.play(1, '1', pg_temp.t(0), 0.5) as r;
select pg_temp.check('half served: no star, nothing paid, level 2 stays locked',
  (select (r->>'ok')::boolean and (r->>'stars')::int = 0 and (r->>'paid')::int = 0 from a0) and pg_temp.start(1, '2', pg_temp.t(2))->>'reason' = 'locked', (select r::text from a0));
create temp table a1 as select pg_temp.play(1, '1', pg_temp.t(4), 0.6) as r;
select pg_temp.check('6 of 10: one star, 1 Pandesal, 50 -> 51',
  (select (r->>'stars')::int = 1 and (r->>'new_stars')::int = 1 and (r->>'paid')::int = 1 and (r->>'owed')::int = 0 and (r->>'left_today')::int = 11
     and (r->>'to_spend')::int = 51 from a1) and pg_temp.bal(1) = 51, (select r::text from a1));
select pg_temp.check('now level 2 opens, level 3 does not', (pg_temp.start(1, '2', pg_temp.t(6))->>'ok')::boolean and pg_temp.start(1, '3', pg_temp.t(6))->>'reason' = 'locked');

-- ── stars from served ──
select pg_temp.check('the marks for N = 10 and N = 33: 6 / 9 / 10 and 20 / 29 / 33',
  (select array_agg(app_private.rush_stars(k, 10) order by k) = array[0,0,0,0,0,0,1,1,1,2,3] from generate_series(0, 10) k)
  and app_private.rush_stars(19, 33) = 0 and app_private.rush_stars(20, 33) = 1 and app_private.rush_stars(28, 33) = 1
  and app_private.rush_stars(29, 33) = 2 and app_private.rush_stars(32, 33) = 2 and app_private.rush_stars(33, 33) = 3);
create temp table a2 as select pg_temp.play(1, '1', pg_temp.t(8), 1) as r;
select pg_temp.check('the same level with everyone served: two NEW stars, 2 Pandesal', (select (r->>'stars')::int = 3 and (r->>'new_stars')::int = 2 and (r->>'paid')::int = 2 from a2));
create temp table a3 as select pg_temp.play(1, '1', pg_temp.t(10), 1) as r;
select pg_temp.check('again: no new star, nothing paid', (select (r->>'stars')::int = 3 and (r->>'new_stars')::int = 0 and (r->>'paid')::int = 0 from a3) and pg_temp.bal(1) = 53);
create temp table a4 as select pg_temp.play(1, '1', pg_temp.t(12), 0.6) as r;
select pg_temp.check('a worse run never takes a star away', (app_private.rush_state_at(pg_temp.u(1), pg_temp.t(14))->'stars'->>'1')::int = 3);

-- ── a finish counts once ──
create temp table b0 as select pg_temp.start(2, '1', pg_temp.t(0)) as s;
create temp table b1 as select app_private.rush_finish_at(pg_temp.u(2), (select (s->>'run')::uuid from b0), 10, 0, '{"v":1,"taps":12,"name":"x","ms":"no"}', pg_temp.t(1)) as r;
create temp table b2 as select app_private.rush_finish_at(pg_temp.u(2), (select (s->>'run')::uuid from b0), 10, 0, null, pg_temp.t(1.1)) as r;
select pg_temp.check('a second finish: "replayed", with what the first one gave, and nothing changes',
  (select not (r->>'ok')::boolean and r->>'reason' = 'replayed' and (r->>'stars')::int = 3 and (r->>'paid')::int = 3 and (r->>'new_stars')::int = 3 and (r->>'to_spend')::int = 53 from b2)
  and pg_temp.bal(2) = 53 and (select count(*) = 1 from public.pandesal_ledger where user_id = pg_temp.u(2) and kind = 'game_payout' and ref_type = 'rush_run' and delta = 3000000),
  (select r::text from b2));
select pg_temp.check('the trace keeps only its own keys', (select trace = '{"v": 1, "taps": 12}' from public.rush_runs where id = (select (s->>'run')::uuid from b0)));
create temp table c0 as select pg_temp.start(3, '1', pg_temp.t(0)) as s;
select pg_temp.check('another person''s run: not_found, and the run stays open',
  app_private.rush_finish_at(pg_temp.u(2), (select (s->>'run')::uuid from c0), 10, 0, null, pg_temp.t(1))->>'reason' = 'not_found'
  and (select status = 'open' from public.rush_runs where id = (select (s->>'run')::uuid from c0)));
create temp table c01 as select app_private.rush_finish_at(pg_temp.u(3), (select (s->>'run')::uuid from c0), 10, 0, null, pg_temp.t(0) + interval '27 seconds') as r;
select pg_temp.check('too early: refused, nothing earned, and the run is closed',
  (select r = '{"ok": false, "reason": "early"}' from c01)
  and (select status = 'rejected' and reject_reason = 'early' and stars is null from public.rush_runs where id = (select (s->>'run')::uuid from c0))
  and app_private.rush_finish_at(pg_temp.u(3), (select (s->>'run')::uuid from c0), 10, 0, null, pg_temp.t(1))->>'reason' = 'replayed'
  and not exists (select 1 from public.rush_earned where user_id = pg_temp.u(3)));
create temp table c1 as select pg_temp.start(3, '1', pg_temp.t(2)) as s;
select pg_temp.check('28 seconds is enough for level 1',
  (app_private.rush_finish_at(pg_temp.u(3), (select (s->>'run')::uuid from c1), 6, 4, null, pg_temp.t(2) + interval '28 seconds')->>'ok')::boolean);
create temp table c2 as select pg_temp.start(3, '1', pg_temp.t(4)) as s;
select pg_temp.check('after two hours: late', app_private.rush_finish_at(pg_temp.u(3), (select (s->>'run')::uuid from c2), 10, 0, null, pg_temp.t(125))->>'reason' = 'late');
select pg_temp.check('numbers that do not add up, or none: impossible, never an error', (select bool_and(
    app_private.rush_finish_at(pg_temp.u(4), (pg_temp.start(4, '1', pg_temp.t(x.i * 3))->>'run')::uuid, x.a, x.b, null, pg_temp.t(x.i * 3 + 1))->>'reason' = 'impossible')
  from (values (1, 10, 1), (2, 11, -1), (3, -1, 11), (4, null, 10), (5, 2147483647, 2147483647)) x(i, a, b)));

-- ── the day's own limit, and what is owed ──
create temp table d as select l, pg_temp.play(5, l::text, pg_temp.t(l * 2), 1) as r from generate_series(1, 6) l;
select pg_temp.check('six levels with three stars each: 3, 3, 3, 3, then nothing more today; 6 are owed',
  (select array_agg((r->>'paid')::int order by l) = array[3,3,3,3,0,0] and array_agg((r->>'owed')::int order by l) = array[0,0,0,0,3,6] from d) and pg_temp.bal(5) = 62,
  (select string_agg(r::text, ' ') from d));
select pg_temp.check('a day''s limit in one place: what is paid today is 12', (select sum(amount) = 12 from public.rush_earned where user_id = pg_temp.u(5) and paid_day = '2027-01-10'));
select pg_temp.check('collecting the same day pays nothing', app_private.rush_collect_at(pg_temp.u(5), pg_temp.t(60))->>'paid' = '0' and pg_temp.bal(5) = 62);
select pg_temp.check('the races'' daily net does not move', app_private.game_net_today(pg_temp.u(5), pg_temp.t(60)) = 0
  and (app_private.game_start_at(pg_temp.u(5), 'bamboo', null, pg_temp.t(60), 1)->>'ok')::boolean);
create temp table d1 as select app_private.rush_state_at(pg_temp.u(5), pg_temp.t(0, 1)) as s;
select pg_temp.check('the next day: 12 left again, 6 still owed', (select (s->>'left_today')::int = 12 and (s->>'owed')::int = 6 from d1));
create temp table d2 as select app_private.rush_collect_at(pg_temp.u(5), pg_temp.t(0, 1)) as r;
select pg_temp.check('opening the map then pays the 6, once',
  (select (r->>'paid')::int = 6 and (r->>'owed')::int = 0 and (r->>'left_today')::int = 6 from d2)
  and app_private.rush_collect_at(pg_temp.u(5), pg_temp.t(1, 1))->>'paid' = '0'
  and (select count(*) = 1 from public.pandesal_ledger where user_id = pg_temp.u(5) and ref_type = 'rush_collect' and delta = 6000000));
create temp table d3 as select l, pg_temp.play(5, l::text, pg_temp.t(l * 2, 1), 1) as r from generate_series(7, 9) l;
select pg_temp.check('and a finish pays what is owed first, inside the same 12', (select array_agg((r->>'paid')::int order by l) = array[3,3,0] from d3));
create temp table d4 as select pg_temp.play(5, '10', pg_temp.t(0, 2), 1) as r;
select pg_temp.check('the day after: 3 owed + 3 new = 6', (select (r->>'paid')::int = 6 and (r->>'owed')::int = 0 from d4));
select pg_temp.check('the Manila day turns at midnight there, not in UTC', app_private.rush_left(pg_temp.u(5), '2027-01-12') = 6
  and (app_private.rush_state_at(pg_temp.u(5), '2027-01-12 23:59+08')->>'left_today')::int = 6 and (app_private.rush_state_at(pg_temp.u(5), '2027-01-13 00:01+08')->>'left_today')::int = 12);

-- ── today's rush ──
create temp table e0 as select app_private.rush_state_at(pg_temp.u(5), pg_temp.t(10, 3)) as s;
select pg_temp.check('open after level 5, not done', (select (s->'daily'->>'open')::boolean and not (s->'daily'->>'done')::boolean and s->'daily'->>'stars' is null from e0));
create temp table e1 as select pg_temp.start(5, 'daily', pg_temp.t(10, 3)) as s;
insert into public.rush_earned (user_id, level, part, amount, earned_at, paid_at) select pg_temp.u(6), l, 1, 1, pg_temp.t(0), pg_temp.t(0) from generate_series(1, 10) l;
insert into public.rush_earned (user_id, level, part, amount, earned_at, paid_at) select pg_temp.u(7), l, 1, 1, pg_temp.t(0), pg_temp.t(0) from generate_series(1, 30) l;
select pg_temp.check('the same customers for everyone as far along, another set the next day',
  (select s->>'seed' from e1) = pg_temp.start(6, 'daily', pg_temp.t(11, 3))->>'seed' and (select s->'level' from e1) = pg_temp.start(6, 'daily', pg_temp.t(12, 3))->'level'
  and (select s->>'seed' from e1) <> pg_temp.start(6, 'daily', pg_temp.t(11, 4))->>'seed');
select pg_temp.check('as hard as about their highest cleared level: 8 to 10 for level 10, 18 to 20 at the end, never under 5',
  (select bool_and(app_private.rush_day_level(pg_temp.u(6), d::date) between 8 and 10 and app_private.rush_day_level(pg_temp.u(7), d::date) = 20)
   from generate_series('2027-01-10'::date, '2027-02-10', '1 day') d));
create temp table e2 as select pg_temp.play(6, 'daily', pg_temp.t(20, 3), 0.5) as r;
create temp table e3 as select pg_temp.play(6, 'daily', pg_temp.t(22, 3), 0.7) as r;
create temp table e4 as select pg_temp.play(6, 'daily', pg_temp.t(24, 3), 0.9) as r;
create temp table e5 as select pg_temp.play(6, 'daily', pg_temp.t(26, 3), 1) as r;
create temp table e6 as select pg_temp.play(6, 'daily', pg_temp.t(28, 3), 1) as r;
select pg_temp.check('0 stars pays 0, 1 star pays 1, 2 stars adds nothing, 3 stars tops up to 2, then nothing',
  (select (r->>'paid')::int from e2) = 0 and (select (r->>'paid')::int from e3) = 1 and (select (r->>'paid')::int from e4) = 0
  and (select (r->>'paid')::int from e5) = 1 and (select (r->>'paid')::int from e6) = 0 and pg_temp.bal(6) = 52);
select pg_temp.check('then it is done for today, and new tomorrow', (app_private.rush_state_at(pg_temp.u(6), pg_temp.t(30, 3))->'daily'->>'done')::boolean
  and not (app_private.rush_state_at(pg_temp.u(6), pg_temp.t(0, 4))->'daily'->>'done')::boolean);
create temp table e7 as select pg_temp.play(6, 'daily', pg_temp.t(0, 4), 1) as r;
select pg_temp.check('a day later: 2 at once', (select (r->>'paid')::int = 2 and (r->>'new_stars')::int = 0 from e7));
select pg_temp.check('today''s rush gives no stars on a level', (select count(*) = 10 from public.rush_earned where user_id = pg_temp.u(6) and level is not null));

-- ── how often ──
select pg_temp.check('six starts in a minute, the seventh is too fast', (select array_agg(pg_temp.start(8, '1', pg_temp.t(0) + make_interval(secs => i))->>'ok' order by i)
    = array['true','true','true','true','true','true'] from generate_series(1, 6) i) and pg_temp.start(8, '1', pg_temp.t(0.5))->>'reason' = 'too_fast'
  and (pg_temp.start(8, '1', pg_temp.t(2))->>'ok')::boolean);
insert into public.rush_runs (user_id, level, base_level, run_day, seed, n, min_s, started_at) select pg_temp.u(9), 1, 1, '2027-01-10', 1, 10, 28, pg_temp.t(0) from generate_series(1, 200);
select pg_temp.check('200 starts a Manila day, and a new day is free', pg_temp.start(9, '1', pg_temp.t(30))->>'reason' = 'daily_cap' and (pg_temp.start(9, '1', pg_temp.t(0, 1))->>'ok')::boolean);

-- ── the numbers come from the setting ──
select pg_temp.sw('pandesal_economy', '{"games":{"rush":{"per_star":2,"per_day":5}}}');
create temp table f1 as select pg_temp.play(10, '1', pg_temp.t(0), 1) as r;
select pg_temp.check('per_star 2 and per_day 5: 4 now, 2 kept', (select (r->>'paid')::int = 4 and (r->>'owed')::int = 2 and (r->>'left_today')::int = 1 from f1), (select r::text from f1));
select pg_temp.sw('pandesal_economy', '{}');

-- ── switch off again, grants, books ──
select pg_temp.sw('rush', 'off');
select pg_temp.check('switched off: nothing opens, and what they have stays', app_private.rush_state_at(pg_temp.u(5), pg_temp.t(0, 5))->>'reason' = 'off'
  and exists (select 1 from public.rush_earned where user_id = pg_temp.u(5)));
select pg_temp.check('the app''s users: the four functions only',
  has_function_privilege('authenticated', 'public.rush_state()', 'execute') and has_function_privilege('authenticated', 'public.rush_start(text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.rush_finish(uuid, integer, integer, jsonb)', 'execute') and has_function_privilege('authenticated', 'public.rush_collect()', 'execute')
  and not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where p.proname like 'rush%'
        and (has_function_privilege('anon', p.oid, 'execute') or (s.nspname = 'app_private' and has_function_privilege('authenticated', p.oid, 'execute'))))
  and not has_table_privilege('authenticated', 'public.rush_runs', 'select') and not has_table_privilege('authenticated', 'public.rush_earned', 'select')
  and (select bool_and(relrowsecurity) from pg_class where relname in ('rush_runs', 'rush_earned')));
select pg_temp.check('signed out: refused like the races', pg_temp.raises('select public.rush_state()', '28000') and pg_temp.raises('select public.rush_start(''1'')', '28000')
  and pg_temp.raises('select public.rush_finish(gen_random_uuid(), 1, 1)', '28000') and pg_temp.raises('select public.rush_collect()', '28000'));
select pg_temp.sw('rush', 'on');
select set_config('request.jwt.claim.sub', pg_temp.u(11)::text, false);
select pg_temp.check('signed in, through the public functions', (public.rush_state()->>'ok')::boolean and (public.rush_start('1', 'ios-safari')->>'ok')::boolean
  and public.rush_start('daily')->>'reason' = 'locked' and public.rush_start('nonsense')->>'reason' = 'unknown_level' and public.rush_start(null)->>'reason' = 'unknown_level'
  and (public.rush_collect()->>'paid')::int = 0);
select pg_temp.check('every wallet equals its ledger, and every paid star is in it',
  not exists (select 1 from public.pandesal_wallets w where w.balance < 0 or w.balance <> (select sum(g.delta) from public.pandesal_ledger g where g.user_id = w.user_id))
  and (select sum(g.delta) / 1000000 from public.pandesal_ledger g where g.ref_type in ('rush_run', 'rush_collect'))
    = (select sum(e.amount) from public.rush_earned e where e.paid_day is not null));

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
\endif
