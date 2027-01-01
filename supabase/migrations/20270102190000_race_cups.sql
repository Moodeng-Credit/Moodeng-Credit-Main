-- A cup for each race (2027-01-02): bronze at her 1st win of a race, silver at 5, gold at 15. Nothing new is stored and nothing is
-- paid: the cups are read off the races she has finished.
--
-- REPLACED, from its newest version (20270102130000_points_and_prizes.sql) with only this added
--   app_private.play_prizes_at(uuid)   + 'races': {"bamboo": {"wins": 2, "best": 61}, ...}, one entry for each race she has finished at
--                                      least once. 'stars' and 'wins' say exactly what they said before.
-- Not changed: public.my_play_prizes() (it hands this answer on), every game_ and rush_ function, every table and index.
-- It reads game_plays once, by user (game_plays_user_day_idx), as before.
--
-- APPLY ORDER: after 20270102130000_points_and_prizes.sql. Before or after the web release: an older app ignores 'races', and the new
-- app shows no cups until it is there. Safe to run more than once.
-- ROLLBACK: run app_private.play_prizes_at from 20270102130000_points_and_prizes.sql again.
-- Tests: supabase/tests/race_cups.test.sql.

create or replace function app_private.play_prizes_at(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_stars integer;
  v_wins bigint;
  v_races jsonb;
begin
  if not app_private.pe_on('games', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  select count(*) into v_stars from public.rush_earned e where e.user_id = p_user and e.level is not null;
  select coalesce(sum(r.wins), 0), coalesce(jsonb_object_agg(r.game, jsonb_build_object('wins', r.wins, 'best', r.best)), '{}')
    into v_wins, v_races
  from (select p.game, count(*) filter (where p.place = 1) as wins, coalesce(max(p.score), 0) as best
        from public.game_plays p where p.user_id = p_user and p.status = 'done' group by p.game) r;
  return jsonb_build_object('ok', true,
    'stars', case when v_stars > 0 or app_private.rush_on(p_user) then v_stars end,
    'wins', v_wins,
    'races', v_races);
end;
$function$;

revoke all on function app_private.play_prizes_at(uuid) from public, anon, authenticated;
