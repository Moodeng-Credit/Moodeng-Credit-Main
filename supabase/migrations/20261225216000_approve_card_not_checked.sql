-- The Approve card says what NOBODY checked (George 2026-12-25).
--
-- Photos of a money history could be unread for betting while the card with the Approve button said nothing about it. The
-- person page said so only lower down ("Gambling: Not fully checked"). The late read
-- (20261225203500_statement_photo_recheck.sql) now reads such photos by itself, but some stay open: the first half hour
-- after they are sent, four tries that did not work, a scanned PDF, and every history that is not in borrower_statements.
-- And a late read can leave a name on a photo's mark that holds nobody. Whoever decides must see both where they decide.
--
-- public.admin_paper_checks feeds "What our checks found" on Admin → Requests and on the person page's request card
-- (src/app/admin/paperCheckLines.ts). It keeps "on" and "people" exactly as they were and gets one more key:
--   "not_checked": { "<user id>": [ one row per paper, newest first ] }
--     a money history (statement step)  {"paper":"statement","app":"maya","sent_at":…,"gambling_photos":7,
--                                        "gambling_unchecked":7,"gambling_ai":[…],"auto":true}   ("unsent":true = not sent yet)
--     a proof of income                 {"paper":"income","type":"gcash_history","sent_at":…,"doc":…,
--                                        "notes":[{"code":"gambling_not_checked","detail":…}]}
--     a proof of income our AI could not read at all
--                                       {"paper":"income","sent_at":…,"doc":…,"unread":true,"auto":false}
--     a money history on a proof link   {"paper":"link","asked":"GCash or Maya history","sent_at":…,"history_files":4}  never read
--                                       {…,"part":"a file could not be read line by line"}                       read in part
--                                       {…,"gambling_ai":[…]}                                                    may be betting
--
-- NO NEW RULE. Each part is the rule the rest of the app already uses, read here in SQL:
--   history photos    = app_private.statement_facts (20261216223000), the same counting as photoGambling.ts
--                       bettingView: a file with a mark or an image, whose problem is not one of locked /
--                       upload_failed / wrong_doc / unreadable, is a photo; unchecked = its mark is not ok. Names = the
--                       marks' "ai" and "names" that are not already in bet_names ("may be betting, please look").
--   "auto"            = the late read will still try (statementPhotoRecheck.ts recheckDue): a picture is open, the
--                       history was sent, under 4 tries, under 60 days old. "unsent" = it will, once it has been sent.
--                       Neither = a person looks.
--   ...it goes away   = when a person let this borrower through (a pass, or a held request they approved) after it was
--                       sent and after the last late read (which may save its marks up to 3 minutes after
--                       photo_check_at, as in admin_scorecards_due), and could see this warning when they tapped: only
--                       from "live_since" (below) on. "Looks good" on a proof link says nothing about other papers.
--   proof of income   = the read's own flags 'gambling_not_checked' and 'gambling_maybe' (incomeDocPhotos.ts), also on a
--                       paper that was cut off or garbled (status failed). A history from before those flags
--                       (2026-12-16): incomeDocPhotos.photosLeftUnchecked + incomeDocs.countsForGambling.
--                       Both stay until a person decides on that paper, but unread photos of a money history that was
--                       approved before "live_since" (below) are still said. "Not checked" also ends when the paper was
--                       turned down or sent back ("send it again"), as in papers_history_ok, or replaced (below).
--   not read at all   = every proof of income that failed on OUR side ("read failed" / "download failed", as in
--                       unreadPapers.ts), not only the newest. "auto" = it waits for another read (paperWait.ts).
--   replaced          = ALL its files are in one newer paper that was read and not turned down or sent back.
--   proof link        = proof_requests.bet_find (proofBets.ts): none after they sent it = nobody read it, "unread" = a
--                       file nobody could check, "maybe" (or a listed name in a history that does not count as theirs,
--                       betFind.linkBet) = please look. Ends when a person reviewed it after that ('Papers pass',
--                       'Papers rule' and 'Signed by them' are no person looking at a file). "Looks good" counts from
--                       "live_since" on; "ask again" always does, because a new answer brings the line back.
-- WINDOW: 90 days, the one admin_paper_checks already uses for its other lines and papers_history_ok uses for a history.
--
-- It only READS. Nothing is held, turned down, approved or sent, and no borrower sees any of it.
-- DEPLOY ORDER: any. The live app ignores the new key; the new app without it shows the lines it showed before.
-- ROLLBACK: put public.admin_paper_checks back as it is in 20261218120000_paper_checks.sql and drop the new function.

