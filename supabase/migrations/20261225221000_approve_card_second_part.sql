-- The Approve card's warnings, second part (after 20261225216000_approve_card_not_checked.sql).
--
-- app_private.paper_not_checked says more, and an approval clears only what was on the screen:
--   1. a long PDF history whose last pages nobody read     {"paper":"statement",…,"pages_unread":true}
--      Only when its text was not searched for betting names either: read before that search existed (2026-12-13 23:47
--      Bangkok time), or the search could not open it ("names_unchecked" on the file, statementRead.ts).
--   2. a money history photo from the sign-up interview that is in no statement and has no finished betting check
--                                                           {"paper":"interview","sent_at":…,"photos":2,"rows_checked":true}
--   3. a proof of income still being read, or stuck        {"paper":"income",…,"unread":true,"auto":…,"state":"reading"|"stopped"}
--      "auto" only when it waits for another read and paper_retry is on.
--   4. a proof link answered again after a find the team was told about: not read until its read is saved
--      ("bet_find.read_at", proofBets.ts). A name that was seen on it is said in any case.
--   5. a money history from before the betting check existed (2026-12-14), also when it is only a PDF
--                                                           {"code":"gambling_not_checked","detail":"Nobody has checked this history…"}
--   6. what the late reads of 20261225220000_late_photo_checks.sql say: photos they read are no longer "not checked", and a
--      name they saw is said. A PDF next to the photos stays "not checked".
-- When it is not certain that a file was checked, there is a line.
--
-- public.admin_paper_checks also says when it read ("at"). The page sends that back with Approve, "Allow one loan" and "Looks
-- good" (p_seen_at). Each writes one admin_audit_logs row with it ("seen_at", who, when, why): request_approved,
-- papers_pass_given, proof_looks_good. It settles only what came in before that time, "Looks good" only that link, and an
-- Approve also when no pass was needed. Without the time (the old page) it settles nothing. The rest of the three functions
-- is the live definition of 2026-12-25, word for word.
--
-- It holds, turns down and sends nothing. Borrowers see none of it.
-- DEPLOY ORDER: 20261225220000 first (this file reads app_private.late_photo_papers), then this file, then the site: the page
-- sends the time only when "at" came with the warnings, so the site may also go first.
-- "live_since" stays far ahead in both. Set it only when this file is applied AND the new site is live, to that time.
-- ROLLBACK: put paper_not_checked and admin_paper_checks back as in 20261225216000. The three functions with the extra
-- argument may stay; to undo them too, drop them and create the ones without p_seen_at again (admin_request_approve:
-- 20261223150000). The audit rows can stay.

