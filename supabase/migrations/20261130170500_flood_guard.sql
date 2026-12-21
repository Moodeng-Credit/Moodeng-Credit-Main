-- Flood guard (2026-11-30): every borrower-writable measurement / event table gets a per-account cap, a size
-- cap and a key whitelist, and the raw events get a retention sweep; plus a database size report for the
-- daily size alarm (campaign-automations, _shared/dbSizeAlarm.ts). The live database is on the free plan
-- (500 MB). Nothing here approves, funds, rejects or changes a limit.
--
-- HOW: BEFORE triggers on the tables, not wrappers around the functions. A trigger
--   * survives a later `create or replace` of the writing function (every writer here is "safe to apply twice"),
--   * also covers direct inserts (guided_tour_events is written straight from the app, no function),
--   * drops only the LOG row, never the state change around it (a capped base_lesson_event 'finish' still
--     moves lesson_passed_at: cash-out never blocks on a dropped log row),
--   * returns NULL past the cap = the row is silently skipped (no error the app could show).
-- The trigger functions are SECURITY DEFINER with search_path = '' (a borrower's insert fires them; the
-- 2026-11-25 loans trigger broke because it was not).
--
-- What is capped (per account = the row's user_id; per link = the pre_screenings row):
--   base_lesson_attempts   rows: 30 a minute (the function already refuses the 31st with 53400, kept as is: its
--                          test asserts it and sendBaseLessonEvent swallows errors), 150 a Manila day (NEW,
--                          silent). wrong / answers / panels rebuilt with their keys only ({net, at},
--                          {q, pick, ok}, {i, ms}; 40 / 40 / 12 at most), device <= 40 characters.
--   guided_tour_events     rows: 10 a minute, 60 a day. tour_id must be a short id ([A-Za-z0-9_.:-], <= 64)
--                          or the row is dropped; metadata keeps only path (URL path characters, <= 120) and
--                          role ([a-z_], <= 20); shown_count kept only in 0..10000.
--   pre_screenings drafts  pre_screening_save / pre_screening_intake_save rewrite the whole row (up to ~20 KB of
--                          jsonb) on every call: 30 saves a minute and 600 a day per link, and a draft over
--                          128 KB in total, are skipped (the row keeps its last saved draft; the final submit
--                          still carries everything the phone has). The income questions' card saves
--                          (draft_intake only) ARE the answers (submit copies them), so they have their own
--                          bucket: 120 a minute, 2,000 a day per link (each is at most 20,000 characters).
--   messenger_handoff_attempts  ok rows (someone holding a live code) beyond 60 in 10 minutes are not logged;
--                          misses are untouched (they drive the existing lockout).
--   income_documents       files: at most 6 entries of {path <= 300, name <= 200, mime <= 100, size number}
--                          (what /documents and the Messenger intake send). Everything else is dropped.
--
-- Retention: app_private.flood_guard_sweep() (called daily by campaign-automations through
-- public.db_size_report(true)). Batches of 20,000 rows per table per run; each table in its own block.
--   base_lesson_attempts   replays (games played for fun) older than 30 days. Non-replay attempts older than
--                          180 days that are inside NO loan of theirs (loan created_at .. repaid_at, or now) and
--                          are not their first one. Kept: everything loan_behaviour reads (non-replay attempts in
--                          a loan's window) and the first attempt (my_base_lessons() dates "returning" from it).
--   guided_tour_events     older than 180 days (nothing reads them back).
--   messenger_handoff_attempts, credit_facility_access_attempts   older than 30 days (the lockouts look back
--                          10 / 15 minutes).
--   app_private.flood_guard_counters  idle for 3 days.   app_private.db_size_alarm_sent  older than 60 days.
--
-- Size alarm: public.db_size_report(p_sweep) -> {db_bytes, db_mb, top: [10 largest tables, any schema]} and
-- public.db_size_alarm_claim(level) -> true once per Bangkok day per level. Service role only.
-- Settings: telegram_bot_settings.db_size_alarm = {"enabled":true,"warn_mb":350,"urgent_mb":425} (inserted
-- if missing; never overwritten).
--
-- APPLY: after everything on release/tiers-data-games. Every table is looked up by name (to_regclass): a
-- missing table is skipped, so this applies in any order and is safe to run twice.
-- ROLLBACK: drop trigger flood_guard on public.base_lesson_attempts / public.guided_tour_events /
--   public.messenger_handoff_attempts / public.income_documents; drop trigger flood_guard_drafts on
--   public.pre_screenings; drop function public.db_size_report(boolean), public.db_size_alarm_claim(text),
--   app_private.flood_guard_sweep(), app_private.flood_guard_take(uuid, text, integer, integer) and the
--   app_private.fg_* trigger functions; drop table app_private.flood_guard_counters, app_private.db_size_alarm_sent.

set lock_timeout = '5s';

create schema if not exists app_private;

-- ── 1. counters: one row per (subject, bucket) ──────────────────────────────────────────────────────────
create table if not exists app_private.flood_guard_counters (
  subject uuid not null,
  bucket text not null,
  minute_at timestamptz not null default now(),
  minute_n integer not null default 0,
  day_on date not null default ((now() at time zone 'Asia/Manila')::date),
  day_n integer not null default 0,
  dropped bigint not null default 0,
  last_drop_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (subject, bucket)
);
alter table app_private.flood_guard_counters enable row level security;
revoke all on table app_private.flood_guard_counters from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table app_private.flood_guard_counters from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table app_private.flood_guard_counters from authenticated';
  end if;
end $$;

-- True = under both caps (counted). False = over a cap (only `dropped` goes up, so a client stuck in a loop
-- does not eat tomorrow's budget, and a dropped call never counts against the next minute). The row lock
-- (select ... for update) makes parallel calls for the same subject queue up instead of slipping past the cap.
-- minute_n / day_n are accepted rows in the current minute window / Manila day.
create or replace function app_private.flood_guard_take(p_subject uuid, p_bucket text, p_per_min integer, p_per_day integer)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  v_today date := (now() at time zone 'Asia/Manila')::date;
  c app_private.flood_guard_counters%rowtype;
  v_min integer;
  v_day integer;
  v_min_at timestamptz;
begin
  if p_subject is null or p_bucket is null then
    return true;
  end if;
  insert into app_private.flood_guard_counters (subject, bucket, minute_at, minute_n, day_on, day_n)
  values (p_subject, p_bucket, now(), 0, v_today, 0)
  on conflict (subject, bucket) do nothing;
  select * into c from app_private.flood_guard_counters where subject = p_subject and bucket = p_bucket for update;
  if c.minute_at > now() - interval '1 minute' then
    v_min := c.minute_n;
    v_min_at := c.minute_at;
  else
    v_min := 0;
    v_min_at := now();
  end if;
  v_day := case when c.day_on = v_today then c.day_n else 0 end;
  if v_min >= p_per_min or v_day >= p_per_day then
    update app_private.flood_guard_counters
       set minute_at = v_min_at, minute_n = v_min, day_on = v_today, day_n = v_day,
           dropped = dropped + 1, last_drop_at = now(), updated_at = now()
     where subject = p_subject and bucket = p_bucket;
    return false;
  end if;
  update app_private.flood_guard_counters
     set minute_at = v_min_at, minute_n = v_min + 1, day_on = v_today, day_n = v_day + 1, updated_at = now()
   where subject = p_subject and bucket = p_bucket;
  return true;
end;
$function$;

-- ── 2. base_lesson_attempts ─────────────────────────────────────────────────────────────────────────────
create or replace function app_private.fg_base_lesson_attempts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  r jsonb := to_jsonb(new);
begin
  if tg_op = 'INSERT' and not app_private.flood_guard_take(new.user_id, 'base_lesson_attempts', 30, 150) then
    return null;
  end if;
  -- the three detail arrays keep their own keys only, in order, capped
  new.wrong := coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('net', left(e ->> 'net', 24), 'at', left(e ->> 'at', 24))) order by n)
    from jsonb_array_elements(case when jsonb_typeof(r -> 'wrong') = 'array' then r -> 'wrong' else '[]'::jsonb end) with ordinality t(e, n)
    where n <= 40 and jsonb_typeof(e) = 'object'), '[]'::jsonb);
  new.answers := coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'q', case when jsonb_typeof(e -> 'q') = 'number' then e -> 'q' end,
             'pick', left(e ->> 'pick', 24),
             'ok', case when jsonb_typeof(e -> 'ok') = 'boolean' then e -> 'ok' end)) order by n)
    from jsonb_array_elements(case when jsonb_typeof(r -> 'answers') = 'array' then r -> 'answers' else '[]'::jsonb end) with ordinality t(e, n)
    where n <= 40 and jsonb_typeof(e) = 'object'), '[]'::jsonb);
  new.panels := coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'i', case when jsonb_typeof(e -> 'i') = 'number' then e -> 'i' end,
             'ms', case when jsonb_typeof(e -> 'ms') = 'number' then e -> 'ms' end)) order by n)
    from jsonb_array_elements(case when jsonb_typeof(r -> 'panels') = 'array' then r -> 'panels' else '[]'::jsonb end) with ordinality t(e, n)
    where n <= 12 and jsonb_typeof(e) = 'object'), '[]'::jsonb);
  new.device := left(new.device, 40);
  return new;
