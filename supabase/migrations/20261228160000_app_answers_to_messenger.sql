-- What they answered in the app, copied into their Messenger chat (George, 2026-12-26: "the followup questions being asked in
-- the app should be copied in messenger, like in the app you were asked this and you answered this, nice job ... this gives us,
-- the team, a way to figure out whats going on too"; 2026-12-28: "Build the copy of app answers into Messenger").
--
-- 1. public.app_answer_copies          which answer went out, to which chat. One row each, so no answer is copied twice.
-- 2. public.app_answers_due(users)     who gets a copy now, with the questions in the words they saw. With users: those people,
--                                      their answers of the last 14 days, and why not now.
-- 3. public.app_answers_claim(...)     takes the answers for one message. Two runs at once: only one of them gets them.
-- 4. the timed job, every 5 minutes: person-update {"app_answers": true}, only when somebody is due.
--
-- Copied: our questions about a paper they sent (income_documents), the questions on a proof link (proof_requests), and the
-- follow-up questions of the sign-up interview, once it is sent (intake_interview_steps).
-- Not copied: an answer they gave on Messenger, a line our own code wrote in place of an answer, a question whose shown words
-- were not kept. Passwords, codes and long numbers: answerCopy.ts.
-- Words and sending: supabase/functions/_shared/answerCopy.ts and answerCopyRun.ts. Nobody is approved, turned down or held here.
--
-- Switch: telegram_bot_settings.app_answers_since = the time to start from (only answers after it). No row = off, and this file
-- does not turn it on.
-- ROLLBACK: delete from public.telegram_bot_settings where key = 'app_answers_since'; select cron.unschedule('app-answers-5min');
--   drop function public.app_answers_claim(uuid, text, text[]); drop function public.app_answers_due(uuid[]);
--   drop table public.app_answer_copies;

create table if not exists public.app_answer_copies (
  -- where the answer is kept, its question, and a short print of the answer: a changed answer is a new one
  ref text primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  contact_id text not null,
  copied_at timestamptz not null default now(),
  -- 'sent', or why Messenger did not take it. Not tried again: a copy is never worth sending twice.
  result text
);
create index if not exists app_answer_copies_contact_idx on public.app_answer_copies (contact_id, copied_at desc);
create index if not exists app_answer_copies_user_idx on public.app_answer_copies (user_id);
alter table public.app_answer_copies enable row level security;
revoke all on table public.app_answer_copies from public, anon, authenticated;
grant select, insert, update, delete on table public.app_answer_copies to service_role;
comment on table public.app_answer_copies is 'Answers from the app that were copied into the Messenger chat. Service role only.';

-- skip = null: now. open_count = how many of our questions the app still shows them.
create or replace function public.app_answers_due(p_users uuid[] default null)
returns table (user_id uuid, contact_id text, name text, locale text, market text, open_count integer, open_doc uuid, items jsonb, skip text)
language plpgsql
volatile security definer
set search_path to ''
as $function$
#variable_conflict use_column
declare
  v_since timestamptz;
  v_claim text := current_setting('request.jwt.claim.sub', true);
  v_ask jsonb;
  r record;
begin
  if p_users is null then
    begin
      v_since := (select nullif(btrim(t.value), '')::timestamptz from public.telegram_bot_settings t where t.key = 'app_answers_since');
    exception when others then v_since := null;
    end;
    if v_since is null then return; end if;
    v_since := greatest(v_since, now() - interval '24 hours');
  else
    v_since := now() - interval '14 days';
  end if;

  for r in
    with answered as (
      -- our questions about a paper they sent
      select d.user_id, 'paper:' || d.id || ':' || (a ->> 'id') as ref, 0::bigint as place, public.income_doc_question_text(q.q, u.preferred_locale, u.market) as question,
             case when a ->> 'a' like 'photo:%' then null else a ->> 'a' end as answer,
             case when a ->> 'a' like 'photo:%' then 1 else 0 end as files, false as video, false as missing, (a ->> 'at')::timestamptz as at
      from public.income_documents d
      join public.users u on u.id = d.user_id
      cross join lateral jsonb_array_elements(case when jsonb_typeof(d.answers) = 'array' then d.answers else '[]'::jsonb end) a
      join lateral (select x as q from jsonb_array_elements(case when jsonb_typeof(d.questions) = 'array' then d.questions else '[]'::jsonb end) x
                    where x ->> 'id' = a ->> 'id' limit 1) q on true
      where greatest(d.created_at, d.questions_asked_at) > now() - interval '15 days'
        and (p_users is null or d.user_id = any (p_users))
        and coalesce(a ->> 'via', 'page') <> 'messenger'
        -- "[Not the borrower's words: ...]" (20261217170000)
        and coalesce(a ->> 'a', '') not like '[%'
      union all
      -- our questions about what came on a proof link
      select p.user_id, 'link:' || p.id || ':' || (a ->> 'id'), 0, public.income_doc_question_text(q.q, u.preferred_locale, u.market),
             a ->> 'a', coalesce((a ->> 'files')::integer, 0), false, false, (a ->> 'at')::timestamptz
      from public.proof_requests p
      join public.users u on u.id = p.user_id
      cross join lateral jsonb_array_elements(case when jsonb_typeof(p.ai_ask -> 'answers') = 'array' then p.ai_ask -> 'answers' else '[]'::jsonb end) a
      join lateral (select x as q from jsonb_array_elements(case when jsonb_typeof(p.ai_ask -> 'list') = 'array' then p.ai_ask -> 'list' else '[]'::jsonb end) x
                    where x ->> 'id' = a ->> 'id' limit 1) q on true
      where p.submitted_at > now() - interval '15 days' and (p_users is null or p.user_id = any (p_users))
        and coalesce(a ->> 'a', '') not like '[%'
      union all
      -- the questions written on the link itself, and a paper they say they cannot send
      select p.user_id, 'link:' || p.id || ':' || (i.i ->> 'id'), i.place, i.i ->> 'label', p.answers -> (i.i ->> 'id') ->> 'text', 0, false,
             i.i ->> 'kind' is distinct from 'question', p.submitted_at
      from public.proof_requests p
      cross join lateral jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) with ordinality i(i, place)
      where p.submitted_at > now() - interval '15 days' and (p_users is null or p.user_id = any (p_users))
        and jsonb_typeof(p.answers) = 'object'
        and (i.i ->> 'kind' = 'question' or coalesce((p.answers -> (i.i ->> 'id') ->> 'missing')::boolean, false))
      union all
      -- the interview's own follow-up questions, only once the interview is sent: nobody is called away from it
      select s.user_id, 'interview:' || st.id, st.id, st.server ->> 'q', coalesce(nullif(btrim(st.server ->> 'a'), ''), st.raw), 0,
             st.how = 'video', false, greatest(st.created_at, s.sent_at)
      from public.pre_screenings s
      join public.intake_interview_steps st on st.pre_screening_id = s.id
      where s.sent_at > now() - interval '15 days' and (p_users is null or s.user_id = any (p_users)) and s.user_id is not null
        and s.status <> 'open' and st.channel = 'app' and st.kind = 'follow' and st.how is distinct from 'not_given'
    ), fresh as (
      select a.*, a.ref || ':' || left(md5(coalesce(a.answer, '') || '/' || a.files), 8) as print
      from answered a
      where a.at > v_since and btrim(coalesce(a.question, '')) <> '' and (btrim(coalesce(a.answer, '')) <> '' or a.files > 0 or a.video)
    ), theirs as (
      select f.user_id, max(f.at) as last_at,
             jsonb_agg(jsonb_build_object('ref', f.print, 'q', btrim(f.question), 'a', nullif(btrim(f.answer), ''), 'files', f.files, 'video', f.video,
                                          'missing', f.missing) order by f.at, f.place, f.ref) as items
      from fresh f
      where p_users is not null or not exists (select 1 from public.app_answer_copies c where c.ref = f.print)
      group by f.user_id
    )
    select t.user_id, u.messenger_psid as contact_id, coalesce(nullif(btrim(u.display_name), ''), u.username) as name, u.preferred_locale as locale, u.market, t.items,
      case
        when coalesce(u.messenger_psid, '') = '' or u.messenger_verified_at is null or c.contact_id is null then 'no_messenger'
        when coalesce(u.is_test, false) then 'test'
        when u.loan_access_status::text = 'rejected' or u.blocked_for_good_at is not null or u.ghosted_at is not null
             or u.account_status::text is distinct from 'active' or u.user_role = 'lender' then 'closed'
        when exists (select 1 from public.users o where o.messenger_psid = u.messenger_psid and o.id <> u.id
                       and (o.loan_access_status::text = 'rejected' or o.blocked_for_good_at is not null)) then 'closed'
        when c.stopped_at >= c.last_seen_at then 'stopped'
        when c.last_seen_at is null or c.last_seen_at <= now() - interval '23 hours' then 'chat_closed'
        -- They may still be answering.
        when t.last_at > now() - interval '5 minutes' then 'still_answering'
        -- Just answered = awake. One that had to wait goes out by day.
        when t.last_at < now() - interval '30 minutes' and extract(hour from now() at time zone 'Asia/Manila') not between 8 and 20 then 'night'
        when c.team_typed_at > now() - interval '2 hours' then 'team_in_chat'
        -- They wrote and nobody answered yet: "nice job" is not the next thing they should read from us.
        when sc.problem <> 'none' and not coalesce(sc.answered, false) then 'waits_for_us'
        when c.last_seen_at > coalesce(c.last_out_at, '-infinity') and c.last_seen_at > now() - interval '2 hours' then 'just_wrote'
        when c.last_out_at > now() - interval '5 minutes' then 'just_told'
        -- A message after them takes the two buttons away.
        when exists (select 1 from public.still_interested i where i.contact_id = u.messenger_psid and i.answer is null and i.asked_at > now() - interval '3 hours') then 'buttons'
        when exists (select 1 from public.betting_goals g where g.user_id = u.id and g.state = 'asked' and g.asked_at > now() - interval '2 hours') then 'betting_question'
        when exists (select 1 from public.app_answer_copies k where k.contact_id = u.messenger_psid and k.copied_at > now() - interval '30 minutes') then 'copied_lately'
      end as skip
    from theirs t
    join public.users u on u.id = t.user_id
    left join public.messenger_contacts c on c.contact_id = u.messenger_psid
    left join public.stuck_chats sc on sc.user_id = u.id
    order by t.last_at
    limit 50
  loop
    continue when p_users is null and r.skip is not null;
    -- What the app shows them as still open, right now.
    perform set_config('request.jwt.claim.sub', r.user_id::text, true);
    v_ask := public.my_paper_questions();
    user_id := r.user_id; contact_id := r.contact_id; name := r.name; locale := r.locale; market := r.market; items := r.items; skip := r.skip;
    open_count := coalesce(jsonb_array_length(v_ask -> 'open'), 0);
    open_doc := case when v_ask ? 'link' then null else (v_ask ->> 'doc')::uuid end;
    return next;
  end loop;
  perform set_config('request.jwt.claim.sub', coalesce(v_claim, ''), true);
