-- Where people stop (2027-01-02): how a run of Shark Chomp ends, and where the "Read this once" lesson is left.
-- Nothing a borrower sees, earns or may do changes here. The Shark Chomp reward functions are not touched.
--
-- WHAT IT DOES
--   1. public.chomp_sessions gets six columns (all nullable) and public.chomp_run_end(p_session, p) writes them: how the run ended
--      ('over' = the sharks got her, 'left' = the page went away in the middle), the level, the seconds, sharks bitten, hearts lost,
--      and whether the first-run guide was shown. It never touches last_level, last_level_at or bonus_granted.
--   2. public.base_lesson_attempts gets left_card and left_question (nullable).
--   3. public.base_lesson_event(p): started from 20261206000000_base_lesson_repay_saves.sql (the newest before this one). Changed:
--      it reads left_card / left_question on 'abandon', and an attempt that was left can still be finished (or left again further on).
--      Until now only a 'started' attempt took a second event, so a finish after a leave would have been lost. Every check, cap and
--      the 30 a minute stay. A finished attempt stays finished.
--   4. public.admin_base_lessons(p_user): started from 20261130110000_base_lessons.sql (its only version). Added: last_left.
--
-- APPLY ORDER: after 20261206000000_base_lesson_repay_saves.sql and 20261128200000_chomp_bonus_proof.sql, and BEFORE the app that
-- sends these goes out: the new app sends 'abandon' when the page is hidden, and the older base_lesson_event would then refuse the
-- finish of someone who came back. The older app works with this file as before. Safe to run twice.
--
-- WAY BACK (put the older app back first, for the same reason): run the base_lesson_event part of
-- 20261206000000_base_lesson_repay_saves.sql and the admin_base_lessons part of 20261130110000_base_lessons.sql again, then
--   drop function if exists public.chomp_run_end(uuid, jsonb);
-- The new columns can stay: nothing else reads them.

set lock_timeout = '5s';

alter table public.chomp_sessions
   add column if not exists end_how text,
   add column if not exists end_wave integer,
   add column if not exists end_seconds integer,
   add column if not exists sharks_bitten integer,
   add column if not exists hearts_lost integer,
   add column if not exists guided boolean;
do $$
begin
   if not exists (select 1 from pg_constraint where conname = 'chomp_sessions_end_how_check' and conrelid = 'public.chomp_sessions'::regclass) then
      alter table public.chomp_sessions add constraint chomp_sessions_end_how_check check (end_how in ('over', 'left'));
   end if;
end $$;

alter table public.base_lesson_attempts
   add column if not exists left_card integer,
   add column if not exists left_question integer;

reset lock_timeout;

