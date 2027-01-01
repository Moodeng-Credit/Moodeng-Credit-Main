-- Behaviour tests for 20270102170000_race_cups.sql, on ONE throwaway local database. Never against production.
-- Order: steps 1 to 7 of supabase/tests/points_and_prizes.test.sql (its stand-ins, then the real ledger, races, Morning Rush and
-- wardrobe, 20270102130000 last), then
--   a. this file (no variables)                          keeps the older play_prizes_at beside it, to compare
--   b. 20270102170000_race_cups.sql                      once and twice
--   c. this file with -v run_tests=1                     expected final line: "N/N passed"
-- Everyone here is made up.
\set ON_ERROR_STOP 1

\if :{?run_tests}
create temp table results (id serial, name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.race(n int, p_game text, p_place int, p_score int, p_times int default 1, p_status text default 'done') returns void language sql as $$
  insert into public.game_plays (user_id, game, play_day, started_at, seed, duration_s, rivals, status, place, score)
  select pg_temp.u(n), p_game, date '2027-01-02' - g, (date '2027-01-02' - g + time '09:00') at time zone 'Asia/Manila', 1, 8, '[]', p_status, p_place, p_score
  from generate_series(1, p_times) g $$;
create or replace function pg_temp.got(n int) returns jsonb language sql as $$ select app_private.play_prizes_at(pg_temp.u(n)) $$;

insert into public.users (id, loan_access_status) select pg_temp.u(n), 'approved' from generate_series(1, 6) n;
select pg_temp.sw('pandesal_spend', 'on'), pg_temp.sw('games', 'on'), pg_temp.sw('hub', 'on'), pg_temp.sw('rush', 'on');

select pg_temp.check('never raced: no race in it', pg_temp.got(1) = '{"ok": true, "stars": 0, "wins": 0, "races": {}}', pg_temp.got(1)::text);
select pg_temp.race(2, 'bamboo', 1, 61, 2), pg_temp.race(2, 'bamboo', 3, 90), pg_temp.race(2, 'tug', 4, 12), pg_temp.race(2, 'bite', 1, 20, 15);
select pg_temp.check('each race on its own: wins and best, a race never won has 0 wins', pg_temp.got(2)->'races' =
  '{"bamboo": {"wins": 2, "best": 90}, "tug": {"wins": 0, "best": 12}, "bite": {"wins": 15, "best": 20}}', pg_temp.got(2)::text);
select pg_temp.check('"wins" is still all of them together', (pg_temp.got(2)->>'wins')::int = 17);
select pg_temp.race(3, 'tug', 1, 50, 1, 'rejected'), pg_temp.race(3, 'tug', null, null, 1, 'open'), pg_temp.race(3, 'bite', null, null, 1, 'abandoned');
select pg_temp.check('a race refused, left or still open is no race', pg_temp.got(3) = '{"ok": true, "stars": 0, "wins": 0, "races": {}}', pg_temp.got(3)::text);
select pg_temp.race(4, 'tug', 4, 0);
select pg_temp.check('finished without one pull: finished, best 0', pg_temp.got(4)->'races' = '{"tug": {"wins": 0, "best": 0}}');
insert into public.rush_earned (user_id, level, part, amount) values (pg_temp.u(2), 1, 1, 1), (pg_temp.u(2), 1, 2, 1);
select pg_temp.check('the rest of the answer is what the older function says, for everyone',
  (select bool_and(pg_temp.got(n) - 'races' = app_private.play_prizes_before(pg_temp.u(n))) from generate_series(1, 6) n));
select pg_temp.sw('rush', 'off');
select pg_temp.check('the same with Morning Rush off',
  (select bool_and(pg_temp.got(n) - 'races' = app_private.play_prizes_before(pg_temp.u(n))) from generate_series(1, 6) n) and pg_temp.got(1)->'stars' = 'null');
select pg_temp.sw('games', 'off');
select pg_temp.check('games off: off', pg_temp.got(2) = '{"ok": false, "reason": "off"}');
select pg_temp.sw('games', 'on');
select set_config('request.jwt.claim.sub', pg_temp.u(2)::text, false);
select pg_temp.check('the public read hands it on', public.my_play_prizes() = pg_temp.got(2));
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check('nobody but the server calls it directly', not has_function_privilege('authenticated', 'app_private.play_prizes_at(uuid)', 'execute')
  and not has_function_privilege('anon', 'app_private.play_prizes_at(uuid)', 'execute') and has_function_privilege('authenticated', 'public.my_play_prizes()', 'execute'));

-- one indexed read, also in a big table
insert into public.game_plays (user_id, game, play_day, started_at, seed, duration_s, rivals, status, place, score)
  select pg_temp.u(5), 'bite', date '2026-12-01' + (g % 30), timestamptz '2026-12-01 09:00+08' + g * interval '1 minute', 1, 30, '[]', 'done', 2, 9 from generate_series(1, 20000) g;
analyze public.game_plays;
create or replace function pg_temp.plan() returns text language plpgsql as $$
declare l text; a text := ''; begin
  for l in execute format('explain select game, count(*) filter (where place = 1), max(score) from public.game_plays where user_id = %L and status = ''done'' group by game', pg_temp.u(2)) loop a := a || l || E'\n'; end loop;
  return a; end $$;
select pg_temp.check('by the index on her id', pg_temp.plan() ~ 'game_plays_user_(day|started)_idx' and pg_temp.plan() !~ 'Seq Scan', pg_temp.plan());

select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ' :: ' || coalesce(detail, '') end from results order by id;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
do $$
begin
  execute replace(pg_get_functiondef('app_private.play_prizes_at(uuid)'::regprocedure), 'app_private.play_prizes_at', 'app_private.play_prizes_before');
end $$;
\endif
