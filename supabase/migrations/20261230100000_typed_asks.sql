-- An ask typed by hand in the Messenger inbox is counted like any other ask.
--
-- Before: app_private.paper_asks knew the links, the app's own "Ask again" and the AI's questions. In the first case we
-- measured, 9 asks for one paper in 3 hours, 2 were typed by hand, and nothing counted those. The "asked" number of the one
-- list (still_needed), the stop after 3 asks in 24 hours (link_stop) and the team's link form all read paper_asks.
--
-- Now: Meta tells our app about every message the Page sends (metaEchoes.ts). When a person typed it and it asks for a paper
-- (fixed words, askWords.ts), the names of the papers are kept here, with the time. NEVER the words of the message.
--
-- Nothing here sends a message. Safe to run again.
--
-- ROLLBACK: paper_asks from 20261230020000_asks_counted_exactly.sql, then
-- drop function public.typed_ask_note(text, timestamptz, text[], text); drop table public.typed_asks.

create table if not exists public.typed_asks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  at timestamptz not null,
  papers text[] not null,
  mid text unique,
  created_at timestamptz default now()
);
create index if not exists typed_asks_user_idx on public.typed_asks (user_id, at desc);
alter table public.typed_asks enable row level security;
-- The server only: no policies on purpose.
revoke all on public.typed_asks from public, anon, authenticated;
comment on table public.typed_asks is 'Papers a person of the team asked for in a message typed in the Page inbox. The words of the message are never kept. Read by app_private.paper_asks.';
comment on column public.typed_asks.at is 'When the message was sent.';
comment on column public.typed_asks.papers is 'The papers it asked for, by the papers rule''s own names (app_private.paper_of_item).';
comment on column public.typed_asks.mid is 'Meta''s id of the message: Meta can tell us about one message twice.';

