-- DRY RUN of 20261231020000_paid_often_saved. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For everybody the papers rule asks, or with a payslip lately, the one list (app_private.still_needed) is read as it is.
-- 2. The migration is put in, inside this transaction, and the same list is read again: nobody has tapped yet, so nothing may change.
-- 3. Still inside: five people we know nothing about get a tap (the two columns only, nothing is called that sends), and two people with
--    a payday answer get an older tap. Their payslips row before and after.
-- 4. The last line raises an error on purpose: everything is rolled back (the migration and the taps too) and the comparison comes back
--    in the error text. People are 6 letters of a hash.
-- "other_changes", "payslips_changed"   must be 0.
-- "tapped"            each must be ok: paid = the tap, paid_tap true, everything else on the row the same.
-- "answered_before"   each must be ok: the row did not change, the newer payday answer wins. Fewer than 2 = not that many such people.
-- "user_triggers"     every trigger on users that runs on ANY update, as it is on live: compare with the pull request.
do $do$
declare
  r record;
  v_ids uuid[];
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_is jsonb;
  v_word text;
  v_n int := 0;
  v_tapped jsonb := '[]'::jsonb;
  v_older jsonb := '[]'::jsonb;
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select array_agg(u.id order by u.id) into v_ids
    from public.users u
   where not coalesce(u.is_test, false) and u.market is distinct from 'ID' and coalesce(u.loan_access_status::text, '') <> 'rejected'
     and (exists (select 1 from public.income_documents i where i.user_id = u.id and i.doc_type = 'payslip' and i.created_at > now() - interval '30 days')
          or exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status::text = 'Requested' and l.funded_at is null and l.created_at > now() - interval '7 days')
          or exists (select 1 from public.loan_request_drafts d where d.user_id = u.id and d.sent_at is null and d.updated_at > now() - interval '14 days'));
  for r in select unnest(v_ids) as u loop
    v_before := v_before || jsonb_build_object(r.u::text, app_private.still_needed(r.u) -> 'papers');
  end loop;

  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;

  for r in select unnest(v_ids) as u loop
    v_after := v_after || jsonb_build_object(r.u::text, app_private.still_needed(r.u) -> 'papers');
  end loop;

  for r in
    select a.key::uuid as u, x.p from jsonb_each(v_after) a cross join lateral jsonb_array_elements(case when jsonb_typeof(a.value) = 'array' then a.value else '[]'::jsonb end) x(p)
     where x.p ->> 'id' = 'papers_payslips' and x.p ->> 'label' = 'Payslips for the whole month' and not x.p ? 'paid' and not (x.p ->> 'done')::boolean
     order by md5(a.key) limit 5
  loop
    v_n := v_n + 1;
    v_word := (array['twice', 'month', 'week', 'day', 'twice'])[v_n];
    update public.users set paid_often = v_word, paid_often_at = now() where id = r.u;
    select x into v_is from jsonb_array_elements(app_private.still_needed(r.u) -> 'papers') x where x ->> 'id' = 'papers_payslips';
    v_tapped := v_tapped || jsonb_build_array(jsonb_build_object('person', left(md5(r.u::text), 6), 'tap', v_word, 'paid', v_is -> 'paid', 'paid_tap', v_is -> 'paid_tap', 'want', v_is -> 'want', 'state', jsonb_build_array(r.p -> 'state', v_is -> 'state'),
      'ok', v_is ->> 'paid' = v_word and v_is -> 'paid_tap' is not distinct from 'true'::jsonb and v_is - '{paid,paid_tap,want}'::text[] = r.p - '{paid,paid_tap,want}'::text[]));
  end loop;

  for r in
    select a.key::uuid as u, x.p from jsonb_each(v_after) a cross join lateral jsonb_array_elements(case when jsonb_typeof(a.value) = 'array' then a.value else '[]'::jsonb end) x(p)
     cross join lateral app_private.how_paid(a.key::uuid) h
     where x.p ->> 'id' = 'papers_payslips' and x.p ? 'paid' and h.answered and not h.tap
     order by md5(a.key) limit 2
  loop
    -- a tap from before every answer of theirs
    update public.users set paid_often = case when r.p ->> 'paid' = 'day' then 'week' else 'day' end, paid_often_at = timestamptz '2020-01-01' where id = r.u;
    select x into v_is from jsonb_array_elements(app_private.still_needed(r.u) -> 'papers') x where x ->> 'id' = 'papers_payslips';
    v_older := v_older || jsonb_build_array(jsonb_build_object('person', left(md5(r.u::text), 6), 'paid', jsonb_build_array(r.p -> 'paid', v_is -> 'paid'), 'ok', v_is = r.p));
  end loop;

  select jsonb_build_object(
    'people', coalesce(cardinality(v_ids), 0),
    'payslips_changed', (select count(*) from jsonb_each(v_before) b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.value) = 'array' then b.value else '[]'::jsonb end) with ordinality x(p, o)
                          where x.p ->> 'id' = 'papers_payslips' and x.p is distinct from v_after -> b.key -> (x.o::int - 1)),
    'other_changes', (select count(*) from jsonb_each(v_before) b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.value) = 'array' then b.value else '[]'::jsonb end) with ordinality x(p, o)
                       where x.p ->> 'id' <> 'papers_payslips' and x.p is distinct from v_after -> b.key -> (x.o::int - 1))
      + (select count(*) from jsonb_each(v_before) b where jsonb_typeof(b.value) = 'array' and jsonb_array_length(b.value) is distinct from jsonb_array_length(v_after -> b.key)),
    'tapped', v_tapped,
    'answered_before', v_older,
    -- tgtype 16 = on update; tgattr empty = whatever column
    'user_triggers', (select jsonb_agg(t.tgname order by t.tgname) from pg_trigger t where t.tgrelid = 'public.users'::regclass and not t.tgisinternal and t.tgenabled <> 'D' and (t.tgtype & 16) > 0 and cardinality(t.tgattr::int2[]) = 0))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
