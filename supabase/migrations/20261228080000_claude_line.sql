-- Claude reads the papers, Gemini is the backup (George 2026-12-28: "I cannot afford to pay for Gemini anymore",
-- "Claude needs to be able to label the information like Gemini does", "Gemini will be a backup").
--
-- Claude runs in batches in the Claude desktop app on George's computer, not on our server. So a question for it waits
-- here: the reader's instructions and the pictures, exactly as Gemini would have got them (claudeLine.ts). The batch
-- writes the answer on the row, and the app's own code then works with it the way it worked with Gemini's answer.
--
-- Switch: telegram_bot_settings.paper_reader = 'claude'. No row, or anything else = Gemini, exactly as before.
-- This file switches nothing on.

-- The reader's instructions, saved once: the same long text goes with hundreds of questions.
create table if not exists public.claude_line_texts (
  sha text primary key check (sha ~ '^[0-9a-f]{64}$'),
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.claude_line (
  -- Of the instructions and the question, without the day's date: the same question asked again is the same row.
  hash text primary key check (hash ~ '^[0-9a-f]{64}$'),
  feature text not null,
  system_sha text not null references public.claude_line_texts(sha),
  -- [{"role": "user", "parts": [{"text": "…"} | {"file": "<name in the bucket claude-line>", "mime": "image/jpeg"}]}]
  turns jsonb not null check (jsonb_typeof(turns) = 'array'),
  files jsonb not null default '[]'::jsonb check (jsonb_typeof(files) = 'array'),
  -- failed = Claude could not answer it: Gemini is asked.
  status text not null default 'waiting' check (status in ('waiting', 'answered', 'failed')),
  answer jsonb null,
  note text null check (char_length(note) <= 300),
  model text null,
  effort text null,
  asked_at timestamptz not null default now(),
  answered_at timestamptz null,
  check (status <> 'answered' or answer is not null)
);

create index if not exists claude_line_waiting_idx on public.claude_line (asked_at) where status = 'waiting';
create index if not exists claude_line_system_idx on public.claude_line (system_sha);
create index if not exists claude_line_answered_idx on public.claude_line (answered_at desc) where answered_at is not null;

alter table public.claude_line enable row level security;
alter table public.claude_line_texts enable row level security;
-- Written by our server and by the batch (the owner's own database sign-in). Nobody else reads them.
revoke all on public.claude_line, public.claude_line_texts from anon, authenticated;
grant select, insert, update, delete on public.claude_line, public.claude_line_texts to service_role;

-- The pictures of the waiting questions. Private: no policy, so only our server and the owner's sign-in reach it.
insert into storage.buckets (id, name, public, file_size_limit)
values ('claude-line', 'claude-line', false, 20971520)
on conflict (id) do nothing;

-- Admin → Claude's answers, the strip on top: who reads the papers, and what waits for the next batch.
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

-- The switch on that strip. 'claude' = Claude reads the papers in batches; 'gemini' = Gemini reads them at once.
-- Back to Gemini: the papers that wait for Claude are read by Gemini at the next half-hourly look.
create or replace function public.admin_set_paper_reader(p_reader text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reader text := lower(btrim(coalesce(p_reader, '')));
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if v_reader not in ('claude', 'gemini') then
    raise exception 'claude or gemini' using errcode = '22023';
  end if;
  insert into public.telegram_bot_settings (key, value, description)
  values ('paper_reader', v_reader, 'Who reads the papers people send: claude = in batches on the owner''s computer (needs paper_retry on), anything else = Gemini at once.')
  on conflict (key) do update set value = excluded.value, updated_at = now();
  if v_reader = 'gemini' then
    update public.income_documents set read_retry_at = now()
    where read_retry_at > now() and decision is null and error like '%waits for Claude%';
  end if;
  return v_reader;
end;
$$;

revoke all on function public.admin_set_paper_reader(text) from public, anon;
grant execute on function public.admin_set_paper_reader(text) to authenticated;
