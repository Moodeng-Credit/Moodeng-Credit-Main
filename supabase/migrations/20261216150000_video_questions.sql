-- Surprise video questions (George, 2026-12-16): three short questions taken from the borrower's own papers,
-- answered on camera. New borrowers get them before they book their call; existing ones on the loan form, after
-- their papers. The question is sent to the phone only once the camera runs (check-loan-input, video_q_show).
--
-- What it does NOT do: it never approves or rejects anyone, never blocks repaying, and does not change who needs a
-- call. The team watches and decides. If anything here fails, the app carries on as if it were off.
--
-- Switch: telegram_bot_settings.video_questions = off | test | on (test = only video_questions_test_user_ids).
-- Undo: update public.telegram_bot_settings set value = 'off' where key = 'video_questions';
--   drop function public.my_video_questions(), public.admin_video_answers(uuid), public.admin_video_answers_decide(uuid, text),
--     public.admin_video_answers_waive(uuid), public.video_questions_open(uuid, text, jsonb), app_private.video_questions_on(uuid),
--     app_private.video_question_state(uuid), app_private.video_answer_folder_open(text, text);
--   drop table public.video_answers, public.video_question_sets; (and the two storage policies + the bucket)
set lock_timeout = '5s';

insert into public.telegram_bot_settings (key, value) values ('video_questions', 'off'), ('video_questions_test_user_ids', '')
on conflict (key) do nothing;

-- 1) Tables ---------------------------------------------------------------------------------------------------------
create table if not exists public.video_question_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  -- new = before their first call; loan = on the loan form
  context text not null check (context in ('new', 'loan')),
  -- waived = the team said this person does not need videos
  status text not null default 'open' check (status in ('open', 'sent', 'waived')),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  -- {chat, msg}: the team card in Telegram, so the AI's notes are added to it afterwards
  team_card jsonb,
  decision text check (decision in ('ok', 'call')),
  decided_by text,
  decided_at timestamptz
);
create unique index if not exists video_question_sets_one_open on public.video_question_sets (user_id) where status = 'open';
create index if not exists video_question_sets_user on public.video_question_sets (user_id, created_at desc);

create table if not exists public.video_answers (
  set_id uuid not null references public.video_question_sets (id) on delete cascade,
  n smallint not null check (n between 1 and 5),
  kind text not null,
  text_en text not null,
  text_fil text not null,
  -- what the paper says: for the team and the AI, never sent to the phone
  paper text not null,
  -- first time the question was shown, and how many times they started recording it
  shown_at timestamptz,
  shown_count smallint not null default 0,
  -- page = recorded in the app; camera = the phone's own camera app; typed = the camera would not work
  via text check (via in ('page', 'camera', 'typed')),
  path text,
  seconds smallint,
  voiced numeric(5, 1),
  typed text,
  saved_at timestamptz,
  -- the AI's notes (videoAnswers.ts ClipRead)
  read jsonb,
  read_at timestamptz,
  read_error text,
  primary key (set_id, n)
);

alter table public.video_question_sets enable row level security;
alter table public.video_answers enable row level security;
revoke all on public.video_question_sets, public.video_answers from public, anon, authenticated;
grant select on public.video_question_sets, public.video_answers to authenticated;
grant all on public.video_question_sets, public.video_answers to service_role;
drop policy if exists video_question_sets_admin_read on public.video_question_sets;
create policy video_question_sets_admin_read on public.video_question_sets for select to authenticated using ((select app_private.is_moodeng_admin()));
drop policy if exists video_answers_admin_read on public.video_answers;
create policy video_answers_admin_read on public.video_answers for select to authenticated using ((select app_private.is_moodeng_admin()));

-- 2) Who gets them ----------------------------------------------------------------------------------------------------
create or replace function app_private.video_questions_on(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v text := coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'video_questions'), 'off');
begin
  if p_user is null or v not in ('on', 'test') then return false; end if;
  -- The test list works in both modes (also for an account marked as a test account).
  if lower(p_user::text) = any (string_to_array(replace(lower(coalesce(
       (select s.value from public.telegram_bot_settings s where s.key = 'video_questions_test_user_ids'), '')), ' ', ''), ',')) then
    return true;
  end if;
  if v <> 'on' then return false; end if;
  -- Not for test accounts, the Indonesia track, or someone rejected or blocked.
  return exists (select 1 from public.users u where u.id = p_user and not coalesce(u.is_test, false) and u.market is distinct from 'ID'
                   and coalesce(u.loan_access_status::text, 'none') not in ('rejected', 'blocked'));
