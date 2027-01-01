-- DRY RUN of 20261231150000_what_the_test_papers_found. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For everybody with a money history of the last 30 days, or that the papers rule asks now: the rule's answer (papers_history_ok) and
--    the one list (still_needed). For everybody: who the ask-again job would ask, and which links would close by themselves.
-- 2. The migration is put in, inside this transaction, and the same is read again.
-- 3. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back in the error
--    text. People are 6 letters of a hash. All of this only reads: nothing is sent.
-- "rows"            EVERYONE whose rule answer or row changes, with why: "two" = a send with two accounts of one name, "pair" = a list with
--                   two numbers on it, "middle" = photos that start in the middle of the list, "pages" = the last pages are missing,
--                   "no_rows" = a page without its list. LOOK AT EACH ONE that goes from done to not done, and at each "pair".
-- "no_longer_done"  how many of them were done and are not. Only "two", "pair" and "middle" can do that.
-- "becomes_done"    how many are done now and were not: a later file with the number of one of two accounts goes with that account.
-- "other_changes"   must be 0: a row that changes for none of these reasons.
-- "pair_alone"      people who are done, with a list that shows two numbers. Not changed here: is it one account and its card, or two?
-- "would_write"     links the ask-again job would ask about after, and would not have before. 0, or only people from "rows".
-- "now_clean" / "not_clean_any_more"  links that would close by themselves after and not before, and the other way round. Sends nothing.
-- "ms"              how long papers_history_ok took for all these people, before and after.
do $do$
declare
  who record;
  v_ids uuid[];
  v_r jsonb[] := array['{}'::jsonb, '{}'::jsonb];
  v_ask jsonb[] := array[null::jsonb, null::jsonb];
  v_clean jsonb[] := array[null::jsonb, null::jsonb];
  v_ms numeric[] := array[0, 0]::numeric[];
  v_one jsonb;
  v_ok boolean;
  v_t timestamptz;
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
  for n in 1 .. 2 loop
    if n = 2 then
      execute $mig$
PASTE_THE_MIGRATION_HERE
      $mig$;
    end if;
    for who in select unnest(v_ids) as u loop
      v_t := clock_timestamp();
      v_ok := app_private.papers_history_ok(who.u);
      v_ms[n] := v_ms[n] + extract(epoch from clock_timestamp() - v_t) * 1000;
      v_r[n] := v_r[n] || jsonb_build_object(who.u::text, jsonb_build_object('ok', v_ok, 'papers', app_private.still_needed(who.u) -> 'papers'));
    end loop;
    v_ask[n] := coalesce(app_private.links_ask_missing(true) -> 'would', '[]');
    if to_regprocedure('app_private.links_mark_themselves(boolean)') is not null then
      execute $q$select coalesce(jsonb_agg(m ->> 'link'), '[]') from jsonb_array_elements(app_private.links_mark_themselves(true) -> 'marks') m where m ->> 'mark' = 'clean'$q$ into v_one;
      v_clean[n] := v_one;
    end if;
  end loop;
  with pairs as (
    -- by place in the list: the bill and the medical bill share an id
    select b.key as u, x.p ->> 'id' as id, x.p as was, v_r[2] -> b.key -> 'papers' -> (x.o::int - 1) as now_is
      from jsonb_each(v_r[1]) b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.value -> 'papers') = 'array' then b.value -> 'papers' else '[]'::jsonb end) with ordinality x(p, o)
  ), changed as (
    select b.key as u, b.value -> 'ok' as ok_was, v_r[2] -> b.key -> 'ok' as ok_now, h.was, h.now_is,
           (select coalesce(bool_or(p.was is distinct from p.now_is), false) from pairs p where p.u = b.key and p.id is distinct from 'papers_history') as another
      from jsonb_each(v_r[1]) b left join pairs h on h.u = b.key and h.id = 'papers_history'
     where b.value is distinct from v_r[2] -> b.key
  ), why as (
    select c.*, array_remove(array[
        case when exists (select 1 from app_private.history_files(c.u::uuid) f where f.apart) or c.now_is -> 'saw' ? 'accounts' then 'two' end,
        case when exists (select 1 from app_private.history_files(c.u::uuid) f where f.last4 like '%+%') then 'pair' end,
        case when exists (select 1 from app_private.history_files(c.u::uuid) f where f.list_top = 'not_shown') then 'middle' end,
        case when c.now_is -> 'saw' ->> 'cut' = 'pages' then 'pages' end,
        case when c.now_is -> 'saw' ->> 'why' = 'no_rows' then 'no_rows' end], null) as why
      from changed c
  )
  select jsonb_build_object(
    'people', coalesce(cardinality(v_ids), 0),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(w.u), 6), 'why', w.why, 'done', jsonb_build_array(w.ok_was, w.ok_now),
         'missing', jsonb_build_array(w.was -> 'missing', w.now_is -> 'missing'), 'saw', jsonb_build_array(w.was -> 'saw', (w.now_is -> 'saw') - 'account_days'),
         'files', (select jsonb_agg(jsonb_build_object('kind', f.kind, 'from', f.day_from, 'to', f.day_to, 'sent', f.sent, 'apart', f.apart, 'top', f.list_top) order by f.sent) from app_private.history_files(w.u::uuid) f where f.day_from is not null)) order by w.u), '[]') from why w),
    'no_longer_done', (select count(*) from changed c where c.ok_was = 'true' and c.ok_now is distinct from 'true'::jsonb),
    'becomes_done', (select count(*) from changed c where c.ok_was is distinct from 'true'::jsonb and c.ok_now = 'true'),
    'other_changes', (select count(*) from why w where w.another or cardinality(w.why) = 0
        -- pages and no_rows alone only change what the row says
        or (not w.why && array['two', 'pair', 'middle'] and (w.ok_was is distinct from w.ok_now
            or w.was - 'saw' is distinct from w.now_is - 'saw' or coalesce(w.was -> 'saw', '{}') - '{to,cut,why}'::text[] is distinct from coalesce(w.now_is -> 'saw', '{}') - '{to,cut,why}'::text[]))),
    'pair_alone', (select coalesce(jsonb_agg(left(md5(b.key), 6)), '[]') from jsonb_each(v_r[2]) b where b.value -> 'ok' = 'true' and exists (select 1 from app_private.history_files(b.key::uuid) f where f.last4 like '%+%')),
    'would_write', (select count(*) from jsonb_array_elements(v_ask[2]) a where not v_ask[1] @> jsonb_build_array(jsonb_build_object('id', a -> 'id'))),
    'now_clean', (select count(*) from jsonb_array_elements(v_clean[2]) c where not v_clean[1] @> jsonb_build_array(c)),
    'not_clean_any_more', (select count(*) from jsonb_array_elements(v_clean[1]) c where not v_clean[2] @> jsonb_build_array(c)),
    'ms', jsonb_build_array(round(v_ms[1]), round(v_ms[2])))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
