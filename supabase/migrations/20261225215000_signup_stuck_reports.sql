-- Sign-up: where a person got stuck, kept on the server (2026-12-25).
--
-- Until now the reason someone stopped at the Messenger step, the reminders step or in the middle of the
-- interview lived only in PostHog (contact_verify_*, contact_push_stuck_reported, prescreen_step). The
-- database and the team saw nothing: a person was simply "signed up, no Messenger" or "interview open".
--
-- public.signup_stuck_reports keeps ONE row per person, step and reason, written by the app at the moment
-- the person is stuck (never when the app starts):
--   step = 'contact'    reason = not_opened | auto_open_ignored | returned_unconfirmed | bounced | timeout |
--                                resumed | no_messenger_app | start_failed          detail = where (connect, …)
--   step = 'reminders'  reason = blocked | failed | in_app                           detail = android | ios | other
--   step = 'interview'  reason = screen                                               detail = the screen they are on
--                                                                                     (intro, video, q:job_photo1, intake:proof,
--                                                                                      interview:video:v_work, …)
--                       reason = camera_denied | camera_timeout | picker_blocked | camera_problem | not_heard |
--                                sound_none | sound_hard | questions_not_loaded | questions_skipped   detail = null
-- `at` = the last time it happened (for reason 'screen': when they reached that screen), `first_at` = the
-- first time, `times` = how often, `browser` = "Android · Chrome" as the phone describes itself.
--
-- A row is only a note for the team. Nothing here approves, turns down, holds or messages anyone.
-- A contact row means something only while users.messenger_verified_at is null; an interview row only
-- while the person has no sent pre-screening.
--
-- Switch: telegram_bot_settings.signup_stuck_reports = 'off' stops the writing (no row = on).

create table if not exists public.signup_stuck_reports (
  user_id  uuid        not null references public.users (id) on delete cascade,
  step     text        not null check (step in ('contact', 'reminders', 'interview')),
  reason   text        not null check (reason ~ '^[a-z0-9_]{1,40}$'),
  detail   text,
  browser  text,
  first_at timestamptz not null default now(),
  at       timestamptz not null default now(),
  times    integer     not null default 1,
  primary key (user_id, step, reason)
);

create index if not exists signup_stuck_reports_at_idx on public.signup_stuck_reports (at desc);

alter table public.signup_stuck_reports enable row level security;
revoke all on table public.signup_stuck_reports from public, anon, authenticated;

