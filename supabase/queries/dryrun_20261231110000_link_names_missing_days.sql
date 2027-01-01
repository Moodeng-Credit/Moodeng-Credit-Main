-- DRY RUN of 20261231110000_link_names_missing_days. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. Every proof link that is sent in, or was asked again in the last 30 days: what paper_link_state says for each paper of it and what
--    link_mark says. For its owner: the one list (still_needed) and where they stand (person_stage). For everybody: who the ask-again job
--    would ask (links_ask_missing, dry) and which links would close by themselves (links_mark_themselves, dry).
-- 2. The migration is put in, inside this transaction, and the same is read again.
-- 3. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back in the error
--    text. Links and people are 6 letters of a hash. All of this only reads: nothing is sent.
-- "changed"         each link whose state or mark changes: before and after. "asks" = the job would now ask about it.
-- "would_write"     MUST BE 0: links the job would ask about after, and would not have before.
-- "left_to_a_person" the links that got app_ask_skip in this file, so that "would_write" is 0. They are in a person's queue now, and stay there.
-- "now_clean"       links that would close by themselves after and not before. LOOK AT EACH ONE: closing one sends nothing, but a request that
--                   was held for that paper can go on.
-- "stage_changes"   where the person stands (blocker). LOOK AT EACH ONE that becomes "wrong_paper": their Home card and the check on quiet
--                   applications go by it, and that check can write to them.
-- "saw_added"       rows that only got "saw" (what we saw on the paper) more than before.
-- "other_changes"   must be 0: anything in the lists that is not state, code, days, saw or wait of a row whose link changed, or "saw".
do $do$
declare
  who record;
  v_links uuid[];
  v_people uuid[];
  v_papers text[] := '{papers_history,papers_payslips,papers_pay_lands,papers_bill,papers_electric,papers_gscore}';
  v_free text[] := '{state,code,days,saw,wait}';
  v_l jsonb[] := array['{}'::jsonb, '{}'::jsonb];
  v_p jsonb[] := array['{}'::jsonb, '{}'::jsonb];
  v_s jsonb[] := array['{}'::jsonb, '{}'::jsonb];
  v_ask jsonb[] := array[null::jsonb, null::jsonb];
  v_clean jsonb[] := array[null::jsonb, null::jsonb];
  v_skip jsonb;
  v_one jsonb;
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select array_agg(q.id order by q.id), array_agg(distinct q.user_id) into v_links, v_people
    from public.proof_requests q join public.users u on u.id = q.user_id
   where not coalesce(u.is_test, false)
     and (q.status = 'submitted' or (q.review = 'ask_again' and q.reviewed_at > now() - interval '30 days'));
  select coalesce(jsonb_object_agg(q.id, q.app_ask_skip), '{}') into v_skip from public.proof_requests q where q.id = any(v_links);

  for n in 1 .. 2 loop
    if n = 2 then
      execute $mig$
