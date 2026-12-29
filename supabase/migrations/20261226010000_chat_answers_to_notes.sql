-- Answers on Messenger go into the team notes by themselves (George 2026-12-25: "can it only save the correct ones after
-- we ask them questions and they answer"). The reading is in supabase/functions/_shared/chatAnswers.ts, run by
-- messenger-stuck-alerts with { chat_answers: true }.
--
-- 1) team_notes.source 'chat' = a question of ours and their answer to it, word for word. The borrower never sees it.
-- 2) public.chat_answer_reads: up to when each chat was read, so an answer is looked at once.
-- 3) chat_answers_due / chat_answers_save / chat_answers_failed: for the server only.
-- 4) A job every 5 minutes that calls the function only when somebody wrote and has been quiet for 3 minutes.
--
-- Switch: telegram_bot_settings.chat_answers_since = the time to start from (nothing older is read). No row, or a value
-- that is not a time = off.
-- ROLLBACK: select cron.unschedule('chat-answers-5min'); drop the four functions and public.chat_answer_reads;
--   delete from public.team_notes where source = 'chat'; put team_notes_source_check back without 'chat'.

alter table public.team_notes drop constraint if exists team_notes_source_check;
alter table public.team_notes add constraint team_notes_source_check check (source in ('approved', 'person', 'old_loan', 'chat'));

create table if not exists public.chat_answer_reads (
  contact_id text primary key,
  -- everything they wrote up to here was looked at
  read_to timestamptz not null,
  tries integer not null default 0,
  retry_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.chat_answer_reads enable row level security;
revoke all on public.chat_answer_reads from public, anon, authenticated;
grant select, insert, update, delete on public.chat_answer_reads to service_role;

create or replace function app_private.chat_answers_since()
returns timestamptz
language plpgsql
stable security definer
set search_path to ''
as $function$
begin
  return (select btrim(s.value::text, '" ')::timestamptz from public.telegram_bot_settings s where s.key = 'chat_answers_since');
exception when others then
  return null;
end;
$function$;
revoke all on function app_private.chat_answers_since() from public, anon, authenticated;

create or replace function public.chat_answers_due(p_limit integer default 8)
returns table (contact_id text, user_id uuid, read_to timestamptz, last_seen_at timestamptz)
language sql
stable security definer
set search_path to ''
as $function$
  select c.contact_id::text, c.user_id, greatest(r.read_to, s.since), c.last_seen_at
  from (select app_private.chat_answers_since() as since) s
  join public.messenger_contacts c on s.since is not null and c.last_seen_at > s.since
  join public.users u on u.id = c.user_id and not coalesce(u.is_test, false)
  left join public.chat_answer_reads r on r.contact_id = c.contact_id::text
  where (r.read_to is null or c.last_seen_at > r.read_to)
    -- People answer in several short messages: wait until they stop.
    and c.last_seen_at < now() - interval '3 minutes'
    and (r.retry_at is null or r.retry_at <= now())
  order by c.last_seen_at
  limit greatest(1, least(coalesce(p_limit, 8), 20));
$function$;

-- p_lines: [{key, text}], may be empty (they wrote, but answered nothing). Gives back how many lines are new.
create or replace function public.chat_answers_save(p_contact text, p_user uuid, p_read_to timestamptz, p_lines jsonb)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_lines jsonb;
  v_note uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('chat_answers:' || p_user::text, 0));
  insert into public.chat_answer_reads as r (contact_id, read_to) values (p_contact, p_read_to)
  on conflict (contact_id) do update set read_to = greatest(r.read_to, excluded.read_to), tries = 0, retry_at = null, updated_at = now();

  if jsonb_typeof(p_lines) is distinct from 'array' then return 0; end if;
  -- The chat was moved to another account while it was read: the answers are not this person's.
  if not exists (select 1 from public.messenger_contacts c where c.contact_id::text = p_contact and c.user_id = p_user) then return 0; end if;

  select jsonb_agg(jsonb_build_object('key', x.l->>'key', 'text', left(btrim(x.l->>'text'), 900)) order by x.n) into v_lines
  from jsonb_array_elements(p_lines) with ordinality x(l, n)
  where btrim(coalesce(x.l->>'key', '')) <> '' and btrim(coalesce(x.l->>'text', '')) <> ''
    and not exists (
      select 1 from public.team_notes t cross join lateral jsonb_array_elements(t.lines) o
      where t.user_id = p_user and t.source = 'chat' and o->>'key' = x.l->>'key');
  if v_lines is null then return 0; end if;

  -- One day of questions and answers is one note, until somebody taps Sorted.
  select t.id into v_note from public.team_notes t
  where t.user_id = p_user and t.source = 'chat' and t.done_at is null and t.created_at > now() - interval '24 hours'
    and jsonb_array_length(t.lines) < 30
  order by t.created_at desc limit 1;
  if v_note is not null then
    update public.team_notes t set lines = t.lines || v_lines where t.id = v_note;
  else
    insert into public.team_notes (user_id, source, lines) values (p_user, 'chat', v_lines);
  end if;
  return jsonb_array_length(v_lines);
end;
$function$;

-- The chat or the AI could not be read: later again, 6 times, then this stretch is left alone.
create or replace function public.chat_answers_failed(p_contact text, p_from timestamptz, p_seen timestamptz)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_tries integer;
begin
  insert into public.chat_answer_reads as r (contact_id, read_to, tries, retry_at)
  values (p_contact, p_from, 1, now() + interval '10 minutes')
  on conflict (contact_id) do update set tries = r.tries + 1, retry_at = now() + (r.tries + 1) * interval '10 minutes', updated_at = now()
  returning r.tries into v_tries;
  if v_tries >= 6 then
    update public.chat_answer_reads r set read_to = greatest(r.read_to, p_seen), tries = 0, retry_at = null where r.contact_id = p_contact;
  end if;
  return v_tries;
end;
$function$;

revoke all on function public.chat_answers_due(integer), public.chat_answers_save(text, uuid, timestamptz, jsonb),
  public.chat_answers_failed(text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.chat_answers_due(integer), public.chat_answers_save(text, uuid, timestamptz, jsonb),
  public.chat_answers_failed(text, timestamptz, timestamptz) to service_role;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('chat-answers-5min', '4-59/5 * * * *', $job$
  select net.http_post(timeout_milliseconds := 10000,
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/messenger-stuck-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)
    ),
    body := '{"chat_answers": true, "start": true}'::jsonb
  )
  where exists (select 1 from public.chat_answers_due(1))
  $job$);
  end if;
end;
$cron$;