end;
$function$;
revoke all on function public.app_answers_due(uuid[]) from public, anon, authenticated;
grant execute on function public.app_answers_due(uuid[]) to service_role;
comment on function public.app_answers_due(uuid[]) is 'Whose answers from the app are copied into Messenger now (skip = null). With users: those people, and why not. Service role only.';

-- True = these answers are ours to send. False = another run has one of them.
create or replace function public.app_answers_claim(p_user uuid, p_contact text, p_refs text[])
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_new integer;
begin
  perform pg_advisory_xact_lock(hashtext('app_answers:' || p_contact));
  if coalesce(cardinality(p_refs), 0) = 0 or exists (select 1 from public.app_answer_copies c where c.ref = any (p_refs)) then return false; end if;
  insert into public.app_answer_copies (ref, user_id, contact_id) select distinct x, p_user, p_contact from unnest(p_refs) x;
  get diagnostics v_new = row_count;
  return v_new > 0;
end;
$function$;
revoke all on function public.app_answers_claim(uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.app_answers_claim(uuid, text, text[]) to service_role;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('app-answers-5min', '4-59/5 * * * *', $job$
  select net.http_post(timeout_milliseconds := 10000,
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/person-update',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)
    ),
    body := '{"app_answers": true, "start": true}'::jsonb
  )
  where exists (select 1 from public.app_answers_due())
  $job$);
    -- It shares one connection with the other jobs (docs/SCHEDULED_JOBS.md).
    insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
    values ('app-answers-5min', 5, 4, null, '4-59/5 * * * *', 70)
    on conflict (jobname) do nothing;
    perform private.cron_fold('app-answers-5min');
  end if;
end;
$cron$;
