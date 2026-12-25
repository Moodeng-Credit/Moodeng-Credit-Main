-- Photos nobody checked for betting, on the two other ways in: proof of income and proof links (George 2026-12-25: "how
-- can the ai miss that, that's a big problem, make sure that doesn't happen again").
--
-- Since 20261225203500_statement_photo_recheck.sql the 30-minute sweep reads such photos of a 30-day money history by
-- itself. Photos of a history sent as proof of income (public.income_documents) or on a proof link
-- (public.proof_requests) had nothing like it. The edge side is _shared/latePaperPhotos.ts, started by the same sweep.
--
-- A LATE READ DECIDES NOTHING. What it finds is kept HERE, in a table of its own, and never on the paper: the fields of
-- those papers feed rules that act by themselves (income_documents.flags / checks / decision: the automatic approval,
-- app_private.betting_finds, the 1,000 peso rule and the holds; proof_requests.bet_find: betting_finds and the loan
-- agreement; and both tables have triggers). Nothing that decides reads this table. It is for the team: the Approve card
-- (app_private.paper_not_checked) and one post.
--
-- DEPLOY ORDER: this file first, then kyc-cross-check AND check-loan-input (a locked PDF opened by its password is read
-- there, by the same proofBets.ts: its old code would drop "read_at"). Alone it changes nothing: an empty table and functions only the
-- service role may call. Nothing is read, decided, held or sent by this file.
-- ROLLBACK: deploy kyc-cross-check without latePaperPhotos.ts, then drop the six functions and the table.

create table if not exists app_private.late_photo_checks (
  -- 'income' = public.income_documents, 'link' = public.proof_requests.
  paper text not null check (paper in ('income', 'link')),
  paper_id uuid not null,
  user_id uuid not null references public.users (id) on delete cascade,
  -- A try is one go at all its open photos. Given back only when our AI did not answer at all.
  tries smallint not null default 0,
  tried_at timestamptz,
  -- A run has it until then (a run is stopped after 150 seconds). Empty = free.
  busy_until timestamptz,
  -- By file path: {"<path>": {"ok": true, "names": […], "ai": […]}} (photoGambling.PhotoMark).
  marks jsonb not null default '{}'::jsonb,
  -- When the team last got a post about what was found, and the names it was told: a name is posted once, also when the
  -- paper is sent again.
  told_at timestamptz,
  told_names text[] not null default '{}',
  primary key (paper, paper_id)
);
comment on table app_private.late_photo_checks is
  'Late betting reads of photos on proof of income and proof links (latePaperPhotos.ts). For the team to look at: no rule that decides may read it.';
create index if not exists late_photo_checks_user on app_private.late_photo_checks (user_id);
alter table app_private.late_photo_checks enable row level security;
revoke all on table app_private.late_photo_checks from public, anon, authenticated, service_role;

-- Every proof of income and proof link of the last 90 days with history photos our own check did not read, or on which a
-- late read found something. One person, or everybody (null). The same rules as the rest of the app:
--   proof of income = incomeDocs.countsForGambling + incomeDocPhotos.photosLeftUnchecked, no betting found in it already;
--   proof link      = proofBets.isHistoryItem, never read (bet_find) or read in part ("unread").
--   photos  = the pictures, each with its late mark; open = how many are still not read;
--   others  = history files that are no picture (a PDF) and that a late read therefore leaves alone;
--   clean   = nothing is left: every picture was read late, and there is no other file. With a PDF next to the photos it is
--             never clean: such a paper is here because nobody checked it, because a file could not be read, or because it
--             was read before scans were (2026-12-16), and each of those can be the PDF;
--   found   = names a late read saw that the paper did not say before ("may be betting, please look"), null = none;
--   skip    = why the late read leaves this paper alone, null = it does not;
--   auto    = the late read will still try it by itself;
--   waiting = this person has a loan request or a loan form open: read first;
--   told    = the team got every name in `found` already.
create or replace function app_private.late_photo_papers(p_user uuid default null)
returns table (paper text, paper_id uuid, user_id uuid, kind text, sent_at timestamptz, folder text, photos jsonb, open integer,
               others integer, clean boolean, known text[], found jsonb, skip text, auto boolean, waiting boolean, tries integer,
               tried_at timestamptz, told boolean, told_names text[])
language sql
stable
security definer
set search_path = ''
as $$
  with docs as (
    select 'income'::text as paper, d.id, d.user_id, d.doc_type as kind, d.created_at as sent_at, d.user_id::text as folder,
           case when jsonb_typeof(d.files) = 'array' then d.files else '[]'::jsonb end as files,
           -- Betting was found already, or the photos were read: nothing left to check.
           not fl.flags @> '[{"code": "gambling"}]'::jsonb
             and not (case when jsonb_typeof(d.checks) = 'array' then d.checks else '[]'::jsonb end) @> '[{"key": "gambling", "photos": "checked"}]'::jsonb as needs,
           array(select x.f ->> 'detail' from jsonb_array_elements(fl.flags) x(f)
                  where x.f ->> 'code' in ('gambling', 'gambling_maybe') and x.f ->> 'detail' is not null) as known,
           case when d.status not in ('done', 'failed') or d.read_retry_at is not null then 'our reader still has it'
                when d.decision = 'declined' then 'turned down'
                when d.verdict = 'resend' then 'sent back'
                when coalesce(cardinality(d.file_hashes), 0) > 0 and exists (
                  select 1 from public.income_documents n
                   where n.user_id = d.user_id and n.id <> d.id and n.created_at > d.created_at and n.status = 'done'
                     and coalesce(n.decision, '') <> 'declined' and n.verdict is distinct from 'resend' and n.file_hashes @> d.file_hashes)
                  then 'sent again' end as skip
      from public.income_documents d
      cross join lateral (select case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end as flags) fl
     where (p_user is null or d.user_id = p_user) and d.created_at >= now() - interval '90 days'
       and (d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
            or case when jsonb_typeof(d.extracted -> 'transactions') = 'array' then jsonb_array_length(d.extracted -> 'transactions') > 0 else false end)
  ),
  links as (
    select 'link'::text, r.id, r.user_id, h.asked, coalesce(r.submitted_at, r.created_at), r.token,
           h.files,
           -- Never read, sent again since, or read in part. "read_at" = the files as they were then were read (proofBets.ts).
           -- A find from before that was saved: "at", when it was first seen. That can be too early, never too late.
           case when jsonb_typeof(r.bet_find) is distinct from 'object' then true
                else btrim(coalesce(r.bet_find ->> 'unread', '')) <> ''
                     or coalesce(coalesce(r.bet_find ->> 'read_at', r.bet_find ->> 'at')::timestamptz < r.submitted_at, true) end,
           array(select a.v from jsonb_array_elements_text(case when jsonb_typeof(r.bet_find -> 'maybe') = 'array' then r.bet_find -> 'maybe' else '[]'::jsonb end) a(v)
                 union
                 select b.v ->> 'name' from jsonb_array_elements(case when jsonb_typeof(r.bet_find -> 'names') = 'array' then r.bet_find -> 'names' else '[]'::jsonb end) b(v)
                  where b.v ->> 'name' is not null),
           case when r.review = 'ask_again' and (r.submitted_at is null or r.reviewed_at is null or r.reviewed_at > r.submitted_at) then 'sent back'
                when r.submitted_at is null or r.status = 'open' then 'not sent yet' end
      from public.proof_requests r
      cross join lateral (
        select coalesce(jsonb_agg(f.f order by f.ord), '[]'::jsonb) as files, min(i.item ->> 'label') as asked
          from jsonb_array_elements(case when jsonb_typeof(r.files) = 'array' then r.files else '[]'::jsonb end) with ordinality f(f, ord)
          join jsonb_array_elements(case when jsonb_typeof(r.items) = 'array' then r.items else '[]'::jsonb end) i(item) on i.item ->> 'id' = f.f ->> 'item'
         where i.item ->> 'id' <> 'bet_business'
           and (i.item ->> 'id' in ('wallet', 'bank', 'cf_bank', 'papers_history', 'papers_pay_lands')
                or (coalesce(i.item ->> 'label', '') ~* '\y(gcash|maya|bank|statements?|history|transactions?|e-?wallet|pay arrives)\y'
                    and coalesce(i.item ->> 'label', '') !~* 'g ?score|g ?credit|payslip'))
      ) h
     where (p_user is null or r.user_id = p_user) and coalesce(r.submitted_at, r.created_at) >= now() - interval '90 days'
  ),
  papers as (select * from docs union all select * from links)
  select p.paper, p.id, p.user_id, p.kind, p.sent_at, p.folder, f.photos, o.open,
         f.others, p.needs and o.open = 0 and f.others = 0,
         p.known, n.found, s.skip,
         s.skip is null and o.open > 0 and t.tries < 4,
         exists (select 1 from public.loans l where l.borrower_user_id = p.user_id and l.loan_status = 'Requested' and l.funded_at is null)
           or exists (select 1 from public.loan_request_drafts d where d.user_id = p.user_id and d.sent_at is null and d.updated_at >= now() - interval '30 days'
                         and not exists (select 1 from public.loans l where l.borrower_user_id = p.user_id and l.created_at >= d.updated_at)),
         t.tries, c.tried_at, n.found is not null and not n.news, coalesce(c.told_names, '{}')
    from papers p
    left join app_private.late_photo_checks c on c.paper = p.paper and c.paper_id = p.id
    join public.users u on u.id = p.user_id
    cross join lateral (
      select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                 'path', e.f ->> 'path',
                 'mime', case when e.f ->> 'mime' ilike 'image/%' then e.f ->> 'mime' else 'image/jpeg' end,
                 'gambling', c.marks -> (e.f ->> 'path'))) order by e.ord) filter (where e.pic), '[]'::jsonb) as photos,
             (count(*) filter (where e.pic))::integer as pics,
             (count(*) filter (where not e.pic))::integer as others,
             (count(*) filter (where e.pic and c.marks -> (e.f ->> 'path') -> 'ok' is distinct from 'true'::jsonb))::integer as unread
        from (select x.f, x.ord,
                     coalesce(x.f ->> 'path', '') <> ''
                       and (coalesce(x.f ->> 'mime', '') ilike 'image/%'
                            or coalesce(x.f ->> 'path', x.f ->> 'name', '') ~* '\.(jpe?g|png|webp|gif|heic|heif)$') as pic
                from jsonb_array_elements(p.files) with ordinality x(f, ord) where jsonb_typeof(x.f) = 'object') e
    ) f
    cross join lateral (select case when p.needs then f.unread else 0 end as open) o
    -- Files sent again after the last try: a new start.
    cross join lateral (select case when c.tried_at >= p.sent_at then c.tries else 0 end::integer as tries) t
    cross join lateral (
      select case when u.loan_access_status = 'rejected' or u.blocked_for_good_at is not null then 'account closed'
                  when p.skip is not null then p.skip
                  when p.sent_at <= now() - interval '60 days' then 'too old' end as skip
    ) s
    cross join lateral (
      select case when count(*) > 0 then jsonb_strip_nulls(jsonb_build_object(
                 'names', jsonb_agg(m.name order by m.name) filter (where m.listed),
                 'ai', jsonb_agg(m.name order by m.name) filter (where not m.listed))) end as found,
             coalesce(bool_or(not exists (select 1 from unnest(c.told_names) k(v) where position(lower(m.name) in lower(k.v)) > 0)), false) as news
        from (select y.name, bool_or(y.listed) as listed
                from jsonb_array_elements(f.photos) q(q)
                cross join lateral (
                  select a.v, true from jsonb_array_elements_text(case when jsonb_typeof(q.q -> 'gambling' -> 'names') = 'array' then q.q -> 'gambling' -> 'names' else '[]'::jsonb end) a(v)
                  union all
                  select b.v, false from jsonb_array_elements_text(case when jsonb_typeof(q.q -> 'gambling' -> 'ai') = 'array' then q.q -> 'gambling' -> 'ai' else '[]'::jsonb end) b(v)
                ) y(name, listed)
               group by y.name) m
       where not exists (select 1 from unnest(p.known) k(v) where position(lower(m.name) in lower(k.v)) > 0)
    ) n
   where f.pics > 0 and (p.needs or n.found is not null);
