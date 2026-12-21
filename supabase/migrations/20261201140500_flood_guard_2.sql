-- Flood guard 2 (2026-12-01): the two writers the 20261130170500_flood_guard audit left open.
-- The live database is on the free plan (500 MB). Nothing here approves, funds, rejects or changes a limit.
--
-- 1. push_subscriptions (register_push_subscription + a direct INSERT / UPDATE policy for the owner)
--    * Each account keeps its 10 newest devices (by last_seen_at). An 11th NEW endpoint silently removes the
--      oldest one; the new device is always kept. A re-register of an endpoint the account already has is the
--      RPC's ON CONFLICT ... DO UPDATE path: it never fires the AFTER INSERT trigger, so it is not counted and
--      removes nothing.
--    * Length caps (real Web Push values: endpoint ~150-800 characters, p256dh 87, auth 22):
--      endpoint > 2,048 bytes, p256dh > 256 or auth > 128 -> the row is silently skipped (the RPC returns NULL,
--      no error); user_agent is cut to 512 and locale to 16. On UPDATE only the columns that change are
--      checked, so the service role's last_success_at / failure_count updates always go through.
-- 2. creator_applications (anon, through creator_apply_start; that function's own caps stay: 3 per email an
--    hour, 60 unverified an hour overall)
--    * Who: the caller's IP from the gateway headers (cf-connecting-ip, else the first x-forwarded-for, the same
--      expression the pre-screening functions use). 5 a minute and 20 a Manila day per IP (roomy for phone
--      carriers' shared addresses); calls with no IP header share one bucket of 10 a minute / 100 a day.
--      Everyone together: 30 a minute, 300 a Manila day (~1.2 MB a day at the ~4 KB row maximum).
--    * Past a cap the insert RAISES 'creator_too_many' (not a silent drop: creator_apply_start returns the new
--      id to the page, and the page already shows "Too many tries" for that error).
--    * The typed fields already have CHECK limits (2,000 for the pitch, 300 or less for the rest).
--      video_path (set by anon through creator_apply_attach_video) is now capped at 300 bytes: a longer one is
--      ignored (the page's own paths are ~85).
-- 3. Retention: app_private.flood_guard_sweep() also deletes creator applications still 'unverified' (the email
--    code was never typed) 30 days after they were started. Nobody reads those: the admin list and the public
--    status check skip 'unverified', the video upload window is 1 day, the code lives 15 minutes and the caps
--    look back 1 hour. 'pending' (the team's queue, listed forever), 'approved' and 'rejected' rows are never
--    deleted. creator_applications existed before the flood guard release, so this block waits behind the
--    same owner switch as the other pre-release tables: telegram_bot_settings.flood_guard_sweep_existing = on.
--    A clip already uploaded to the creator-videos bucket for a deleted row stays in Storage (Storage objects
--    are not deleted from SQL); its folder name is the deleted application id.
--
-- APPLY: after 20261130170500_flood_guard.sql (it replaces app_private.flood_guard_sweep() with the same body
-- plus the creator block). Tables are looked up by name (to_regclass), so it is safe to run twice.
-- NOTE: running 20261130170500_flood_guard.sql again AFTER this one puts its own sweep back (without the
-- creator block): run this one again after it.
-- ROLLBACK: drop trigger flood_guard_2 on public.push_subscriptions / public.creator_applications; drop trigger
--   flood_guard_2_keep on public.push_subscriptions; drop function app_private.fg2_push_subscriptions(),
--   app_private.fg2_push_subscriptions_keep(), app_private.fg2_creator_applications(); re-run
--   20261130170500_flood_guard.sql section 8 for the old sweep.

set lock_timeout = '5s';

create schema if not exists app_private;

-- ── 1. push_subscriptions ───────────────────────────────────────────────────────────────────────────────
create or replace function app_private.fg2_push_subscriptions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT'
     or new.endpoint is distinct from old.endpoint
     or new.p256dh is distinct from old.p256dh
     or new.auth is distinct from old.auth then
    if octet_length(new.endpoint) > 2048 or octet_length(new.p256dh) > 256 or octet_length(new.auth) > 128 then
      return null;
    end if;
  end if;
  if tg_op = 'INSERT' or new.user_agent is distinct from old.user_agent then
    new.user_agent := left(new.user_agent, 512);
  end if;
  if tg_op = 'INSERT' or new.locale is distinct from old.locale then
    new.locale := left(new.locale, 16);
  end if;
  return new;
end;
$function$;

-- After a NEW endpoint is stored: keep that one plus the account's 9 most recently seen, delete the rest.
create or replace function app_private.fg2_push_subscriptions_keep()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  delete from public.push_subscriptions s
   where s.user_id = new.user_id
     and s.id in (
       select k.id from public.push_subscriptions k
        where k.user_id = new.user_id
        order by (k.id = new.id) desc, k.last_seen_at desc, k.created_at desc, k.id desc
        offset 10);
  return null;
end;
$function$;

-- ── 2. creator_applications ─────────────────────────────────────────────────────────────────────────────
create or replace function app_private.fg2_creator_applications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_headers jsonb;
  v_ip text;
begin
  if tg_op = 'UPDATE' then
    if new.video_path is distinct from old.video_path and octet_length(new.video_path) > 300 then
      new.video_path := old.video_path;
    end if;
    return new;
  end if;
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    v_headers := null;
  end;
  v_ip := nullif(btrim(split_part(coalesce(
            v_headers ->> 'cf-connecting-ip',
            v_headers ->> 'x-forwarded-for', ''), ',', 1)), '');
  if v_ip is null then
    if not app_private.flood_guard_take(md5('creator_apply:no-ip')::uuid, 'creator_apply_ip', 10, 100) then
      raise exception 'creator_too_many';
    end if;
  elsif not app_private.flood_guard_take(md5('creator_apply:ip:' || left(v_ip, 100))::uuid, 'creator_apply_ip', 5, 20) then
    raise exception 'creator_too_many';
  end if;
  if not app_private.flood_guard_take(md5('creator_apply:all')::uuid, 'creator_apply_all', 30, 300) then
    raise exception 'creator_too_many';
  end if;
  return new;
end;
$function$;

-- ── 3. the triggers (each only when its table exists) ───────────────────────────────────────────────────
do $$ begin
  if to_regclass('public.push_subscriptions') is not null then
    execute 'drop trigger if exists flood_guard_2 on public.push_subscriptions';
    execute 'create trigger flood_guard_2 before insert or update on public.push_subscriptions
             for each row execute function app_private.fg2_push_subscriptions()';
    execute 'drop trigger if exists flood_guard_2_keep on public.push_subscriptions';
    execute 'create trigger flood_guard_2_keep after insert on public.push_subscriptions
             for each row execute function app_private.fg2_push_subscriptions_keep()';
  end if;
  if to_regclass('public.creator_applications') is not null then
    execute 'drop trigger if exists flood_guard_2 on public.creator_applications';
    execute 'create trigger flood_guard_2 before insert or update on public.creator_applications
             for each row execute function app_private.fg2_creator_applications()';
  end if;
end $$;

-- ── 4. retention sweep: 20261130170500's sweep, unchanged, plus the creator_applications block ───────────
create or replace function app_private.flood_guard_sweep()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  v_out jsonb := '{}'::jsonb;
  v_n bigint;
  v_batch constant integer := 20000;
  v_cfg jsonb := '{}'::jsonb;
  v_existing boolean := false;
begin
  -- Switches (final review 2026-11-30): db_size_alarm {"sweep": false} stops the whole sweep (default on);
  -- the three tables that existed before this release (guided_tour_events, messenger_handoff_attempts,
  -- credit_facility_access_attempts) are swept only once the owner sets flood_guard_sweep_existing = on.
  if to_regclass('public.telegram_bot_settings') is not null then
    begin
      select coalesce(nullif(btrim(s.value), '')::jsonb, '{}'::jsonb) into v_cfg
      from public.telegram_bot_settings s where s.key = 'db_size_alarm';
    exception when others then
      v_cfg := '{}'::jsonb;
    end;
    begin
      select lower(btrim(s.value)) = 'on' into v_existing
      from public.telegram_bot_settings s where s.key = 'flood_guard_sweep_existing';
    exception when others then
      v_existing := false;
    end;
  end if;
  if jsonb_typeof(v_cfg) = 'object' and v_cfg ? 'sweep' and lower(v_cfg ->> 'sweep') = 'false' then
    return jsonb_build_object('skipped', 'sweep off');
  end if;
  v_existing := coalesce(v_existing, false);
  if not v_existing then
    v_out := v_out || jsonb_build_object('existing_tables', 'off');
  end if;
  if to_regclass('public.base_lesson_attempts') is not null then
    begin
      execute $q$
        delete from public.base_lesson_attempts where id in (
          select a.id from public.base_lesson_attempts a
          where a.replay and a.started_at < now() - interval '30 days'
          limit $1)$q$ using v_batch;
      get diagnostics v_n = row_count;
      v_out := v_out || jsonb_build_object('base_lesson_replays', v_n);
      if to_regclass('public.loans') is not null then
        execute $q$
          delete from public.base_lesson_attempts where id in (
            select a.id from public.base_lesson_attempts a
            where not a.replay and a.started_at < now() - interval '180 days'
              and not exists (
                select 1 from public.loans l
                where l.borrower_user_id = a.user_id
                  and l.created_at <= a.started_at and a.started_at <= coalesce(l.repaid_at, now()))
              and a.started_at > (select min(b.started_at) from public.base_lesson_attempts b
                                  where b.user_id = a.user_id and not b.replay)
            limit $1)$q$ using v_batch;
        get diagnostics v_n = row_count;
        v_out := v_out || jsonb_build_object('base_lesson_outside_loans', v_n);
      end if;
    exception when others then
      v_out := v_out || jsonb_build_object('base_lesson_error', sqlerrm);
    end;
  end if;

  if v_existing and to_regclass('public.guided_tour_events') is not null then
    begin
      execute $q$
        delete from public.guided_tour_events where id in (
          select e.id from public.guided_tour_events e where e.created_at < now() - interval '180 days' limit $1)$q$ using v_batch;
      get diagnostics v_n = row_count;
      v_out := v_out || jsonb_build_object('guided_tour_events', v_n);
    exception when others then
      v_out := v_out || jsonb_build_object('guided_tour_events_error', sqlerrm);
    end;
  end if;

  if v_existing and to_regclass('public.messenger_handoff_attempts') is not null then
    begin
      execute $q$
        delete from public.messenger_handoff_attempts where id in (
          select a.id from public.messenger_handoff_attempts a where a.attempted_at < now() - interval '30 days' limit $1)$q$ using v_batch;
      get diagnostics v_n = row_count;
      v_out := v_out || jsonb_build_object('messenger_handoff_attempts', v_n);
    exception when others then
      v_out := v_out || jsonb_build_object('messenger_handoff_attempts_error', sqlerrm);
    end;
  end if;

  if v_existing and to_regclass('public.credit_facility_access_attempts') is not null then
    begin
      execute $q$
        delete from public.credit_facility_access_attempts where ctid = any (array(
          select a.ctid from public.credit_facility_access_attempts a where a.attempted_at < now() - interval '30 days' limit $1))$q$ using v_batch;
      get diagnostics v_n = row_count;
      v_out := v_out || jsonb_build_object('credit_facility_access_attempts', v_n);
    exception when others then
      v_out := v_out || jsonb_build_object('credit_facility_access_attempts_error', sqlerrm);
    end;
  end if;

  -- flood guard 2: creator applications whose email code was never typed, 30 days on (nobody reads them;
  -- pending / approved / rejected are never touched). Behind the same owner switch as the tables above.
  if v_existing and to_regclass('public.creator_applications') is not null then
    begin
      execute $q$
        delete from public.creator_applications where id in (
          select a.id from public.creator_applications a
          where a.status = 'unverified' and a.created_at < now() - interval '30 days' limit $1)$q$ using v_batch;
      get diagnostics v_n = row_count;
      v_out := v_out || jsonb_build_object('creator_applications_unverified', v_n);
    exception when others then
      v_out := v_out || jsonb_build_object('creator_applications_unverified_error', sqlerrm);
    end;
  end if;

  begin
    delete from app_private.flood_guard_counters c where c.updated_at < now() - interval '3 days';
    get diagnostics v_n = row_count;
    v_out := v_out || jsonb_build_object('flood_guard_counters', v_n);
  exception when others then
    v_out := v_out || jsonb_build_object('flood_guard_counters_error', sqlerrm);
  end;

  if to_regclass('app_private.db_size_alarm_sent') is not null then
    begin
      execute 'delete from app_private.db_size_alarm_sent where day_on < current_date - 60';
      get diagnostics v_n = row_count;
      v_out := v_out || jsonb_build_object('db_size_alarm_sent', v_n);
    exception when others then
      v_out := v_out || jsonb_build_object('db_size_alarm_sent_error', sqlerrm);
    end;
  end if;
  return v_out;
end;
$function$;

-- ── 5. grants: nobody but the owner and the service role ────────────────────────────────────────────────
do $$
declare
  f text;
begin
  foreach f in array array[
    'app_private.fg2_push_subscriptions()',
    'app_private.fg2_push_subscriptions_keep()',
    'app_private.fg2_creator_applications()',
    'app_private.flood_guard_sweep()'
  ] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', f);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function app_private.flood_guard_sweep() to service_role';
  end if;
end $$;

reset lock_timeout;

notify pgrst, 'reload schema';
