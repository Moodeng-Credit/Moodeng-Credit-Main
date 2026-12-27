-- The check on quiet applications, every 30 minutes in the daytime (George, 2026-12-27: "there should be an automatic
-- checker every 30 minutes for if there's no answers or there's like a void of time where nothing is going on, and we have
-- not yet been satisfied ... prompt them to answer or get it finished"; "if they are just ignoring us after x amount of
-- time, we have to tell them we are going to close their application"; then "Build the 30 minute checker", on the plan
-- "warn first, then pause after about 7 days instead of rejecting, so they can come back by themselves").
--
-- 1. public.quiet_steps        what went out: asked, warned, paused, or nobody can reach them. Service role only.
-- 2. public.quiet_rows(users)  everyone we have not said yes or no to: since when they are quiet, what they got from us since
--                              then, and why we leave them alone. With users: those people only.
-- 3. public.quiet_claim / quiet_sent   one message per person, also when two runs or a person of the team press at once.
--                              Kept in person_updates too, so the person's page shows what we said and when.
-- 4. the timed job: messenger-stuck-alerts {"quiet_check": true} at :22 and :52, 09:00 to 21:00 in Manila.
-- Words, timing and sending: supabase/functions/_shared/quietCheck.ts and quietCheckRun.ts.
--
-- A pause changes nothing on the account: no rejection, no ghosted_at. It is a row here, and it ends by itself with the next
-- thing they do (a message, a sign-in, an answer, a paper).
--
-- Switch: telegram_bot_settings.quiet_check = 'on'. No row = off, and this file does not turn it on.
-- ROLLBACK: select cron.unschedule('quiet-check-30min'); drop function public.quiet_sent(uuid, text[]);
--   drop function public.quiet_claim(uuid, text, timestamptz, text, text, date); drop function public.quiet_rows(uuid[]);
--   drop table public.quiet_steps; delete from public.telegram_bot_settings where key = 'quiet_check';

create table if not exists public.quiet_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  -- ask = what is still open; warn = we will pause on that day; pause = paused; lost = no way of ours reaches them
  kind text not null check (kind in ('ask', 'warn', 'pause', 'lost')),
  -- the last thing they had done when it went out
  quiet_since timestamptz not null,
  -- the step of their Home card it was about
  card_step text,
  created_at timestamptz not null default now(),
  -- the ways that took it. '{}' = it reached nobody. Null = still being sent.
  ways text[],
  -- warn: the day we named
  pause_on date check ((kind = 'warn') = (pause_on is not null)),
  -- pause: when it ended, because they did something or we decided
  ended_at timestamptz,
  update_id uuid references public.person_updates(id) on delete set null
);
create index if not exists quiet_steps_user_idx on public.quiet_steps (user_id, created_at desc);
alter table public.quiet_steps enable row level security;
revoke all on table public.quiet_steps from public, anon, authenticated;
grant select, insert, update, delete on table public.quiet_steps to service_role;
comment on table public.quiet_steps is 'The check on quiet applications: asked, warned, paused, not reachable. Service role only.';