$$;

-- What the reader works from. One paper by its id (whatever its state: the caller says why it is left alone), or every
-- paper it may have to do something about: still to be read, or a find the team was not told about yet.
create or replace function public.late_photo_papers(p_id uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(p) order by p.sent_at desc), '[]'::jsonb)
    from app_private.late_photo_papers() p
   where case when p_id is not null then p.paper_id = p_id
              else p.auto or (p.skip is null and p.found is not null and not p.told) end;
$$;

-- One run per paper at a time. p_seen = tried_at as the caller read it: whoever comes second gets null and leaves.
-- p_tries = the count with this try in it (written before the read, so a run that is killed has used it up).
create or replace function public.late_photo_claim(p_paper text, p_id uuid, p_user uuid, p_seen timestamptz, p_tries integer)
returns timestamptz
language sql
security definer
set search_path = ''
as $$
  insert into app_private.late_photo_checks as c (paper, paper_id, user_id, tries, tried_at, busy_until)
  values (p_paper, p_id, p_user, p_tries, clock_timestamp(), clock_timestamp() + interval '3 minutes')
  on conflict (paper, paper_id) do update
     set tries = excluded.tries, tried_at = excluded.tried_at, busy_until = excluded.busy_until
   where c.tried_at is not distinct from p_seen
     and (c.busy_until is null or c.busy_until < clock_timestamp())
  returning c.tried_at;