create or replace function app_private.paper_not_checked(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with v as (
    select now() - interval '90 days' as since,
           -- An approval from before this time was made without the warning on the screen. Far ahead on purpose: no approval
           -- clears a line yet. Set it (create or replace, this line only) after the site of this change is live.
           timestamptz '2099-01-01 00:00+00' as live_since,
           -- Papers that failed on our side are really tried again (paperWait.paperRetryOn).
           coalesce((select lower(btrim(s.value)) = 'on' from public.telegram_bot_settings s where s.key = 'paper_retry' limit 1), false) as retry_on
  ),
  approvals as (
    -- Every time a person let them through: Approve ("request_approved"), "Allow one loan" ("papers_pass_given") and "Looks
    -- good" on one link ("proof_looks_good"), with the time its warnings were read ("seen_at": empty = the page did not
    -- send it, so it settles nothing). What came in after that was not on the screen.
    select a.action, a.target_id, a.created_at as made_at, (a.metadata->>'seen_at')::timestamptz as seen_at
      from public.admin_audit_logs a
     where a.target_user_id = p_user and a.action in ('request_approved', 'papers_pass_given', 'proof_looks_good') and a.actor_user_id is not null
  ),
  looked as (
    -- "Looks good" on a link says nothing about their other papers. A pass that was taken back (same time: one
    -- transaction) no longer speaks for them either.
    select max(a.seen_at) as at from approvals a, v
     where a.action <> 'proof_looks_good' and a.seen_at >= v.live_since
       and not exists (select 1 from public.paper_passes p where p.user_id = p_user and p.created_at = a.made_at and p.cancelled_at is not null)
  ),
  docs as (
    select d.id, d.created_at, d.status, d.error, d.doc_type, d.decision, d.decided_at, d.read_retry_at,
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
  ),
  -- What a late read of a proof of income or a proof link says (20261225220000_late_photo_checks.sql): clean = nothing is
  -- left to check, names = what it saw, until a person let them through after it.
  late as materialized (
    select l.paper, l.paper_id, l.clean, l.open + l.others as left_over, l.open = 0 as photos_read, l.tried_at + interval '3 minutes' as read_at,
           case when not exists (select 1 from looked k where k.at > l.tried_at + interval '3 minutes')
                then nullif(coalesce(l.found -> 'names', '[]'::jsonb) || coalesce(l.found -> 'ai', '[]'::jsonb), '[]'::jsonb) end as names
      from app_private.late_photo_papers(p_user) l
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
             'pages_unread', case when g.pages then true end,
             'auto', case when g.unchecked > 0 then t.will_try and s.status is distinct from 'open' end,
             'unsent', case when g.unchecked > 0 and t.will_try and s.status = 'open' then true end)) as line
    from public.borrower_statements s
    cross join v
    cross join lateral (
      select count(*) filter (where x.photo) as photos,
             count(*) filter (where x.photo and x.f->'gambling'->'ok' is distinct from 'true'::jsonb) as unchecked,
             count(*) filter (where x.photo and x.f->'gambling'->'ok' is distinct from 'true'::jsonb
                                and coalesce(x.f->>'mime', '') ilike 'image/%' and coalesce(x.f->>'path', '') <> '') as pictures,
             -- A long PDF whose last pages did not reach the reader, and whose text was not searched for betting names
             -- either: from before that search existed, or it could not open the text (statementRead.ts names_unchecked).
             coalesce(s.page_capped, false) and coalesce(bool_or(x.f->>'mime' = 'application/pdf'
               and jsonb_typeof(x.f->'gambling') is distinct from 'object' and (coalesce(s.submitted_at, s.created_at) < timestamptz '2026-12-13 23:47+07' or x.f->'names_unchecked' = 'true'::jsonb)), false) as pages,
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
      and (g.unchecked > 0 or g.maybe is not null or g.pages)
      -- Not sent yet = photos can still be added, so no approval covers it.
      and (s.status is not distinct from 'open'
           or not exists (select 1 from looked k
                           where k.at > greatest(coalesce(s.submitted_at, s.created_at), s.photo_check_at + interval '3 minutes')))

    union all

    -- 2) A proof of income whose photos were not read for betting, or may show some.
    select d.created_at, 2,
           jsonb_strip_nulls(jsonb_build_object('paper', 'income', 'type', d.doc_type, 'sent_at', d.created_at, 'doc', d.id, 'notes', n.notes))
    from docs d
    cross join v
    left join late l on l.paper = 'income' and l.paper_id = d.id
    cross join lateral (
      select jsonb_agg(jsonb_build_object('code', y.code, 'detail', y.detail) order by y.ord) as notes
      from (
        select x.f->>'code' as code, x.f->>'detail' as detail, x.ord
          from jsonb_array_elements(d.flags) with ordinality x(f, ord)
         where jsonb_typeof(x.f) = 'object' and coalesce(x.f->>'detail', '') <> ''
           and ((x.f->>'code' = 'gambling_maybe' and not d.decided_by_person)
                or (x.f->>'code' = 'gambling_not_checked' and not d.over and l.clean is not true and (not d.decided_by_person or d.approved_untold)))
        union all
        -- Read before the photo check existed: no flag says so.
        select 'gambling_not_checked',
               case when l.left_over > 0 and l.photos_read then 'Its photos were checked for betting, the other files were not. Please open them and look.'
                    when k.any_check or not k.other_file then 'Nobody has checked these photos for betting. Please look at them yourself.'
                    else 'Nobody has checked this history for betting. Please open it and look.' end, 0
          from (select exists (select 1 from jsonb_array_elements(d.checks) c(c) where c.c->>'key' = 'gambling') as any_check,
                       coalesce(bool_or(not i.pic), true) as other_file, coalesce(bool_or(i.pic), false) as picture
                  from (select coalesce(x.f->>'mime', '') ilike 'image/%'
                                 or coalesce(x.f->>'path', x.f->>'name', '') ~* '\.(jpe?g|png|webp|gif|heic|heif)$' as pic
                          from jsonb_array_elements(d.files) x(f)) i) k
         where d.status = 'done' and not d.over and l.clean is not true and (not d.decided_by_person or d.approved_untold)
           and not d.flags @> '[{"code": "gambling"}]'::jsonb and not d.flags @> '[{"code": "gambling_not_checked"}]'::jsonb
           and (d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
                or case when jsonb_typeof(d.extracted->'transactions') = 'array' then jsonb_array_length(d.extracted->'transactions') > 0 else false end)
           -- A PDF with a betting check was searched; one without any check was not.
           and (k.picture or not k.any_check)
           and not d.checks @> '[{"key": "gambling", "photos": "checked"}]'::jsonb
        union all
        -- Seen by the late read, also on a paper a person had decided on before it.
        select 'gambling_maybe', 'May be betting, please look: ' || (select string_agg(n.name, ', ') from jsonb_array_elements_text(l.names) n(name)) || '.', 1000
         where l.names is not null
           and not coalesce(d.decided_by_person and d.decided_at > l.read_at and (d.decision <> 'approved' or d.decided_at >= v.live_since), false)
      ) y
    ) n
    where d.status in ('done', 'failed') and n.notes is not null

    union all

    -- 3) A proof of income our AI could not read at all, has not read yet, or stopped reading, that no one has decided on.
    select d.created_at, 3,
           jsonb_strip_nulls(jsonb_build_object('paper', 'income', 'type', d.doc_type, 'sent_at', d.created_at, 'doc', d.id,
                                                'unread', true, 'auto', d.read_retry_at is not null and v.retry_on,
                                                'state', case when d.status = 'failed' then null
                                                              when d.created_at > now() - interval '10 minutes' then 'reading' else 'stopped' end))
    from docs d
    cross join v
    where (d.status in ('pending', 'processing') or (d.status = 'failed' and d.error ~* '^(read|download) failed'))
      and d.decision is null and not d.replaced

    union all

    -- 4) A money history on a proof link, that no person has looked at since it was sent and read.
    select r.submitted_at, 4,
           jsonb_strip_nulls(jsonb_build_object(
             'paper', 'link', 'asked', left(h.asked, 80), 'sent_at', r.submitted_at,
             'history_files', case when b.none then nullif(coalesce(l.left_over, h.files), 0) end,
             'part', case when not b.none and l.clean is not true then nullif(btrim(coalesce(r.bet_find->>'unread', '')), '') end,
             -- A name that was seen is always said, also when files came after it or a late read of the photos is clean.
             'gambling_ai', nullif(coalesce(l.names, '[]'::jsonb) || coalesce(b.maybe, '[]'::jsonb), '[]'::jsonb)))
    from public.proof_requests r
    cross join v
    left join late l on l.paper = 'link' and l.paper_id = r.id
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
      -- Sent again and that send not read = not read. "read_at" = the files as they were then were read (proofBets.ts). A
      -- find from before that was saved: "at", when it was first seen. That can be too early, never too late.
      select jsonb_typeof(r.bet_find) is distinct from 'object'
               or coalesce(coalesce(r.bet_find->>'read_at', r.bet_find->>'at')::timestamptz < r.submitted_at, true) as none,
             (select jsonb_agg(distinct m.name) from (
                select a.name from jsonb_array_elements_text(case when jsonb_typeof(r.bet_find->'maybe') = 'array' then r.bet_find->'maybe' else '[]'::jsonb end) a(name)
                union
                select n.n->>'name' from jsonb_array_elements(case when jsonb_typeof(r.bet_find->'names') = 'array' then r.bet_find->'names' else '[]'::jsonb end) n(n)
                 where r.bet_find->'counts' is distinct from 'true'::jsonb and n.n->>'name' is not null) m) as maybe
    ) b
    -- "Looks good", here or by an Approve or a pass, counts from when its warnings were read. "Ask again" from the tap: the
    -- new answer brings the line back.
    left join approvals a on a.made_at = r.reviewed_at and (a.action <> 'proof_looks_good' or a.target_id = r.id)
    cross join lateral (select case when r.review = 'ask_again' then r.reviewed_at else a.seen_at end as at) k
    where r.user_id = p_user and r.submitted_at >= v.since
      and (l.names is not null or b.maybe is not null
           or (l.clean is not true and case when b.none then h.files > 0 else btrim(coalesce(r.bet_find->>'unread', '')) <> '' end))
      -- With a pass the papers rule closes its own link ('Papers pass'): that is a person when it came from their tap.
      and not coalesce(r.review in ('ok', 'ask_again')
                       and (a.made_at is not null or coalesce(r.reviewed_by, 'Papers pass') not in ('Papers pass', 'Papers rule', 'Signed by them'))
                       and k.at > greatest(r.submitted_at, (r.bet_find->>'at')::timestamptz, case when l.names is not null then l.read_at end)
                       and (r.review = 'ask_again' or k.at >= v.live_since), false)

    union all

    -- 5) A money history photo from the sign-up interview that is in no statement (part 1 speaks for those) and has no
    --    finished betting check: gamblingBackup.openHistory / openMark, or no check at all (older than the check).
    select coalesce(i.sent_at, i.created_at), 5,
           jsonb_strip_nulls(jsonb_build_object(
             'paper', 'interview', 'sent_at', coalesce(i.sent_at, i.created_at), 'photos', p.photos,
             -- The first read of the rows did look for the names on our list.
             'rows_checked', case when p.added_at is null and jsonb_typeof(i.intake_reads->'gcash'->'history'->'bet') = 'object' then true end))
    from public.pre_screenings i
    cross join v
    cross join lateral (
      select count(distinct f.f->>'path') as photos, max((f.f->>'added_at')::timestamptz) as added_at
        from (select x.f from jsonb_array_elements(case when jsonb_typeof(i.intake->'gcash'->'files') = 'array' then i.intake->'gcash'->'files' else '[]'::jsonb end) x(f)
              union all
              select y.f from jsonb_array_elements(case when jsonb_typeof(i.income_files) = 'array' then i.income_files else '[]'::jsonb end) y(f)
               where y.f->>'kind' = 'gcash') f
        -- A photo sent after the interview ("added_at") has a mark of its own once it was read; every other one is in the
        -- history's check.
        left join lateral (
          select m.m from jsonb_array_elements(case when jsonb_typeof(i.grade->'late_papers'->'files') = 'array' then i.grade->'late_papers'->'files' else '[]'::jsonb end) m(m)
           where m.m->>'path' = f.f->>'path' limit 1) l on true
       where coalesce(f.f->>'path', '') <> '' and coalesce(f.f->>'mime', '') ilike 'image/%'
         and not exists (select 1 from public.borrower_statements s
                           cross join lateral jsonb_array_elements(case when jsonb_typeof(s.files) = 'array' then s.files else '[]'::jsonb end) g(f)
                          where s.user_id = p_user and g.f->>'path' = f.f->>'path')
         and case when l.m is not null
                  then l.m->'ok' is distinct from 'true'::jsonb and l.m->'locked' is distinct from 'true'::jsonb
                       and coalesce(l.m->'names', '[]'::jsonb) in ('[]'::jsonb, 'null'::jsonb) and coalesce(l.m->'ai', '[]'::jsonb) in ('[]'::jsonb, 'null'::jsonb)
                       and i.grade->'gambling_backup'->'files'->(f.f->>'path')->'ok' is distinct from 'true'::jsonb
                  when f.f->>'added_at' is not null then true
                  when jsonb_typeof(i.grade->'gambling') = 'object'
                  then coalesce(i.grade->'gambling'->>'error', '') <> '' and coalesce(i.grade->'gambling'->>'count', '0') = '0'
                       and i.grade->'gambling_backup'->'history'->'ok' is distinct from 'true'::jsonb
                  else true end
    ) p
    where i.user_id = p_user and coalesce(i.sent_at, i.created_at) >= v.since and i.sent_at is not null and i.files_removed_at is null and p.photos > 0
      and not exists (select 1 from looked k where k.at > greatest(i.sent_at, i.graded_at, p.added_at))
  ) c;
