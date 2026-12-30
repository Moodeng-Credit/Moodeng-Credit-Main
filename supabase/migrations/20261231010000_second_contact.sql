-- "Which do you use most?": WhatsApp or Viber, and the number. One light question at the end of a loan request.
--
-- George, 2026-12-30: "just ask, do you use Viber or do you use WhatsApp? ... what is the one that you use the most? And then
-- we can always verify it later ... make it like secondary contact number", and "it doesnt have to be immediate, we just get
-- the info at the end, it could even batch". So: no code, no waiting, and nothing here can stop a loan request.
--
-- Why its own columns:
--   whatsapp_number / whatsapp_verified_at mean a number PROVEN by a message from that phone. This one is only typed.
--   viber_number turns Viber reminders on: public.set_my_viber_number queues a welcome message, posts to the team, and from
--   then on private.messenger_reminder_candidates leaves the person out of the Messenger reminders. Payment checks also read
--   it as one of their own numbers. An answer to a question must do none of that.
--
-- Switch: telegram_bot_settings.second_contact_question = off | test | on. It starts on 'off' = nobody is asked.
--   test  only accounts marked is_test
--   on    everyone, except: Indonesia (market 'ID'), a confirmed WhatsApp, a Viber number on file, or already answered
--
-- The batch: every 30 minutes private.second_contact_check marks a typed WhatsApp number as checked when a message from that
-- number has reached our own receiver (public.whatsapp_messages). It proves the number writes to us on WhatsApp, not whose
-- phone it is, so nothing may read it as whatsapp_verified_at. Viber numbers are never checked by it.
--
-- Needs 20261230220000_whatsapp_direct.sql. Nothing here sends a message. Safe to run again.
--
-- ROLLBACK: set the switch to 'off' (enough by itself), or
--   select cron.unschedule('second-contact-check'); delete from private.cron_tasks where jobname = 'second-contact-check';
--   drop trigger trg_keep_second_contact_server_only on public.users;
--   drop function app_private.keep_second_contact_server_only(), public.save_my_second_contact(text, text),
--     public.second_contact_asks_me(), private.second_contact_check();
--   alter table public.users drop column second_contact_app, drop column second_contact_number,
--     drop column second_contact_at, drop column second_contact_checked_at;

set lock_timeout = '3s';

-- ── 1. The answer ──
alter table public.users
  add column if not exists second_contact_app text check (second_contact_app in ('whatsapp', 'viber', 'none')),
  add column if not exists second_contact_number text,
  add column if not exists second_contact_at timestamptz,
  add column if not exists second_contact_checked_at timestamptz;

comment on column public.users.second_contact_app is 'The chat app they say they use most: whatsapp, viber, or none of the two.';
comment on column public.users.second_contact_number is 'The number they typed for it, digits only. NOT proven: never use it as whatsapp_number.';
comment on column public.users.second_contact_at is 'When they answered.';
comment on column public.users.second_contact_checked_at is 'When we saw a WhatsApp message from that number (private.second_contact_check).';

-- ── 2. Only the function below writes them ──
-- The old value is kept quietly instead of raising, so a save that also carries other fields still goes through.
create or replace function app_private.keep_second_contact_server_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Not SECURITY DEFINER on purpose: current_user must be the role that is saving.
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.second_contact_app := null;
    new.second_contact_number := null;
    new.second_contact_at := null;
    new.second_contact_checked_at := null;
    return new;
  end if;
  new.second_contact_app := old.second_contact_app;
  new.second_contact_number := old.second_contact_number;
  new.second_contact_at := old.second_contact_at;
  new.second_contact_checked_at := old.second_contact_checked_at;
  return new;
end;
$$;
revoke all on function app_private.keep_second_contact_server_only() from public;

create or replace trigger trg_keep_second_contact_server_only
  before insert or update of second_contact_app, second_contact_number, second_contact_at, second_contact_checked_at
  on public.users
  for each row execute function app_private.keep_second_contact_server_only();

-- ── 3. Save it ──
-- True = saved. False = not an app we ask about, or not a number. The same reading of a number as src/lib/secondContact.ts.
create or replace function public.save_my_second_contact(p_app text, p_number text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_app text := lower(btrim(coalesce(p_app, '')));
  v_number text := regexp_replace(coalesce(p_number, ''), '\D', '', 'g');
begin
  if v_uid is null then
    raise exception 'not signed in';
  end if;
  if v_app not in ('whatsapp', 'viber', 'none') then
    return false;
  end if;

  if v_app = 'none' then
    v_number := null;
  else
    v_number := regexp_replace(v_number, '^00', '');
    if v_number ~ '^09\d{9}$' then
      v_number := '63' || substr(v_number, 2);
    elsif v_number ~ '^6309\d{9}$' then
      v_number := '63' || substr(v_number, 4);
    end if;
    if v_number !~ '^[1-9]\d{7,14}$' then
      return false;
    end if;
  end if;

  update public.users u
     set second_contact_app = v_app,
         second_contact_number = v_number,
         second_contact_at = now(),
         -- The same answer again keeps its check; another app or number starts unchecked.
         second_contact_checked_at = case
           when u.second_contact_app = v_app and u.second_contact_number = v_number then u.second_contact_checked_at end
   where u.id = v_uid
     and u.market is distinct from 'ID';
  return found;
end;
$$;
revoke all on function public.save_my_second_contact(text, text) from public, anon;
grant execute on function public.save_my_second_contact(text, text) to authenticated;

-- ── 4. Ask this person? ──
insert into public.telegram_bot_settings (key, value) values ('second_contact_question', 'off') on conflict (key) do nothing;

create or replace function public.second_contact_asks_me()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case lower(btrim(s.value)) when 'on' then true when 'test' then coalesce(u.is_test, false) else false end
           and u.market is distinct from 'ID'
           and u.whatsapp_verified_at is null
           and u.viber_number is null
           and u.second_contact_at is null
      from public.users u
      join public.telegram_bot_settings s on s.key = 'second_contact_question'
     where u.id = auth.uid()), false);
$$;
revoke all on function public.second_contact_asks_me() from public, anon;
grant execute on function public.second_contact_asks_me() to authenticated;

-- ── 5. The batch ──
create or replace function private.second_contact_check()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.users u
     set second_contact_checked_at = now()
   where u.second_contact_app = 'whatsapp'
     and u.second_contact_checked_at is null
     and exists (select 1 from public.whatsapp_messages m where m.phone = u.second_contact_number and m.direction = 'in');
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function private.second_contact_check() from public, anon, authenticated;

-- Only the few rows that still wait, so the batch never walks the whole table.
create index if not exists users_second_contact_waiting_idx on public.users (second_contact_number)
  where second_contact_app = 'whatsapp' and second_contact_checked_at is null;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('second-contact-check', '26,56 * * * *', 'select private.second_contact_check()');
    -- It shares one connection with the other jobs (docs/SCHEDULED_JOBS.md).
    insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
    values ('second-contact-check', 30, 26, null, '26,56 * * * *', 80)
    on conflict (jobname) do nothing;
    perform private.cron_fold('second-contact-check');
  end if;
end;
$cron$;

reset lock_timeout;
notify pgrst, 'reload schema';
