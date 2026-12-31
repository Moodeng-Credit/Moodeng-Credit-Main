-- DRY RUN of 20261231210000_links_nobody_looked. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement. The last line raises an error on purpose: everything
-- is rolled back (the migration too) and the comparison comes back in the error text. People and links are only the start of a hash. The words
-- of a sign can hold a file name: never paste the answer anywhere public.
--
-- MUST BE [] : "people_changed" (clean_for_loan) · "links_changed_for_a_file" (a link of today that waits because nobody looked at a file)
-- LOOK AT EACH: "links_changed" and "loans_changed": links and requests that wait now and get another mark, each because of a sign ("why")
-- "signs_30_days"  every link sent in the last 30 days with a sign: [link, status, who closed it, the sign]. closed by "Papers …" = the app closed
--                  it, and with this rule it would have stayed open. A person who closed it had it in front of them.
-- FILES WITH NO COPY, on links that wait for us today (these stay as they are: the rule starts with the next send):
-- "no_copy"        [link, its mark today, files without a copy, of how many, how many of those a kind we can't open, how many past the first 20,
--                  the mark it would have if the rule were for them too]
-- WHY, papers refused in the last 30 days: "whys" reason/why → how many. Only the eight words of refused_why, or "-".
do $do$
declare
  v_was jsonb;
  v_links jsonb;
  v_loans jsonb;
  v_new jsonb;
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select coalesce(jsonb_object_agg(x.user_id, app_private.clean_for_loan(x.user_id)), '{}') into v_was
    from (select distinct s.user_id from public.pre_screenings s join public.users u on u.id = s.user_id
           where s.graded_at is not null and s.sent_at > now() - interval '45 days' and s.team_decision is distinct from 'not_fit'
             and coalesce(u.loan_access_status::text, 'none') not in ('approved', 'rejected')) x;
  select coalesce(jsonb_object_agg(q.id, app_private.link_mark(q.id)), '{}') into v_links from public.proof_requests q where q.status = 'submitted';
  select coalesce(jsonb_object_agg(l.id, app_private.last_check(l.id)), '{}') into v_loans
    from public.loans l where l.loan_status::text = 'Requested' and l.on_hold_reason = 'awaiting_proof' and l.funded_at is null;
  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;
  select coalesce(jsonb_object_agg(e.key, app_private.link_mark(e.key::uuid)), '{}') into v_new from jsonb_each(v_links) e;
  with p as (select e.key, e.value as was, app_private.clean_for_loan(e.key::uuid) as now_is from jsonb_each(v_was) e),
  k as (select e.key, e.value as was, v_new -> e.key as now_is from jsonb_each(v_links) e),
  l as (select e.key, e.value as was, app_private.last_check(e.key::uuid) as now_is from jsonb_each(v_loans) e)
  select jsonb_build_object(
    'people', (select count(*) from p), 'people_changed', (select coalesce(jsonb_agg(jsonb_build_array(left(md5(key), 6), was, now_is)), '[]') from p where was is distinct from now_is),
    'links', (select count(*) from k where was <> 'null'::jsonb), 'links_clean_was', (select count(*) from k where was ->> 'mark' = 'clean'), 'links_clean_now', (select count(*) from k where now_is ->> 'mark' = 'clean'),
    'links_changed', (select coalesce(jsonb_agg(jsonb_build_array(left(md5(key), 6), was, now_is)), '[]') from k where was is distinct from now_is),
    'links_changed_for_a_file', (select coalesce(jsonb_agg(left(md5(key), 6)), '[]') from k where was is distinct from now_is and now_is ->> 'why' ~* 'nobody looked at'),
    'loans', (select count(*) from l), 'loans_changed', (select coalesce(jsonb_agg(jsonb_build_array(left(md5(key), 6), was, now_is ->> 'state', now_is ->> 'why')), '[]') from l where (was - 'mark') is distinct from (now_is - 'mark')),
    'signs_30_days', (select coalesce(jsonb_agg(jsonb_build_array(left(md5(q.id::text), 6), q.status, case when q.reviewed_by like 'Papers %' then q.reviewed_by when q.reviewed_at is not null then 'a person' end, s.sign) order by q.submitted_at desc), '[]')
                        from public.proof_requests q cross join lateral (select app_private.link_signs(q.id) as sign) s where q.submitted_at > now() - interval '30 days' and s.sign is not null),
    'whys', (select coalesce(jsonb_object_agg(w.k, w.n), '{}') from (select d.resend_reason || '/' || coalesce(app_private.refused_why(d.id), '-') as k, count(*) as n
                from public.income_documents d where d.created_at > now() - interval '30 days' and d.verdict = 'resend' and d.decision is null and d.resend_reason is not null group by 1) w)
  ) into v_out;
  -- The same links as if the rule had always been there: only to see what the files without a copy are.
  update public.telegram_bot_settings set value = '2000-01-01T00:00:00Z' where key = 'link_files_from';
  select v_out || jsonb_build_object('no_copy', coalesce(jsonb_agg(jsonb_build_array(left(md5(e.key), 6), e.value ->> 'mark', x.n, x.files, x.kind, greatest(x.files - 20, 0), app_private.link_mark(e.key::uuid) ->> 'mark')), '[]')) into v_out
    from jsonb_each(v_new) e
    join public.proof_requests q on q.id::text = e.key
    cross join lateral (select count(*) as n, count(*) filter (where l.mime !~ '^(image/(jpeg|png|webp)|application/pdf)$') as kind,
                               case when jsonb_typeof(q.files) = 'array' then jsonb_array_length(q.files) else 0 end as files from app_private.link_files_left(q.id) l) x
   where x.n > 0 and e.value <> 'null'::jsonb;
  raise exception 'DRYRUN %', v_out;
end
$do$;
