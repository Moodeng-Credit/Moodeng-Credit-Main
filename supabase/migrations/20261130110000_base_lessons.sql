-- "It must be Base" lessons and games (George, 2026-11-29/30; spec docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md,
-- sections 6l final, 6h and the 6m addendum).
--
-- First-timers get three lessons, each once, stored per ACCOUNT here (not per device):
--   lesson + 3-question check (before the first cash-out or first repayment), pinball (before the first cash-out),
--   push-into-basket (before the first repayment shows the pay-to address).
-- Returning borrowers: a single tick box at cash-out and a one-tap reminder at repay. The app decides placement
-- from my_base_lessons() (src/views/baseLessons/placement.ts).
-- base_lesson_progress.pinball_again / pinball_again_set_at are NOT USED: the first design brought the pinball
-- back after a wrong pick in the cash-out check; that check is one tick box now, so nothing sets or reads them.
-- The columns are left in place (no behaviour hangs on them).
--
-- Measurement (6m addendum): one row per attempt in base_lesson_attempts (started / finished / abandoned, seconds,
-- wrong picks and which network, answers chosen, tries to pass the check, read-again taps, time per panel, tap
-- version, replay for fun, device hint, language). A row left at 'started' = they walked away.
--
-- Switch: telegram_bot_settings.base_lessons (JSON, like openfort_self_gas)
--   {"mode":"off"}                               -> nothing anywhere (default): flows exactly as before
--   {"mode":"test","user_ids":["<uuid>", ...]}    -> only those accounts
--   {"mode":"on"}                                -> everyone (market ID never: Indonesia has no Base lessons)
--
-- No trigger on loans. RLS on, no direct table grants: only these SECURITY DEFINER functions read or write.
-- Safe to apply twice.

create table if not exists public.base_lesson_progress (
   user_id uuid primary key references public.users (id) on delete cascade,
   lesson_passed_at timestamptz,
   pinball_done_at timestamptz,
   basket_done_at timestamptz,
   pinball_again boolean not null default false,
   pinball_again_set_at timestamptz,
   rl_window timestamptz,
   rl_count integer not null default 0,
   created_at timestamptz not null default now(),
   updated_at timestamptz not null default now()
);

create table if not exists public.base_lesson_attempts (
   id uuid primary key default gen_random_uuid(),
   user_id uuid not null references public.users (id) on delete cascade,
   kind text not null check (kind in ('lesson', 'pinball', 'basket', 'toss', 'cashout_tick', 'repay_reminder')),
   shown_at text not null check (shown_at in ('cashout', 'repay', 'play')),
   app text check (app in ('GCrypto', 'PDAX')),
   status text not null default 'started' check (status in ('started', 'finished', 'abandoned')),
   replay boolean not null default false,
   started_at timestamptz not null default now(),
   ended_at timestamptz,
   seconds numeric(8, 1),
   wrong_picks integer not null default 0,
   wrong_networks text[] not null default '{}',
   wrong jsonb not null default '[]'::jsonb,
   answers jsonb not null default '[]'::jsonb,
   check_tries integer not null default 0,
   read_again integer not null default 0,
   panels jsonb not null default '[]'::jsonb,
   tap_version boolean not null default false,
   device text,
   lang text check (lang in ('en', 'fil'))
);

create index if not exists base_lesson_attempts_user_started_idx on public.base_lesson_attempts (user_id, started_at desc);

alter table public.base_lesson_progress enable row level security;
alter table public.base_lesson_attempts enable row level security;
revoke all on table public.base_lesson_progress from public, anon, authenticated;
revoke all on table public.base_lesson_attempts from public, anon, authenticated;

insert into public.telegram_bot_settings (key, value, description)
values (
   'base_lessons',
   '{"mode":"off","user_ids":[]}',
   'Base network lessons + games at cash-out and repay: {"mode":"off"} | {"mode":"test","user_ids":[...]} | {"mode":"on"}'
)
on conflict (key) do nothing;

