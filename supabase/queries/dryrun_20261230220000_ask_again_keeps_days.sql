-- DRY RUN of 20261230220000_ask_again_keeps_days. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For every person with a readable history on a link that was asked again, and everybody the papers rule asks now, the one list
--    (app_private.still_needed) is read as it is.
-- 2. The migration is put in, inside this transaction, and the same list is read again.
-- 3. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back in the
--    error text. People are 6 letters of a hash. still_needed only reads: nothing is sent.
-- "history_changed"   whose history row changes: days of the last 62 before and after (the account with the most), done before and
--                     after, how many days are named as missing. LOOK AT EACH ONE that becomes done.
-- "other_changes"     must be 0: anything else than done / state / code / days / saw / have / missing / account of the history row.
-- "fewer_days"        must be 0. "no_longer_done" must be 0.
-- "not_an_app_ask"    must be 0: a change for somebody with no link the app asked again on.
-- "person_before"     links the app asked again on last and that were sent more often than the app asked: a person may have asked
--                     again before that, or they added a paper. We can't tell, so what was read before counts. Look at these.
do $do$
declare
  r record;
  v_ids uuid[];
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_d0 jsonb := '{}'::jsonb;
  v_d1 jsonb := '{}'::jsonb;
  v_free text[] := '{done,state,code,days,saw,have,missing,account,wait,received}';
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select array_agg(u.id order by u.id) into v_ids
    from public.users u
   where not coalesce(u.is_test, false) and u.market is distinct from 'ID'
     and (exists (select 1 from public.proof_requests q join public.document_scans s on s.user_id = u.id and s.origin = 'proof_request' and s.slot = q.id::text
                   where q.user_id = u.id and q.review = 'ask_again' and s.created_at > now() - interval '90 days')
          or exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status::text = 'Requested' and l.funded_at is null and l.created_at > now() - interval '7 days')
          or exists (select 1 from public.loan_request_drafts d where d.user_id = u.id and d.sent_at is null and d.updated_at > now() - interval '14 days'));

  for r in select unnest(v_ids) as u loop
    v_before := v_before || jsonb_build_object(r.u::text, app_private.still_needed(r.u) -> 'papers');
    v_d0 := v_d0 || jsonb_build_object(r.u::text, app_private.history_days_together(r.u));
  end loop;

  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;

  for r in select unnest(v_ids) as u loop
    v_after := v_after || jsonb_build_object(r.u::text, app_private.still_needed(r.u) -> 'papers');
    v_d1 := v_d1 || jsonb_build_object(r.u::text, app_private.history_days_together(r.u));
  end loop;

  with pairs as (
    -- by place in the list: the bill and the medical bill share an id
    select b.key as u, x.p as was, v_after -> b.key -> (x.o::int - 1) as now_is
      from jsonb_each(v_before) b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.value) = 'array' then b.value else '[]'::jsonb end) with ordinality x(p, o)
  ), changed as (
    select p.*, p.was ->> 'id' = 'papers_history' and p.was - v_free is not distinct from p.now_is - v_free as meant from pairs p where p.was is distinct from p.now_is
  ), moved as (
    -- the count itself too: somebody whose list does not show it
    select k.key as u from jsonb_each(v_d0) k where k.value is distinct from v_d1 -> k.key
    union select u from changed
  )
  select jsonb_build_object(
    'people', coalesce(cardinality(v_ids), 0),
    'history_changed', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(m.u), 6), 'days', jsonb_build_array(v_d0 -> m.u, v_d1 -> m.u), 'done', jsonb_build_array(c.was -> 'done', c.now_is -> 'done'),
         'missing_days', jsonb_build_array(g.a, g.b)) order by left(md5(m.u), 6)), '[]'::jsonb)
       from moved m left join pairs c on c.u = m.u and c.was ->> 'id' = 'papers_history'
       cross join lateral (select (select sum((y ->> 'to')::date - (y ->> 'from')::date + 1) from jsonb_array_elements(c.was -> 'missing') y) as a,
                                  (select sum((y ->> 'to')::date - (y ->> 'from')::date + 1) from jsonb_array_elements(c.now_is -> 'missing') y) as b) g),
    'other_changes', (select count(*) from changed where meant is not true),
    'other_list', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(u), 6), 'paper', was ->> 'id')), '[]'::jsonb) from changed where meant is not true),
    'fewer_days', (select count(*) from jsonb_each(v_d0) k where (k.value #>> '{}')::int > (v_d1 ->> k.key)::int),
    'no_longer_done', (select count(*) from pairs where was -> 'done' = 'true'::jsonb and now_is -> 'done' is distinct from 'true'::jsonb),
    'not_an_app_ask', (select count(*) from moved m where not exists (select 1 from public.proof_requests q where q.user_id = m.u::uuid and q.review = 'ask_again' and q.reviewed_by = 'Papers ask again')),
    'person_before', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(q.user_id::text), 6), 'sent', q.submit_count, 'app_asked', q.app_asks)), '[]'::jsonb) from public.proof_requests q
       where q.user_id = any(v_ids) and q.review = 'ask_again' and q.reviewed_by = 'Papers ask again' and q.submit_count > q.app_asks + (q.status <> 'open')::int))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