exception when others then
  return false;
end;
$$;

-- done = answered (or waived by the team) in the last 90 days: asked once, not with every loan.
create or replace function app_private.video_question_state(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.video_question_sets s where s.user_id = p_user and s.status in ('sent', 'waived')
                   and coalesce(s.sent_at, s.decided_at, s.created_at) > now() - interval '90 days')
      then jsonb_build_object('state', 'done')
    else coalesce(
      (select jsonb_build_object('state', 'open', 'set', s.id,
                'total', (select count(*) from public.video_answers a where a.set_id = s.id),
                'saved', (select count(*) from public.video_answers a where a.set_id = s.id and a.saved_at is not null))
         from public.video_question_sets s where s.user_id = p_user and s.status = 'open' limit 1),
      jsonb_build_object('state', 'none')) end;
$$;

-- The signed-in borrower: are videos on for me, and where am I? Never any question text.
create or replace function public.my_video_questions()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app_private.video_questions_on(auth.uid()) then return jsonb_build_object('on', false); end if;
  return jsonb_build_object('on', true) || app_private.video_question_state(auth.uid());
end;
$$;
revoke all on function public.my_video_questions() from public, anon;
grant execute on function public.my_video_questions() to authenticated;

-- 3) Opening a set (check-loan-input, service role). Two taps at once get the same set. An open set nobody answered
-- for two weeks is replaced: its questions are about money too long ago to remember.
create or replace function public.video_questions_open(p_user uuid, p_context text, p_questions jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app_private.video_questions_on(p_user) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('video_questions:' || p_user::text, 0));
  if app_private.video_question_state(p_user) ->> 'state' = 'done' then return null; end if;
  delete from public.video_question_sets s where s.user_id = p_user and s.status = 'open' and s.created_at < now() - interval '14 days'
    and not exists (select 1 from public.video_answers a where a.set_id = s.id and a.saved_at is not null);
  select s.id into v_id from public.video_question_sets s where s.user_id = p_user and s.status = 'open';
  if v_id is not null then return v_id; end if;
  if jsonb_typeof(p_questions) is distinct from 'array' or jsonb_array_length(p_questions) not between 1 and 5 then return null; end if;
  insert into public.video_question_sets (user_id, context) values (p_user, case when p_context = 'new' then 'new' else 'loan' end) returning id into v_id;
  insert into public.video_answers (set_id, n, kind, text_en, text_fil, paper)
    select v_id, q.ord, q.x ->> 'kind', q.x ->> 'en', q.x ->> 'fil', coalesce(q.x ->> 'paper', '')
      from jsonb_array_elements(p_questions) with ordinality q(x, ord);
  return v_id;
end;
$$;
revoke all on function public.video_questions_open(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.video_questions_open(uuid, text, jsonb) to service_role;

-- 4) The clips ---------------------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('video-answers', 'video-answers', false, 47185920, array['video/mp4', 'video/webm', 'video/quicktime', 'video/3gpp', 'video/x-m4v'])
on conflict (id) do nothing;

