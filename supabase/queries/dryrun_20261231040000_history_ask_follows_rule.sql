-- DRY RUN of 20261231040000_history_ask_follows_rule. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For everybody with a money history of the last 30 days, or that the papers rule asks now, the one list (still_needed), the answer of the
--    rule (papers_history_ok) and the month we ask for (history_month_seen) are read as they are.
-- 2. The migration is put in, inside this transaction, and the same is read again.
-- 3. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back in the error
--    text. People are 6 letters of a hash. All of this only reads: nothing is sent.
-- "done_changed"    must be 0.  "list_changed" must be 0: people whose list of days for the rule is another one.
-- "other_changes"   must be 0: anything else than have / missing / account of a history of one month that is not done.
-- "asks"            the people with a history of one month that is not done: how many are asked for other days now ("moved", of those "earlier" =
--                   for days before), and for the same ("same").
-- "moved"           each of them: the month and the missing days before and after.
-- "turns_with_the_month"  of all who are asked: their list stops before the last day of THIS month. When the next month starts the rule judges a
--                   new send up to its own day, and the days asked for today no longer finish it (not changed here).
do $do$
declare
  r record;
  v_ids uuid[];
  v_b jsonb := '{}'::jsonb;
  v_a jsonb := '{}'::jsonb;
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select array_agg(u.id order by u.id) into v_ids
    from public.users u
   where not coalesce(u.is_test, false) and u.market is distinct from 'ID' and coalesce(u.loan_access_status::text, '') <> 'rejected'
     and (exists (select 1 from public.income_documents i where i.user_id = u.id and i.doc_type in ('gcash_history', 'maya_history', 'bank_statement') and i.created_at > now() - interval '30 days')
          or exists (select 1 from public.document_scans s where s.user_id = u.id and s.origin = 'proof_request' and s.doc_type in ('gcash_history', 'maya_history', 'bank_statement') and s.created_at > now() - interval '30 days')
          or exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status::text = 'Requested' and l.funded_at is null and l.created_at > now() - interval '7 days')
          or exists (select 1 from public.loan_request_drafts d where d.user_id = u.id and d.sent_at is null and d.updated_at > now() - interval '14 days'));
  for r in select unnest(v_ids) as u loop
    v_b := v_b || jsonb_build_object(r.u::text, jsonb_build_object('papers', app_private.still_needed(r.u) -> 'papers', 'ok', app_private.papers_history_ok(r.u), 'month', app_private.history_month_seen(r.u),
      'list', (select md5(coalesce(string_agg(l.kind || l.until || l.day, ',' order by l.kind, l.day), '')) from app_private.history_days_list(r.u) l)));
  end loop;

  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;

  for r in select unnest(v_ids) as u loop
    v_a := v_a || jsonb_build_object(r.u::text, jsonb_build_object('papers', app_private.still_needed(r.u) -> 'papers', 'ok', app_private.papers_history_ok(r.u), 'month', app_private.history_month_seen(r.u),
      'list', (select md5(coalesce(string_agg(l.kind || l.until || l.day, ',' order by l.kind, l.day), '')) from app_private.history_days_list(r.u) l)));
  end loop;

  with pairs as (
    select b.key as u, x.p as was, v_a -> b.key -> 'papers' -> (x.o::int - 1) as now_is
      from jsonb_each(v_b) b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.value -> 'papers') = 'array' then b.value -> 'papers' else '[]'::jsonb end) with ordinality x(p, o)
  ), one as (
    select p.*, v_b -> p.u -> 'month' as m0, v_a -> p.u -> 'month' as m1 from pairs p
     where p.was ->> 'id' = 'papers_history' and p.was ->> 'label' not like 'Two months%' and not (p.was ->> 'done')::boolean
  ), asked as (
    select o.*, o.was -> 'missing' is distinct from o.now_is -> 'missing' as moved from one o where o.was -> 'missing' <> '[]'::jsonb or o.now_is -> 'missing' <> '[]'::jsonb
  )
  select jsonb_build_object(
    'people', coalesce(cardinality(v_ids), 0),
    'done_changed', (select count(*) from jsonb_each(v_b) b where b.value -> 'ok' is distinct from v_a -> b.key -> 'ok') + (select count(*) from pairs where was -> 'done' is distinct from now_is -> 'done'),
    'list_changed', (select count(*) from jsonb_each(v_b) b where b.value -> 'list' is distinct from v_a -> b.key -> 'list'),
    'other_changes', (select count(*) from pairs p where p.was is distinct from p.now_is
        and not (exists (select 1 from one o where o.u = p.u and o.was = p.was) and p.was - '{have,missing,account}'::text[] = p.now_is - '{have,missing,account}'::text[])),
    'asks', (select jsonb_build_object('people', count(*), 'moved', count(*) filter (where moved), 'earlier', count(*) filter (where moved and (m1 ->> 'to')::date < (m0 ->> 'to')::date), 'same', count(*) filter (where not moved)) from asked),
    'new_ask', (select count(*) from asked where was -> 'missing' = '[]'::jsonb),
    'moved', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(a.u), 6), 'state', a.now_is -> 'state', 'code', a.now_is -> 'code', 'account', jsonb_build_array(a.was -> 'account', a.now_is -> 'account'), 'month', jsonb_build_array(a.m0 - '{kind,account}'::text[], a.m1 - '{kind,account}'::text[]),
        'missing', jsonb_build_array(a.was -> 'missing', a.now_is -> 'missing')) order by left(md5(a.u), 6)), '[]'::jsonb) from asked a where a.moved),
    'turns_with_the_month', (select count(*) from asked a where (a.m1 ->> 'to')::date < (date_trunc('month', now() at time zone 'Asia/Manila') + interval '1 month' - interval '1 day')::date
        and (a.m1 -> 'seen' -> -1 ->> 'to')::date = (a.m1 ->> 'to')::date))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
