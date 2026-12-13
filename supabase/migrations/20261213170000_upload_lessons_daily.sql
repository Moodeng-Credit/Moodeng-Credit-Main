-- Daily learning from refused uploads (George, 2026-12-13: "it should learn and teach itself each day").
--
-- A borrower sent ten GCash receipts, the AI refused them, and nothing looked across cases: each refusal was
-- one support ticket and the document was deleted. Now:
--   1. public.upload_refusals keeps one row per refused Messenger send (kind, the reader's reason with
--      numbers and names removed, what they were told). Refusals that keep their own row elsewhere
--      (income_documents verdict 'resend', document_scans readable = false) are read from there.
--   2. Every morning 08:35 Bangkok (loan-weekly-digest event 'upload_lessons_learn', _shared/uploadLessons.ts)
--      the AI looks at the last 14 days and writes lessons into public.ai_brain_lessons (the ONE lessons store):
--        area 'upload_wording'  what to tell the next borrower who sends the same wrong thing. Goes LIVE at
--                               once (it only changes two lines of the Messenger reply, checked in code).
--        area 'proof_rule'      a change to what counts as proof. Saved as 'proposed': a person approves it
--                               in Admin → AI brain. Not read by the document reader yet.
--   3. The Messenger not-proof reply (incomeDocs.dropNotProof) uses a live wording lesson that matches.
--
-- Switches (telegram_bot_settings): upload_lessons_learn ('off' = no morning run),
-- upload_lessons_apply ('off' = replies ignore lessons).
-- ROLLBACK: select cron.unschedule('upload-lessons-learn'); update the two switches to 'off';
--   update public.ai_brain_lessons set status = 'retired' where area in ('upload_wording', 'proof_rule').

create table if not exists public.upload_refusals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users (id) on delete cascade,
  channel text not null check (channel in ('messenger', 'messenger_unasked')),
  kind text,
  reason text not null check (length(reason) <= 400),
  files integer not null default 1,
  told text not null default 'none' check (told in ('why', 'lesson', 'thanks', 'none')),
  lesson_id uuid references public.ai_brain_lessons (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists upload_refusals_created_at_idx on public.upload_refusals (created_at desc);
alter table public.upload_refusals enable row level security;
revoke all on table public.upload_refusals from anon, authenticated;

alter table public.ai_brain_lessons drop constraint if exists ai_brain_lessons_area_check;
alter table public.ai_brain_lessons add constraint ai_brain_lessons_area_check
  check (area = any (array['lending', 'tier', 'repay', 'prescreen', 'upload_wording', 'proof_rule']));

-- Numbers and names out of a reader's reason: amounts, phones, reference numbers, masked names, links.
create or replace function private.scrub_upload_reason(p text)
returns text
language sql
immutable
set search_path to ''
as $$
  select left(trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(p, ''),
    'https?://\S+', '', 'g'),
    '\S*[•·*]{1,}\S*(\s+[A-Z]\.)?', '[name]', 'g'),
    '[₱$+]?\s?\d[\d ,.\-:/]*\d|\d', '#', 'g'),
    '\s+', ' ', 'g')), 400);
$$;
revoke all on function private.scrub_upload_reason(text) from public, anon, authenticated;

-- Every refused upload of the last p_days, from the three places they live, with whether the same person
-- came back afterwards with something we could read. who = a per-person key (never shown to the AI).
create or replace function public.upload_refusal_rows(p_days integer default 14)
returns table (source text, channel text, kind text, reason text, told text, lesson_id uuid, who uuid, at timestamptz, came_back boolean)
language sql
stable
security definer
set search_path to ''
as $$
  with r as (
    select 'messenger'::text as source, u.channel, u.kind, u.reason, u.told, u.lesson_id, u.user_id as who, u.created_at as at
    from public.upload_refusals u
    where u.created_at > now() - make_interval(days => p_days)
    union all
    select 'income_document', case when d.note like 'Sent on Messenger%' then 'messenger' else 'documents' end,
           d.resend_reason, private.scrub_upload_reason(coalesce(d.extracted ->> 'unreadable_reason', d.error, d.resend_reason)),
           'resend', null::uuid, d.user_id, d.created_at
    from public.income_documents d
    where d.verdict = 'resend' and d.created_at > now() - make_interval(days => p_days)
    union all
    select 'statement_step', 'app', null, private.scrub_upload_reason(s.extracted ->> 'unreadable_reason'),
           'card', null::uuid, s.user_id, s.created_at
    from public.document_scans s
    where s.readable = false and s.origin = 'statement' and s.created_at > now() - make_interval(days => p_days)
  )
  select r.source, r.channel, r.kind, r.reason, r.told, r.lesson_id, r.who, r.at,
         (exists (select 1 from public.income_documents d2
                  where d2.user_id = r.who and d2.created_at > r.at and d2.status = 'done' and coalesce(d2.verdict, '') <> 'resend')
          or exists (select 1 from public.document_scans s2
                     where s2.user_id = r.who and s2.created_at > r.at and s2.readable = true)) as came_back
  from r
  where r.who is not null and coalesce(r.reason, '') <> ''
  order by r.at desc
  limit 600;
$$;
revoke all on function public.upload_refusal_rows(integer) from public, anon, authenticated;
grant execute on function public.upload_refusal_rows(integer) to service_role;

insert into public.telegram_bot_settings (key, value) values ('upload_lessons_learn', 'on'), ('upload_lessons_apply', 'on')
on conflict (key) do nothing;

-- The last 30 days of "not proof" Messenger tickets, so the first run has something to read (the documents
-- themselves were deleted). They were all answered with the thank-you. Runs once: only into an empty table.
insert into public.upload_refusals (user_id, channel, reason, told, created_at)
select c.user_id, 'messenger',
       private.scrub_upload_reason(substring(m.body from 'not proof of income: (.*?)\.+ Not posted')),
       'thanks', m.created_at
from public.widget_messages m
join public.widget_conversations w on w.id = m.conversation_id
join public.messenger_contacts c on c.contact_id = w.messenger_contact_id
where m.body like '📷 Photo sent on Messenger — not proof of income:%'
  and m.created_at > now() - interval '30 days'
  and c.user_id is not null
  and coalesce(substring(m.body from 'not proof of income: (.*?)\.+ Not posted'), '') <> ''
  and not exists (select 1 from public.upload_refusals);

create or replace function private.upload_lessons_tick()
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if coalesce((select value from public.telegram_bot_settings where key = 'upload_lessons_learn'), 'on') <> 'on' then
    return;
  end if;
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/loan-weekly-digest',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)),
    body := jsonb_build_object('event', 'upload_lessons_learn'),
    timeout_milliseconds := 120000);
end;
$$;
revoke all on function private.upload_lessons_tick() from public, anon, authenticated;

-- Daily 01:35 UTC = 08:35 Bangkok (after the 08:00–08:15 morning jobs, before the 09:00 due list).
select cron.unschedule('upload-lessons-learn') where exists (select 1 from cron.job where jobname = 'upload-lessons-learn');
select cron.schedule('upload-lessons-learn', '35 1 * * *', $cron$select private.upload_lessons_tick()$cron$);
