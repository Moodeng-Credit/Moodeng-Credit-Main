-- The ranking of people who are not done yet, bottom and top (George, 2026-12-27).
--
-- Bottom: "remove people who are on the bottom if no answer after 1 day from them if we offer a check in".
-- 1. app_private.our_reminders(user)       every reminder and question of ours to somebody, in one place. quiet_rows uses it too.
-- 2. app_private.check_in_at(user, stage)  when we checked in with them since the last thing they did.
-- 3. stuck_people_rows carries it as check_in_at, for people before the interview is sent. The rule (one day, no answer) is
--    quietAtBottom in supabase/functions/_shared/stuckList.ts. Nobody is rejected or messaged by it.
--
-- Top: "for people on the top, have the AI work harder to see if they satisfy our goal ... otherwise keep asking".
-- 4. The list of betting questions (public.betting_goals) also holds what our check left open: which loans they pay, where
--    the extra money comes from, why they need the loan, one unclear thing (supabase/functions/_shared/moreQuestions.ts).
--    more_open() is the cheap first look, the code decides.
-- 5. betting_goal_people / betting_goal_due: such people are due while their chat is open, after the automatic follow-up
--    (3 hours) and after their papers link (12 hours).
-- 6. The team's line says "questions" where the list is not only about betting.
--
-- Switch of 4 and 5: telegram_bot_settings.goal_questions_since = a time; only people graded after it. No row = off, and
-- this file does not turn it on.
-- ROLLBACK: delete from public.telegram_bot_settings where key = 'goal_questions_since'; that is enough to stop the
--   questions. All of it: put quiet_rows (20261227160000), stuck_people_rows (20261227140000), betting_goal_people
--   (20261226080000 + 20261227080000), betting_goal_due, betting_goal_failed, betting_goal_words and betting_goal_line
--   (20261226080000, 20261226100000) back, then drop the four new functions and betting_goals.more_at.

-- ── 1. our reminders ────────────────────────────────────────────────────────────────────────────────
-- A new automatic reminder needs a line here.
create or replace function app_private.our_reminders(p_user uuid)
returns table (at timestamptz)
language sql
stable security definer
set search_path to ''
as $function$
  select x.at from (
    select n.created_at as at from public.person_updates n where n.user_id = p_user and cardinality(n.ways) > 0
    union all select n.claimed_at from public.unfinished_signup_nudges n where n.user_id = p_user and cardinality(n.ways) > 0
    union all select n.sent_at from public.signup_no_papers_steps n where n.user_id = p_user and n.voided_at is null and n.step <> 'team'
    union all select n.sent_at from public.paper_nudges n where n.user_id = p_user and cardinality(n.ways) > 0
    union all select n.last_at from public.signup_email_nudges n where n.user_id = p_user and n.sent > 0
    union all select v.at from public.proof_requests k cross join lateral (values (k.sent_at), (k.reminded_at)) v(at) where k.user_id = p_user
    union all select v.at from public.pre_screenings p
      cross join lateral (values (p.followup_sent_at), (p.followup_nudged_at), (case when p.intake_remind_result = 'sent' then p.intake_reminded_at end)) v(at)
      where p.user_id = p_user
    union all select g.asked_at from public.betting_goals g where g.user_id = p_user
    union all select u.prescreen_start_nudged_at from public.users u where u.id = p_user and coalesce(u.prescreen_start_nudge_result, '') not in ('', 'unreached')
  ) x where x.at is not null and x.at <= now();
$function$;

-- ── 2. when we checked in ───────────────────────────────────────────────────────────────────────────
-- The first reminder after the last thing they did. Somebody of the team who wrote after that starts the day again.
-- Null = we did not check in since, so nobody waits for an answer.
create or replace function app_private.check_in_at(p_user uuid, p_stage jsonb)
returns timestamptz
language sql
stable security definer
set search_path to ''
as $function$
  select greatest((select min(r.at) from app_private.our_reminders(p_user) r where r.at > a.act), case when c.team_typed_at > a.act then c.team_typed_at end)
  from public.users u
  left join public.messenger_contacts c on c.contact_id = u.messenger_psid
  cross join lateral (select greatest(app_private.stage_ts(p_stage ->> 'last_seen_at'), c.last_seen_at, u.created_at) as act) a
  where u.id = p_user;