end;
$function$;

-- ── 3. guided_tour_events (inserted straight from the app as authenticated) ─────────────────────────────
create or replace function app_private.fg_guided_tour_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_meta jsonb := '{}'::jsonb;
begin
  if new.tour_id is null or new.tour_id !~ '^[A-Za-z0-9_.:-]{1,64}$' then
    return null;
  end if;
  if not app_private.flood_guard_take(new.user_id, 'guided_tour_events', 10, 60) then
    return null;
  end if;
  if jsonb_typeof(new.metadata) = 'object' then
    if jsonb_typeof(new.metadata -> 'path') = 'string' and (new.metadata ->> 'path') ~ '^[A-Za-z0-9/_:.?=&%-]{0,120}$' then
      v_meta := v_meta || jsonb_build_object('path', new.metadata ->> 'path');
    end if;
    if jsonb_typeof(new.metadata -> 'role') = 'string' and (new.metadata ->> 'role') ~ '^[a-z_]{1,20}$' then
      v_meta := v_meta || jsonb_build_object('role', new.metadata ->> 'role');
    end if;
  end if;
  new.metadata := v_meta;
  if new.shown_count is not null and new.shown_count not between 0 and 10000 then
    new.shown_count := null;
  end if;
  return new;
end;
$function$;

-- ── 4. pre_screenings drafts (save-as-you-go rewrites the row on every call) ────────────────────────────
create or replace function app_private.fg_pre_screening_drafts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  o jsonb := to_jsonb(old);
  n jsonb := to_jsonb(new);
