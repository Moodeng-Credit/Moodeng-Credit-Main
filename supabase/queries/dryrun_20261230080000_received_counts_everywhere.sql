-- DRY RUN of 20261230080000_received_counts_everywhere. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For every person the papers rule asks (a request, a loan form not sent, or a file or chat photo in the last 24 hours)
--    the one list (app_private.still_needed) is read as it is now.
-- 2. The migration is put in, inside this transaction, and the same list is read again.
-- 3. The last line raises an error on purpose: the whole transaction is rolled back (the migration too) and the comparison
--    comes back in the error text: counts, and short ids that are no part of a real one.
-- still_needed only reads: nothing is sent and no row is written.
-- "marked" = papers whose state did not change and that now say a file of an unknown kind came in ("received", "unsure").
-- "other_changes" must be 0: it counts papers where anything else than missing -> reading / waiting_team changed (the new
-- fields wait, code and received are left out of the comparison).
do $do$
declare
  r record;
  v_ids uuid[];
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_new text[] := '{wait,code,received}';
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select array_agg(u.id order by u.id) into v_ids
    from public.users u
   where not coalesce(u.is_test, false) and u.market is distinct from 'ID'
     and coalesce(u.loan_access_status::text, '') <> 'rejected' and not app_private.papers_pass(u.id)
     and (exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status::text = 'Requested' and l.funded_at is null and l.created_at > now() - interval '7 days')
          or exists (select 1 from public.loan_request_drafts d where d.user_id = u.id and d.sent_at is null and d.updated_at > now() - interval '14 days')
          or exists (select 1 from public.income_documents i where i.user_id = u.id and i.created_at > now() - interval '24 hours')
          or exists (select 1 from public.messenger_attachments m where m.user_id = u.id and coalesce(m.sent_at, m.created_at) > now() - interval '24 hours'));

  for r in select unnest(v_ids) as u loop
    v_before := v_before || jsonb_build_object(r.u::text, app_private.still_needed(r.u) -> 'papers');
  end loop;

  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;

  for r in select unnest(v_ids) as u loop
    v_after := v_after || jsonb_build_object(r.u::text, app_private.still_needed(r.u) -> 'papers');
  end loop;

  with pairs as (
    -- by place in the list: the bill and the medical bill share an id
    select b.key as u, x.p as was, v_after -> b.key -> (x.o::int - 1) as now_is
      from jsonb_each(v_before) b cross join lateral jsonb_array_elements(b.value) with ordinality x(p, o)
  ), changed as (
    select p.*, p.was ->> 'state' as s0, p.now_is ->> 'state' as s1,
           p.was ->> 'state' = 'missing' and p.now_is ->> 'state' in ('reading', 'waiting_team')
             and (p.was - 'state') - v_new = (p.now_is - 'state') - v_new as meant
      from pairs p where p.was - v_new is distinct from p.now_is - v_new
  )
  select jsonb_build_object(
    'people', coalesce(cardinality(v_ids), 0),
    'papers', (select count(*) from pairs),
    'missing_before', (select count(*) from pairs where was ->> 'state' = 'missing'),
    'missing_after', (select count(*) from pairs where now_is ->> 'state' = 'missing'),
    'people_changed', (select count(distinct u) from changed),
    'papers_changed', (select count(*) from changed),
    'other_changes', (select count(*) from changed where meant is not true)
      + (select count(*) from jsonb_each(v_before) b where jsonb_array_length(b.value) is distinct from jsonb_array_length(v_after -> b.key)),
    'by_door', (select coalesce(jsonb_object_agg(d.door, d.n), '{}'::jsonb) from (select coalesce(now_is -> 'received' ->> 'door', 'none') as door, count(*) as n from changed group by 1) d),
    'marked', (select count(*) from pairs where now_is -> 'received' ->> 'unsure' = 'true' and was ->> 'state' is not distinct from now_is ->> 'state'),
    'marked_people', (select count(distinct u) from pairs where now_is -> 'received' ->> 'unsure' = 'true'),
    'marked_state_changed', (select count(*) from pairs where now_is -> 'received' ->> 'unsure' = 'true' and was ->> 'state' is distinct from now_is ->> 'state'),
    'who_marked', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(p.u), 6), 'paper', p.was ->> 'id', 'state', p.now_is ->> 'state', 'change', 'state unchanged, marked received',
                                                                'door', p.now_is -> 'received' ->> 'door') order by left(md5(p.u), 6), p.was ->> 'id'), '[]'::jsonb)
                     from pairs p where p.now_is -> 'received' ->> 'unsure' = 'true' and p.was ->> 'state' is not distinct from p.now_is ->> 'state'),
    'who', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(c.u), 6), 'paper', c.was ->> 'id', 'state', c.s0 || ' -> ' || c.s1,
                                                         'wait', c.now_is ->> 'wait', 'door', c.now_is -> 'received' ->> 'door') order by left(md5(c.u), 6), c.was ->> 'id'), '[]'::jsonb) from changed c))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