$function$;

-- ── 4. what our check left open ─────────────────────────────────────────────────────────────────────
alter table public.betting_goals add column if not exists more_at timestamptz;
comment on column public.betting_goals.more_at is 'When the code last looked if more than betting is open (moreQuestions.ts). Null = never.';
alter table public.betting_goals drop constraint if exists betting_goals_matter_check;
alter table public.betting_goals add constraint betting_goals_matter_check
  check (matter in ('agent', 'bets', 'history', 'held', 'asked', 'link', 'more', 'none'));

create or replace function app_private.more_open(p_grade jsonb, p_check jsonb, p_graded timestamptz)
returns boolean
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  v_since timestamptz;
begin
  if p_graded is null or p_graded < now() - interval '7 days' then return false; end if;
  select btrim(s.value::text, '" ')::timestamptz into v_since from public.telegram_bot_settings s where s.key = 'goal_questions_since';
  if v_since is null or p_graded <= v_since then return false; end if;
  return exists (
    select 1 from (values (p_grade -> 'flags'), (p_check -> 'flags')) f(list)
    cross join lateral jsonb_array_elements_text(case when jsonb_typeof(f.list) = 'array' then f.list else '[]'::jsonb end) t(words)
    where t.words ~* '^\s*(pays other lending apps now|borrowing to repay other loans|money doesn.t fit them|possible mule|doesn.t need a small loan|not clear yet, ask:)');
exception when others then
  return false;
end;
$function$;

revoke all on function app_private.our_reminders(uuid), app_private.check_in_at(uuid, jsonb), app_private.more_open(jsonb, jsonb, timestamptz)
  from public, anon, authenticated;

-- ── 3, 5, 6. the functions that use them ────────────────────────────────────────────────────────────
-- Changed piece by piece, on what is live: other updates touch the same functions.
do $patch$
declare
  v_fn text;
  v_def text;
  v_old text[];
  v_new text[];
  v_from integer;
  v_to integer;
begin
  -- quiet_rows: the list of reminders is our_reminders now.
  v_def := pg_get_functiondef('public.quiet_rows(uuid[])'::regprocedure);
  if position('our_reminders' in v_def) = 0 then
    v_from := position($a$      select n.created_at as at from public.person_updates n where n.user_id = a.id$a$ in v_def);
    v_to := position($a$    ) x where x.at is not null and x.at <= now()$a$ in v_def);
    if v_from = 0 or v_to < v_from then raise exception 'quiet_rows changed: the reminders are not there'; end if;
    execute left(v_def, v_from - 1) || $a$      select o.at from app_private.our_reminders(a.id) o
