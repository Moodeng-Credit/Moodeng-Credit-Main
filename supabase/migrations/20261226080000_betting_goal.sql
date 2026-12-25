-- The goal: every betting question about an applicant is answered (George 2026-12-26: "people answer but the application is
-- still stuck … there should be a goal, which is to completely answer all the gambling related questions … ask more and it
-- is sent via Messenger"). The rules are in supabase/functions/_shared/bettingGoal.ts, run by messenger-stuck-alerts with
-- { betting_goal: true }.
--
-- 1) public.betting_goals: one row per pre-screening, what we must know and what they said. Only admins can read it.
-- 2) betting_goal_due / betting_goal_look / betting_goal_failed: for the server only.
-- 3) A job every 5 minutes that calls the function only when somebody is due.
-- 4) person_stage and stage_team_line say how many are answered and which are still open.
-- Nobody is approved or turned down by any of this.
--
-- Switch: telegram_bot_settings.betting_goal_since = the time to start from (nothing they wrote before it starts a list).
-- No row, or a value that is not a time = off.
-- ROLLBACK: select cron.unschedule('betting-goal-5min'); put app_private.person_stage and app_private.stage_team_line back
--   without the "betting" lines (20261225219000, 20261226020000); drop the functions below and public.betting_goals.

create table if not exists public.betting_goals (
  pre_screening_id uuid primary key references public.pre_screenings (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  -- the "Ask them" link that waits for the same answers
  link_id uuid references public.proof_requests (id) on delete set null,
  matter text not null default 'none' check (matter in ('agent', 'bets', 'history', 'asked', 'link', 'none')),
  -- [{key, label, state: open | answered | refused, said, meaning, value, where, at}]
  goals jsonb not null default '[]'::jsonb,
  -- open = being looked at, or waiting for the morning · asked = our questions are with them · done = all said
  -- person = we stopped asking, the team decides with what is there
  state text not null default 'open' check (state in ('open', 'asked', 'done', 'person')),
  rounds integer not null default 0,
  questions integer not null default 0,
  asked_at timestamptz,
  -- everything they wrote up to here was looked at
  read_to timestamptz,
  tries integer not null default 0,
  retry_at timestamptz,
  ended_at timestamptz,
  told_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists betting_goals_user_idx on public.betting_goals (user_id);
create index if not exists betting_goals_link_idx on public.betting_goals (link_id);
alter table public.betting_goals enable row level security;
revoke all on public.betting_goals from public, anon, authenticated;
grant select, insert, update, delete on public.betting_goals to service_role;
-- New applicants shows what is still open (loan-weekly-digest reads it as the admin who looks).
grant select on public.betting_goals to authenticated;
drop policy if exists "admins read betting goals" on public.betting_goals;
create policy "admins read betting goals" on public.betting_goals
  for select to authenticated using ((select app_private.is_moodeng_admin()));

create or replace function app_private.betting_goal_since()
returns timestamptz
language plpgsql
stable security definer
set search_path to ''
as $function$
begin
  return (select btrim(s.value::text, '" ')::timestamptz from public.telegram_bot_settings s where s.key = 'betting_goal_since');
exception when others then
  return null;
end;
$function$;

-- Applicants nobody decided about yet, with the last thing that is new from them. p_ids = only these, for a look.
create or replace function app_private.betting_goal_people(p_ids uuid[] default null)
returns table (pre_screening_id uuid, user_id uuid, contact_id text, last_wrote timestamptz, news_at timestamptz, asked_at timestamptz,
               asked boolean, link_id uuid, link_at timestamptz)
language sql
stable security definer
set search_path to ''
as $function$
  select s.id, u.id, c.contact_id, c.last_seen_at,
         greatest(c.last_seen_at, k.answered_at, case when k.id is null and s.followup_sent_at is null then s.graded_at end),
         greatest(s.followup_sent_at, k.asked_at),
         k.id is not null or s.followup_sent_at is not null,
         k.id, k.asked_at
  from public.users u
  cross join lateral (
    select x.* from public.pre_screenings x where x.user_id = u.id order by (x.status <> 'open') desc, x.created_at desc limit 1
  ) s
  left join lateral (
    select m.contact_id::text as contact_id, m.last_seen_at from public.messenger_contacts m
    where m.user_id = u.id order by (m.contact_id::text = u.messenger_psid) desc nulls last, m.last_seen_at desc nulls last limit 1
  ) c on true
  left join lateral (
    select r.id, coalesce(r.sent_at, r.created_at) as asked_at,
           greatest(r.submitted_at, app_private.stage_ts(r.ai_ask ->> 'done_at')) as answered_at
    from public.proof_requests r where r.user_id = u.id and r.created_at > now() - interval '30 days'
    order by r.created_at desc limit 1
  ) k on true
  where (p_ids is null or s.id = any (p_ids))
    and s.status = 'graded' and s.team_decision is null and s.graded_at > now() - interval '30 days'
    and not coalesce(u.is_test, false) and coalesce(u.market, 'PH') <> 'ID'
    and coalesce(u.loan_access_status::text, 'none') not in ('approved', 'rejected')
    and u.blocked_for_good_at is null and u.ghosted_at is null and u.account_status::text = 'active'
    -- The automatic follow-up goes first (preScreeningAsk.ts): 24 hours, or until it stops by itself.
    and not (s.followup_sent_at is not null and s.followup_sent_at > now() - interval '24 hours'
             and coalesce(s.asks -> '_loop' ->> 'stopped', '') = '')
    -- Something about betting, or a question of the team that waits. The code looks closer (matterOf).
    and (coalesce(s.auto_check ->> 'flags', '') ~* '(bet|gambl|casino|sabong)'
      or coalesce(s.followup_questions::text, '') ~* '(\mbet|gambl|casino|sabong)'
      or coalesce(s.asks ->> '_followups', '') ~* '(\mbet|gambl|casino|sabong)'
      or exists (select 1 from public.proof_requests r where r.user_id = u.id and r.created_at > now() - interval '30 days'
                 and (r.items::text ~* '(\mbet|gambl|casino|sabong)' or (r.status = 'open' and r.items @> '[{"id": "applicant_ask"}]'))));
$function$;

create or replace function public.betting_goal_look(p_ids uuid[])
returns table (pre_screening_id uuid, user_id uuid, contact_id text, last_wrote timestamptz, news_at timestamptz)
language sql
stable security definer
set search_path to ''
as $function$
  select p.pre_screening_id, p.user_id, p.contact_id, p.last_wrote, p.news_at from app_private.betting_goal_people(p_ids) p;
$function$;

create or replace function public.betting_goal_due(p_limit integer default 5)
returns table (pre_screening_id uuid, user_id uuid, contact_id text, last_wrote timestamptz, news_at timestamptz)
language sql
stable security definer
set search_path to ''
as $function$
  select p.pre_screening_id, p.user_id, p.contact_id, p.last_wrote, p.news_at
  from (select app_private.betting_goal_since() as since) o
  join app_private.betting_goal_people() p on o.since is not null
  join public.pre_screenings s on s.id = p.pre_screening_id
  left join public.betting_goals g on g.pre_screening_id = p.pre_screening_id
  where case
    when g.pre_screening_id is null then
      p.news_at > o.since and p.news_at < now() - interval '3 minutes'
      -- Asked before: only what came after the question counts. Never asked: only somebody who says they bet. An agent who
      -- has not said it all is asked by the follow-up first (heldAsk.ts).
      and case when p.asked then p.news_at > p.asked_at
               else exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(s.auto_check -> 'flags') = 'array' then s.auto_check -> 'flags' else '[]'::jsonb end) f(t)
                            where f.t like '🎰 Betting / game money in their answers:%' and f.t not like '%Not said yet:%') end
    -- The chat or the AI could not be read: at its own time again.
    when g.tries > 0 then g.retry_at <= now()
    -- Settled: only when the team asked something new after it, and they wrote after that.
    when g.state = 'done' then p.link_at > g.ended_at and p.news_at > p.link_at and p.news_at > g.read_to and p.news_at < now() - interval '3 minutes'
    else g.retry_at <= now() or ((g.read_to is null or p.news_at > g.read_to) and p.news_at < now() - interval '3 minutes') end
  order by p.news_at
  limit greatest(1, least(coalesce(p_limit, 5), 10));
