-- Base lessons: save what borrowers finish at Repay.
--
-- Found 2026-12-05 from base_lesson_attempts:
--  1. The quiz got a 4th answer on 2026-12-02 ("which app do you use", q = 4). The check below only allowed
--     q 1-3, so every quiz finish since then was refused: 0 quiz rows finished, lesson_passed_at never set.
--  2. A finished pinball was saved only at cash-out. Since 2026-12-03 Repay shows the pinball "only if they've
--     never played it" (placement.ts), which reads pinball_done_at. Borrowers who cashed out before the lessons
--     launched never get the cash-out pinball, so theirs stayed empty and Repay showed the pinball on EVERY
--     repayment (one borrower played it twice in 17 minutes).
-- Same function as 20261130110000_base_lessons.sql with those two lines changed, plus a one-time fill for the
-- people who already finished a pinball at Repay.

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
      if v_att.status <> 'started' then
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

-- One-time fill: a pinball already finished at Repay counts as played.
update public.base_lesson_progress p
set pinball_done_at = done.first_done, updated_at = now()
from (
   select user_id, min(ended_at) as first_done
   from public.base_lesson_attempts
   where kind = 'pinball' and shown_at = 'repay' and status = 'finished' and not replay and ended_at is not null
   group by user_id
) done
where p.user_id = done.user_id and p.pinball_done_at is null;