create or replace function public.typed_ask_note(p_psid text, p_at timestamptz, p_papers text[], p_mid text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_papers text[];
  v_user uuid;
begin
  select array_agg(distinct p) into v_papers from unnest(p_papers) p
   where p in ('papers_history', 'papers_payslips', 'papers_electric', 'papers_bill', 'papers_bill_medical', 'papers_pay_lands', 'papers_gscore');
  if v_papers is null or p_psid is null or p_psid !~ '^[0-9]{5,25}$' then return; end if;
  -- users.messenger_psid is the Facebook id for some people and the older SendPulse id for the others: those are found by
  -- their link row or by that contact, as messenger_echo_seen does.
  select u.id into v_user
    from public.users u
    left join public.messenger_meta_links l on l.user_id = u.id and l.meta_psid = p_psid
   where l.user_id is not null or u.messenger_psid in (p_psid, public.messenger_contact_for_psid(p_psid))
   order by (l.user_id is not null) desc, (u.messenger_psid = p_psid) desc, u.id
   limit 1;
  if v_user is null then return; end if;
  insert into public.typed_asks (user_id, at, papers, mid)
  values (v_user, least(coalesce(p_at, now()), now()), v_papers, nullif(btrim(p_mid), ''))
  on conflict (mid) do nothing;
end;
$$;
revoke all on function public.typed_ask_note(text, timestamptz, text[], text) from public, anon, authenticated;
grant execute on function public.typed_ask_note(text, timestamptz, text[], text) to service_role;

-- As 20261230020000 (the text live on 2026-12-30), with one more source at the end.
create or replace function app_private.paper_asks(p_user uuid, p_since timestamptz default now() - interval '24 hours')
returns table (at timestamptz, by text, paper text, words text, ref uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with links as (
    select q.id, q.created_at, q.sent_at, q.review, q.reviewed_at, q.reviewed_by,
           case when q.created_by in ('Papers rule', 'Betting rule', 'Web Pay check', 'Agent check') then 'app' else 'team' end as made_by,
           -- a message went out for it (a row the papers rule files only for the team has none)
           cardinality(coalesce(q.sent_via, '{}'::text[])) > 0 as told,
           -- the send that follows an "Ask again" within minutes IS that "Ask again": one ask, counted at the "Ask again"
           coalesce(q.sent_at >= q.reviewed_at and q.sent_at < q.reviewed_at + interval '10 minutes'
                    and (q.reviewed_by = 'Papers ask again' or q.review = 'ask_again'), false) as resent,
           -- sent_at moved and nothing went out: the link is not open any more and they sent nothing after that time
           -- (proof_request_syncs_holds puts a person's link first again this way)
           coalesce(q.status is distinct from 'open' and q.sent_at >= q.submitted_at, false) as moved,
           case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end as items,
           case when jsonb_typeof(q.ai_ask) = 'object' then q.ai_ask else '{}'::jsonb end as ai_ask
      from public.proof_requests q where q.user_id = p_user
  ), proofs as (
    select l.id, app_private.paper_of_item(i) as paper, i ->> 'label' as words
      from links l cross join lateral jsonb_array_elements(l.items) i where i ->> 'kind' = 'proof'
  ), rounds as (
    -- The AI's questions now, and the rounds before them.
    select l.id, l.items, l.ai_ask as r from links l
    union all
    select l.id, l.items, r from links l
      cross join lateral jsonb_array_elements(case when jsonb_typeof(l.ai_ask -> 'past') = 'array' then l.ai_ask -> 'past' else '[]'::jsonb end) r
  )
  -- a link sent to them
  select l.sent_at, l.made_by, p.paper, p.words, l.id
    from links l join proofs p on p.id = l.id
   where l.sent_at >= p_since and l.told and not l.resent and not l.moved
  union all
  -- the first send of a link whose time was written over since (by "Ask again", or moved): the link's start stands for it
  select l.created_at, l.made_by, p.paper, p.words, l.id
    from links l join proofs p on p.id = l.id
   where l.created_at >= p_since and l.told and (l.resent or l.moved)
  union all
  -- "Ask again" on a link: by the app itself, or by a person of the team
  select l.reviewed_at, case when l.reviewed_by = 'Papers ask again' then 'app' else 'team' end, p.paper, p.words, l.id
    from links l join proofs p on p.id = l.id
   where l.reviewed_at >= p_since
     and (l.reviewed_by = 'Papers ask again' or (l.review = 'ask_again' and coalesce(l.reviewed_by, '') not like 'Papers %'))
  union all
  -- the AI's questions about what they sent on a link
  -- "paper" = the paper the question writer itself put on it (proofQuestions.ts), for a question tied to no item
  select app_private.stage_ts(o.r ->> 'at'), 'ai',
         coalesce(nullif(k ->> 'paper', ''),
                  (select app_private.paper_of_item(i) from jsonb_array_elements(o.items) i where i ->> 'id' = k ->> 'item' limit 1)), k ->> 'en', o.id
    from rounds o
    cross join lateral jsonb_array_elements(case when jsonb_typeof(o.r -> 'list') = 'array' then o.r -> 'list' else '[]'::jsonb end) k
   where app_private.stage_ts(o.r ->> 'at') >= p_since
  union all
  -- the AI's questions about papers they sent in the app. One run over several files, minutes apart, is ONE ask:
  -- it carries the time and the id of the run's first file.
  select distinct r.at, 'ai', r.paper, k ->> 'en', r.ref
    from (
      select first_value(d.questions_asked_at) over w as at, first_value(d.id) over w as ref, d.questions,
             case when d.doc_type = 'payslip' or app_private.is_earnings_paper(d.doc_type) then 'papers_payslips'
                  when d.doc_type in ('gcash_history', 'maya_history', 'bank_statement') then 'papers_history' end as paper
        from (
          select x.id, x.doc_type, x.questions, x.questions_asked_at,
                 sum(case when x.questions_asked_at - x.before <= interval '10 minutes' then 0 else 1 end)
                   over (order by x.questions_asked_at, x.id) as run
            from (select s.id, s.doc_type, s.questions, s.questions_asked_at,
                         lag(s.questions_asked_at) over (order by s.questions_asked_at, s.id) as before
                    from public.income_documents s
                   where s.user_id = p_user and s.questions_asked_at >= p_since) x
        ) d
      window w as (partition by d.run order by d.questions_asked_at, d.id)
    ) r
    cross join lateral jsonb_array_elements(case when jsonb_typeof(r.questions) = 'array' then r.questions else '[]'::jsonb end) k
  union all
  -- typed by hand in the Page inbox (typed_ask_note): one message is one ask, also when it names two papers.
  -- "payslip po", "yung payslip po", "pasend payslip" in a row are ONE ask, at the time of the first: a message counts for
  -- a paper only when none asked for it in the 10 minutes before. Typed within 10 minutes of a link sent to them that asks
  -- for the same paper: that is the link's ask, counted above.
  select t.at, 'team', p.paper, 'typed in the chat', t.id
    from public.typed_asks t cross join lateral unnest(t.papers) p(paper)
   where t.user_id = p_user and t.at >= p_since
     and not exists (select 1 from public.typed_asks e
                      where e.user_id = p_user and p.paper = any(e.papers)
                        and e.at >= t.at - interval '10 minutes' and (e.at, e.id) < (t.at, t.id))
     and not exists (select 1 from links l join proofs q on q.id = l.id
                      where q.paper = p.paper and l.told and not l.resent and not l.moved
                        and l.sent_at between t.at - interval '10 minutes' and t.at + interval '10 minutes');
$$;
revoke all on function app_private.paper_asks(uuid, timestamptz) from public, anon, authenticated;
