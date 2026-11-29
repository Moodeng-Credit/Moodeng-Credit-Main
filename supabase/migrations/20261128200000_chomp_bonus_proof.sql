-- Shark Chomp: the +$1 Shark bonus now needs proof the game was played (2026-11-29).
--
-- APPLY ORDER: its timestamp sorts before migrations already on staging; apply it by hand in the order of
-- 20261129100000_ladder_five_groups.sql DEPLOY_NOTES step 3 (after the ladder file, before
-- 20261129110000_game_lucky_try.sql). Re-running it AFTER game_lucky_try puts its own chomp_level_reward
-- back (that is the ladder file's rollback step e), so don't re-run it by accident.
--
-- Until now chomp_level_reward(p_level) trusted the level number from the browser, so one console call
-- (rpc('chomp_level_reward', { p_level: 3 })) collected the +$1 on a Limit Spin. Now:
--   * The game calls chomp_start() when a run begins (Play / Play again) and gets a session id.
--     At most 30 runs a person per 24 hours.
--   * Each cleared level sends that id. The +$1 is only given when the session is theirs, under 2 hours
--     old, the levels came in order from 1 (1, 2, 3 ...), each one at least 3 seconds after the last
--     (level 1: after the start), the session hasn't given a bonus yet, and they got no Shark bonus from
--     any session in the last 24 hours.
--   * Everything else is unchanged: same return shape, Pandesal points for every level as before (with or
--     without a session), the same waiting-spin / saved-bonus rules, never past the ceiling.
--   * A failed check never raises and never says which check failed: the level just earns no bonus.
-- Not cheat-proof (the game runs in the browser); a one-liner no longer works, and abuse is capped at one
-- +$1 a day and leaves rows in chomp_sessions.
--
-- 3 seconds: a bot playing the real rules (src/lib/sharkChomp.ts) with no reaction time and perfect aim
-- clears a level in 1.9 s at best, 2.4 s at the 1st percentile, 4.1 s median (5,000 runs per level, levels
-- 1–3). People are slower, so 3 s never stops a real player but stops instant scripted calls.
--
-- Signature: the old one-argument function is DROPPED and a two-argument one with p_session DEFAULT NULL
-- takes its place. Keeping both would make every one-argument call ambiguous (Postgres: "function is not
-- unique"; PostgREST cannot pick one), breaking the game for old cached copies. With the default, old
-- clients' rpc('chomp_level_reward', { p_level }) still resolves, to the new function with no session:
-- points as before, no bonus.

create table if not exists public.chomp_sessions (
   id uuid primary key default gen_random_uuid(),
   user_id uuid not null references public.users(id) on delete cascade,
   started_at timestamptz not null default now(),
   last_level integer not null default 0,
   last_level_at timestamptz,
   bonus_granted boolean not null default false
);
create index if not exists chomp_sessions_user_started_idx on public.chomp_sessions (user_id, started_at desc);
alter table public.chomp_sessions enable row level security;
revoke all on public.chomp_sessions from anon, authenticated;

-- A new run of the game. null = signed out, no account row, or 30 runs already in the last 24 hours.
create or replace function public.chomp_start()
returns uuid
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
   v_uid uuid := auth.uid();
   v_id uuid;
begin
   if v_uid is null or not exists (select 1 from public.users u where u.id = v_uid) then
      return null;
   end if;
   -- One at a time per person, so parallel calls can't slip past the cap.
   perform pg_advisory_xact_lock(hashtextextended('chomp_start:' || v_uid::text, 0));
   if (select count(*) from public.chomp_sessions s
       where s.user_id = v_uid and s.started_at > now() - interval '24 hours') >= 30 then
      return null;
   end if;
   insert into public.chomp_sessions (user_id) values (v_uid) returning id into v_id;
   return v_id;
end;
$function$;

revoke all on function public.chomp_start() from public, anon;
grant execute on function public.chomp_start() to authenticated;

drop function if exists public.chomp_level_reward(integer);

-- Same as 20261128060000, plus the session proof for the +$1.
--   { points, bonus, banked }   bonus true = +$1 given; banked true = it was saved for the next spin
create or replace function public.chomp_level_reward(p_level integer, p_session uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
   v_uid uuid := auth.uid();
   v_ok boolean;
   v_today date := (now() at time zone 'Asia/Manila')::date;
   v_count integer;
   v_applied boolean;
   v_points integer := 0;
   v_bonus boolean := false;
   v_banked boolean := false;
   v_sess record;
   v_proof boolean := false;
begin
   if v_uid is null then
      raise exception 'not authenticated' using errcode = '28000';
   end if;
   if p_level is null or p_level < 1 or p_level > 500 then
      return jsonb_build_object('points', 0, 'bonus', false, 'banked', false);
   end if;
   select u.loan_access_status::text = 'approved'
          and u.account_status::text = 'active'
          and u.ghosted_at is null
          and u.blocked_for_good_at is null
          and not exists (select 1 from app_private.voucher_blocked_users b where b.user_id = u.id)
     into v_ok
   from public.users u where u.id = v_uid;
   if not coalesce(v_ok, false) then
      return jsonb_build_object('points', 0, 'bonus', false, 'banked', false, 'reason', 'not_eligible');
   end if;

   -- The proof. Their own session, under 2 hours old; this level is the next one, and not too soon after
   -- the last (or the start). Only then does the session move on. Anything else: just no bonus.
   if p_session is not null then
      -- One claim at a time per person: two sessions can't both pass the once-a-day check.
      perform pg_advisory_xact_lock(hashtextextended('chomp_bonus:' || v_uid::text, 0));
      select s.id, s.started_at, s.last_level, s.last_level_at, s.bonus_granted into v_sess
      from public.chomp_sessions s
      where s.id = p_session and s.user_id = v_uid and s.started_at > now() - interval '2 hours'
      for update;
      if found
         and p_level = v_sess.last_level + 1
         and now() - coalesce(v_sess.last_level_at, v_sess.started_at) >= interval '3 seconds' then
         update public.chomp_sessions set last_level = p_level, last_level_at = now() where id = v_sess.id;
         -- A bonus is given at most 2 hours after its session started, so sessions started in the last
         -- 26 hours cover every bonus of the last 24.
         v_proof := not v_sess.bonus_granted
            and not exists (
               select 1 from public.chomp_sessions o
               where o.user_id = v_uid and o.bonus_granted and o.started_at > now() - interval '26 hours');
      end if;
   end if;

   select count(*) into v_count
   from public.trust_point_events e
   where e.user_id = v_uid and e.source_type = 'game'
     and e.created_at >= (v_today::timestamp at time zone 'Asia/Manila');
   if v_count < 3 then
      select a.applied into v_applied
      from private.award_trust_points(
         v_uid, 'game', md5(v_uid::text || ':' || v_today::text || ':' || p_level::text)::uuid, 'level_cleared',
         1000000, jsonb_build_object('level', p_level, 'day', v_today)) a;
      if v_applied then
         v_points := 1;
      end if;
   end if;

   if p_level >= 3 and v_proof then
      update public.limit_boost_spins s set bonus = 1
      where s.id = (
         select w.id from public.limit_boost_spins w
         where w.user_id = v_uid and w.applied_at is null and w.bonus = 0
         order by w.unlocks_at
         limit 1
         for update skip locked)
      returning true into v_bonus;
      -- Nothing waiting: save it for the next spin (spin-ladder people only, one saved at a time).
      if not coalesce(v_bonus, false)
         and exists (select 1 from public.limit_boost_spins x where x.user_id = v_uid)
         and not exists (select 1 from public.limit_boost_spins w where w.user_id = v_uid and w.applied_at is null) then
         insert into public.limit_spin_bonus_bank (user_id) values (v_uid)
         on conflict (user_id) do nothing
         returning true into v_banked;
         v_bonus := coalesce(v_banked, false);
      end if;
      -- Only a +$1 actually given uses up the session (nothing to put it on: a later level can still try).
      if coalesce(v_bonus, false) then
         update public.chomp_sessions set bonus_granted = true where id = v_sess.id;
      end if;
   end if;

   return jsonb_build_object('points', v_points, 'bonus', coalesce(v_bonus, false), 'banked', coalesce(v_banked, false));
end;
$function$;

revoke all on function public.chomp_level_reward(integer, uuid) from public, anon;
grant execute on function public.chomp_level_reward(integer, uuid) to authenticated;

notify pgrst, 'reload schema';
