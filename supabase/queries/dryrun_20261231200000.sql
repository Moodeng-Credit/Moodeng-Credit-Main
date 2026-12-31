-- DRY RUN of 20261231200000_no_answer_is_not_clean. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement. The last line raises an error on purpose: everything
-- is rolled back (the migration too) and the comparison comes back in the error text. People and links are only the start of a hash.
--
-- WHO IS "CLEAN" TODAY, with the mark of a look without an answer only on papers read from now on:
-- "people"  everyone clean_for_loan has a yes or no for (as clean_for_loan_due picks them) · "clean_was", "clean_now"
-- "people_changed"  MUST BE [] · each: who, before, after. Somebody here has a readable copy on an open link whose checks were never saved.
-- "links"   proof links that wait for us, last 30 days · "links_clean_was", "links_clean_now"
-- "links_changed"   MUST BE [] or only links whose copy was never checked ("why" says so) · each: link, before, after
-- "waiting_loans" / "loans_changed"  the last check of requests that wait on papers · loans_changed MUST BE []
-- HOW MUCH IS THERE TO LOOK AT:
-- "copies_never_checked"  readable copies off a link, last 30 days, with no checks saved · "of_open_links" of them, on links that wait for us
-- "link_files_without_copy"  links that wait for us with a photo or PDF no copy was made of: nobody looked at that one, and nothing here says so
-- THE WORD ON THE CARD OF A WRONG PAPER (read_kind, 60 days): "kind_lost" and "kind_other" MUST BE 0 · "photo" how many are a photo now ·
-- "photo_samples" up to 8 reasons, to LOOK AT. Never paste them anywhere. "photo_was_unreadable" = refused as unreadable until today and a wrong
-- paper from now on (an estimate: the functions decide it on the next send).
do $do$
declare
  v_was jsonb;
  v_links jsonb;
  v_loans jsonb;
  v_kinds jsonb;
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select coalesce(jsonb_object_agg(x.user_id, app_private.clean_for_loan(x.user_id)), '{}') into v_was
    from (select distinct s.user_id from public.pre_screenings s join public.users u on u.id = s.user_id
           where s.graded_at is not null and s.sent_at > now() - interval '45 days' and s.team_decision is distinct from 'not_fit'
             and coalesce(u.loan_access_status::text, 'none') not in ('approved', 'rejected')) x;
  select coalesce(jsonb_object_agg(q.id, app_private.link_mark(q.id)), '{}') into v_links
    from public.proof_requests q where q.status = 'submitted' and q.submitted_at > now() - interval '30 days';
  select coalesce(jsonb_object_agg(l.id, app_private.last_check(l.id)), '{}') into v_loans
    from public.loans l where l.loan_status::text = 'Requested' and l.on_hold_reason = 'awaiting_proof' and l.funded_at is null;
  select coalesce(jsonb_object_agg(r.w, app_private.read_kind(r.w)), '{}') into v_kinds
    from (select distinct i.extracted ->> 'unreadable_reason' as w from public.income_documents i
           where i.created_at > now() - interval '60 days' and i.doc_type = 'other' and coalesce(i.extracted ->> 'unreadable_reason', '') <> '') r;
  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;
  with p as (select e.key, e.value as was, app_private.clean_for_loan(e.key::uuid) as now_is from jsonb_each(v_was) e),
  k as (select e.key, e.value as was, app_private.link_mark(e.key::uuid) as now_is from jsonb_each(v_links) e where e.value <> 'null'::jsonb),
  l as (select e.key, e.value as was, app_private.last_check(e.key::uuid) as now_is from jsonb_each(v_loans) e),
  r as (select e.key as w, e.value #>> '{}' as was, app_private.read_kind(e.key) as now_is from jsonb_each(v_kinds) e),
  c as (select s.slot from public.document_scans s where s.origin = 'proof_request' and s.readable and s.doc_checks is null and s.created_at > now() - interval '30 days')
  select jsonb_build_object(
    'people', (select count(*) from p), 'clean_was', (select count(*) from p where was ->> 'clean' = 'true'), 'clean_now', (select count(*) from p where now_is ->> 'clean' = 'true'),
    'people_changed', (select coalesce(jsonb_agg(jsonb_build_array(left(md5(key), 6), was, now_is)), '[]') from p where was is distinct from now_is),
    'links', (select count(*) from k), 'links_clean_was', (select count(*) from k where was ->> 'mark' = 'clean'), 'links_clean_now', (select count(*) from k where now_is ->> 'mark' = 'clean'),
    'links_changed', (select coalesce(jsonb_agg(jsonb_build_array(left(md5(key), 6), was, now_is)), '[]') from k where was is distinct from now_is),
    'waiting_loans', (select count(*) from l), 'loans_changed', (select coalesce(jsonb_agg(jsonb_build_array(left(md5(key), 6), was ->> 'state', now_is ->> 'state', now_is ->> 'why')), '[]') from l where was ->> 'state' is distinct from now_is ->> 'state'),
    'copies_never_checked', (select count(*) from c), 'of_open_links', (select count(*) from c join k on k.key = c.slot),
    'link_files_without_copy', (select count(*) from k join public.proof_requests q on q.id::text = k.key
       where exists (select 1 from jsonb_array_elements(case when jsonb_typeof(q.files) = 'array' then q.files else '[]'::jsonb end) f
                      where coalesce(f ->> 'path', '') <> '' and f ->> 'path' !~* '\.(mp4|mov|webm)$'
                        and not exists (select 1 from public.document_scans s where s.user_id = q.user_id and f ->> 'path' = any (s.paths)))),
    'kind_lost', (select count(*) from r where was is not null and now_is is null), 'kind_other', (select count(*) from r where was is not null and now_is is not null and was <> now_is),
    'photo', (select count(*) from r where now_is = 'photo'), 'photo_samples', (select (array_agg(left(w, 140)))[1:8] from r where now_is = 'photo'),
    'photo_was_unreadable', (select count(*) from public.income_documents i where i.created_at > now() - interval '60 days' and i.doc_type = 'other' and i.resend_reason = 'unreadable'
       and app_private.read_kind(regexp_replace(i.extracted ->> 'unreadable_reason', '^.*cannot be read \((.*)\)\. Nothing was counted.*$', '\1')) = 'photo')
  ) into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
