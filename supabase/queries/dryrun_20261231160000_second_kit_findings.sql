-- DRY RUN of 20261231160000_second_kit_findings. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For everybody who sent a paper in the last 30 days, or that the papers rule asks now: the rule's answer about the payslips
--    (paper_slips_full) and the one list (still_needed). For everybody: who the ask-again job would ask, and which links would close.
-- 2. The migration is put in, inside this transaction, and the same is read again.
-- 3. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back in the error
--    text. People are 6 letters of a hash. All of this only reads: nothing is sent.
-- "rows"            EVERYONE whose row changes, before and after, with why: "employers" = payslips of two or more employers, "want" = another
--                   half is named now, "low_res" = the reader said the picture has a low resolution.
-- "done_moved"      must be 0: what is enough does not change.
-- "other_changes"   must be 0: a change for none of these reasons, or another half named for somebody with one employer.
-- "would_write"     must be 0. "now_clean", "not_clean_any_more" must be 0.
-- "ms"              how long paper_slips_full took for all these people, before and after.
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
     and (exists (select 1 from public.income_documents i where i.user_id = u.id and i.created_at > now() - interval '30 days')
          or exists (select 1 from public.document_scans s where s.user_id = u.id and s.origin = 'proof_request' and s.created_at > now() - interval '30 days')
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
      v_ok := app_private.paper_slips_full(who.u);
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
    select b.key as u, x.p ->> 'id' as id, x.p as was, v_r[2] -> b.key -> 'papers' -> (x.o::int - 1) as now_is, b.value -> 'ok' is distinct from v_r[2] -> b.key -> 'ok' as ok_moved
      from jsonb_each(v_r[1]) b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.value -> 'papers') = 'array' then b.value -> 'papers' else '[]'::jsonb end) with ordinality x(p, o)
  ), changed as (
    select p.*, (select count(distinct h.employer) from app_private.payslips_held(p.u::uuid) h where h.employer <> '') as names,
           array_remove(array[case when p.now_is -> 'saw' ? 'employers' then 'employers' end, case when p.was -> 'want' is distinct from p.now_is -> 'want' then 'want' end,
                              case when p.now_is -> 'saw' ->> 'why' = 'low_res' then 'low_res' end], null) as why
      from pairs p where p.was is distinct from p.now_is
  )
  select jsonb_build_object(
    'people', coalesce(cardinality(v_ids), 0),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(c.u), 6), 'paper', c.id, 'why', c.why, 'code', c.now_is -> 'code', 'saw', jsonb_build_array(c.was -> 'saw', c.now_is -> 'saw'),
         'want', jsonb_build_array(c.was -> 'want', c.now_is -> 'want')) order by c.u), '[]') from changed c),
    'done_moved', (select count(*) from pairs p where p.ok_moved or p.was -> 'done' is distinct from p.now_is -> 'done' or p.was -> 'state' is distinct from p.now_is -> 'state'),
    'other_changes', (select count(*) from changed c where cardinality(c.why) = 0 or ('want' = any(c.why) and c.names < 2)
        or c.was - '{saw,want}'::text[] is distinct from c.now_is - '{saw,want}'::text[]
        or coalesce(c.was -> 'saw', '{}') - 'why' is distinct from coalesce(c.now_is -> 'saw', '{}') - '{why,employers,employer_slips}'::text[]),
    'would_write', (select count(*) from jsonb_array_elements(v_ask[2]) a where not v_ask[1] @> jsonb_build_array(jsonb_build_object('id', a -> 'id'))),
    'now_clean', (select count(*) from jsonb_array_elements(v_clean[2]) c where not v_clean[1] @> jsonb_build_array(c)),
    'not_clean_any_more', (select count(*) from jsonb_array_elements(v_clean[1]) c where not v_clean[2] @> jsonb_build_array(c)),
    'ms', jsonb_build_array(round(v_ms[1]), round(v_ms[2])))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