begin
  -- only a draft save: a draft column changes and the status stays (submit, decide, claim and the team's
  -- updates pass untouched)
  if (n ->> 'status') is distinct from (o ->> 'status')
     or ((n -> 'draft_at') is not distinct from (o -> 'draft_at')
         and (n -> 'draft_answers') is not distinct from (o -> 'draft_answers')
         and (n -> 'draft_docs') is not distinct from (o -> 'draft_docs')
         and (n -> 'draft_videos') is not distinct from (o -> 'draft_videos')
         and (n -> 'draft_intake') is not distinct from (o -> 'draft_intake')) then
    return new;
  end if;
  if coalesce(octet_length((n -> 'draft_answers')::text), 0) + coalesce(octet_length((n -> 'draft_docs')::text), 0)
     + coalesce(octet_length((n -> 'draft_intake')::text), 0) > 131072 then
    return null;
  end if;
  -- The income questions' saves (only draft_intake / draft_at change) are the ANSWERS themselves:
  -- pre_screening_submit copies draft_intake into intake, the phone does not resend them. A skipped one would
  -- lose an answer, so they get their own, roomier bucket (integration review 2026-11-30): 120 a minute and
  -- 2,000 a day per link. Their size is already capped by pre_screening_intake_save (20,000 characters).
  if (n -> 'draft_answers') is not distinct from (o -> 'draft_answers')
     and (n -> 'draft_docs') is not distinct from (o -> 'draft_docs')
     and (n -> 'draft_videos') is not distinct from (o -> 'draft_videos') then
    if not app_private.flood_guard_take(new.id, 'pre_screening_intake', 120, 2000) then
      return null;
    end if;
    return new;
  end if;
  if not app_private.flood_guard_take(new.id, 'pre_screening_drafts', 30, 600) then
    return null;
  end if;
  return new;
