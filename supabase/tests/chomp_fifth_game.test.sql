-- Behaviour tests for 20261201150000_chomp_fifth_game (Shark Chomp pays Pandesal inside the games' daily cap),
-- on ONE throwaway database (PGlite) with every migration applied in file-name order (once; and with the file
-- applied a second time for "twice"). Never against production. Everyone here is made up (t_u(1..20)).
-- Runner: scratchpad chomp5/sql/run.mjs (Supabase stand-ins + the whole chain, then this file statement by
-- statement). Every check prints "ok <name>" or "FAIL <name>"; the last line is "N/N passed".
-- Off = unchanged is also proven by chomp_fifth_game.unchanged_schema.sql (same output without / with the file).
-- Chomp's 3-second rule is met by moving a session's clock back a minute before each level (t_wait).

create table public.t_results (id serial, name text, ok boolean);
create or replace function public.t_check(p_name text, p_ok boolean) returns text language plpgsql as $$
begin
  insert into public.t_results (name, ok) values (p_name, coalesce(p_ok, false));
  return case when coalesce(p_ok, false) then 'ok ' else 'FAIL ' end || p_name;
end $$;
create or replace function public.t_u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create or replace function public.t_as(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', coalesce(p::text, ''), false) $$;
create or replace function public.t_raises(p_sql text, p_code text) returns boolean language plpgsql as $$
begin execute p_sql; return false; exception when others then return sqlstate = p_code; end $$;
create or replace function public.t_set(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function public.t_start(n int) returns uuid language plpgsql as $$
begin perform public.t_as(public.t_u(n)); return public.chomp_start(); end $$;
create or replace function public.t_wait(s uuid) returns void language sql as $$
  update public.chomp_sessions set started_at = started_at - interval '1 minute', last_level_at = last_level_at - interval '1 minute' where id = s $$;
-- one level, played at a human pace
create or replace function public.t_lvl(n int, s uuid, l int) returns jsonb language plpgsql as $$
begin perform public.t_wait(s); perform public.t_as(public.t_u(n)); return public.chomp_level_reward(l, s); end $$;
-- levels a..b of one session; the answers in order
create or replace function public.t_run(n int, s uuid, a int, b int) returns jsonb language plpgsql as $$
declare v jsonb := '[]'; i int;
begin for i in a .. b loop v := v || jsonb_build_array(public.t_lvl(n, s, i)); end loop; return v; end $$;
create or replace function public.t_earned(v jsonb) returns int[] language sql as $$
  select array_agg(coalesce((x->'pandesal'->>'earned')::int, -1) order by o) from jsonb_array_elements(v) with ordinality y(x, o) $$;
create or replace function public.t_left(v jsonb) returns int[] language sql as $$
  select array_agg(coalesce((x->'pandesal'->>'left_today')::int, -1) order by o) from jsonb_array_elements(v) with ordinality y(x, o) $$;
create or replace function public.t_today() returns date language sql as $$ select (now() at time zone 'Asia/Manila')::date $$;
create or replace function public.t_net(n int) returns int language sql as $$ select app_private.game_net_today(public.t_u(n), public.t_today()) $$;
create or replace function public.t_chomp(n int) returns int language sql as $$
  select coalesce(sum(delta) / 1000000, 0)::int from public.pandesal_ledger where user_id = public.t_u(n) and kind = 'game_payout' and ref_type = 'chomp_session' $$;
create or replace function public.t_bal(n int) returns int language sql as $$ select (app_private.pandesal_balance(public.t_u(n)) / 1000000)::int $$;
create or replace function public.t_points(n int, p int) returns void language sql as $$
  select private.award_trust_points(public.t_u(n), 'loan_repayment', gen_random_uuid(), 'on_time_repayment', p::bigint * 1000000, '{}'::jsonb) $$;
-- one race of Bamboo Munch, finished in 1st place (150 beats every rival from the settings ranges)
create or replace function public.t_race(n int, p_score int default 150) returns jsonb language plpgsql as $$
declare s jsonb;
begin
  s := app_private.game_start_at(public.t_u(n), 'bamboo', null, now(), 4242);
  if not (s->>'ok')::boolean then return s; end if;
  return app_private.game_finish_at(public.t_u(n), (s->>'session')::uuid, p_score, null, now() + interval '11 seconds');
end $$;
create or replace function public.t_ledgers_ok() returns boolean language sql as $$
  select not exists (select 1 from public.pandesal_wallets w where w.balance < 0
           or w.balance <> coalesce((select sum(g.delta) from public.pandesal_ledger g where g.user_id = w.user_id), 0)) $$;

insert into auth.users (id, email, created_at)
select public.t_u(n), 'c' || n || '@example.test', '2026-09-01' from generate_series(1, 20) n;
insert into public.users (id, email, username)
select public.t_u(n), 'c' || n || '@example.test', 'test_c' || n from generate_series(1, 20) n
on conflict (id) do nothing;
update public.users set loan_access_status = 'approved' where id in (select public.t_u(n) from generate_series(1, 19) n);
update public.users set market = 'ID' where id = public.t_u(9);
-- 20 stays unapproved

-- ── A. games off (the default): today's answers, nothing written ─────────────────────────────────────────
create table public.t_a as select public.t_start(1) as s;
create table public.t_a_ans as select public.t_run(1, (select s from public.t_a), 1, 3) as v;
select public.t_check('A1 games off: no pandesal key on any level', (select bool_and(not (x ? 'pandesal')) from public.t_a_ans, jsonb_array_elements(v) x));
select public.t_check('A2 games off: the answer is the old shape (points 0, no bonus)',
  (select bool_and(x - 'lucky' = '{"points": 0, "bonus": false, "banked": false}'::jsonb) from public.t_a_ans, jsonb_array_elements(v) x));
select public.t_check('A3 games off: the session still moved (proof unchanged)', (select last_level = 3 from public.chomp_sessions where id = (select s from public.t_a)));
select public.t_check('A4 games off: no chomp row, no wallet, no ledger row',
  (select count(*) = 0 from public.chomp_pandesal) and (select count(*) = 0 from public.pandesal_wallets) and (select count(*) = 0 from public.pandesal_ledger));
select public.t_set('games', 'on');
select public.t_check('A5 games on but pandesal_spend off: still off', not ((public.t_lvl(1, (select s from public.t_a), 4)) ? 'pandesal'));
select public.t_set('pandesal_spend', 'on');

-- ── B. games on: 1 Pandesal per proven level, at most 5 a day ──────────────────────────────────────────
create table public.t_b as select public.t_start(2) as s;
create table public.t_b_ans as select public.t_run(2, (select s from public.t_b), 1, 7) as v;
select public.t_check('B1 levels 1..7 earn 1,1,1,1,1,0,0', (select public.t_earned(v) = array[1,1,1,1,1,0,0] from public.t_b_ans));
select public.t_check('B2 left today 4,3,2,1,0,0,0', (select public.t_left(v) = array[4,3,2,1,0,0,0] from public.t_b_ans));
select public.t_check('B3 points stays 0 and no bonus', (select bool_and((x->>'points')::int = 0 and not (x->>'bonus')::boolean) from public.t_b_ans, jsonb_array_elements(v) x));
select public.t_check('B4 five ledger rows of +1 (game_payout, chomp_session), five chomp rows', public.t_chomp(2) = 5
  and (select count(*) = 5 from public.pandesal_ledger where user_id = public.t_u(2) and ref_type = 'chomp_session' and delta = 1000000)
  and (select count(*) = 5 from public.chomp_pandesal where user_id = public.t_u(2)));
select public.t_check('B5 to_spend in the answer = the balance', (select ((v->4)->'pandesal'->>'to_spend')::int = public.t_bal(2) from public.t_b_ans) and public.t_bal(2) = 5);
select public.t_check('B6 "Pandesal earned" (the score) did not move', app_private.pandesal_earned_units(public.t_u(2)) = 0);
select public.t_check('B7 the day net counts Chomp (5)', public.t_net(2) = 5);
select public.t_check('B8 a new session the same day pays 0', (public.t_lvl(2, public.t_start(2), 1)->'pandesal'->>'earned')::int = 0);

-- ── C. proof: replay, order, pace, no session ──────────────────────────────────────────────────────────
create table public.t_c as select public.t_start(3) as s;
select public.t_check('C1 level 2 first (out of order) pays 0', (public.t_lvl(3, (select s from public.t_c), 2)->'pandesal'->>'earned')::int = 0);
select public.t_check('C2 then level 1 pays 1', (public.t_lvl(3, (select s from public.t_c), 1)->'pandesal'->>'earned')::int = 1);
select public.t_as(public.t_u(3));
select public.t_check('C3 level 2 sent at once (under 3 s) pays 0', (public.chomp_level_reward(2, (select s from public.t_c))->'pandesal'->>'earned')::int = 0);
select public.t_check('C4 level 1 again (replay) pays 0', (public.t_lvl(3, (select s from public.t_c), 1)->'pandesal'->>'earned')::int = 0);
select public.t_check('C5 no session (old copy of the game) pays 0 but says what is left',
  (select (r->'pandesal'->>'earned')::int = 0 and (r->'pandesal'->>'left_today')::int = 4 from (select public.chomp_level_reward(1) as r) x));
select public.t_check('C6 another person''s session pays 0', (public.t_lvl(4, (select s from public.t_c), 2)->'pandesal'->>'earned')::int = 0);
select public.t_check('C7 one chomp row and one ledger row for all of C', (select count(*) = 1 from public.chomp_pandesal where user_id = public.t_u(3)) and public.t_chomp(3) = 1);

-- ── D. one daily cap for races and Chomp (default cap 10) ──────────────────────────────────────────────
select public.t_points(4, 20);
create table public.t_d as select public.t_run(4, public.t_start(4), 1, 5) as chomp;
select public.t_check('D1 Chomp first: 5 Pandesal, net 5', public.t_chomp(4) = 5 and public.t_net(4) = 5);
create table public.t_d_races as select public.t_race(4) as r1, public.t_race(4) as r2, public.t_race(4) as r3;
select public.t_check('D2 races after Chomp: 5, 5, then cut to 4 (the cap); net exactly 10',
  (select (r1->>'payout')::int = 5 and (r2->>'payout')::int = 5 and (r3->>'payout')::int = 4 and (r3->>'daily_full')::boolean from public.t_d_races)
  and public.t_net(4) = 10);
select public.t_set('pandesal_economy', '{"games": {"daily_net_cap": 4}}');
select public.t_points(5, 20);
create table public.t_d5 as select public.t_race(5) as r1, public.t_race(5) as r2;
select public.t_check('D3 races to the cap (4) first', public.t_net(5) = 4);
select public.t_check('D4 then Chomp pays 0 and says 0 left',
  (select (r->'pandesal'->>'earned')::int = 0 and (r->'pandesal'->>'left_today')::int = 0 from (select public.t_lvl(5, public.t_start(5), 1) as r) x)
  and public.t_net(5) = 4);
select public.t_points(6, 20);
create table public.t_d6 as select public.t_run(6, public.t_start(6), 1, 6) as v;
select public.t_check('D5 cap 4: Chomp stops at 4 (left 3,2,1,0,0,0)', (select public.t_earned(v) = array[1,1,1,1,0,0] and public.t_left(v) = array[3,2,1,0,0,0] from public.t_d6));
select public.t_check('D6 then a race starts free and pays 0 (my_pandesal says daily_full)',
  (select (r->>'payout')::int = 0 and (r->>'daily_full')::boolean from (select public.t_race(6) as r) x)
  and public.t_net(6) = 4 and (app_private.games_view_at(public.t_u(6), now())->>'daily_full')::boolean);

-- ── E. a race still open: its entry is left room for ───────────────────────────────────────────────────
select public.t_points(7, 20);
create table public.t_e as select app_private.game_start_at(public.t_u(7), 'bamboo', null, now(), 4242) as g;
create table public.t_e_ans as select public.t_run(7, public.t_start(7), 1, 6) as v;
select public.t_check('E1 cap 4 with a race open (entry 3): Chomp still pays only 4', (select public.t_earned(v) = array[1,1,1,1,0,0] from public.t_e_ans));
select app_private.game_abandon_at(public.t_u(7), (select (g->>'session')::uuid from public.t_e), now() + interval '5 seconds');
select public.t_check('E2 after the race is left (entry back) the day is at the cap, never over', public.t_net(7) = 4);
select public.t_set('pandesal_economy', '{}');

-- ── F. games = test: only the listed person ────────────────────────────────────────────────────────────
select public.t_set('games', 'test');
select public.t_set('games_test_user_ids', public.t_u(10)::text);
select public.t_check('F1 listed: pays', (public.t_lvl(10, public.t_start(10), 1)->'pandesal'->>'earned')::int = 1);
select public.t_check('F2 not listed: today''s answer, no key, no row',
  not (public.t_lvl(11, public.t_start(11), 1) ? 'pandesal') and (select count(*) = 0 from public.chomp_pandesal where user_id = public.t_u(11)));
select public.t_set('games', 'on');

-- ── G. Indonesia and not-eligible people: nothing ──────────────────────────────────────────────────────
select public.t_check('G1 Indonesia: no key, no row, no wallet',
  not (public.t_lvl(9, public.t_start(9), 1) ? 'pandesal') and (select count(*) = 0 from public.chomp_pandesal where user_id = public.t_u(9))
  and (select count(*) = 0 from public.pandesal_wallets where user_id = public.t_u(9)));
select public.t_check('G2 not approved: the old not_eligible answer, as is',
  (select r = '{"points": 0, "bonus": false, "banked": false, "reason": "not_eligible"}'::jsonb from (select public.t_lvl(20, public.t_start(20), 1) as r) x));
select public.t_as(null);
select public.t_check('G3 signed out: still "not authenticated"',
  (select public.t_raises('select public.chomp_level_reward(1)', '28000')));

-- ── H. Manila day rollover: yesterday's 5 do not count today ───────────────────────────────────────────
update public.chomp_pandesal set play_day = play_day - 1 where user_id = public.t_u(2);
select public.t_check('H1 the next day pays again', (public.t_lvl(2, public.t_start(2), 1)->'pandesal'->>'earned')::int = 1);
select public.t_check('H2 and only today''s row counts toward today', public.t_net(2) = 1);

-- ── I. the level-3 lucky try passes through untouched ──────────────────────────────────────────────────
create table public.t_tries (user_id uuid, session uuid);
create or replace function app_private.game_lucky_try_at(p_user uuid, p_session uuid, p_now timestamptz, p_roll numeric)
returns jsonb language plpgsql as $$
begin
  insert into public.t_tries values (p_user, p_session);
  return '{"won": true, "level": 2, "applied": 1, "claim": true}'::jsonb;
end $$;
create table public.t_i as select public.t_start(12) as s;
create table public.t_i_ans as select public.t_run(12, (select s from public.t_i), 1, 3) as v;
select public.t_check('I1 level 3: the lucky try exactly as the old function answers it, plus Pandesal',
  (select (v->2)->'lucky' = '{"won": true, "luck": 2, "claim": true, "amount": 1}'::jsonb and ((v->2)->'pandesal'->>'earned')::int = 1
          and (v->2) - 'pandesal' - 'lucky' = '{"points": 0, "bonus": false, "banked": false}'::jsonb from public.t_i_ans)
  and (select count(*) = 1 from public.t_tries where user_id = public.t_u(12)));
select public.t_set('games', 'off');
create table public.t_i2 as select public.t_run(13, public.t_start(13), 1, 3) as v;
select public.t_set('games', 'on');
select public.t_check('I2 games off: the same level-3 answer minus the Pandesal key',
  (select (a.v->2) - 'pandesal' = (b.v->2) from public.t_i_ans a, public.t_i2 b));
-- a Pandesal failure never undoes the level or the try
alter function app_private.chomp_pandesal_at(uuid, uuid, integer, boolean, timestamptz) rename to t_real_pay;
create or replace function app_private.chomp_pandesal_at(p_user uuid, p_session uuid, p_level integer, p_proven boolean, p_now timestamptz)
returns jsonb language plpgsql as $$ begin raise exception 'boom'; end $$;
create table public.t_i3 as select public.t_start(14) as s;
create table public.t_i3_ans as select public.t_run(14, (select s from public.t_i3), 1, 3) as v;
select public.t_check('I3 payout error: lucky try still answered, no Pandesal key, session moved and marked',
  (select (v->2)->'lucky' = '{"won": true, "luck": 2, "claim": true, "amount": 1}'::jsonb and not ((v->2) ? 'pandesal') from public.t_i3_ans)
  and (select last_level = 3 and bonus_granted from public.chomp_sessions where id = (select s from public.t_i3))
  and (select count(*) = 1 from public.t_tries where user_id = public.t_u(14)));
drop function app_private.chomp_pandesal_at(uuid, uuid, integer, boolean, timestamptz);
alter function app_private.t_real_pay(uuid, uuid, integer, boolean, timestamptz) rename to chomp_pandesal_at;

-- ── J. structure, grants, ledgers ──────────────────────────────────────────────────────────────────────
select public.t_check('J1 wrapped once: the base and the races'' net are the old bodies',
  pg_get_functiondef('app_private.chomp_level_reward_base(integer, uuid)'::regprocedure) not like '%chomp_pandesal%'
  and pg_get_functiondef('app_private.game_net_races(uuid, date)'::regprocedure) not like '%chomp%'
  and pg_get_functiondef('public.chomp_level_reward(integer, uuid)'::regprocedure) like '%chomp_level_reward_base%'
  and pg_get_functiondef('app_private.game_net_today(uuid, date)'::regprocedure) like '%game_net_races%'
  and to_regprocedure('public.chomp_level_reward_base(integer, uuid)') is null);
select public.t_check('J2 grants: borrowers call the wrapper only; anon nothing; the table is closed',
  has_function_privilege('authenticated', 'public.chomp_level_reward(integer, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.chomp_level_reward(integer, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.chomp_level_reward_base(integer, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.chomp_pandesal_at(uuid, uuid, integer, boolean, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.game_net_races(uuid, date)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.game_net_today(uuid, date)', 'execute')
  and not has_table_privilege('authenticated', 'public.chomp_pandesal', 'select'));
select public.t_check('J3 every wallet equals its ledger', public.t_ledgers_ok());
select public.t_check('J4 the old one-argument call still resolves (signature kept)',
  (select count(*) = 1 from pg_proc where proname = 'chomp_level_reward' and pronamespace = 'public'::regnamespace and pronargdefaults = 1));

select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from public.t_results;
select name as failed from public.t_results where not ok order by id;