-- How this run ended. Their own session only; a later call for the same run overwrites an earlier one (left, came back, played on).
create or replace function public.chomp_run_end(p_session uuid, p jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
   v_uid uuid := auth.uid();
   v_how text;
begin
   if v_uid is null or p_session is null or p is null or jsonb_typeof(p) <> 'object' or octet_length(p::text) > 1024 then
      return jsonb_build_object('ok', false);
   end if;
   v_how := p ->> 'end_how';
   if v_how is null or v_how not in ('over', 'left') then
      return jsonb_build_object('ok', false);
   end if;
   update public.chomp_sessions s set
      end_how = v_how,
      end_wave = case when jsonb_typeof(p -> 'end_wave') = 'number' then least(greatest(floor((p ->> 'end_wave')::numeric), 1), 500)::integer end,
      end_seconds = case when jsonb_typeof(p -> 'end_seconds') = 'number' then least(greatest(floor((p ->> 'end_seconds')::numeric), 0), 86400)::integer end,
      sharks_bitten = case when jsonb_typeof(p -> 'sharks_bitten') = 'number' then least(greatest(floor((p ->> 'sharks_bitten')::numeric), 0), 5000)::integer end,
      hearts_lost = case when jsonb_typeof(p -> 'hearts_lost') = 'number' then least(greatest(floor((p ->> 'hearts_lost')::numeric), 0), 5000)::integer end,
      guided = case when jsonb_typeof(p -> 'guided') = 'boolean' then (p ->> 'guided')::boolean end
   where s.id = p_session and s.user_id = v_uid;
   return jsonb_build_object('ok', found);
end;
$function$;

revoke all on function public.chomp_run_end(uuid, jsonb) from public, anon;
grant execute on function public.chomp_run_end(uuid, jsonb) to authenticated;

create or replace function public.base_lesson_event(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
   v_uid uuid := auth.uid();
   v_action text;
   v_kind text;
   v_where text;
   v_app text;
   v_lang text;
   v_replay boolean;
   v_device text;
   v_seconds numeric;
   v_wrong jsonb;
   v_answers jsonb;
   v_panels jsonb;
   v_tries integer;
   v_again integer;
   v_left_card integer;
   v_left_question integer;
   v_id uuid;
   v_status text;
   v_prog public.base_lesson_progress%rowtype;
   v_att public.base_lesson_attempts%rowtype;
begin
   if v_uid is null then
      raise exception 'Not signed in' using errcode = '42501';
   end if;
   if p is null or jsonb_typeof(p) <> 'object' then
      raise exception 'Bad event' using errcode = '22023';
   end if;
   if octet_length(p::text) > 8192 then
      raise exception 'Event too big' using errcode = '22023';
   end if;
   -- switch off for this account (or turned off mid-attempt): nothing is stored
   if not app_private.base_lessons_on(v_uid) then
      return jsonb_build_object('ignored', true);
   end if;

   v_action := p ->> 'action';
   v_kind := p ->> 'kind';
   v_where := p ->> 'where';
   v_app := nullif(p ->> 'app', '');
   v_lang := nullif(p ->> 'lang', '');
   if v_action is null or v_action not in ('start', 'finish', 'abandon') then
      raise exception 'Bad action' using errcode = '22023';
   end if;
   if v_kind is null or v_kind not in ('lesson', 'pinball', 'basket', 'toss', 'cashout_tick', 'repay_reminder') then
      raise exception 'Bad kind' using errcode = '22023';
   end if;
   if v_where is null or v_where not in ('cashout', 'repay', 'play') then
      raise exception 'Bad where' using errcode = '22023';
   end if;
   if v_app is not null and v_app not in ('GCrypto', 'PDAX') then
      raise exception 'Bad app' using errcode = '22023';
   end if;
   if v_lang is not null and v_lang not in ('en', 'fil') then
      raise exception 'Bad lang' using errcode = '22023';
   end if;
   if p ? 'replay' and jsonb_typeof(p -> 'replay') <> 'boolean' then
      raise exception 'Bad replay' using errcode = '22023';
   end if;
   v_replay := coalesce((p ->> 'replay')::boolean, false) or v_where = 'play';
   v_device := nullif(left(regexp_replace(coalesce(p ->> 'device', ''), '[^A-Za-z0-9_]', '', 'g'), 40), '');

   if p ? 'seconds' then
      if jsonb_typeof(p -> 'seconds') <> 'number' or (p ->> 'seconds')::numeric < 0 or (p ->> 'seconds')::numeric > 86400 then
         raise exception 'Bad seconds' using errcode = '22023';
      end if;
      v_seconds := round((p ->> 'seconds')::numeric, 1);
   end if;
   v_wrong := coalesce(p -> 'wrong', '[]'::jsonb);
   v_answers := coalesce(p -> 'answers', '[]'::jsonb);
   v_panels := coalesce(p -> 'panels', '[]'::jsonb);
   if jsonb_typeof(v_wrong) <> 'array' or jsonb_array_length(v_wrong) > 40
      or exists (
         select 1 from jsonb_array_elements(v_wrong) e
         where jsonb_typeof(e) <> 'object'
            or coalesce(e ->> 'net', '') !~ '^[A-Za-z0-9_]{1,24}$'
            or coalesce(e ->> 'at', '') !~ '^[A-Za-z0-9_]{0,24}$'
      ) then
      raise exception 'Bad wrong picks' using errcode = '22023';
   end if;
   if jsonb_typeof(v_answers) <> 'array' or jsonb_array_length(v_answers) > 40
      or exists (
         select 1 from jsonb_array_elements(v_answers) e
         where jsonb_typeof(e) <> 'object'
            or jsonb_typeof(e -> 'q') is distinct from 'number'
            or (e ->> 'q')::numeric not in (1, 2, 3, 4)
            or coalesce(e ->> 'pick', '') !~ '^[A-Za-z0-9_]{1,24}$'
            or jsonb_typeof(e -> 'ok') is distinct from 'boolean'
      ) then
      raise exception 'Bad answers' using errcode = '22023';
   end if;
   if jsonb_typeof(v_panels) <> 'array' or jsonb_array_length(v_panels) > 12
      or exists (
         select 1 from jsonb_array_elements(v_panels) e
         where jsonb_typeof(e) <> 'object'
            or jsonb_typeof(e -> 'i') is distinct from 'number'
            or jsonb_typeof(e -> 'ms') is distinct from 'number'
            or (e ->> 'i')::numeric not between 0 and 20
            or (e ->> 'ms')::numeric not between 0 and 3600000
      ) then
      raise exception 'Bad panels' using errcode = '22023';
   end if;
   if (p ? 'check_tries' and (jsonb_typeof(p -> 'check_tries') <> 'number' or (p ->> 'check_tries')::numeric not between 0 and 999))
      or (p ? 'read_again' and (jsonb_typeof(p -> 'read_again') <> 'number' or (p ->> 'read_again')::numeric not between 0 and 999))
      or (p ? 'tap_version' and jsonb_typeof(p -> 'tap_version') <> 'boolean') then
      raise exception 'Bad counts' using errcode = '22023';
   end if;
   v_tries := coalesce(round((p ->> 'check_tries')::numeric), 0)::integer;
   v_again := coalesce(round((p ->> 'read_again')::numeric), 0)::integer;
   -- where they were when they left: cards read so far, and the question they were on (null = still reading)
   if (p ? 'left_card' and jsonb_typeof(p -> 'left_card') not in ('number', 'null'))
      or (p ? 'left_question' and jsonb_typeof(p -> 'left_question') not in ('number', 'null')) then
      raise exception 'Bad spot' using errcode = '22023';
   end if;
   v_left_card := case when p ->> 'left_card' is not null then least(greatest(round((p ->> 'left_card')::numeric), 0), 12)::integer end;
   v_left_question := case when p ->> 'left_question' is not null then least(greatest(round((p ->> 'left_question')::numeric), 0), 2)::integer end;
   if p ? 'attempt_id' and coalesce(p ->> 'attempt_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Bad attempt id' using errcode = '22023';
   end if;

   -- rate limit: 30 events a minute per account (the progress row holds the window, locked)
   insert into public.base_lesson_progress (user_id) values (v_uid) on conflict (user_id) do nothing;
   select * into v_prog from public.base_lesson_progress where user_id = v_uid for update;
   if v_prog.rl_window is null or v_prog.rl_window <= now() - interval '1 minute' then
      update public.base_lesson_progress set rl_window = now(), rl_count = 1 where user_id = v_uid;
   elsif v_prog.rl_count >= 30 then
      raise exception 'Too many events' using errcode = '53400';
   else
      update public.base_lesson_progress set rl_count = rl_count + 1 where user_id = v_uid;
   end if;

   if v_action = 'start' then
      insert into public.base_lesson_attempts (user_id, kind, shown_at, app, replay, device, lang)
      values (v_uid, v_kind, v_where, v_app, v_replay, v_device, v_lang)
      returning id into v_id;
      return jsonb_build_object('attempt_id', v_id, 'status', 'started');
   end if;

   v_status := case v_action when 'finish' then 'finished' else 'abandoned' end;
   if p ? 'attempt_id' then
      select * into v_att from public.base_lesson_attempts
      where id = (p ->> 'attempt_id')::uuid and user_id = v_uid
      for update;
      if not found then
         raise exception 'Unknown attempt' using errcode = '22023';
      end if;
      if v_att.kind <> v_kind or v_att.shown_at <> v_where then
         raise exception 'Attempt does not match' using errcode = '22023';
      end if;
      -- finished stays finished. Left is not the end: they may leave again further on, or come back and finish it
      if v_att.status = 'finished' then
         return jsonb_build_object('attempt_id', v_att.id, 'status', v_att.status, 'already', true);
      end if;
      v_id := v_att.id;
      v_replay := v_att.replay;
   else
      -- the start event never arrived: record the attempt in one go
      insert into public.base_lesson_attempts (user_id, kind, shown_at, app, replay, device, lang)
      values (v_uid, v_kind, v_where, v_app, v_replay, v_device, v_lang)
      returning id into v_id;
   end if;

   update public.base_lesson_attempts set
      status = v_status,
      ended_at = now(),
      seconds = v_seconds,
      wrong = v_wrong,
      wrong_picks = jsonb_array_length(v_wrong),
      wrong_networks = coalesce((select array_agg(distinct e ->> 'net' order by e ->> 'net') from jsonb_array_elements(v_wrong) e), '{}'),
      answers = v_answers,
      check_tries = v_tries,
      read_again = v_again,
      panels = v_panels,
      left_card = case when v_action = 'abandon' then v_left_card end,
      left_question = case when v_action = 'abandon' then v_left_question end,
      tap_version = coalesce((p ->> 'tap_version')::boolean, false),
      app = coalesce(v_app, app),
      lang = coalesce(v_lang, lang),
      device = coalesce(v_device, device)
   where id = v_id;

   if not v_replay and v_where <> 'play' then
      if v_action = 'finish' and v_kind = 'lesson' then
         update public.base_lesson_progress set lesson_passed_at = coalesce(lesson_passed_at, now()), updated_at = now() where user_id = v_uid;
      elsif v_action = 'finish' and v_kind = 'pinball' and v_where in ('cashout', 'repay') then
         update public.base_lesson_progress set pinball_done_at = coalesce(pinball_done_at, now()), updated_at = now() where user_id = v_uid;
      elsif v_action = 'finish' and v_kind = 'basket' and v_where = 'repay' then
         update public.base_lesson_progress set basket_done_at = coalesce(basket_done_at, now()), updated_at = now() where user_id = v_uid;
      end if;
   end if;

   return jsonb_build_object('attempt_id', v_id, 'status', v_status);
end;
$function$;

revoke all on function public.base_lesson_event(jsonb) from public, anon;
grant execute on function public.base_lesson_event(jsonb) to authenticated;

-- Admin user page: the same summary, plus where their last left lesson stopped.
create or replace function public.admin_base_lessons(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
   v_p public.base_lesson_progress%rowtype;
begin
   if not private.current_user_is_admin() then
      raise exception 'Admins only' using errcode = '42501';
   end if;
   select * into v_p from public.base_lesson_progress where user_id = p_user;
   return jsonb_build_object(
      'switch_on', app_private.base_lessons_on(p_user),
      'lesson_passed_at', v_p.lesson_passed_at,
      'pinball_done_at', v_p.pinball_done_at,
      'basket_done_at', v_p.basket_done_at,
      'attempts', (select count(*) from public.base_lesson_attempts a where a.user_id = p_user and not a.replay),
      'check_tries', (select coalesce(sum(a.check_tries), 0) from public.base_lesson_attempts a
                      where a.user_id = p_user and a.kind = 'lesson' and not a.replay),
      'lesson_wrong_answers', (select coalesce(sum(a.wrong_picks), 0) from public.base_lesson_attempts a
                               where a.user_id = p_user and a.kind = 'lesson' and not a.replay),
      'wrong_networks', coalesce((
         select jsonb_object_agg(net, n order by net) from (
            select e ->> 'net' as net, count(*) as n
            from public.base_lesson_attempts a, jsonb_array_elements(a.wrong) e
            where a.user_id = p_user and not a.replay
            group by 1
         ) x), '{}'::jsonb),
      'abandoned', coalesce((
         select jsonb_object_agg(kind, n order by kind) from (
            select a.kind, count(*) as n from public.base_lesson_attempts a
            where a.user_id = p_user and a.status = 'abandoned' and not a.replay group by 1
         ) x), '{}'::jsonb),
      'walked_away', (select count(*) from public.base_lesson_attempts a
                      where a.user_id = p_user and a.status = 'started' and not a.replay and a.started_at < now() - interval '1 hour'),
      'last_left', (select jsonb_build_object('card', a.left_card, 'question', a.left_question, 'app', a.app, 'at', a.ended_at)
                    from public.base_lesson_attempts a
                    where a.user_id = p_user and a.kind = 'lesson' and a.status = 'abandoned' and not a.replay and a.left_card is not null
                    order by a.ended_at desc limit 1),
      'tap_version', (select count(*) from public.base_lesson_attempts a where a.user_id = p_user and a.tap_version),
      'replays', (select count(*) from public.base_lesson_attempts a where a.user_id = p_user and a.replay)
   );
end;
$function$;

revoke all on function public.admin_base_lessons(uuid) from public, anon;
grant execute on function public.admin_base_lessons(uuid) to authenticated;

notify pgrst, 'reload schema';
