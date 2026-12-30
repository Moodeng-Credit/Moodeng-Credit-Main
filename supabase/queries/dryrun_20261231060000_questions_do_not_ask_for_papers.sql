-- DRY RUN of 20261231060000_questions_do_not_ask_for_papers. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For everybody with a question on a file, a money history or an unsent request lately: the loan form's list (public.my_papers_for, $15),
--    the ONE list (public.still_needed_for) and the sentence about half a month are read.
-- 2. The migration is put in, inside this transaction, and the same is read again.
-- 3. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back in the error
--    text. Nothing is sent.
-- "other_changes"   must be 0: people whose form differs in anything else than "as" and the questions.
-- "ask_changes"     must be 0: rows whose questions differ in anything else than "optional", their order and the ones that moved.
-- "list_changes", "half_changes"   must be 0.
-- "not_shown"       open questions that are no longer shown, by kind. "for_team": the sends that carry them for the team now.
-- "optional"        open p1 / p2 on the form that no longer stop a request. "freed": people whose form was stopped by nothing else.
-- "as"              how the histories on a card were sent; "none" = not known. "slowest_ms" before and after.
do $do$
declare
  who record;
  v_ids uuid[];
  v_t timestamptz;
  v_ms0 numeric := 0;
  v_ms1 numeric := 0;
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_list0 jsonb := '{}'::jsonb;
  v_list1 jsonb := '{}'::jsonb;
  v_half0 jsonb := '{}'::jsonb;
  v_half1 jsonb := '{}'::jsonb;
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select array_agg(u.id order by u.id) into v_ids
    from public.users u
   where not coalesce(u.is_test, false) and coalesce(u.loan_access_status::text, '') <> 'rejected'
     and (exists (select 1 from public.income_documents i where i.user_id = u.id and i.created_at > now() - interval '30 days'
                   and (jsonb_typeof(i.questions) = 'array' or i.doc_type in ('gcash_history', 'maya_history', 'bank_statement')))
          or exists (select 1 from public.loan_request_drafts d where d.user_id = u.id and d.sent_at is null and d.updated_at > now() - interval '14 days'));
  for who in select unnest(v_ids) as u loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', who.u, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', who.u::text, true);
    v_t := clock_timestamp();
    v_before := v_before || jsonb_build_object(who.u::text, public.my_papers_for('', 15));
    v_ms0 := greatest(v_ms0, extract(epoch from clock_timestamp() - v_t) * 1000);
    v_list0 := v_list0 || jsonb_build_object(who.u::text, public.still_needed_for(who.u));
    v_half0 := v_half0 || jsonb_build_object(who.u::text, app_private.payslip_half_words(who.u));
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);

  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;

  for who in select unnest(v_ids) as u loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', who.u, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', who.u::text, true);
    v_t := clock_timestamp();
    v_after := v_after || jsonb_build_object(who.u::text, public.my_papers_for('', 15));
    v_ms1 := greatest(v_ms1, extract(epoch from clock_timestamp() - v_t) * 1000);
    v_list1 := v_list1 || jsonb_build_object(who.u::text, public.still_needed_for(who.u));
    v_half1 := v_half1 || jsonb_build_object(who.u::text, app_private.payslip_half_words(who.u));
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);

  with rows_ as (
    select s.side, s.u, x.o, x.p from (select 'before' as side, b.key as u, b.value as v from jsonb_each(v_before) b union all select 'after', a.key, a.value from jsonb_each(v_after) a) s
     cross join lateral jsonb_array_elements(case when jsonb_typeof(s.v -> 'papers') = 'array' then s.v -> 'papers' else '[]'::jsonb end) with ordinality x(p, o)
  ), plain as (
    -- the row without its questions and without "as"
    select r.side, r.u, r.o, r.p - '{ask,saw,window}'::text[] || jsonb_strip_nulls(jsonb_build_object(
             'saw', case when jsonb_typeof(r.p -> 'saw') = 'object' then nullif((r.p -> 'saw') - 'as', '{}'::jsonb) end,
             'window', case when jsonb_typeof(r.p -> 'window') = 'object' then (r.p -> 'window') - 'as' end)) as p from rows_ r
  ), open_ as (
    select r.side, r.u, r.o, q ->> 'id' as id, q ->> 'kind' as kind, q ->> 'q' as words, coalesce(q ->> 'optional' = 'true', false) as optional,
           exists (select 1 from public.income_documents d cross join lateral jsonb_array_elements(case when jsonb_typeof(d.checks) = 'array' then d.checks else '[]'::jsonb end) c
                    cross join lateral jsonb_array_elements(case when jsonb_typeof(c -> 'was') = 'array' then c -> 'was' else '[]'::jsonb end) w
                    where d.id::text = r.p -> 'ask' ->> 'doc' and c ->> 'key' = 'paper_wanted' and w ->> 'id' = q ->> 'id') as moved
      from rows_ r cross join lateral jsonb_array_elements(case when jsonb_typeof(r.p -> 'ask' -> 'open') = 'array' then r.p -> 'ask' -> 'open' else '[]'::jsonb end) q
  ), was as (
    select d.id, w ->> 'id' as qid from public.income_documents d cross join lateral jsonb_array_elements(case when jsonb_typeof(d.checks) = 'array' then d.checks else '[]'::jsonb end) c
     cross join lateral jsonb_array_elements(case when jsonb_typeof(c -> 'was') = 'array' then c -> 'was' else '[]'::jsonb end) w where c ->> 'key' = 'paper_wanted'
  )
  select jsonb_build_object(
    'people', coalesce(cardinality(v_ids), 0),
    'other_changes', (select count(distinct coalesce(b.u, a.u)) from (select * from plain where side = 'before') b full join (select * from plain where side = 'after') a on a.u = b.u and a.o = b.o where a.p is distinct from b.p)
                     + (select count(*) from jsonb_each(v_before) b where b.value - 'papers' is distinct from (v_after -> b.key) - 'papers'),
    'ask_changes', (select count(*) from (select * from open_ where side = 'before' and not moved) b full join (select * from open_ where side = 'after') a on a.u = b.u and a.o = b.o and a.id = b.id
                     where a.id is null or b.id is null or a.words is distinct from b.words or a.kind is distinct from b.kind),
    'list_changes', (select count(*) from jsonb_each(v_list0) l where l.value is distinct from v_list1 -> l.key),
    'half_changes', (select count(*) from jsonb_each(v_half0) l where l.value is distinct from v_half1 -> l.key),
    'not_shown', (select coalesce(jsonb_object_agg(g.qid, g.n), '{}'::jsonb) from (select qid, count(*) as n from was group by 1) g),
    'for_team', (select count(distinct id) from was),
    'optional', (select count(*) from open_ where side = 'after' and optional),
    'freed', (select count(*) from (select u from open_ where side = 'before' group by u) b where not exists (select 1 from open_ a where a.side = 'after' and a.u = b.u and not a.optional)
               and not exists (select 1 from rows_ x where x.side = 'after' and x.u = b.u and x.p ->> 'state' not in ('done', 'waiting_team'))),
    'as', (select coalesce(jsonb_object_agg(g.k, g.n), '{}'::jsonb) from (select coalesce(r.p -> 'saw' ->> 'as', r.p -> 'window' ->> 'as', 'none') as k, count(*) as n from rows_ r
             where r.side = 'after' and r.p ->> 'id' = 'papers_history' and r.p ->> 'state' <> 'done' and (r.p ? 'window' or r.p ? 'saw') group by 1) g),
    'slowest_ms', jsonb_build_array(round(v_ms0), round(v_ms1)))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