-- Is the switch on for this account? Accepts the JSON above, and plain 'on' / 'all' / 'off' as a fallback.
create or replace function app_private.base_lessons_on(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
   v_raw text;
   v_cfg jsonb;
   v_mode text;
begin
   if p_user is null then
      return false;
   end if;
   select value into v_raw from public.telegram_bot_settings where key = 'base_lessons';
   if v_raw is null then
      return false;
   end if;
   begin
      v_cfg := v_raw::jsonb;
   exception when others then
      v_cfg := to_jsonb(v_raw);
   end;
   if jsonb_typeof(v_cfg) = 'string' then
      return lower(btrim(v_cfg #>> '{}')) in ('on', 'all');
   end if;
   if jsonb_typeof(v_cfg) <> 'object' then
      return false;
   end if;
   v_mode := lower(coalesce(v_cfg ->> 'mode', 'off'));
   if v_mode in ('on', 'all') then
      return true;
   end if;
   if v_mode = 'test' and jsonb_typeof(v_cfg -> 'user_ids') = 'array' then
      return exists (select 1 from jsonb_array_elements_text(v_cfg -> 'user_ids') x where lower(btrim(x)) = p_user::text);
   end if;
   return false;
end;
$function$;

revoke all on function app_private.base_lessons_on(uuid) from public, anon, authenticated;

-- What the caller should see now. {"enabled": false} when the switch is off for them (or market ID).
-- history_cashout / history_repay: they cashed out / repaid BEFORE they ever met the lessons (e.g. before launch),
-- so they count as returning borrowers.
create or replace function public.my_base_lessons()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
   v_uid uuid := auth.uid();
   v_market text;
   v_p public.base_lesson_progress%rowtype;
   v_cut timestamptz;
begin
   if v_uid is null then
      raise exception 'Not signed in' using errcode = '42501';
   end if;
   select u.market into v_market from public.users u where u.id = v_uid;
   if coalesce(v_market, '') = 'ID' or not app_private.base_lessons_on(v_uid) then
      return jsonb_build_object('enabled', false);
   end if;
   select * into v_p from public.base_lesson_progress where user_id = v_uid;
   v_cut := coalesce((select min(a.started_at) from public.base_lesson_attempts a where a.user_id = v_uid and not a.replay), now());
   return jsonb_build_object(
      'enabled', true,
      'lesson_passed_at', v_p.lesson_passed_at,
      'pinball_done_at', v_p.pinball_done_at,
      'basket_done_at', v_p.basket_done_at,
      'history_cashout', exists (
         select 1 from public.withdrawals w where w.borrower_user_id = v_uid and w.created_at < v_cut
      ),
      'history_repay', exists (
         select 1 from public.loans l
         where l.borrower_user_id = v_uid
           and ((l.repayment_status::text = 'Paid' and coalesce(l.repaid_at, l.funded_at) < v_cut)
                or (coalesce(l.repaid_amount, 0) > 0 and l.funded_at < v_cut))
      )
   );
end;
$function$;

revoke all on function public.my_base_lessons() from public, anon;
grant execute on function public.my_base_lessons() to authenticated;

-- One attempt event from the app: {"action": "start" | "finish" | "abandon", "attempt_id"?, "kind", "where", "app"?,
-- "replay"?, "lang"?, "device"?, "seconds"?, "wrong"?: [{net, at}], "answers"?: [{q, pick, ok}], "check_tries"?,
-- "read_again"?, "panels"?: [{i, ms}], "tap_version"?}. Validated and size-capped (8 KB); at most 30 events a
-- minute per account. Progress moves only on non-replay finishes outside the Play list.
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
            or (e ->> 'q')::numeric not in (1, 2, 3)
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
      elsif v_action = 'finish' and v_kind = 'pinball' and v_where = 'cashout' then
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

-- Admin user page (/admin/user/:id): a compact summary of one borrower's lessons.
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
      'tap_version', (select count(*) from public.base_lesson_attempts a where a.user_id = p_user and a.tap_version),
      'replays', (select count(*) from public.base_lesson_attempts a where a.user_id = p_user and a.replay)
   );
end;
$function$;

revoke all on function public.admin_base_lessons(uuid) from public, anon;
grant execute on function public.admin_base_lessons(uuid) to authenticated;
