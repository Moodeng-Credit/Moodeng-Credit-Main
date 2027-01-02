-- The red-flag check after the sign-up score waits in Claude's line too while Gemini is off (_shared/signupGrader.ts claudeChecksFlags,
-- switch telegram_bot_settings.signup_red_flags = 'claude'). It is a short text question that the batch on George's Mac answers in the same
-- run as the score. The paid Claude API (20270101110000) stays out of it: what was replayed on past sign-ups is the batch's reader, and
-- this check may allow an automatic yes for a call. Everything else in this function is unchanged from 20270103211000.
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
    -- The score of a sign-up has the recorded answers in it, and the API can't open a video (claudeLine.ts SIGNUP_GRADE).
    and l.feature is distinct from 'prescreen_grade'
    -- The red-flag check after the score (signupGrader.ts RED_FLAGS_LINE): the batch answers it, nobody paid does.
    and l.feature is distinct from 'prescreen_red_flags'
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