-- The one way in. Called by the signed-in person's own browser; it can only write about themselves.
-- Limits: the same note again within 2 seconds is dropped; at most 30 different reasons per person. (Not one
-- write per person every 2 seconds: a camera problem would then swallow the screen they are on.)
create or replace function public.report_signup_stuck(
  p_step text,
  p_reason text,
  p_detail text default null,
  p_browser text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  uid uuid := auth.uid();
  v_step text := lower(btrim(coalesce(p_step, '')));
  v_reason text := lower(btrim(coalesce(p_reason, '')));
  v_detail text := nullif(left(btrim(coalesce(p_detail, '')), 80), '');
  v_browser text := nullif(left(btrim(coalesce(p_browser, '')), 80), '');
begin
  if uid is null then
    return false;
  end if;
  if v_step not in ('contact', 'reminders', 'interview') or v_reason !~ '^[a-z0-9_]{1,40}$' then
    return false;
  end if;
  if coalesce((select value from public.telegram_bot_settings where key = 'signup_stuck_reports'), 'on') = 'off' then
    return false;
  end if;
  if not exists (select 1 from public.users where id = uid) then
    return false;
  end if;
  if exists (select 1 from public.signup_stuck_reports
              where user_id = uid and step = v_step and reason = v_reason
                and detail is not distinct from v_detail and at > now() - interval '2 seconds') then
    return false;
  end if;
  if not exists (select 1 from public.signup_stuck_reports where user_id = uid and step = v_step and reason = v_reason)
     and (select count(*) from public.signup_stuck_reports where user_id = uid) >= 30 then
    return false;
  end if;

  insert into public.signup_stuck_reports as r (user_id, step, reason, detail, browser)
  values (uid, v_step, v_reason, v_detail, v_browser)
  on conflict (user_id, step, reason) do update
    set detail = excluded.detail,
        browser = coalesce(excluded.browser, r.browser),
        at = now(),
        times = r.times + 1;
  return true;
end;
$fn$;

revoke all on function public.report_signup_stuck(text, text, text, text) from public, anon;
grant execute on function public.report_signup_stuck(text, text, text, text) to authenticated;

-- Plain words for one row, for the team's lists (never shown to borrowers).
create or replace function app_private.signup_stuck_label(p_step text, p_reason text, p_detail text)
returns text
language sql
immutable
set search_path = ''
as $fn$
  select case
    when p_step = 'contact' then case p_reason
      when 'not_opened' then 'Messenger did not open'
      when 'auto_open_ignored' then 'Messenger did not open by itself (Facebook browser)'
      when 'returned_unconfirmed' then 'Came back from Messenger, not confirmed'
      when 'bounced' then 'Messenger opened and closed at once'
      when 'timeout' then 'Waited a minute, not confirmed'
      when 'resumed' then 'Left the page and came back, not confirmed'
      when 'no_messenger_app' then 'No Messenger app on this phone'
      when 'start_failed' then 'Could not get a code'
      else 'Stuck at Messenger: ' || p_reason end
    when p_step = 'reminders' then case p_reason
      when 'blocked' then 'Notifications are blocked on this phone'
      when 'failed' then 'Notifications would not turn on'
      when 'in_app' then 'Facebook browser: notifications not possible there'
      else 'Stuck at reminders: ' || p_reason end
    when p_step = 'interview' and p_reason = 'screen' then 'Stopped at: ' || case
      when p_detail = 'intro' then 'the first screen (their name)'
      when p_detail = 'video' then 'the videos to watch'
      when p_detail = 'q:intro' then 'the hello video'
      when p_detail = 'q:job' then 'the job question'
      when p_detail like 'q:job\_photo%' then 'the photo at work'
      when p_detail = 'q:coe' then 'the job paper'
      when p_detail = 'q:medical' then 'the health question'
      when p_detail like 'q:job\_q%' then 'the questions about their job'
      when p_detail = 'first_loan' then 'the first loan card (before the money questions)'
      when p_detail = 'papers_agreement' then 'the papers agreement to sign'
      when p_detail in ('proof', 'intake:proof') then 'proof of income'
      when p_detail = 'intake:bill' then 'the electric bill'
      when p_detail = 'intake:gcash' then 'the GCash history'
      when p_detail = 'intake' or p_detail like 'intake:%' then 'the money questions (' || replace(coalesce(p_detail, ''), 'intake:', '') || ')'
      when p_detail like 'interview:video%' then 'a video answer'
      when p_detail like 'interview:photo%' then 'a photo we asked for'
      when p_detail like 'interview:%' then 'the follow-up questions'
      when p_detail like 'q:%' then 'the question "' || substr(p_detail, 3) || '"'
      else coalesce(p_detail, 'not known') end
    when p_step = 'interview' then case p_reason
      when 'camera_denied' then 'Camera or microphone not allowed'
      when 'camera_timeout' then 'Camera did not start'
      when 'picker_blocked' then 'Camera app would not open'
      when 'camera_problem' then 'Camera problem'
      when 'not_heard' then 'We could not hear their video'
      when 'sound_none' then 'Sound test: no sound'
      when 'sound_hard' then 'Sound test: hard to hear'
      when 'questions_not_loaded' then 'The follow-up questions did not load (weak connection)'
      when 'questions_skipped' then 'Went on without the follow-up questions (they did not load)'
      else 'Interview problem: ' || p_reason end
    else p_reason
  end;
$fn$;

revoke all on function app_private.signup_stuck_label(text, text, text) from public, anon, authenticated;

-- Everything the team's stuck list needs for one person, newest of each kind:
--   contact            newest row of step 'contact'      (use only while Messenger is not connected)
--   reminders          newest row of step 'reminders'
--   interview_screen   the screen they were last on      (use only while the interview is not sent)
--   interview_problem  newest camera / sound problem
-- each as { reason, detail, browser, at, first_at, times, label } or null.
create or replace function app_private.signup_stuck(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $fn$
  with rows as (
    select r.step, r.reason, r.at,
           jsonb_build_object(
             'reason', r.reason, 'detail', r.detail, 'browser', r.browser,
             'at', r.at, 'first_at', r.first_at, 'times', r.times,
             'label', app_private.signup_stuck_label(r.step, r.reason, r.detail)
           ) as j
      from public.signup_stuck_reports r
     where r.user_id = p_user_id
  )
  select jsonb_build_object(
    'contact', (select j from rows where step = 'contact' order by at desc limit 1),
    'reminders', (select j from rows where step = 'reminders' order by at desc limit 1),
    'interview_screen', (select j from rows where step = 'interview' and reason = 'screen' limit 1),
    'interview_problem', (select j from rows where step = 'interview' and reason <> 'screen' order by at desc limit 1)
  );
$fn$;

revoke all on function app_private.signup_stuck(uuid) from public, anon, authenticated;

-- The "connect your Messenger" email (supabase/functions/_shared/signupEmailNudge.ts, switch
-- telegram_bot_settings.signup_email_nudge, off until it says 'on') counts here: at most two per person. Its own
-- table, not users.prescreen_start_nudges: those are the finish-your-interview reminders that come after
-- Messenger, and an email must not use them up. Only the server reads or writes it.
create table if not exists public.signup_email_nudges (
  user_id uuid        primary key references public.users (id) on delete cascade,
  sent    integer     not null check (sent between 1 and 2),
  last_at timestamptz not null default now(),
  result  text        check (result in ('email', 'unreached'))
);

alter table public.signup_email_nudges enable row level security;
revoke all on table public.signup_email_nudges from public, anon, authenticated;
grant select, insert, update, delete on table public.signup_email_nudges to service_role;