create or replace function public.quiet_rows(p_users uuid[] default null)
returns table (
  user_id uuid, name text, username text, contact_id text, stage text,
  -- the last thing they did, and the last time they wrote on Messenger
  act_at timestamptz, wrote_at timestamptz,
  -- our last message in that chat, whoever sent it; our last reminder or question by any way
  out_at timestamptz, told_at timestamptz,
  -- reminders and questions since the last thing they did: how many, and the first
  asks integer, asked_first timestamptz,
  -- ours in the last 14 days; tries that reached nobody since the last thing they did
  own_asks integer, fails integer, lost boolean,
  warned_at timestamptz, pause_on date, paused_id uuid, paused_at timestamptz,
  -- has our reader seen their chat up to their last message
  chat_read boolean,
  -- null = nothing stops us
  skip text
)
language sql
stable security definer
set search_path to ''
as $function$
  with who as materialized (
    select u.*, c.last_seen_at as wrote, c.stopped_at as stopped, c.last_out_at as wrote_out, c.team_typed_at as team_typed
    from public.users u
    left join public.messenger_contacts c on c.contact_id = u.messenger_psid
    where case when p_users is not null then u.id = any (p_users) else
      -- Paused: always, so the pause ends whatever happened to them.
      exists (select 1 from public.quiet_steps q where q.user_id = u.id and q.kind = 'pause' and q.ended_at is null)
      or (not coalesce(u.is_test, false) and u.account_status::text = 'active' and u.loan_access_status::text = 'none'
      and u.blocked_for_good_at is null and u.ghosted_at is null and u.market is distinct from 'ID'
      and coalesce(u.user_role, 'borrower') = 'borrower' and u.created_at > now() - interval '60 days'
      and (u.messenger_verified_at is not null or u.whatsapp_verified_at is not null)
      -- Cheap first: something of theirs in the last weeks. The exact time comes from person_stage below.
      and (greatest(u.created_at, u.messenger_verified_at, c.last_seen_at) > now() - interval '22 days'
           or exists (select 1 from auth.users a where a.id = u.id and a.last_sign_in_at > now() - interval '22 days')
           or exists (select 1 from public.auth_ip_log g where g.user_id = u.id and g.last_seen_at > now() - interval '22 days')
           or exists (select 1 from public.pre_screenings p where p.user_id = u.id and greatest(p.created_at, p.draft_at) > now() - interval '22 days')))
    end
  ),
  staged as materialized (
    select w.*, app_private.person_stage(w.id) as st from who w
  ),
  acted as (
    select s.*, greatest(app_private.stage_ts(s.st ->> 'last_seen_at'), s.wrote) as act from staged s
  )
  select a.id, coalesce(nullif(btrim(a.display_name), ''), nullif(btrim(a.facebook_name), '')), a.username, a.messenger_psid, a.st ->> 'stage',
    a.act, a.wrote, a.wrote_out, t.told, t.asks, t.first_ask, own.asks, own.fails, own.lost,
    own.warned_at, own.pause_on, own.paused_id, own.paused_at,
    a.wrote is null or coalesce(sc.read_to >= a.wrote and not coalesce(sc.unread, false), false),
    case
      when coalesce(a.is_test, false) then 'test'
      when a.loan_access_status::text <> 'none' or a.blocked_for_good_at is not null or a.ghosted_at is not null then 'settled'
      when coalesce(a.user_role, 'borrower') <> 'borrower' or a.account_status::text is distinct from 'active' or a.market = 'ID' then 'not_a_borrower'
      when a.st is null or a.act is null then 'not_known'
      -- Before our yes or no only: the interview, a question of ours, and the time we look at it.
      when a.st ->> 'stage' is null or a.st ->> 'stage' not in ('interview_start', 'interview_open', 'asked', 'decision') then 'other_step'
      -- They went on with another account: this one is a left-over.
      when exists (select 1 from public.users o where o.messenger_psid = a.messenger_psid and o.id <> a.id
                     and (o.loan_access_status::text <> 'none' or o.blocked_for_good_at is not null or o.created_at > a.created_at)) then 'other_account'
      when exists (select 1 from public.same_email_accounts(a.id) m join public.users o on o.id = m.id
                    where o.loan_access_status::text <> 'none' or o.blocked_for_good_at is not null
                       or least(o.messenger_verified_at, o.whatsapp_verified_at) > least(a.messenger_verified_at, a.whatsapp_verified_at)
                       or exists (select 1 from public.pre_screenings p where p.user_id = o.id and (p.status <> 'open' or p.team_decision is not null))) then 'other_account'
      when a.stopped >= a.wrote then 'stopped'
      -- What they last told us in the chat (stuck_chats reads it): no loan any more, or something nobody answered.
      when sc.problem = 'no_loan' and sc.problem_at >= a.act - interval '1 hour' then 'said_no_loan'
      when sc.problem <> 'none' and not coalesce(sc.answered, false) then 'waits_for_us'
      when a.team_typed > now() - interval '2 hours' then 'team_in_chat'
      when exists (select 1 from public.pre_screenings p join public.intake_interviews i on i.pre_screening_id = p.id
                    where p.user_id = a.id and i.help ->> 'closed' = 'not_now' and i.not_now_until > (now() at time zone 'Asia/Manila')::date) then 'not_now'
      when exists (select 1 from public.betting_goals g where g.user_id = a.id and g.state in ('open', 'asked')) then 'betting_question'
      -- The sign-up reminders (prescreenStartNudge.ts) and the "no papers" ones (signupNoPapers.ts) go first.
      when a.st ->> 'stage' in ('interview_start', 'interview_open') and coalesce(a.prescreen_path, false) and coalesce(a.prescreen_start_nudges, 0) < 2
           and least(a.messenger_verified_at, a.whatsapp_verified_at) > now() - interval '7 days' then 'signup_reminder'
      when exists (select 1 from public.signup_no_papers_steps n where n.user_id = a.id and n.voided_at is null and n.sent_at > now() - interval '3 days') then 'no_papers_reminder'
      -- Quiet for too long before we started: nobody gets a first message out of nowhere.
      when a.act < now() - interval '14 days' and own.any_since is not true then 'too_old'
    end
  from acted a
  left join public.stuck_chats sc on sc.user_id = a.id
  cross join lateral (
    select max(x.at) as told, count(*) filter (where x.at > a.act)::integer as asks, min(x.at) filter (where x.at > a.act) as first_ask
    from (
      select n.created_at as at from public.person_updates n where n.user_id = a.id and cardinality(n.ways) > 0
      union all select n.claimed_at from public.unfinished_signup_nudges n where n.user_id = a.id and cardinality(n.ways) > 0
      union all select n.sent_at from public.signup_no_papers_steps n where n.user_id = a.id and n.voided_at is null and n.step <> 'team'
      union all select n.sent_at from public.paper_nudges n where n.user_id = a.id and cardinality(n.ways) > 0
      union all select v.at from public.proof_requests k cross join lateral (values (k.sent_at), (k.reminded_at)) v(at) where k.user_id = a.id
      union all select v.at from public.pre_screenings p
        cross join lateral (values (p.followup_sent_at), (p.followup_nudged_at), (case when p.intake_remind_result = 'sent' then p.intake_reminded_at end)) v(at)
        where p.user_id = a.id
      union all select g.asked_at from public.betting_goals g where g.user_id = a.id
      union all select a.prescreen_start_nudged_at where coalesce(a.prescreen_start_nudge_result, '') not in ('', 'unreached')
    ) x where x.at is not null and x.at <= now()
  ) t
  cross join lateral (
    select count(*) filter (where q.kind = 'ask' and cardinality(q.ways) > 0 and q.created_at > now() - interval '14 days')::integer as asks,
      count(*) filter (where q.kind in ('ask', 'warn') and cardinality(q.ways) = 0 and q.created_at > a.act)::integer as fails,
      coalesce(bool_or(q.kind = 'lost' and q.created_at > a.act), false) as lost,
      max(q.created_at) filter (where q.kind = 'warn' and cardinality(q.ways) > 0 and q.created_at > a.act) as warned_at,
      (array_agg(q.pause_on order by q.created_at desc) filter (where q.kind = 'warn' and cardinality(q.ways) > 0 and q.created_at > a.act))[1] as pause_on,
      (array_agg(q.id order by q.created_at desc) filter (where q.kind = 'pause' and q.ended_at is null))[1] as paused_id,
      max(q.created_at) filter (where q.kind = 'pause' and q.ended_at is null) as paused_at,
      bool_or(q.created_at > a.act) as any_since
    from public.quiet_steps q where q.user_id = a.id
  ) own
  order by a.act desc;