PASTE_THE_MIGRATION_HERE
      $mig$;
    end if;
    for who in select q.id, q.user_id from public.proof_requests q where q.id = any(v_links) loop
      v_l[n] := v_l[n] || jsonb_build_object(who.id::text, jsonb_build_object('mark', app_private.link_mark(who.id), 'states',
        (select jsonb_object_agg(p, app_private.paper_link_state(who.user_id, p) - 'sent') from unnest(v_papers) p
          where exists (select 1 from public.proof_requests q cross join lateral jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) i
                         where q.id = who.id and i ->> 'id' = any(app_private.paper_link_items(p))))));
    end loop;
    for who in select unnest(v_people) as u loop
      v_p[n] := v_p[n] || jsonb_build_object(who.u::text, app_private.still_needed(who.u));
      if to_regprocedure('app_private.person_stage(uuid)') is not null then
        execute 'select to_jsonb(x) from (select app_private.person_stage($1) as s) x' into v_one using who.u;
        v_s[n] := v_s[n] || jsonb_build_object(who.u::text, coalesce(v_one -> 's' ->> 'blocker', '-'));
      end if;
    end loop;
    v_ask[n] := coalesce(app_private.links_ask_missing(true) -> 'would', '[]');
    if to_regprocedure('app_private.links_mark_themselves(boolean)') is not null then
      execute $q$select coalesce(jsonb_agg(m ->> 'link'), '[]') from jsonb_array_elements(app_private.links_mark_themselves(true) -> 'marks') m where m ->> 'mark' = 'clean'$q$ into v_one;
      v_clean[n] := v_one;
    end if;
  end loop;

  with links as (
    select b.key as id, b.value as was, v_l[2] -> b.key as now_is, q.user_id, b.value is distinct from v_l[2] -> b.key as moved
      from jsonb_each(v_l[1]) b join public.proof_requests q on q.id = b.key::uuid
  ), pairs as (
    -- by place in the list: the bill and the medical bill share an id
    select b.key as u, x.p as was, v_p[2] -> b.key -> 'papers' -> (x.o::int - 1) as now_is
      from jsonb_each(v_p[1]) b cross join lateral jsonb_array_elements(b.value -> 'papers') with ordinality x(p, o)
  )
  select jsonb_build_object(
    'links', coalesce(cardinality(v_links), 0), 'people', coalesce(cardinality(v_people), 0),
    'changed', (select coalesce(jsonb_agg(jsonb_build_object('link', left(md5(l.id), 6), 'person', left(md5(l.user_id::text), 6),
        'states', (select jsonb_object_agg(s.key, jsonb_build_array(s.value, l.now_is -> 'states' -> s.key)) from jsonb_each(case when jsonb_typeof(l.was -> 'states') = 'object' then l.was -> 'states' else '{}'::jsonb end) s where s.value is distinct from l.now_is -> 'states' -> s.key),
        'mark', jsonb_build_array(l.was -> 'mark' ->> 'mark', l.now_is -> 'mark' ->> 'mark', l.now_is -> 'mark' ->> 'code'),
        'asks', v_ask[2] @> jsonb_build_array(jsonb_build_object('id', l.id)))), '[]') from links l where l.moved),
    'would_write', (select count(*) from jsonb_array_elements(v_ask[2]) a where not v_ask[1] @> jsonb_build_array(jsonb_build_object('id', a -> 'id'))),
    'would_ask_before_and_after', jsonb_build_array(jsonb_array_length(v_ask[1]), jsonb_array_length(v_ask[2])),
    'left_to_a_person', (select coalesce(jsonb_agg(left(md5(q.id::text), 6)), '[]') from public.proof_requests q where q.id = any(v_links) and to_jsonb(q.app_ask_skip) is distinct from nullif(v_skip -> q.id::text, 'null')),
    'now_clean', (select count(*) from jsonb_array_elements(v_clean[2]) c where not v_clean[1] @> jsonb_build_array(c)),
    'now_clean_links', (select coalesce(jsonb_agg(left(md5(l.id), 6)), '[]') from links l where l.was -> 'mark' ->> 'mark' is distinct from 'clean' and l.now_is -> 'mark' ->> 'mark' = 'clean'),
    'stage_changes', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(s.key), 6), 'blocker', jsonb_build_array(s.value, v_s[2] -> s.key))), '[]') from jsonb_each(v_s[1]) s where s.value is distinct from v_s[2] -> s.key),
    'saw_added', (select count(*) from pairs p where p.was is distinct from p.now_is and p.was - 'saw' = p.now_is - 'saw'),
    'other_changes', (select count(*) from pairs p where p.was is distinct from p.now_is and p.was - 'saw' is distinct from p.now_is - 'saw'
                        and not (p.was - v_free = p.now_is - v_free and exists (select 1 from links l where l.user_id::text = p.u and l.moved)))
      + (select count(*) from jsonb_each(v_p[1]) b where b.value - 'papers' is distinct from (v_p[2] -> b.key) - 'papers' or jsonb_array_length(b.value -> 'papers') <> jsonb_array_length(v_p[2] -> b.key -> 'papers')))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
