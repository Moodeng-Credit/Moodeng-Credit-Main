-- "3 things to know before your call" in registration (owner, 2026-12-01). The interactive lesson
-- public/lessons/before-your-call.html was live at moodeng.app/lessons/before-your-call.html but only the admin
-- preview (/admin/lessons-preview) showed it. It now opens once per person right before they book their call
-- (/onboarding/connect, the 'call' page), is linked from the booked-call and day-before Messenger messages and has
-- a tile in "While you wait". Its public page is moodeng.app/before-your-call.
--
-- Switch telegram_bot_settings 'call_lesson' = off (default) | test | on (+ call_lesson_test_user_ids, comma
-- separated users.id). Off = everything exactly as before: the app asks call_lesson_context(), gets {on:false} and
-- shows nothing new; the edge functions ask call_lesson_due_for() and add no line. Indonesia (users.market 'ID')
-- never gets it. DO NOT switch it on before app_private.ladder_live() is true: the "When to pay" lesson teaches the
-- new ladder (paying early is fine and still grows the limit, the late-48h half step).
--
-- Per person: public.call_lesson_progress (one row; RLS on, no table grants; only these functions touch it).
--   shown_at    the first time the step opened in registration
--   done_at     they played it to the end (the lesson's own finish), anywhere
--   skipped_at  they tapped "Skip for now" in registration (the step does not open again; the reminder line and
--               the hub tile still offer it until done_at is set)
--
-- public.call_lesson_context() → jsonb (signed in): {on:false} | {on:true, done, skipped, shown, grows}
--   grows = can this person's limit grow at all? false only when app_private.limit_ceiling says 'frozen' (the
--   ladder's no-growth group). The lesson then teaches "pay by day 30 / late = no new loans" and no growth zones.
--   Never named or explained to the borrower. Before income review the group comes from their sign-up income
--   answer (no answer = the default group, which grows); the ladder gate closed, or any error = true.
-- public.call_lesson_mark(p_result text) → jsonb: 'shown' | 'done' | 'skipped' (first time kept; 'done' always
--   wins over a skip). {ok:false} when the switch is off for them.
-- public.call_lesson_due_for(p_user uuid) → boolean (service role only, for the call messages): switch on for that
--   person and not done yet.
--
-- Safe to run twice. Read-only for everything else.
-- ROLLBACK: drop function public.call_lesson_due_for(uuid); drop function public.call_lesson_mark(text);
--   drop function public.call_lesson_context(); drop function app_private.call_lesson_on(uuid);
--   drop table public.call_lesson_progress;
--   delete from public.telegram_bot_settings where key in ('call_lesson', 'call_lesson_test_user_ids');
-- Tests: supabase/tests/call_lesson.test.sql.

insert into public.telegram_bot_settings (key, value) values ('call_lesson', 'off'), ('call_lesson_test_user_ids', '')
on conflict (key) do nothing;

create table if not exists public.call_lesson_progress (
  user_id uuid primary key references public.users (id) on delete cascade,
  shown_at timestamptz,
  done_at timestamptz,
  skipped_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.call_lesson_progress enable row level security;
revoke all on table public.call_lesson_progress from public, anon, authenticated;

create or replace function app_private.call_lesson_on(p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text := lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'call_lesson'), '')));
  v_ids text;
begin
  if p_user is null then
    return false;
  end if;
  if coalesce((select upper(u.market) from public.users u where u.id = p_user), '') = 'ID' then
    return false;
  end if;
  if v = 'on' then
    return true;
  end if;
  if v = 'test' then
    v_ids := lower(regexp_replace(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'call_lesson_test_user_ids'), ''), '\s', '', 'g'));
    return lower(p_user::text) = any (string_to_array(v_ids, ','));
  end if;
  return false;
exception when others then
  return false;
end;
$function$;

revoke all on function app_private.call_lesson_on(uuid) from public, anon, authenticated;

create or replace function public.call_lesson_context()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_me uuid := auth.uid();
  v_row public.call_lesson_progress;
  v_grows boolean := true;
begin
  if v_me is null or not app_private.call_lesson_on(v_me) then
    return jsonb_build_object('on', false);
  end if;
  select * into v_row from public.call_lesson_progress p where p.user_id = v_me;
  begin
    v_grows := not coalesce((app_private.limit_ceiling(v_me) ->> 'frozen')::boolean, false);
  exception when others then
    v_grows := true;
  end;
  return jsonb_build_object(
    'on', true,
    'done', v_row.done_at is not null,
    'skipped', v_row.skipped_at is not null,
    'shown', v_row.shown_at is not null,
    'grows', coalesce(v_grows, true)
  );
end;
$function$;

revoke all on function public.call_lesson_context() from public, anon;
grant execute on function public.call_lesson_context() to authenticated;

create or replace function public.call_lesson_mark(p_result text)
returns jsonb language plpgsql volatile security definer set search_path to '' as $function$
declare
  v_me uuid := auth.uid();
  v_result text := lower(btrim(coalesce(p_result, '')));
begin
  if v_me is null or v_result not in ('shown', 'done', 'skipped') then
    return jsonb_build_object('ok', false);
  end if;
  if not app_private.call_lesson_on(v_me) then
    return jsonb_build_object('ok', false);
  end if;
  insert into public.call_lesson_progress as p (user_id, shown_at, done_at, skipped_at)
  values (
    v_me,
    now(),
    case when v_result = 'done' then now() end,
    case when v_result = 'skipped' then now() end
  )
  on conflict (user_id) do update set
    shown_at = coalesce(p.shown_at, excluded.shown_at),
    done_at = coalesce(p.done_at, excluded.done_at),
    skipped_at = coalesce(p.skipped_at, excluded.skipped_at),
    updated_at = now();
  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.call_lesson_mark(text) from public, anon;
grant execute on function public.call_lesson_mark(text) to authenticated;

create or replace function public.call_lesson_due_for(p_user uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
  select app_private.call_lesson_on(p_user)
     and not exists (select 1 from public.call_lesson_progress p where p.user_id = p_user and p.done_at is not null);
$function$;

revoke all on function public.call_lesson_due_for(uuid) from public, anon, authenticated;
grant execute on function public.call_lesson_due_for(uuid) to service_role;