end;
$function$;

-- ── 5. messenger_handoff_attempts: ok rows only (misses drive the lockout, untouched) ────────────────────
create or replace function app_private.fg_messenger_handoff_attempts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.ok and (select count(*) from public.messenger_handoff_attempts a
                 where a.ok and a.attempted_at > now() - interval '10 minutes') >= 60 then
    return null;
  end if;
  return new;
end;
$function$;

-- ── 6. income_documents.files: the four keys the app and the Messenger intake send ──────────────────────
create or replace function app_private.fg_income_documents()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  r jsonb := to_jsonb(new);
begin
  if not (r ? 'files') then
    return new;
  end if;
  -- (set through jsonb_populate_record so the function compiles whatever columns the table has)
  new := jsonb_populate_record(new, jsonb_build_object('files', coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'path', left(f ->> 'path', 300),
             'name', left(f ->> 'name', 200),
             'mime', left(f ->> 'mime', 100),
             'size', case when jsonb_typeof(f -> 'size') = 'number' then f -> 'size' end)) order by i)
    from jsonb_array_elements(case when jsonb_typeof(r -> 'files') = 'array' then r -> 'files' else '[]'::jsonb end) with ordinality t(f, i)
    where i <= 6 and jsonb_typeof(f) = 'object'), '[]'::jsonb)));
  return new;
end;
$function$;

-- ── 7. the triggers (each only when its table exists) ───────────────────────────────────────────────────
do $$ begin
  if to_regclass('public.base_lesson_attempts') is not null then
    execute 'drop trigger if exists flood_guard on public.base_lesson_attempts';
    execute 'create trigger flood_guard before insert or update on public.base_lesson_attempts
             for each row execute function app_private.fg_base_lesson_attempts()';
  end if;
  if to_regclass('public.guided_tour_events') is not null then
    execute 'drop trigger if exists flood_guard on public.guided_tour_events';
    execute 'create trigger flood_guard before insert on public.guided_tour_events
             for each row execute function app_private.fg_guided_tour_events()';
  end if;
  if to_regclass('public.pre_screenings') is not null then
    execute 'drop trigger if exists flood_guard_drafts on public.pre_screenings';
    execute 'create trigger flood_guard_drafts before update on public.pre_screenings
             for each row execute function app_private.fg_pre_screening_drafts()';
  end if;
  if to_regclass('public.messenger_handoff_attempts') is not null then
    execute 'drop trigger if exists flood_guard on public.messenger_handoff_attempts';
    execute 'create trigger flood_guard before insert on public.messenger_handoff_attempts
             for each row execute function app_private.fg_messenger_handoff_attempts()';
  end if;
  if to_regclass('public.income_documents') is not null then
    execute 'drop trigger if exists flood_guard on public.income_documents';
    execute 'create trigger flood_guard before insert on public.income_documents
             for each row execute function app_private.fg_income_documents()';
  end if;
end $$;

-- ── 8. retention sweep ──────────────────────────────────────────────────────────────────────────────────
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

-- ── 9. size report + once-a-day claim (service role only) ───────────────────────────────────────────────
create table if not exists app_private.db_size_alarm_sent (
  level text not null check (level in ('warn', 'urgent')),
  day_on date not null,
  sent_at timestamptz not null default now(),
  primary key (level, day_on)
);
alter table app_private.db_size_alarm_sent enable row level security;
revoke all on table app_private.db_size_alarm_sent from public;

