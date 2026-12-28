-- "Are you still interested?" on Messenger, before the chat closes to us (George, 2026-12-26: "we dont have a way of
-- updating them on their application and for them to confirm they are still interested, that keeps the 24 hour chat still
-- open"; 2026-12-27: "Build the button").
--
-- Messenger lets us write to somebody for 24 hours after they last wrote. A tap on a button is a message from them.
--
-- 1. public.still_interested                 who was asked, about which step, when their chat would have closed, the answer.
-- 2. public.still_interested_rows(users)     who may be asked now. With users: those people, and why not.
-- 3. the timed job, every 10 minutes from 09:00 to 21:00 in Manila: person-update {"still_interested": true}.
-- 4. app_private.our_reminders               one more line: this question counts as a reminder of ours (20261227191000), so
--                                           the check on quiet applications does not write the same day too.
-- Words, timing and sending: supabase/functions/_shared/stillInterested.ts and stillInterestedRun.ts. Nobody is approved,
-- turned down, paused or closed here, whatever they answer.
--
-- Switch: telegram_bot_settings.still_interested = 'on'. No row = off, and this file does not turn it on.
-- ROLLBACK: delete from public.telegram_bot_settings where key = 'still_interested'; select cron.unschedule('still-interested-10min');
--   take the still_interested line out of app_private.our_reminders; then drop function public.still_interested_rows(uuid[]);
--   drop table public.still_interested;

create table if not exists public.still_interested (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  contact_id text not null,
  -- the step of their Home card it was about
  step text not null,
  asked_at timestamptz not null default now(),
  -- when Messenger would have closed the chat without an answer
  chat_closes_at timestamptz,
  answer text check (answer in ('yes', 'no')),
  answered_at timestamptz
);
create index if not exists still_interested_contact_idx on public.still_interested (contact_id, asked_at desc);
create index if not exists still_interested_user_idx on public.still_interested (user_id, asked_at desc);
alter table public.still_interested enable row level security;
revoke all on table public.still_interested from public, anon, authenticated;
grant select, insert, update, delete on table public.still_interested to service_role;
comment on table public.still_interested is '"Are you still interested?" on Messenger: asked, and what they answered. Service role only.';

-- skip = null: they may be asked. The hour of the day and the last two hours before the chat closes: stillInterested.ts.
create or replace function public.still_interested_rows(p_users uuid[] default null)
returns table (user_id uuid, contact_id text, last_wrote timestamptz, last_out timestamptz, asked integer, last_step text, told_at timestamptz, skip text)
language sql
stable security definer
set search_path to ''
as $function$
  with who as (
    select u.*, c.last_seen_at as seen, c.stopped_at as stopped, c.last_out_at as wrote_out, c.team_typed_at as team_typed
    from public.users u
    join public.messenger_contacts c on c.contact_id = u.messenger_psid
    where u.messenger_verified_at is not null
      and case when p_users is null then c.last_seen_at > now() - interval '23 hours' and c.last_seen_at < now() - interval '6 hours'
               else u.id = any (p_users) end
  ),
  looked as (
    select w.id, w.messenger_psid, w.seen, w.wrote_out, w.created_at,
      (select count(*) from public.still_interested s where s.contact_id = w.messenger_psid and s.asked_at > now() - interval '14 days')::integer as asked,
      (select s.step from public.still_interested s where s.contact_id = w.messenger_psid and s.asked_at > now() - interval '14 days' order by s.asked_at desc limit 1) as last_step,
      (select max(x.created_at) from public.person_updates x where x.user_id = w.id and cardinality(x.ways) > 0) as told_at,
      case
        when coalesce(w.is_test, false) then 'test'
        when w.loan_access_status::text in ('approved', 'rejected') or w.blocked_for_good_at is not null or w.ghosted_at is not null then 'settled'
        when w.user_role = 'lender' or w.account_status::text is distinct from 'active' then 'not_a_borrower'
        -- The same chat on another account the team has decided on: this one is a left-over.
        when exists (select 1 from public.users o where o.messenger_psid = w.messenger_psid and o.id <> w.id
                       and (o.loan_access_status::text in ('approved', 'rejected') or o.blocked_for_good_at is not null)) then 'other_account'
        when exists (select 1 from public.same_email_accounts(w.id) m join public.users o on o.id = m.id
                      where o.loan_access_status::text in ('approved', 'rejected') or o.blocked_for_good_at is not null) then 'other_account'
        when w.stopped >= w.seen then 'stopped'
        when w.seen <= now() - interval '23 hours' then 'chat_closed'
        -- As in quiet_rows: no loan any more, something they asked that nobody answered, a person of the team wrote by hand.
        when sc.problem = 'no_loan' and sc.problem_at >= w.seen - interval '1 hour' then 'said_no_loan'
        when sc.problem <> 'none' and not coalesce(sc.answered, false) then 'waits_for_us'
        when w.team_typed > now() - interval '20 hours' then 'team_in_chat'
        when exists (select 1 from public.still_interested s where s.contact_id = w.messenger_psid and s.answer = 'no' and s.asked_at > now() - interval '90 days') then 'said_no'
        when exists (select 1 from public.still_interested s where s.contact_id = w.messenger_psid and s.asked_at > now() - interval '12 hours') then 'asked_lately'
        when (select count(*) from public.still_interested s where s.contact_id = w.messenger_psid and s.asked_at > now() - interval '14 days') >= 3 then 'asked_enough'
        -- In the middle of their interview, or the interview gave them a day to come back.
        when exists (select 1 from public.pre_screenings p left join public.intake_interviews i on i.pre_screening_id = p.id
                      where p.user_id = w.id and p.status = 'open' and greatest(p.draft_at, i.updated_at) > now() - interval '30 minutes') then 'answering'
        when exists (select 1 from public.pre_screenings p join public.intake_interviews i on i.pre_screening_id = p.id
                      where p.user_id = w.id and i.help ->> 'closed' = 'not_now' and i.not_now_until > (now() at time zone 'Asia/Manila')::date) then 'not_now'
        -- The betting questions read the whole chat: a "yes" to us must not look like an answer to them.
        when exists (select 1 from public.betting_goals g where g.user_id = w.id and g.state in ('open', 'asked')) then 'betting_question'
        -- The sign-up reminder still has one to send, and asks this itself (prescreenStartNudge.ts).
        when p_users is null and w.prescreen_path and coalesce(w.prescreen_start_nudges, 0) < 2 and w.loan_access_status::text = 'none'
             and least(w.messenger_verified_at, w.whatsapp_verified_at) > now() - interval '7 days'
             and not exists (select 1 from public.pre_screenings p where p.user_id = w.id and (p.status <> 'open' or p.team_decision is not null)) then 'signup_reminder'
      end as skip
    from who w
    left join public.stuck_chats sc on sc.user_id = w.id
  )
  select l.id, l.messenger_psid, l.seen, l.wrote_out, l.asked, l.last_step, l.told_at, l.skip
  from looked l
  where p_users is not null or l.skip is null
  order by l.seen, l.created_at desc
  limit 100;
$function$;
revoke all on function public.still_interested_rows(uuid[]) from public, anon, authenticated;
grant execute on function public.still_interested_rows(uuid[]) to service_role;
comment on function public.still_interested_rows(uuid[]) is 'Who may be asked "are you still interested?" now (skip = null). With users: those people, and why not. Service role only.';

-- The text that is live, plus one line: a line another change added stays.
do $list$
declare
  v_old text := pg_get_functiondef('app_private.our_reminders(uuid)'::regprocedure);
  v_new text;
begin
  if position('public.still_interested' in v_old) = 0 then
    v_new := replace(v_old, '    union all select g.asked_at from public.betting_goals g where g.user_id = p_user',
      '    union all select i.asked_at from public.still_interested i where i.user_id = p_user' || chr(10) ||
      '    union all select g.asked_at from public.betting_goals g where g.user_id = p_user');
    if v_new = v_old then raise exception 'our_reminders is not as expected: add the line by hand'; end if;
    execute v_new;
  end if;
end;
$list$;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('still-interested-10min', '6-59/10 1-12 * * *', $job$
  select net.http_post(timeout_milliseconds := 10000,
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/person-update',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)
    ),
    body := '{"still_interested": true, "start": true}'::jsonb
  )
  where exists (select 1 from public.telegram_bot_settings t where t.key = 'still_interested' and t.value = 'on')
  $job$);
    -- It shares one connection with the other jobs (docs/SCHEDULED_JOBS.md).
    insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
    values ('still-interested-10min', 10, 6, array[1,2,3,4,5,6,7,8,9,10,11,12], '6-59/10 1-12 * * *', 70)
    on conflict (jobname) do nothing;
    perform private.cron_fold('still-interested-10min');
  end if;
end;
$cron$;