$a$ || substr(v_def, v_to);
  end if;

  foreach v_fn in array array['app_private.stuck_people_rows(integer)', 'app_private.betting_goal_people(uuid[])', 'public.betting_goal_due(integer)',
                              'app_private.betting_goal_words(uuid)', 'app_private.betting_goal_line(jsonb)'] loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if v_fn like '%stuck_people_rows%' then
      continue when position('check_in_at' in v_def) > 0;
      v_old := array[$a$jsonb_build_object('missing', w.missing, 'chat', w.chat)$a$,
$a$             case when n.lately then app_private.stuck_chat_line(u.id) end as chat
$a$];
      v_new := array[$a$jsonb_build_object('missing', w.missing, 'chat', w.chat, 'check_in_at', w.check_in_at)$a$,
$a$             case when n.lately then app_private.stuck_chat_line(u.id) end as chat,
             -- 20261227190000: for the bottom of the ranking (quietAtBottom in stuckList.ts)
             case when n.lately and g.st ->> 'whose' = 'them' and g.st ->> 'stage' in ('signup', 'contact', 'interview_start', 'interview_open')
                  then app_private.check_in_at(u.id, g.st) end as check_in_at
$a$];
    elsif v_fn like '%betting_goal_people%' then
      continue when position('more_open' in v_def) > 0;
      v_old := array[$a$      or coalesce(s.auto_check ->> 'flags', '') ~* '(bet|gambl|casino|sabong)'
$a$];
      v_new := array[v_old[1] || $a$      or app_private.more_open(s.grade, s.auto_check, s.graded_at)
$a$];
    elsif v_fn like '%betting_goal_due%' then
      continue when position('more_open' in v_def) > 0;
      v_old := array[$a$  where case
    when g.pre_screening_id is null then$a$,
$a$else g.retry_at <= now() or ((g.read_to is null or p.news_at > g.read_to) and p.news_at < now() - interval '3 minutes') end
$a$];
      v_new := array[$a$  where (case
    when g.pre_screening_id is null then$a$,
$a$else g.retry_at <= now() or ((g.read_to is null or p.news_at > g.read_to) and p.news_at < now() - interval '3 minutes') end)
    -- 20261227190000: nobody asked them yet what else our check left open. Only while Messenger lets us write, after the
    -- automatic follow-up, and after their papers link.
    or ((g.pre_screening_id is null or (g.state = 'done' and g.tries = 0 and g.held_at is null))
        and app_private.more_open(s.grade, s.auto_check, s.graded_at)
        and (g.more_at is null or g.more_at < greatest(s.graded_at, app_private.stage_ts(s.auto_check ->> 'at')))
        and p.last_wrote > now() - interval '23 hours' and p.last_wrote < now() - interval '3 minutes'
        and (s.followup_sent_at is not null or s.graded_at < now() - interval '3 hours')
        and not exists (select 1 from public.proof_requests r where r.user_id = p.user_id and r.status = 'open' and r.expires_at > now()
                          and (r.items @> '[{"id": "applicant_ask"}]' or coalesce(r.sent_at, r.created_at) > now() - interval '12 hours')))
$a$];
    elsif v_fn like '%betting_goal_words%' then
      continue when position('why_here' in v_def) > 0;
      v_old := array[$a$'total', count(x.e),$a$];
      v_new := array[$a$'more', case when bool_or(x.e ->> 'key' in ('why_here', 'odd_money', 'debts', 'unclear')) then true end,
      'total', count(x.e),$a$];
    else
      continue when position($a$'more'$a$ in v_def) > 0;
      v_old := array[$a$then ' All betting questions are answered.'$a$, $a$|| ' betting questions answered, still open: '$a$];
      v_new := array[$a$then case when b ? 'more' then ' All our questions are answered.' else ' All betting questions are answered.' end$a$,
$a$|| case when b ? 'more' then ' questions answered, still open: ' else ' betting questions answered, still open: ' end$a$];
    end if;
    for i in 1..array_length(v_old, 1) loop
      if (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]) <> 1 then
        raise exception '% changed: piece % is not there once', v_fn, i;
      end if;
      v_def := replace(v_def, v_old[i], v_new[i]);
    end loop;
    execute v_def;
  end loop;
end;
$patch$;

-- Given up after p_max tries: the other questions count as looked at too, or they would come back every five minutes.
create or replace function public.betting_goal_failed(p_id uuid, p_user uuid, p_news timestamptz, p_max integer default 6)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  insert into public.betting_goals as g (pre_screening_id, user_id, tries, retry_at) values (p_id, p_user, 1, now() + interval '10 minutes')
  on conflict (pre_screening_id) do update set tries = g.tries + 1, retry_at = now() + (g.tries + 1) * interval '10 minutes', updated_at = now();
  update public.betting_goals g set tries = 0, retry_at = null, read_to = greatest(g.read_to, p_news), more_at = now(), updated_at = now()
  where g.pre_screening_id = p_id and g.tries >= p_max;
end;
$function$;
revoke all on function public.betting_goal_failed(uuid, uuid, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.betting_goal_failed(uuid, uuid, timestamptz, integer) to service_role;