create or replace function app_private.paper_not_checked(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with v as (
    select now() - interval '90 days' as since,
           -- An approval from before this time was made without the warning. Far ahead on purpose: for now no approval clears
           -- a line, until every page with an Approve button shows the warning as it is at that moment. Then it is set.
           timestamptz '2099-01-01 00:00+00' as live_since
  ),
  looked as (
    -- The last time a person let them through with this warning on the screen: a pass, or a held request approved.
    select max(a.at) as at from (
      select p.created_at as at from public.paper_passes p where p.user_id = p_user and p.given_by is not null and p.cancelled_at is null
      union all
      select q.approved_at from public.request_declines q join public.loans l on l.id = q.loan_id
       where l.borrower_user_id = p_user and q.approved_by is not null
    ) a, v
    where a.at >= v.live_since
  ),
  docs as (
    select d.id, d.created_at, d.status, d.error, d.doc_type, d.decision, d.read_retry_at,
           case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end as flags,
           case when jsonb_typeof(d.files) = 'array' then d.files else '[]'::jsonb end as files,
           case when jsonb_typeof(d.checks) = 'array' then d.checks else '[]'::jsonb end as checks,
           d.extracted,
           d.decision is not null and coalesce(d.decided_by, 'auto') not like 'auto%' as decided_by_person,
           -- A money history approved by hand before this warning was live: nobody was told its photos were unread.
           d.decision is not distinct from 'approved' and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
             and coalesce(d.decided_at < v.live_since, true) as approved_untold,
           coalesce(d.decision, '') = 'declined' or d.verdict is not distinct from 'resend' or r.replaced as over,
           r.replaced
      from public.income_documents d
      cross join v
      cross join lateral (
        select coalesce(cardinality(d.file_hashes), 0) > 0 and exists (
          select 1 from public.income_documents later
           where later.user_id = p_user and later.id <> d.id and later.created_at > d.created_at and later.status = 'done'
             and coalesce(later.decision, '') <> 'declined' and later.verdict is distinct from 'resend'
             and later.file_hashes @> d.file_hashes) as replaced
      ) r
     where d.user_id = p_user and d.created_at >= v.since
  )
  select coalesce(jsonb_agg(c.line order by c.at desc, c.ord), '[]'::jsonb)
  from (
    -- 1) A money history from the statement step: photos nobody read for betting, and names a read left on a mark.
    select coalesce(s.submitted_at, s.created_at) as at, 1 as ord,
           jsonb_strip_nulls(jsonb_build_object(
             'paper', 'statement',
             'app', s.source_app,
             'sent_at', coalesce(s.submitted_at, s.created_at),
             'gambling_photos', nullif(g.photos, 0),
             'gambling_unchecked', nullif(g.unchecked, 0),
             'gambling_ai', g.maybe,
             'auto', case when g.unchecked > 0 then t.will_try and s.status is distinct from 'open' end,
             'unsent', case when g.unchecked > 0 and t.will_try and s.status = 'open' then true end)) as line
    from public.borrower_statements s
    cross join v
    cross join lateral (
      select count(*) filter (where x.photo) as photos,
             count(*) filter (where x.photo and x.f->'gambling'->'ok' is distinct from 'true'::jsonb) as unchecked,
             count(*) filter (where x.photo and x.f->'gambling'->'ok' is distinct from 'true'::jsonb
                                and coalesce(x.f->>'mime', '') ilike 'image/%' and coalesce(x.f->>'path', '') <> '') as pictures,
             (select jsonb_agg(distinct n.name)
                from jsonb_array_elements(case when jsonb_typeof(s.files) = 'array' then s.files else '[]'::jsonb end) m(f)
                cross join lateral (
                  select a.name from jsonb_array_elements_text(case when jsonb_typeof(m.f->'gambling'->'ai') = 'array' then m.f->'gambling'->'ai' else '[]'::jsonb end) a(name)
                  union
                  select b.name from jsonb_array_elements_text(case when jsonb_typeof(m.f->'gambling'->'names') = 'array' then m.f->'gambling'->'names' else '[]'::jsonb end) b(name)
                ) n
               where not (n.name = any (coalesce(s.bet_names, '{}'::text[])))) as maybe
        from (select e.f,
                     (jsonb_typeof(e.f->'gambling') = 'object' or coalesce(e.f->>'mime', '') ilike 'image/%')
                       and coalesce(e.f->>'problem', '') not in ('locked', 'upload_failed', 'wrong_doc', 'unreadable') as photo
                from jsonb_array_elements(case when jsonb_typeof(s.files) = 'array' then s.files else '[]'::jsonb end) e(f)) x
    ) g
    cross join lateral (select g.pictures > 0 and s.photo_check_tries < 4 and s.created_at > now() - interval '60 days' as will_try) t
    where s.user_id = p_user
      and coalesce(s.submitted_at, s.created_at) >= v.since
      and (g.unchecked > 0 or g.maybe is not null)
      -- Not sent yet = photos can still be added, so no approval covers it.
      and (s.status is not distinct from 'open'
           or not exists (select 1 from looked k
                           where k.at > greatest(coalesce(s.submitted_at, s.created_at), s.photo_check_at + interval '3 minutes')))

    union all

    -- 2) A proof of income whose photos were not read for betting, or may show some.
    select d.created_at, 2,
           jsonb_strip_nulls(jsonb_build_object('paper', 'income', 'type', d.doc_type, 'sent_at', d.created_at, 'doc', d.id, 'notes', n.notes))
    from docs d
    cross join lateral (
      select jsonb_agg(jsonb_build_object('code', y.code, 'detail', y.detail) order by y.ord) as notes
      from (
        select x.f->>'code' as code, x.f->>'detail' as detail, x.ord
          from jsonb_array_elements(d.flags) with ordinality x(f, ord)
         where jsonb_typeof(x.f) = 'object' and coalesce(x.f->>'detail', '') <> ''
           and ((x.f->>'code' = 'gambling_maybe' and not d.decided_by_person)
                or (x.f->>'code' = 'gambling_not_checked' and not d.over and (not d.decided_by_person or d.approved_untold)))
        union all
        -- Read before the photo check existed: no flag says so.
        select 'gambling_not_checked', 'Nobody has checked these photos for betting. Please look at them yourself.', 0
         where d.status = 'done' and not d.over and (not d.decided_by_person or d.approved_untold)
           and not d.flags @> '[{"code": "gambling"}]'::jsonb and not d.flags @> '[{"code": "gambling_not_checked"}]'::jsonb
           and (d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
                or case when jsonb_typeof(d.extracted->'transactions') = 'array' then jsonb_array_length(d.extracted->'transactions') > 0 else false end)
           and exists (select 1 from jsonb_array_elements(d.files) i(f)
                        where coalesce(i.f->>'mime', '') ilike 'image/%'
                           or coalesce(i.f->>'path', i.f->>'name', '') ~* '\.(jpe?g|png|webp|gif|heic|heif)$')
           and not d.checks @> '[{"key": "gambling", "photos": "checked"}]'::jsonb
      ) y
    ) n
    where d.status in ('done', 'failed') and n.notes is not null

    union all

    -- 3) A proof of income our AI could not read at all, that no one has decided on.
    select d.created_at, 3,
           jsonb_strip_nulls(jsonb_build_object('paper', 'income', 'type', d.doc_type, 'sent_at', d.created_at, 'doc', d.id,
                                                'unread', true, 'auto', d.read_retry_at is not null))
    from docs d
    where d.status = 'failed' and d.error ~* '^(read|download) failed' and d.decision is null and not d.replaced

    union all

    -- 4) A money history on a proof link, that no person has looked at since it was sent and read.
    select r.submitted_at, 4,
           jsonb_strip_nulls(jsonb_build_object(
             'paper', 'link', 'asked', left(h.asked, 80), 'sent_at', r.submitted_at,
             'history_files', case when b.none then h.files end,
             'part', case when not b.none then nullif(btrim(coalesce(r.bet_find->>'unread', '')), '') end,
             'gambling_ai', case when not b.none then b.maybe end))
    from public.proof_requests r
    cross join v
    cross join lateral (
      -- proofBets.isHistoryItem; what shows who paid them for betting is looked at by a person anyway.
      select count(*) as files, min(i.item->>'label') as asked
        from jsonb_array_elements(case when jsonb_typeof(r.files) = 'array' then r.files else '[]'::jsonb end) f(f)
        join jsonb_array_elements(case when jsonb_typeof(r.items) = 'array' then r.items else '[]'::jsonb end) i(item) on i.item->>'id' = f.f->>'item'
       where i.item->>'id' <> 'bet_business'
         and (i.item->>'id' in ('wallet', 'bank', 'cf_bank', 'papers_history', 'papers_pay_lands')
              or (coalesce(i.item->>'label', '') ~* '\y(gcash|maya|bank|statements?|history|transactions?|e-?wallet|pay arrives)\y'
                  and coalesce(i.item->>'label', '') !~* 'g ?score|g ?credit|payslip'))
    ) h
    cross join lateral (
      -- Sent again and that send not read = not read. A find the team was told about keeps its first time, so it is not old.
      select jsonb_typeof(r.bet_find) is distinct from 'object'
               or (not r.bet_find ? 'told_at' and (r.bet_find->>'at')::timestamptz < r.submitted_at) as none,
             (select jsonb_agg(distinct m.name) from (
                select a.name from jsonb_array_elements_text(case when jsonb_typeof(r.bet_find->'maybe') = 'array' then r.bet_find->'maybe' else '[]'::jsonb end) a(name)
                union
                select n.n->>'name' from jsonb_array_elements(case when jsonb_typeof(r.bet_find->'names') = 'array' then r.bet_find->'names' else '[]'::jsonb end) n(n)
                 where r.bet_find->'counts' is distinct from 'true'::jsonb and n.n->>'name' is not null) m) as maybe
    ) b
    where r.user_id = p_user and r.submitted_at >= v.since
      and case when b.none then h.files > 0 else b.maybe is not null or btrim(coalesce(r.bet_find->>'unread', '')) <> '' end
      and not coalesce(r.review in ('ok', 'ask_again') and coalesce(r.reviewed_by, 'Papers pass') not in ('Papers pass', 'Papers rule', 'Signed by them')
                       and r.reviewed_at > greatest(r.submitted_at, (r.bet_find->>'at')::timestamptz)
                       and (r.review = 'ask_again' or r.reviewed_at >= v.live_since), false)
  ) c;
$$;

-- Everything it returned before, as before, plus "not_checked".
create or replace function public.admin_paper_checks(p_users uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return jsonb_build_object('on', app_private.paper_checks_on(),
    'people', (select coalesce(jsonb_object_agg(u.id, l.list), '{}'::jsonb)
               from unnest(coalesce(p_users, '{}'::uuid[])) u(id)
               cross join lateral (select app_private.paper_check_list(u.id) as list) l
               where l.list <> '[]'::jsonb),
    'not_checked', (select coalesce(jsonb_object_agg(u.id, l.list), '{}'::jsonb)
                    from unnest(coalesce(p_users, '{}'::uuid[])) u(id)
                    cross join lateral (select app_private.paper_not_checked(u.id) as list) l
                    where l.list <> '[]'::jsonb));
end;
$$;

revoke all on function app_private.paper_not_checked(uuid) from public, anon, authenticated;
revoke all on function public.admin_paper_checks(uuid[]) from public, anon, authenticated;
grant execute on function public.admin_paper_checks(uuid[]) to authenticated;
