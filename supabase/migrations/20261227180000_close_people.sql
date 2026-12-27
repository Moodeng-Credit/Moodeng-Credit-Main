-- Admin → Home, "Who is close to a loan" (George, 2026-12-27: "it really needs to refresh every 6 hours on how close people
-- are to finishing and what remains", "buttons for each person", "so we know the AI is going to do it, not us").
-- Two tables, both only for the function close-people (service role). Rules: supabase/functions/_shared/closeBoard.ts.

-- ── 1 ── what each look at everybody found. Kept 3 days: only to show it at once and to say what moved since the last one.
create table if not exists public.close_boards (
  id bigint generated always as identity primary key,
  read_at timestamptz not null default now(),
  -- true = one of the looks every 6 hours, false = somebody pressed "Check now"
  planned boolean not null default false,
  -- signed up yesterday or today and not on the list
  new_others integer not null default 0,
  people jsonb not null check (jsonb_typeof(people) = 'array')
);
create index if not exists close_boards_read_at on public.close_boards (read_at desc);
alter table public.close_boards enable row level security;
revoke all on public.close_boards from anon, authenticated;
grant select, insert, delete on public.close_boards to service_role;

-- ── 2 ── the people the team handed to the AI with "Let the AI do it". One row per person; pressing again starts it anew.
create table if not exists public.ai_follow (
  user_id uuid primary key references public.users (id) on delete cascade,
  started_by uuid references public.users (id) on delete set null,
  started_by_name text,
  started_at timestamptz not null default now(),
  -- the step of their Home card the last message was about: a new step starts the count again
  step text,
  sent integer not null default 0,
  max_sends integer not null default 3 check (max_sends between 1 and 5),
  last_sent_at timestamptz,
  next_at timestamptz,
  ended_at timestamptz,
  end_reason text check (end_reason in ('done', 'stopped', 'no_answer', 'wrote_back', 'no_way', 'closed')),
  updated_at timestamptz not null default now()
);
create index if not exists ai_follow_due on public.ai_follow (next_at) where ended_at is null;
alter table public.ai_follow enable row level security;
revoke all on public.ai_follow from anon, authenticated;
grant select, insert, update, delete on public.ai_follow to service_role;

-- ── 3 ── job, reason and amount for the cards, and how far our own reminders are (closeAuto.ts reads them, so a card only
-- says "the AI writes" when that is so). Never health: the function that reads the reason does not name it.
-- 25 seconds like the list itself (20261227190000): the usual 8 are too few while Home asks for 30 things at once.
create or replace function public.close_people_extra(p_users uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
set statement_timeout to '25s'
as $$
begin
  if coalesce((select auth.role()), '') <> 'service_role' then raise exception 'Service role only' using errcode = '42501'; end if;
  return coalesce((
    with guard as materialized (select r.user_id, r.remove_at from app_private.proof_guard_rows(now()) r where r.kind = 'request' and r.remove_at is not null)
    select jsonb_object_agg(i.id, jsonb_build_object(
      'job', coalesce(
        (select nullif(btrim(a ->> 'text'), '') from jsonb_array_elements(case when jsonb_typeof(p.answers) = 'array' then p.answers else '[]'::jsonb end) a
          where a ->> 'q' = 'job' limit 1),
        nullif(btrim(p.draft_answers -> 'job' ->> 'text'), '')),
      'purpose', coalesce(p.intake, p.draft_intake) -> 'purpose' ->> 'v',
      'amount', (select d.amount from public.loan_request_drafts d where d.user_id = i.id and d.sent_at is null limit 1),
      -- something they wrote on Messenger that nobody answered, or "I don't want it any more" (the chat reader, 20261227140000)
      'chat', (select jsonb_build_object('problem', c.problem, 'waits', app_private.stuck_chat_waits(c)) from public.stuck_chats c
                where c.user_id = i.id and c.problem <> 'none'
                  and (app_private.stuck_chat_waits(c) or (c.problem = 'no_loan' and not exists (
                    select 1 from public.messenger_contacts m where m.user_id = i.id and m.last_seen_at > c.problem_at + interval '1 hour')))),
      'auto', jsonb_build_object(
        -- the first one, as connectedAt in prescreenStartNudge.ts
        'connected_at', least(u.messenger_verified_at, u.whatsapp_verified_at),
        'start_nudges', u.prescreen_start_nudges, 'start_nudged_at', u.prescreen_start_nudged_at,
        'good_at', case when p.team_decision = 'good' then p.team_decided_at end,
        'book_nudges', p.book_nudges, 'book_nudged_at', p.book_nudged_at,
        'guard_remove_at', (select min(g.remove_at) from guard g where g.user_id = i.id))))
    from (select distinct x.id from unnest(coalesce(p_users, '{}'::uuid[])) x(id)) i
    join public.users u on u.id = i.id
    left join lateral (select s.answers, s.draft_answers, s.intake, s.draft_intake, s.team_decision, s.team_decided_at, s.book_nudges, s.book_nudged_at from public.pre_screenings s
                        where s.user_id = i.id order by s.created_at desc limit 1) p on true), '{}'::jsonb);
end;
$$;
revoke all on function public.close_people_extra(uuid[]) from public, anon, authenticated;
grant execute on function public.close_people_extra(uuid[]) to service_role;

-- ── 4 ── the timers. Same door as the other ones: our own token, checked by the function.
create or replace function app_private.close_people_call(p_body jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/close-people',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN' limit 1)),
    body := p_body,
    timeout_milliseconds := 10000);
end;
$$;
revoke all on function app_private.close_people_call(jsonb) from public, anon, authenticated;

do $$
begin
  perform cron.unschedule(j.jobname) from cron.job j where j.jobname in ('close-people-6h', 'close-people-follow');
exception
  when others then null;
end $$;
-- 6 AM, 12 PM, 6 PM and 12 AM in Bangkok
select cron.schedule('close-people-6h', '0 5,11,17,23 * * *', $cron$select app_private.close_people_call('{"run": "board"}'::jsonb)$cron$);
-- the next message of somebody handed to the AI; nothing is called while nobody is due
select cron.schedule('close-people-follow', '4-59/15 * * * *',
  $cron$select app_private.close_people_call('{"run": "follow"}'::jsonb)
         where exists (select 1 from public.ai_follow f where f.ended_at is null and f.next_at <= now())$cron$);