$function$;

-- Later again, p_max times, then only when they write again.
create or replace function public.betting_goal_failed(p_id uuid, p_user uuid, p_news timestamptz, p_max integer default 6)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  insert into public.betting_goals as g (pre_screening_id, user_id, tries, retry_at) values (p_id, p_user, 1, now() + interval '10 minutes')
  on conflict (pre_screening_id) do update set tries = g.tries + 1, retry_at = now() + (g.tries + 1) * interval '10 minutes', updated_at = now();
  update public.betting_goals g set tries = 0, retry_at = null, read_to = greatest(g.read_to, p_news), updated_at = now()
  where g.pre_screening_id = p_id and g.tries >= p_max;
end;
$function$;

-- For person_stage: how many are answered, which are open. null = no betting list about this person.
create or replace function app_private.betting_goal_words(p_id uuid)
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  select jsonb_strip_nulls(jsonb_build_object(
      'state', g.state, 'rounds', g.rounds, 'asked_at', g.asked_at, 'ended_at', g.ended_at,
      'total', count(x.e), 'answered', count(x.e) filter (where x.e ->> 'state' <> 'open'),
      'open', jsonb_agg(x.e ->> 'label' order by x.n) filter (where x.e ->> 'state' = 'open')))
  from public.betting_goals g
  cross join lateral jsonb_array_elements(case when jsonb_typeof(g.goals) = 'array' then g.goals else '[]'::jsonb end) with ordinality x(e, n)
  where g.pre_screening_id = p_id and g.matter not in ('none', 'link')
  group by g.pre_screening_id;
