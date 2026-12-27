-- Betting that was counted only in part (George 2026-12-27: "Yes, find out").
--
-- A history sent as screenshots can say a small amount of betting on the borrower's page and in the team's note, where the
-- photos show many times that: the first reader garbled the names on some of them and left others out. The late read of
-- 20261225220000_late_photo_checks.sql was made for just that, but it left alone every paper on which some betting had been
-- found, and every paper the betting rule had turned down, also when the person was let back in later.
--
--   1. Betting found in the rows no longer counts as "the photos were read". Only a read of the photos does.
--   2. A paper turned down by the betting rule itself is read when the account is open again.
--   3. The late read keeps the betting rows of each photo ("bets" on the mark) and what they add up to ("bet"), so the team
--      is told the amount, not only names. The same row on two screenshots counts once (_shared/lateBets.ts).
--   4. The Approve card and the note written on an approval say that amount.
--
-- IT STILL DECIDES NOTHING: app_private.betting_finds, the 1,000 peso rule and the holds do not read any of it.
--
-- DEPLOY ORDER: this file, then kyc-cross-check. The code that is live keeps working after it (late_photo_told's new
-- argument has a default). ROLLBACK: put the five functions back as in 20261225220000, paper_not_checked as in
-- 20261225232000 and open_issues without late_bets; the columns may stay.

alter table app_private.late_photo_checks add column if not exists bet jsonb;
alter table app_private.late_photo_checks add column if not exists told_bet numeric;
comment on column app_private.late_photo_checks.bet is 'What the late reads of its photos add up to: {"php": pesos bet, "open": lines without an amount, "names": [...]}.';
comment on column app_private.late_photo_checks.told_bet is 'The amount the team was told.';

-- As in 20261225220000, plus:
--   counted  = what the paper itself says was bet, in pesos;
--   bet      = what the late reads add up to, only when that is at least 500 pesos more;
--   bet_news = the team was not told that amount yet.
drop function if exists app_private.late_photo_papers(uuid);
create or replace function app_private.late_photo_papers(p_user uuid default null)
returns table (paper text, paper_id uuid, user_id uuid, kind text, sent_at timestamptz, folder text, photos jsonb, open integer,
               others integer, clean boolean, known text[], found jsonb, skip text, auto boolean, waiting boolean, tries integer,
               tried_at timestamptz, told boolean, told_names text[], counted numeric, bet jsonb, bet_news boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with docs as (
    select 'income'::text as paper, d.id, d.user_id, d.doc_type as kind, d.created_at as sent_at, d.user_id::text as folder,
           case when jsonb_typeof(d.files) = 'array' then d.files else '[]'::jsonb end as files,
           -- Only photos that were read are done. Betting found in the rows is not: it can be a part of it.
           not (case when jsonb_typeof(d.checks) = 'array' then d.checks else '[]'::jsonb end) @> '[{"key": "gambling", "photos": "checked"}]'::jsonb as needs,
           array(select x.f ->> 'detail' from jsonb_array_elements(fl.flags) x(f)
                  where x.f ->> 'code' in ('gambling', 'gambling_maybe') and x.f ->> 'detail' is not null) as known,
           -- What the paper itself says was bet (app_private.betting_finds reads it the same way).
           (select max(case when jsonb_typeof(x.f -> 'bet' -> 'php') = 'number' then (x.f -> 'bet' ->> 'php')::numeric
                            else replace(substring(x.f ->> 'detail' from 'PHP ([0-9][0-9,]*(?:\.[0-9]+)?) out'), ',', '')::numeric end)
              from jsonb_array_elements(fl.flags) x(f) where x.f ->> 'code' = 'gambling') as counted,
           case when d.status not in ('done', 'failed') or d.read_retry_at is not null then 'our reader still has it'
                -- Turned down by the betting rule and let back in since: the amount still stands on their page.
                when d.decision = 'declined' and d.decided_by is distinct from 'auto (gambling)' then 'turned down'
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
           case when jsonb_typeof(r.bet_find -> 'php') = 'number' then (r.bet_find ->> 'php')::numeric end,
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
         t.tries, c.tried_at, n.found is not null and not n.news, coalesce(c.told_names, '{}'), p.counted, b.bet, b.news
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
    -- What the late reads add up to, when it is at least 500 pesos more than the paper says. News = the team was not told
    -- yet, or it is 500 more than what they were told.
    cross join lateral (
      select case when m.php >= coalesce(p.counted, 0) + 500 then c.bet end as bet,
             coalesce(m.php >= coalesce(p.counted, 0) + 500 and m.php >= coalesce(c.told_bet, -500) + 500, false) as news
        from (select case when jsonb_typeof(c.bet -> 'php') = 'number' then (c.bet ->> 'php')::numeric end as php) m
    ) b
   where f.pics > 0 and (p.needs or n.found is not null or b.bet is not null);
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
              else p.auto or (p.skip is null and ((p.found is not null and not p.told) or p.bet_news)) end;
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
           'ai', case when jsonb_typeof(m.value -> 'ai') = 'array' then m.value -> 'ai' end,
           'bets', case when jsonb_typeof(m.value -> 'bets') = 'array' then m.value -> 'bets' end))), count(*)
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

-- What the betting rows on all its photos add up to.
create or replace function public.late_photo_bet(p_paper text, p_id uuid, p_bet jsonb)
returns boolean
language sql
security definer
set search_path = ''
as $$
  update app_private.late_photo_checks c set bet = p_bet
   where c.paper = p_paper and c.paper_id = p_id and jsonb_typeof(p_bet -> 'php') = 'number'
  returning true;
$$;

