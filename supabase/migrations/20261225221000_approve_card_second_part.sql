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
--   4. a proof link answered again after a find the team was told about: not read until its read is saved. The read's own
--      time is "bet_find.read_at" when proofBets.ts saves it, otherwise the last time the find was written.
-- public.admin_paper_checks also says when it read ("at"). The page sends that back with Approve.
-- public.admin_request_approve writes one admin_audit_logs row ("request_approved": who, when, why, and "seen_at"). So an
-- Approve counts as "a person looked" also when no pass was needed, and only for what came in before seen_at. It gets a
-- third argument with a default: the old page still works, and its approvals clear nothing. The rest is the live
-- definition of 2026-12-25, word for word.
--
-- It holds, turns down and sends nothing. Borrowers see none of it.
-- DEPLOY ORDER: this file or the site first, both work: the page sends seen_at only when "at" came with the warnings.
-- "live_since" stays far ahead in both. Set it only when this file is applied AND the new site is live, to a time a little
-- later than that (tabs still open on the old page). Set earlier, "Looks good" or "Allow one loan" tapped on the old page
-- before the warnings had loaded would count as "they saw it". Those two still count from the tap, without a seen_at.
-- ROLLBACK: put paper_not_checked and admin_paper_checks back as in 20261225216000, drop
-- admin_request_approve(uuid, text, timestamptz) and create the two-argument one of 20261223150000 again. The audit rows can stay.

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
    -- Every Approve on a request (admin_request_approve below), with the time its warnings were read ("seen_at": empty =
    -- the page did not have them). What came in after that was not on the screen.
    select a.created_at as made_at, (a.metadata->>'seen_at')::timestamptz as seen_at
      from public.admin_audit_logs a
     where a.target_user_id = p_user and a.action = 'request_approved' and a.actor_user_id is not null
  ),
  looked as (
    -- The last time a person let them through with this warning on the screen: Approve, or a pass given on its own. The
    -- pass that Approve gives itself has the same time (one transaction): Approve speaks for it, until it is taken back.
    select max(x.at) as at from (
      select a.seen_at as at from approvals a
       where not exists (select 1 from public.paper_passes p where p.user_id = p_user and p.created_at = a.made_at and p.cancelled_at is not null)
      union all
      select p.created_at from public.paper_passes p
       where p.user_id = p_user and p.given_by is not null and p.cancelled_at is null
         and not exists (select 1 from approvals a where a.made_at = p.created_at)
    ) x, v
    where x.at >= v.live_since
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
      -- Sent again and that send not read = not read. "at" is when the find was first seen and stays on a later read, so the
      -- read's own time counts ("read_at", when proofBets.ts saves it). Without one: the last time the find was written.
      select jsonb_typeof(r.bet_find) is distinct from 'object'
               or coalesce(coalesce((r.bet_find->>'read_at')::timestamptz,
                                    greatest((r.bet_find->>'at')::timestamptz, (r.bet_find->>'told_at')::timestamptz)) < r.submitted_at, true) as none,
             (select jsonb_agg(distinct m.name) from (
                select a.name from jsonb_array_elements_text(case when jsonb_typeof(r.bet_find->'maybe') = 'array' then r.bet_find->'maybe' else '[]'::jsonb end) a(name)
                union
                select n.n->>'name' from jsonb_array_elements(case when jsonb_typeof(r.bet_find->'names') = 'array' then r.bet_find->'names' else '[]'::jsonb end) n(n)
                 where r.bet_find->'counts' is distinct from 'true'::jsonb and n.n->>'name' is not null) m) as maybe
    ) b
    -- "Looks good" from the link's own button counts from the tap. From Approve: from when its warnings were read.
    left join approvals a on a.made_at = r.reviewed_at
    cross join lateral (select case when a.made_at is null then r.reviewed_at else a.seen_at end as at) k
    where r.user_id = p_user and r.submitted_at >= v.since
      and case when b.none then h.files > 0 else b.maybe is not null or btrim(coalesce(r.bet_find->>'unread', '')) <> '' end
      and not coalesce(r.review in ('ok', 'ask_again') and coalesce(r.reviewed_by, 'Papers pass') not in ('Papers pass', 'Papers rule', 'Signed by them')
                       and k.at > greatest(r.submitted_at, (r.bet_find->>'at')::timestamptz)
                       and (r.review = 'ask_again' or k.at >= v.live_since), false)

    union all

    -- 5) A money history photo from the sign-up interview that is in no statement (part 1 speaks for those) and has no
    --    finished betting check: gamblingBackup.openHistory / openMark, or no check at all (older than the check).
    select coalesce(i.sent_at, i.created_at), 5,
           jsonb_strip_nulls(jsonb_build_object(
             'paper', 'interview', 'sent_at', coalesce(i.sent_at, i.created_at), 'photos', p.photos,
             -- The first read of the rows did look for the names on our list.
             'rows_checked', case when jsonb_typeof(i.intake_reads->'gcash'->'history'->'bet') = 'object' then true end))
    from public.pre_screenings i
    cross join v
    cross join lateral (
      select count(distinct f.f->>'path') as photos
        from (select x.f from jsonb_array_elements(case when jsonb_typeof(i.intake->'gcash'->'files') = 'array' then i.intake->'gcash'->'files' else '[]'::jsonb end) x(f)
              union all
              select y.f from jsonb_array_elements(case when jsonb_typeof(i.income_files) = 'array' then i.income_files else '[]'::jsonb end) y(f)
               where y.f->>'kind' = 'gcash') f
        -- A photo sent after the interview has a mark of its own; every other one is in the history's check.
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
                  when jsonb_typeof(i.grade->'gambling') = 'object'
                  then coalesce(i.grade->'gambling'->>'error', '') <> '' and coalesce(i.grade->'gambling'->>'count', '0') = '0'
                       and i.grade->'gambling_backup'->'history'->'ok' is distinct from 'true'::jsonb
                  else true end
    ) p
    where i.user_id = p_user and coalesce(i.sent_at, i.created_at) >= v.since and i.sent_at is not null and i.files_removed_at is null and p.photos > 0
      and not exists (select 1 from looked k where k.at > greatest(i.sent_at, i.graded_at))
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

-- One function with a default, not two: with two, a call with two arguments fits both.
drop function if exists public.admin_request_approve(uuid, text);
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