$$;

-- Marks are added photo by photo, so what was read stays read when a run is killed. A photo already read is never
-- changed: a late read can add a check, never take one away. Returns how many were written.
create or replace function public.late_photo_marks(p_paper text, p_id uuid, p_marks jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_marks jsonb;
  v_new jsonb;
  v_n integer;
begin
  if jsonb_typeof(p_marks) is distinct from 'object' then return 0; end if;
  select c.marks into v_marks from app_private.late_photo_checks c where c.paper = p_paper and c.paper_id = p_id for update;
  if v_marks is null then return 0; end if;
  select jsonb_object_agg(m.key, jsonb_strip_nulls(jsonb_build_object('ok', m.value -> 'ok',
           'names', case when jsonb_typeof(m.value -> 'names') = 'array' then m.value -> 'names' end,
           'ai', case when jsonb_typeof(m.value -> 'ai') = 'array' then m.value -> 'ai' end))), count(*)
    into v_new, v_n
    from jsonb_each(p_marks) m
   where jsonb_typeof(m.value) = 'object' and jsonb_typeof(m.value -> 'ok') = 'boolean'
     and v_marks -> m.key -> 'ok' is distinct from 'true'::jsonb;
  if v_n > 0 then
    update app_private.late_photo_checks c set marks = v_marks || v_new where c.paper = p_paper and c.paper_id = p_id;
  end if;
  return v_n;
end;
$$;

-- The run is over: the paper is free again. p_give_back = our AI did not answer at all, so the try did not count.
create or replace function public.late_photo_done(p_paper text, p_id uuid, p_stamp timestamptz, p_give_back boolean)
returns boolean
language sql
security definer
set search_path = ''
as $$
  update app_private.late_photo_checks c
     set busy_until = null, tries = case when p_give_back then greatest(c.tries - 1, 0) else c.tries end
   where c.paper = p_paper and c.paper_id = p_id and c.tried_at = p_stamp
  returning true;
$$;

-- One post per find: true for the one caller that may post these names. p_told = false takes them back when the post did
-- not go out.
create or replace function public.late_photo_told(p_paper text, p_id uuid, p_told boolean, p_names text[])
returns boolean
language sql
security definer
set search_path = ''
as $$
  update app_private.late_photo_checks c
     set told_at = case when p_told then now() end,
         told_names = case when p_told then c.told_names || p_names
                           else array(select n.v from unnest(c.told_names) n(v) where not (n.v = any (p_names))) end
   where c.paper = p_paper and c.paper_id = p_id and (not p_told or not c.told_names @> p_names)
  returning true;
$$;

revoke all on function app_private.late_photo_papers(uuid) from public, anon, authenticated, service_role;
revoke all on function public.late_photo_papers(uuid) from public, anon, authenticated;
revoke all on function public.late_photo_claim(text, uuid, uuid, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.late_photo_marks(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.late_photo_done(text, uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function public.late_photo_told(text, uuid, boolean, text[]) from public, anon, authenticated;
grant execute on function public.late_photo_papers(uuid) to service_role;
grant execute on function public.late_photo_claim(text, uuid, uuid, timestamptz, integer) to service_role;
grant execute on function public.late_photo_marks(text, uuid, jsonb) to service_role;
grant execute on function public.late_photo_done(text, uuid, timestamptz, boolean) to service_role;
grant execute on function public.late_photo_told(text, uuid, boolean, text[]) to service_role;