-- {db_bytes, db_mb, top: [{table: "schema.name", bytes, mb}] x10, swept?: {...}}. p_sweep: run the retention
-- sweep first (so the sizes read after it). The 10 largest tables in any schema but the system ones.
create or replace function public.db_size_report(p_sweep boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  v_swept jsonb;
  v_bytes bigint;
begin
  if coalesce(p_sweep, false) then
    v_swept := app_private.flood_guard_sweep();
  end if;
  v_bytes := pg_database_size(current_database());
  return jsonb_build_object(
    'db_bytes', v_bytes,
    'db_mb', round(v_bytes / 1048576.0, 1),
    'top', coalesce((
      select jsonb_agg(jsonb_build_object('table', t.name, 'bytes', t.bytes, 'mb', round(t.bytes / 1048576.0, 1)) order by t.bytes desc, t.name)
      from (
        select n.nspname || '.' || c.relname as name, pg_total_relation_size(c.oid) as bytes
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind in ('r', 'm', 'p')
          and n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast')
          and n.nspname not like 'pg_temp%' and n.nspname not like 'pg_toast_temp%'
        order by pg_total_relation_size(c.oid) desc, 1
        limit 10) t), '[]'::jsonb))
    || case when v_swept is null then '{}'::jsonb else jsonb_build_object('swept', v_swept) end;
end;
$function$;

-- True the first time a level is claimed on a Bangkok day; false after (so each level posts once a day).
create or replace function public.db_size_alarm_claim(p_level text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  v_n integer;
begin
  if p_level is null or p_level not in ('warn', 'urgent') then
    return false;
  end if;
  insert into app_private.db_size_alarm_sent (level, day_on)
  values (p_level, (now() at time zone 'Asia/Bangkok')::date)
  on conflict (level, day_on) do nothing;
  get diagnostics v_n = row_count;
  return v_n = 1;
end;
$function$;

-- ── 10. grants: nobody but the owner and the service role ───────────────────────────────────────────────
do $$
declare
  f text;
begin
  foreach f in array array[
    'app_private.flood_guard_take(uuid, text, integer, integer)',
    'app_private.fg_base_lesson_attempts()',
    'app_private.fg_guided_tour_events()',
    'app_private.fg_pre_screening_drafts()',
    'app_private.fg_messenger_handoff_attempts()',
    'app_private.fg_income_documents()',
    'app_private.flood_guard_sweep()',
    'public.db_size_report(boolean)',
    'public.db_size_alarm_claim(text)'
  ] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', f);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table app_private.db_size_alarm_sent from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table app_private.db_size_alarm_sent from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.db_size_report(boolean) to service_role';
    execute 'grant execute on function public.db_size_alarm_claim(text) to service_role';
    execute 'grant execute on function app_private.flood_guard_sweep() to service_role';
  end if;
end $$;

-- ── 11. the alarm's settings (inserted once, never overwritten) ─────────────────────────────────────────
do $$ begin
  if to_regclass('public.telegram_bot_settings') is not null then
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'telegram_bot_settings' and column_name = 'description') then
      execute $q$insert into public.telegram_bot_settings (key, value, description)
        values ('db_size_alarm', '{"enabled":true,"warn_mb":350,"urgent_mb":425}',
                'Daily database size alarm to the team Telegram (campaign-automations): {"enabled":true|false,"warn_mb":350,"urgent_mb":425}')
        on conflict (key) do nothing$q$;
    else
      execute $q$insert into public.telegram_bot_settings (key, value)
        values ('db_size_alarm', '{"enabled":true,"warn_mb":350,"urgent_mb":425}')
        on conflict (key) do nothing$q$;
    end if;
    -- The sweep of the three tables that existed before this release waits for the owner (final review).
    execute $q$insert into public.telegram_bot_settings (key, value)
      values ('flood_guard_sweep_existing', 'off')
      on conflict (key) do nothing$q$;
  end if;
end $$;

reset lock_timeout;

notify pgrst, 'reload schema';