$function$;

create or replace function app_private.betting_goal_line(b jsonb)
returns text
language sql
stable
set search_path to ''
as $function$
  select case
    when b is null then ''
    when b ->> 'state' = 'done' then ' All betting questions are answered.'
    else ' ' || (b ->> 'answered') || ' of ' || (b ->> 'total') || ' betting questions answered, still open: '
      || (select string_agg(o, ', ') from jsonb_array_elements_text(coalesce(b -> 'open', '[]'::jsonb)) o) || '.'
      || case when b ->> 'state' = 'open' then ' Our AI asks them on Messenger next.'
              when b ->> 'state' = 'person' and coalesce((b ->> 'rounds')::int, 0) > 0 then ' Asked ' || (b ->> 'rounds') || ' time' || case when b ->> 'rounds' = '1' then '' else 's' end || ' on Messenger, we stopped asking.'
              when b ->> 'state' = 'person' then ' Messenger is closed for us, use "Ask them".'
              else '' end
    end;
$function$;

revoke all on function app_private.betting_goal_since(), app_private.betting_goal_people(uuid[]), app_private.betting_goal_words(uuid),
  app_private.betting_goal_line(jsonb), public.betting_goal_look(uuid[]), public.betting_goal_due(integer),
  public.betting_goal_failed(uuid, uuid, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.betting_goal_look(uuid[]), public.betting_goal_due(integer),
  public.betting_goal_failed(uuid, uuid, timestamptz, integer) to service_role;

-- ── where they are, for the team ─────────────────────────────────────────────────────────────────────
do $patch$
declare
  v_def text := pg_get_functiondef('app_private.person_stage(uuid)'::regprocedure);
  v_old text[];
  v_new text[];
begin
  if position('v_betting' in v_def) > 0 then return; end if;
  v_old := array[
$a$  v_call_waits boolean := false;
begin
$a$,
$a$        if v_link_open then
          v_stage := 'asked'; v_whose := 'them'; v_blocker := 'team_question_open';
$a$];
  v_new := array[
$a$  v_call_waits boolean := false;
  v_betting jsonb;
begin
$a$,
$a$        -- the list of betting questions (bettingGoal.ts), unless the team asked something newer
        v_betting := app_private.betting_goal_words(s.id);
        if v_betting is not null then
          v_detail := v_detail || jsonb_build_object('betting', v_betting);
        end if;
        if v_betting ->> 'state' = 'asked' and not (v_link_open and coalesce(k.sent_at, k.created_at) > app_private.stage_ts(v_betting ->> 'asked_at')) then
          v_stage := 'asked'; v_whose := 'them'; v_blocker := 'ai_question_open'; v_since := app_private.stage_ts(v_betting ->> 'asked_at');
          v_told := v_since; v_via := 'Messenger';
          v_detail := v_detail || jsonb_build_object('asked_at', v_since);
        elsif v_betting ->> 'state' = 'person' and not (v_link_open and coalesce(k.sent_at, k.created_at) > app_private.stage_ts(v_betting ->> 'ended_at')) then
          v_stage := 'decision'; v_whose := 'us'; v_blocker := 'team_decision'; v_since := app_private.stage_ts(v_betting ->> 'ended_at');
        elsif v_link_open then
          v_stage := 'asked'; v_whose := 'them'; v_blocker := 'team_question_open';
$a$];
  for i in 1..2 loop
    if (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]) <> 1 then
      raise exception 'person_stage changed: piece % is not there once', i;
    end if;
    v_def := replace(v_def, v_old[i], v_new[i]);
  end loop;
  execute v_def;

  v_def := pg_get_functiondef('app_private.stage_team_line(jsonb)'::regprocedure);
  v_old := array[
$a$    when b = 'ai_question_open' then
$a$,
$a$  if dt ? 'loan_out' then
$a$];
  v_new := array[
$a$    when b = 'ai_question_open' and dt ? 'betting' then
      'Our AI asked them on Messenger ' || v_ago || ' ago, no answer yet.'
    when b = 'ai_question_open' then
$a$,
$a$  if b in ('ai_question_open', 'team_question_open', 'team_decision') and dt ? 'betting' then
    out := out || app_private.betting_goal_line(dt -> 'betting');
  end if;
  if dt ? 'loan_out' then
$a$];
  for i in 1..2 loop
    if (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]) <> 1 then
      raise exception 'stage_team_line changed: piece % is not there once', i;
    end if;
    v_def := replace(v_def, v_old[i], v_new[i]);
  end loop;
  execute v_def;
end;
$patch$;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('betting-goal-5min', '1-59/5 * * * *', $job$
  select net.http_post(timeout_milliseconds := 10000,
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/messenger-stuck-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)
    ),
    body := '{"betting_goal": true, "start": true}'::jsonb
  )
  where exists (select 1 from public.betting_goal_due(1))
  $job$);
  end if;
end;
$cron$;