-- <user id>/<set id>/<n>-<random>.<ext>, only into their own open set, at most 20 files (3 questions, retakes, resends).
create or replace function app_private.video_answer_folder_open(p_user text, p_set text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user = auth.uid()::text
     and exists (select 1 from public.video_question_sets s where s.id::text = p_set and s.user_id = auth.uid() and s.status = 'open')
     and (select count(*) from storage.objects o where o.bucket_id = 'video-answers' and o.name like p_user || '/' || p_set || '/%') < 20;
$$;
grant execute on function app_private.video_answer_folder_open(text, text) to authenticated;

drop policy if exists "video answers: upload own open set" on storage.objects;
create policy "video answers: upload own open set" on storage.objects for insert to authenticated
  with check (bucket_id = 'video-answers' and app_private.video_answer_folder_open((storage.foldername(name))[1], (storage.foldername(name))[2]));
drop policy if exists "video answers: admins read" on storage.objects;
create policy "video answers: admins read" on storage.objects for select to authenticated
  using (bucket_id = 'video-answers' and (select app_private.is_moodeng_admin()));

-- 5) The team ----------------------------------------------------------------------------------------------------------
-- The newest set that says something: answered, or being answered now.
create or replace function public.admin_video_answers(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.video_question_sets;
begin
  if not app_private.is_moodeng_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  select s.* into v from public.video_question_sets s where s.user_id = p_user_id order by s.created_at desc limit 1;
  if v.id is null then return jsonb_build_object('on', app_private.video_questions_on(p_user_id), 'set', null); end if;
  return jsonb_build_object('on', app_private.video_questions_on(p_user_id),
    'set', jsonb_build_object('id', v.id, 'context', v.context, 'status', v.status, 'created_at', v.created_at, 'sent_at', v.sent_at,
                              'decision', v.decision, 'decided_by', v.decided_by, 'decided_at', v.decided_at),
    'answers', (select coalesce(jsonb_agg(jsonb_build_object('n', a.n, 'kind', a.kind, 'question', a.text_en, 'paper', a.paper, 'via', a.via, 'path', a.path,
                  'seconds', a.seconds, 'typed', a.typed, 'shown_at', a.shown_at, 'shown_count', a.shown_count, 'saved_at', a.saved_at,
                  'read', a.read, 'read_error', a.read_error) order by a.n), '[]'::jsonb) from public.video_answers a where a.set_id = v.id));
end;
$$;
revoke all on function public.admin_video_answers(uuid) from public, anon;
grant execute on function public.admin_video_answers(uuid) to authenticated;

-- ok = the answers fit the papers; call = ask them on a call first. A note for the team only: it changes no one's access.
create or replace function public.admin_video_answers_decide(p_set uuid, p_decision text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_who text;
  v_user uuid;
begin
  if not app_private.is_moodeng_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_decision not in ('ok', 'call') then raise exception 'ok or call'; end if;
  select coalesce(a.display_name, 'admin') into v_who from public.admin_users a where a.user_id = auth.uid() and a.active limit 1;
  update public.video_question_sets s set decision = p_decision, decided_by = v_who, decided_at = now()
   where s.id = p_set and s.status = 'sent' returning s.user_id into v_user;
  if v_user is null then return jsonb_build_object('ok', false, 'reason', 'not_sent'); end if;
  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_id, target_user_id, metadata)
  values (auth.uid(), 'video_answers_decision', 'video_question_sets', p_set, v_user, jsonb_build_object('decision', p_decision));
  return jsonb_build_object('ok', true, 'decision', p_decision, 'decided_by', v_who);
end;
$$;
revoke all on function public.admin_video_answers_decide(uuid, text) from public, anon;
grant execute on function public.admin_video_answers_decide(uuid, text) to authenticated;

-- "No videos needed": lets one person through (a camera that does not work, someone we know well).
create or replace function public.admin_video_answers_waive(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_who text;
  v_id uuid;
begin
  if not app_private.is_moodeng_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  select coalesce(a.display_name, 'admin') into v_who from public.admin_users a where a.user_id = auth.uid() and a.active limit 1;
  perform pg_advisory_xact_lock(hashtextextended('video_questions:' || p_user_id::text, 0));
  update public.video_question_sets s set status = 'waived', decided_by = v_who, decided_at = now()
   where s.user_id = p_user_id and s.status = 'open' returning s.id into v_id;
  if v_id is null then
    insert into public.video_question_sets (user_id, context, status, decided_by, decided_at)
    values (p_user_id, 'loan', 'waived', v_who, now()) returning id into v_id;
  end if;
  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_id, target_user_id, metadata)
  values (auth.uid(), 'video_answers_waived', 'video_question_sets', v_id, p_user_id, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.admin_video_answers_waive(uuid) from public, anon;
grant execute on function public.admin_video_answers_waive(uuid) to authenticated;
