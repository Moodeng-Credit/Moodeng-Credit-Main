-- The Claude API is the first backup for the papers, Gemini the second (George 2027-01-01: "i got 200 dollars of monthly api
-- credits so, add that as the first backup, then gemini", "dont run everything at the same time, imagine i am sleeping or
-- things are just too slow on claude").
--
-- One reader at a time. Claude's batch on George's Mac reads first. A question it did not answer in time is given to the
-- Claude API (_shared/paperLineApi.ts), which writes the answer on the same row. Only what the API can't answer goes to Gemini.
-- Apply AFTER loan-weekly-digest with the event paper_line is live: the job starts here.

alter table public.claude_line add column if not exists taken_at timestamptz null;
alter table public.claude_line add column if not exists taken_by text null check (taken_by in ('batch', 'api'));
comment on column public.claude_line.taken_by is 'Who has this question in hand since taken_at (batch = line.py fetch, api = claude_line_take), so that nobody else reads it at the same time.';

insert into public.telegram_bot_settings (key, value, description)
values ('paper_line_api', 'on', 'on = a paper that waited 2.5 hours for Claude''s batch is read by the Claude API (George''s API credits), and by Gemini only when that can''t. Anything else = the API is not asked.')
on conflict (key) do nothing;

-- The questions that are late, oldest first. The batch runs every 2 hours from 6:00 to 22:00 Bangkok, so 2.5 hours = it did
-- not come, or it is too slow.
create or replace function app_private.claude_line_late()
returns setof public.claude_line
language sql
stable
security definer
set search_path = ''
as $$
  with s as (
    select
      (select value from public.telegram_bot_settings where key = 'paper_line_api') as switch,
      (select value from public.telegram_bot_settings where key = 'paper_reader') as reader,
      -- line.py writes this at every fetch, also when nothing waits.
      (select updated_at from public.telegram_bot_settings where key = 'claude_batch_seen') as batch_seen,
      (select max(answered_at) from public.claude_line where taken_by = 'api' and status = 'answered' and answered_at > now() - interval '3 hours') as api_answered
  )
  select l.*
  from public.claude_line l, s
  where l.status = 'waiting'
    and lower(btrim(coalesce(s.switch, ''), ' "')) = 'on'
    and lower(btrim(coalesce(s.reader, ''), ' "')) = 'claude'
    -- Somebody has it in hand. The batch saves at its end, so it gets an hour; the API is done in 5 minutes, and is asked
    -- again after 30 when it was busy or had no credit.
    and not (l.taken_by is not distinct from 'batch' and l.taken_at > now() - interval '60 minutes')
    and not (l.taken_by is not distinct from 'api' and l.taken_at > now() - interval '30 minutes')
    and (
      l.asked_at < now() - interval '150 minutes'
      -- The API stepped in and no batch was seen since: the batch is away. A second question of the same paper, and a new
      -- paper, do not wait another 2.5 hours for it. The first fetch of the batch ends this.
      or (l.asked_at < now() - interval '5 minutes' and s.api_answered is not null and coalesce(s.batch_seen, '-infinity') < s.api_answered)
    )
  order by l.asked_at, l.hash
$$;
revoke all on function app_private.claude_line_late() from public, anon, authenticated;

-- Takes the next late questions for the API. to_gemini = questions the API was asked for and could not take for 10 hours (no
-- credit, down): those are given up here. 10 and not less: the night without a batch is 8 hours, and the batch costs nothing.
create or replace function public.claude_line_take(p_limit integer default 6)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gemini integer;
  v_questions jsonb;
begin
  update public.claude_line l
  set status = 'failed', note = 'The batch did not come and the Claude API could not be asked for 10 hours', answered_at = now()
  where l.status = 'waiting' and l.taken_by = 'api' and l.asked_at < now() - interval '10 hours'
    and l.hash in (select late.hash from app_private.claude_line_late() late);
  get diagnostics v_gemini = row_count;

  with next as (
    select l.hash from public.claude_line l
    where l.status = 'waiting' and l.hash in (select late.hash from app_private.claude_line_late() late)
    order by l.asked_at, l.hash
    limit greatest(1, least(coalesce(p_limit, 6), 20))
    for update skip locked
  ), took as (
    update public.claude_line l set taken_at = now(), taken_by = 'api' from next where l.hash = next.hash
    returning l.hash, l.system_sha, l.turns, l.asked_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('hash', t.hash, 'system', x.body, 'turns', t.turns, 'asked_at', t.asked_at) order by t.asked_at), '[]'::jsonb)
  into v_questions
  from took t left join public.claude_line_texts x on x.sha = t.system_sha;

  return jsonb_build_object('questions', v_questions, 'to_gemini', v_gemini);
end;
$$;
revoke all on function public.claude_line_take(integer) from public, anon, authenticated;
grant execute on function public.claude_line_take(integer) to service_role;

-- The papers that waited are read again now: the same call the batch makes after it saved.
create or replace function public.claude_line_wake()
returns void
language sql
security definer
set search_path = ''
as $$
  select app_private.pre_screening_call('{"claude_wake": true}'::jsonb);
$$;
revoke all on function public.claude_line_wake() from public, anon, authenticated;
grant execute on function public.claude_line_wake() to service_role;

-- Admin → Claude's answers, the strip on top: + how many the API answered.
create or replace function public.admin_claude_line()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'reader', case when lower(btrim(coalesce((select value from public.telegram_bot_settings where key = 'paper_reader'), ''), ' "')) = 'claude' then 'claude' else 'gemini' end,
    'questions_waiting', (select count(*) from public.claude_line where status = 'waiting'),
    'oldest_waiting', (select min(asked_at) from public.claude_line where status = 'waiting'),
    'last_answer_at', (select max(answered_at) from public.claude_line where status = 'answered'),
    'answered_last_day', (select count(*) from public.claude_line where status = 'answered' and answered_at > now() - interval '1 day'),
    'answered_by_api_last_day', (select count(*) from public.claude_line where status = 'answered' and taken_by = 'api' and answered_at > now() - interval '1 day'),
    'given_to_gemini_last_day', (select count(*) from public.claude_line where status = 'failed' and answered_at > now() - interval '1 day'),
    'papers_waiting', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', d.id,
               'user_id', d.user_id,
               'name', coalesce(nullif(btrim(u.display_name), ''), u.username, 'No name'),
               'sent_at', d.created_at) order by d.created_at)
      from public.income_documents d
      join public.users u on u.id = d.user_id
      where d.read_retry_at is not null and d.decision is null and d.error like '%waits for Claude%'
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.admin_claude_line() from public, anon;
grant execute on function public.admin_claude_line() to authenticated;

-- Every 5 minutes, and our server is only called when a question is late.
select cron.unschedule('paper-line-api') where exists (select 1 from cron.job where jobname = 'paper-line-api');
select cron.schedule('paper-line-api', '4-59/5 * * * *', $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/loan-weekly-digest',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)
    ),
    body := '{"event":"paper_line"}'::jsonb,
    timeout_milliseconds := 60000
  )
  where exists (select 1 from app_private.claude_line_late())
$cron$);
insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule)
values ('paper-line-api', 5, 4, null, '4-59/5 * * * *')
on conflict (jobname) do update set every_min = excluded.every_min, offset_min = excluded.offset_min, utc_hours = excluded.utc_hours, expected_schedule = excluded.expected_schedule;
select private.cron_fold('paper-line-api');