$function$;
revoke all on function public.quiet_rows(uuid[]) from public, anon, authenticated;
grant execute on function public.quiet_rows(uuid[]) to service_role;
comment on function public.quiet_rows(uuid[]) is 'Quiet applications before our yes or no: since when, what they got from us, and why we leave them alone (skip). Service role only.';

-- The id of the step to send, or null: they did something in the meantime, something stops us now, or a message of ours
-- (this one, or the team's button) went out in the last 12 hours. p_act = quiet_rows.act_at as it was read.
create or replace function public.quiet_claim(p_user uuid, p_kind text, p_act timestamptz, p_step text, p_body text, p_pause_on date default null)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  r record;
  v_update uuid;
  v_id uuid;
begin
  if coalesce((select auth.role()), '') <> 'service_role' then raise exception 'Service role only' using errcode = '42501'; end if;
  -- The same lock as person_update_claim.
  perform pg_advisory_xact_lock(hashtextextended('person_update:' || p_user::text, 0));
  select * into r from public.quiet_rows(array[p_user]);
  if not found or r.skip is not null or r.paused_id is not null or r.act_at is distinct from p_act then return null; end if;
  if p_kind = 'lost' then
    if r.lost then return null; end if;
    insert into public.quiet_steps (user_id, kind, quiet_since, card_step, ways) values (p_user, 'lost', p_act, p_step, '{}') returning id into v_id;
    return v_id;
  end if;
  if p_kind = 'pause' and r.warned_at is null then return null; end if;
  if p_kind = 'warn' and r.warned_at is not null then return null; end if;
  if exists (select 1 from public.quiet_steps q where q.user_id = p_user and q.created_at > now() - interval '12 hours'
               and (cardinality(q.ways) > 0 or (q.ways is null and q.created_at > now() - interval '5 minutes'))) then return null; end if;
  v_update := public.person_update_claim(p_user, case when p_kind = 'ask' then coalesce(p_step, 'ask') else p_kind end, p_body, null, 'the quiet check');
  if v_update is null then return null; end if;
  insert into public.quiet_steps (user_id, kind, quiet_since, card_step, pause_on, update_id)
  values (p_user, p_kind, p_act, p_step, p_pause_on, v_update) returning id into v_id;
  return v_id;
end;
$function$;
revoke all on function public.quiet_claim(uuid, text, timestamptz, text, text, date) from public, anon, authenticated;
grant execute on function public.quiet_claim(uuid, text, timestamptz, text, text, date) to service_role;

create or replace function public.quiet_sent(p_id uuid, p_ways text[])
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_update uuid;
begin
  if coalesce((select auth.role()), '') <> 'service_role' then raise exception 'Service role only' using errcode = '42501'; end if;
  update public.quiet_steps set ways = coalesce(p_ways, '{}'::text[]) where id = p_id returning update_id into v_update;
  if v_update is not null then perform public.person_update_sent(v_update, p_ways); end if;
end;
$function$;
revoke all on function public.quiet_sent(uuid, text[]) from public, anon, authenticated;
grant execute on function public.quiet_sent(uuid, text[]) to service_role;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('quiet-check-30min', '22,52 1-12 * * *', $job$
  select net.http_post(timeout_milliseconds := 10000,
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/messenger-stuck-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)
    ),
    body := '{"quiet_check": true, "start": true}'::jsonb
  )
  where exists (select 1 from public.telegram_bot_settings t where t.key = 'quiet_check' and t.value = 'on')
  $job$);
  end if;
end;
$cron$;