$$;

-- As in 20261225216000, plus "at": when these warnings were read.
create or replace function public.admin_paper_checks(p_users uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return jsonb_build_object('on', app_private.paper_checks_on(), 'at', now(),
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

-- One function with a default each, not two: with two, a call without the time fits both.
drop function if exists public.admin_request_approve(uuid, text);
drop function if exists public.papers_pass_set(uuid, text);
drop function if exists public.review_proof_request(uuid, text, text);
CREATE OR REPLACE FUNCTION public.papers_pass_set(p_user uuid, p_reason text, p_seen_at timestamp with time zone default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_had boolean;
  l public.loans;
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if p_reason is not null and length(btrim(p_reason)) < 3 then raise exception 'a reason is needed'; end if;
  perform pg_advisory_xact_lock(hashtextextended('papers_pass:' || p_user::text, 0));
  v_had := app_private.papers_pass(p_user);
  update public.paper_passes set cancelled_at = now() where user_id = p_user and cancelled_at is null;
  if p_reason is not null then
    insert into public.paper_passes (user_id, given_by, reason, ends_at)
    values (p_user, auth.uid(), left(btrim(p_reason), 300), now() + interval '7 days');
    -- "Allow one loan": when the warnings on the screen were read. From Approve its own row says it.
    if auth.uid() is not null and not exists (select 1 from public.admin_audit_logs a where a.target_user_id = p_user and a.action = 'request_approved' and a.created_at = now()) then
      insert into public.admin_audit_logs (actor_user_id, action, target_table, target_user_id, metadata, created_at)
      values (auth.uid(), 'papers_pass_given', 'paper_passes', p_user, jsonb_strip_nulls(jsonb_build_object('reason', left(btrim(p_reason), 300),
              'seen_at', case when p_seen_at is not null then least(p_seen_at, now()) end)), now());
    end if;
  end if;
  begin
    if p_reason is null and v_had then
      for l in select * from public.loans x where x.borrower_user_id = p_user and x.loan_status = 'Requested' and x.on_hold_since is null loop
        perform app_private.papers_recheck(l);
      end loop;
    end if;
    perform app_private.sync_proof_holds(p_user);
  exception when others then
    raise warning 'papers_pass_set(%): %', p_user, sqlerrm;
  end;
  return public.papers_pass_get(p_user);
end;
$function$;

CREATE OR REPLACE FUNCTION public.review_proof_request(p_id uuid, p_review text, p_note text DEFAULT NULL::text, p_seen_at timestamp with time zone default null)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  who text;
  v_user uuid;
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only'; end if;
  if p_review not in ('ok', 'ask_again') then raise exception 'ok or ask_again'; end if;
  if p_review = 'ask_again' and length(trim(coalesce(p_note, ''))) = 0 then raise exception 'say what is still missing'; end if;
  if exists (select 1 from public.proof_requests p where p.id = p_id and app_private.link_asks(p.items, 'bet_promise')) then
    raise exception 'they have to sign this one themselves';
  end if;
  select coalesce(a.display_name, 'admin') into who from public.admin_users a where a.user_id = auth.uid() and a.active limit 1;

  update public.proof_requests
  set review = p_review,
      review_note = case when p_review = 'ask_again' then left(trim(p_note), 500) else nullif(left(trim(coalesce(p_note, '')), 500), '') end,
      reviewed_at = now(),
      reviewed_by = coalesce(who, 'admin'),
      status = case when p_review = 'ask_again' then 'open' else 'reviewed' end,
      expires_at = case when p_review = 'ask_again' then greatest(expires_at, now() + interval '7 days') else expires_at end
  where id = p_id
  returning user_id into v_user;
  if not found then raise exception 'not found'; end if;

  -- "Looks good": when the warnings on the screen were read. From Approve its own row says it.
  if p_review = 'ok' and auth.uid() is not null and not exists (
       select 1 from public.admin_audit_logs a where a.target_user_id = v_user and a.action = 'request_approved' and a.created_at = now()) then
    insert into public.admin_audit_logs (actor_user_id, action, target_table, target_id, target_user_id, metadata, created_at)
    values (auth.uid(), 'proof_looks_good', 'proof_requests', p_id, v_user, jsonb_strip_nulls(jsonb_build_object('reason', nullif(left(trim(coalesce(p_note, '')), 500), ''),
            'seen_at', case when p_seen_at is not null then least(p_seen_at, now()) end)), now());
  end if;

  if p_review = 'ask_again' then perform app_private.proof_request_call('proof_request_send', p_id); end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_request_approve(p_user uuid, p_reason text, p_seen_at timestamp with time zone default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_reason text := left(btrim(coalesce(p_reason, '')), 300);
  v_pass_given boolean := false;
  v_links int := 0;
  r record;
  v_req public.loans;
  v_checked uuid;
  v_loan uuid;
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if char_length(v_reason) < 3 then raise exception 'a reason is needed'; end if;
  if exists (select 1 from public.users u where u.id = p_user and u.loan_access_status is distinct from 'approved') then
    raise exception 'not approved to borrow: decide on their page first';
  end if;

  -- Who approved, when, and when the warnings on their screen were read (app_private.paper_not_checked). now() on purpose:
  -- the pass and the links below get the same time, so they are known to come from this tap.
  select l.id into v_loan from public.loans l
  where l.borrower_user_id = p_user and l.loan_status = 'Requested' order by l.created_at desc limit 1;
  -- papers_pass_set and review_proof_request see this row and write none of their own.
  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_id, target_user_id, metadata, created_at)
  values (auth.uid(), 'request_approved', 'loans', v_loan, p_user,
          jsonb_strip_nulls(jsonb_build_object('reason', v_reason,
            'seen_at', case when p_seen_at is not null then least(p_seen_at, now()) end)), now());

  select l.id into v_checked from public.loans l
  where l.borrower_user_id = p_user and l.loan_status = 'Requested' and l.on_hold_reason = 'team_check' order by l.created_at desc limit 1;
  if v_checked is not null then
    update public.request_declines d set approved_at = clock_timestamp(), approved_by = auth.uid(), approved_note = v_reason
    where d.loan_id = v_checked and d.mode = 'hold' and d.approved_at is null;
  end if;

  if app_private.papers_rule_on() and not app_private.papers_pass(p_user) and exists (
       select 1 from jsonb_array_elements(coalesce(app_private.paper_states(p_user, coalesce(
         (select l.reason from public.loans l where l.borrower_user_id = p_user and l.loan_status = 'Requested' order by l.created_at desc limit 1),
         (select d.reason from public.loan_request_drafts d where d.user_id = p_user), '')), '[]'::jsonb)) p
       where p->>'state' is distinct from 'done') then
    perform public.papers_pass_set(p_user, v_reason);
    v_pass_given := true;
  end if;

  for r in select pr.id from public.proof_requests pr where pr.user_id = p_user and pr.status in ('open', 'submitted')
             and not app_private.link_asks(pr.items, 'bet_promise') loop
    perform public.review_proof_request(r.id, 'ok', v_reason);
    v_links := v_links + 1;
  end loop;

  if v_checked is not null then
    update public.loans set on_hold_since = null, on_hold_reason = null
    where id = v_checked and loan_status = 'Requested' and on_hold_reason = 'team_check';
    -- Lenders are told now, unless it was on the board before it was held.
    if exists (select 1 from public.loans l where l.id = v_checked and l.on_hold_since is null)
       and not exists (select 1 from public.request_declines d where d.loan_id = v_checked and d.mode = 'hold' and d.facts ? 'was_on_board') then
      perform private.announce_loan_request(v_checked, true);
    end if;
  end if;

  perform app_private.sync_proof_holds(p_user);

  select * into v_req from public.loans l
  where l.borrower_user_id = p_user and l.loan_status = 'Requested' order by l.created_at desc limit 1;
  return jsonb_build_object(
    'ok', true,
    'pass_given', v_pass_given,
    'links_ok', v_links,
    'request', case when v_req.id is null then null else jsonb_build_object('id', v_req.id, 'hold', v_req.on_hold_reason) end
  );
end;
$function$;

revoke all on function app_private.paper_not_checked(uuid) from public, anon, authenticated;
revoke all on function public.admin_paper_checks(uuid[]) from public, anon, authenticated;
grant execute on function public.admin_paper_checks(uuid[]) to authenticated;
revoke all on function public.admin_request_approve(uuid, text, timestamptz) from public, anon;
grant execute on function public.admin_request_approve(uuid, text, timestamptz) to authenticated, service_role;
revoke all on function public.papers_pass_set(uuid, text, timestamptz) from public, anon;
grant execute on function public.papers_pass_set(uuid, text, timestamptz) to authenticated, service_role;
revoke all on function public.review_proof_request(uuid, text, text, timestamptz) from public, anon;
grant execute on function public.review_proof_request(uuid, text, text, timestamptz) to authenticated, service_role;