-- One post per find: true for the one caller that may post these names, or this amount (p_bet: at least 500 more than the
-- team was told). p_told = false takes them back when the post did not go out.
drop function if exists public.late_photo_told(text, uuid, boolean, text[]);
create or replace function public.late_photo_told(p_paper text, p_id uuid, p_told boolean, p_names text[], p_bet numeric default null)
returns boolean
language sql
security definer
set search_path = ''
as $$
  update app_private.late_photo_checks c
     set told_at = case when p_told then now() end,
         told_names = case when p_told then c.told_names || p_names
                           else array(select n.v from unnest(c.told_names) n(v) where not (n.v = any (p_names))) end,
         told_bet = case when p_told then greatest(c.told_bet, p_bet) when p_bet is not null then null else c.told_bet end
   where c.paper = p_paper and c.paper_id = p_id
     and (not p_told or not c.told_names @> p_names or coalesce(p_bet >= coalesce(c.told_bet, -500) + 500, false))
  returning true;
$$;

-- For the team's screens and notes only: the late amounts of one person's papers. Not a paper a person approved, as in
-- app_private.betting_finds. No rule that decides may read it.
create or replace function app_private.late_bets(p_user uuid)
returns table (paper text, paper_id uuid, php numeric, counted numeric, names text[])
language sql
stable
security definer
set search_path = ''
as $$
  select l.paper, l.paper_id, (l.bet ->> 'php')::numeric, l.counted,
         array(select n.v from jsonb_array_elements_text(case when jsonb_typeof(l.bet -> 'names') = 'array' then l.bet -> 'names' else '[]'::jsonb end) n(v))
    from app_private.late_photo_papers(p_user) l
   where l.bet is not null
     and not exists (select 1 from public.income_documents d
                      where l.paper = 'income' and d.id = l.paper_id and d.decision = 'approved' and d.decided_at > l.tried_at
                        and coalesce(d.decided_by, 'auto') not like 'auto%' and d.decided_by not like 'AI%')
     and not exists (select 1 from public.proof_requests r
                      where l.paper = 'link' and r.id = l.paper_id and r.review = 'ok' and r.reviewed_at > l.tried_at
                        and coalesce(r.reviewed_by, '') <> 'Papers pass');
$$;

-- "₱9,000 of betting on the photos, read again. The first read said ₱1,200."
create or replace function app_private.late_bet_words(p_bet jsonb, p_counted numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select '₱' || to_char((p_bet ->> 'php')::numeric, 'FM999,999,990') || ' of betting on the photos, read again.'
         || case when p_counted > 0 then ' The first read said ₱' || to_char(p_counted, 'FM999,999,990') || '.' else '' end
   where jsonb_typeof(p_bet -> 'php') = 'number';
$$;

-- The Approve card and the note on an approval: the live functions, with only these pieces changed.
do $do$
declare
  v_def text;
  v_step record;
begin
  for v_step in
    select * from (values
      (1, 'app_private.paper_not_checked(uuid)',
       'then nullif(coalesce(l.found -> ''names'', ''[]''::jsonb) || coalesce(l.found -> ''ai'', ''[]''::jsonb), ''[]''::jsonb) end as names',
       'then nullif(coalesce(l.found -> ''names'', ''[]''::jsonb) || coalesce(l.found -> ''ai'', ''[]''::jsonb), ''[]''::jsonb) end as names,
           case when not exists (select 1 from looked k where k.at > l.tried_at + interval ''3 minutes'')
                then app_private.late_bet_words(l.bet, l.counted) end as bet_words'),
      (2, 'app_private.paper_not_checked(uuid)',
       'select ''gambling_maybe'', ''May be betting, please look: '' || (select string_agg(n.name, '', '') from jsonb_array_elements_text(l.names) n(name)) || ''.'', 1000
         where l.names is not null',
       'select ''gambling_maybe'', concat_ws('' '', l.bet_words, ''May be betting, please look: '' || (select string_agg(n.name, '', '') from jsonb_array_elements_text(l.names) n(name)) || ''.''), 1000
         where (l.names is not null or l.bet_words is not null)'),
      (3, 'app_private.open_issues(uuid, boolean)',
       'from app_private.betting_finds(p_user, v_since) x left join',
       'from (select f.php, f.names from app_private.betting_finds(p_user, v_since) f
        union all select b.php, b.names from app_private.late_bets(p_user) b) x left join')
    ) s(n, sig, was, now_is) order by n
  loop
    v_def := pg_get_functiondef(v_step.sig::regprocedure);
    if position(v_step.now_is in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, v_step.was, ''))) / length(v_step.was) <> 1 then
      raise exception '% is not the version this change expects (%)', v_step.sig, v_step.n;
    end if;
    execute replace(v_def, v_step.was, v_step.now_is);
  end loop;
end $do$;

revoke all on function app_private.late_photo_papers(uuid) from public, anon, authenticated, service_role;
revoke all on function app_private.late_bets(uuid) from public, anon, authenticated, service_role;
revoke all on function app_private.late_bet_words(jsonb, numeric) from public, anon, authenticated, service_role;
revoke all on function public.late_photo_papers(uuid) from public, anon, authenticated;
revoke all on function public.late_photo_marks(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.late_photo_bet(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.late_photo_told(text, uuid, boolean, text[], numeric) from public, anon, authenticated;
grant execute on function public.late_photo_papers(uuid) to service_role;
grant execute on function public.late_photo_marks(text, uuid, jsonb) to service_role;
grant execute on function public.late_photo_bet(text, uuid, jsonb) to service_role;
grant execute on function public.late_photo_told(text, uuid, boolean, text[], numeric) to service_role;
