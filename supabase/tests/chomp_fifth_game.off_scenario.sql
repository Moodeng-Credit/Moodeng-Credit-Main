-- Off = unchanged, end to end: the same Chomp runs on the chain WITHOUT and WITH 20261201150000_chomp_fifth_game
-- print the same lines (games off; games on with pandesal_spend off; games on for an Indonesian account; an account
-- that is not approved; signed out; no session; the race-side numbers). Made-up people only.
-- Runner: scratchpad chomp5/sql/run.mjs, with --skip 20261201150000 for "without".
create or replace function public.o_u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create or replace function public.o_as(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', coalesce(p::text, ''), false) $$;
create or replace function public.o_set(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
-- one run of levels 1..n (human pace), the answers without the session-specific parts
create or replace function public.o_run(n int, p_levels int) returns jsonb language plpgsql as $$
declare s uuid; v jsonb := '[]'; i int;
begin
  perform public.o_as(public.o_u(n));
  s := public.chomp_start();
  for i in 1 .. p_levels loop
    update public.chomp_sessions set started_at = started_at - interval '1 minute', last_level_at = last_level_at - interval '1 minute' where id = s;
    perform public.o_as(public.o_u(n));
    v := v || jsonb_build_array(public.chomp_level_reward(i, s));
  end loop;
  -- a replay and an out-of-order level
  v := v || jsonb_build_array(public.chomp_level_reward(1, s), public.chomp_level_reward(p_levels + 5, s));
  return jsonb_build_object('answers', v, 'last_level', (select last_level from public.chomp_sessions where id = s),
                            'bonus_granted', (select bonus_granted from public.chomp_sessions where id = s));
end $$;
insert into auth.users (id, email, created_at) select public.o_u(n), 'o' || n || '@example.test', '2026-09-01' from generate_series(1, 6) n;
insert into public.users (id, email, username) select public.o_u(n), 'o' || n || '@example.test', 'test_o' || n from generate_series(1, 6) n on conflict (id) do nothing;
update public.users set loan_access_status = 'approved' where id in (select public.o_u(n) from generate_series(1, 5) n);
update public.users set market = 'ID' where id = public.o_u(3);

select 'off' as k, public.o_run(1, 4) as r;
select public.o_set('games', 'on');
select 'games on, spend off' as k, public.o_run(2, 4) as r;
select public.o_set('pandesal_spend', 'on');
select 'Indonesia' as k, public.o_run(3, 4) as r;
select 'not approved' as k, public.o_run(6, 2) as r;
select public.o_set('games', 'off');
select 'spend on, games off' as k, public.o_run(4, 6) as r;
select public.o_as(public.o_u(5));
select 'no session' as k, public.chomp_level_reward(1) as r, public.chomp_level_reward(0) as r0, public.chomp_level_reward(3, gen_random_uuid()) as r3;
select public.o_as(null);
select 'tables' as k, (select count(*) from public.chomp_sessions) as sessions, (select count(*) from public.pandesal_ledger where ref_type = 'chomp_session') as chomp_ledger,
  (select count(*) from public.game_lucky_tries) as tries,
  (select jsonb_agg(jsonb_build_object('u', right(user_id::text, 2), 'net', app_private.game_net_today(user_id, (now() at time zone 'Asia/Manila')::date)) order by user_id) from public.pandesal_wallets) as nets;
select 'races view' as k, app_private.games_view_at(public.o_u(4), now()) as v;
