-- Income questions, "Not yet" screen: the "Remind me later" button now does something (2026-11-30).
-- Builds on 20261129200000_income_intake.sql (apply that first). Safe to run more than once.
--
-- WHAT THIS ADDS
--   1. public.pre_screenings.intake_remind_at      when to remind them (30 days after the tap)
--      public.pre_screenings.intake_reminded_at    when the hourly job took it (one reminder, ever)
--      public.pre_screenings.intake_remind_result  what happened: 'sent', or why nothing was sent
--   2. public.pre_screening_remind_later(p_token): the button. Same token rule and grants as
--      pre_screening_intake_save. Only for a row the income questions closed as "Not yet"; the date is set
--      once (a second tap never moves it).
--
-- WHO SENDS IT: no new cron and no new function. loan-access action=start_nudge (the hourly
-- "finish your pre-screening" job) also runs supabase/functions/_shared/intakeRemindLater.ts: one
-- Messenger message through the usual sender, 09:00-21:00 Manila.
--
-- WHAT TO EXPECT: Messenger only delivers inside Meta's 24 hours after the person's last message. Thirty
-- days on, almost nobody is inside it, so for most people NOTHING IS SENT. The row then says
-- 'not_sent:...' and the team gets one Telegram line naming them, so a person can decide what to do. No
-- template message, no WhatsApp and no SMS is sent for this.
--
-- Switch: telegram_bot_settings.intake_remind_later = 'off' stops the job (anything else, or missing = on).
-- Nothing can be due before the income questions are on (prescreen_config.intake) and 30 days have passed.
--
-- ROLLBACK: set the switch to 'off'; drop function public.pre_screening_remind_later(text). The columns
-- can stay.
-- Tests: supabase/tests/intake_remind_later.test.sql.

do $ddl$
declare
  v_before text := current_setting('lock_timeout');
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to run DDL', current_setting('lock_timeout');
  end if;
  alter table public.pre_screenings
    add column if not exists intake_remind_at timestamptz,
    add column if not exists intake_reminded_at timestamptz,
    add column if not exists intake_remind_result text;
  perform set_config('lock_timeout', v_before, true);
end
$ddl$;

comment on column public.pre_screenings.intake_remind_at is 'Income questions, "Not yet": they tapped "Remind me later"; remind on or after this time (tap + 30 days).';
comment on column public.pre_screenings.intake_reminded_at is 'When the hourly job took this reminder (once). Null = still waiting.';
comment on column public.pre_screenings.intake_remind_result is 'sent | not_sent:<why> | skipped:<why>. Messenger delivers only inside its 24-hour window.';

create index if not exists pre_screenings_intake_remind_due_idx on public.pre_screenings (intake_remind_at)
  where intake_remind_at is not null and intake_reminded_at is null;

-- The button on the "Not yet" screen. {"status": "saved", "remind_at": ...} or {"status": "not_for_this"}.
create or replace function public.pre_screening_remind_later(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  s public.pre_screenings;
begin
  select * into s from public.pre_screenings where token = p_token for update;
  if s.id is null then raise exception 'bad_link'; end if;
  -- Only a row the income questions closed as "Not yet" (the final answers once sent, else the saved ones).
  if not coalesce(s.intake_flow, false)
     or not app_private.intake_not_yet(coalesce(s.intake, s.draft_intake, '{}'::jsonb)) then
    return jsonb_build_object('status', 'not_for_this');
  end if;
  if s.intake_remind_at is null then
    update public.pre_screenings set intake_remind_at = now() + interval '30 days' where id = s.id
    returning intake_remind_at into s.intake_remind_at;
  end if;
  return jsonb_build_object('status', 'saved', 'remind_at', s.intake_remind_at);
end;
$function$;

revoke all on function public.pre_screening_remind_later(text) from public;
grant execute on function public.pre_screening_remind_later(text) to anon, authenticated, service_role;

insert into public.telegram_bot_settings (key, value)
values ('intake_remind_later', 'on')
on conflict (key) do nothing;

notify pgrst, 'reload schema';
