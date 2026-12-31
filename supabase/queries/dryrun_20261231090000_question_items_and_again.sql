-- DRY RUN of 20261231090000_question_items_and_again. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For everybody with a question on a file asked lately: the loan form's list (public.my_papers_for, $15), Home (public.my_paper_questions) and
--    Documents (public.get_my_income_document) are read as each of them gets it.
-- 2. The migration is put in, inside this transaction, and the same is read again.
-- 3. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back in the error text.
-- "other_changes"   must all be 0: people whose answer differs in anything else than "again" and "items".
-- "again"           people who are told that nothing has to be sent again, by place.
-- "items"           questions that carry a list now. 0 until kyc-cross-check is uploaded: only new questions have one.
-- "old_words"       open questions with the longer words, by kind. They stay as they were asked. "slowest_ms" before and after.
do $do$
declare
  who record;
  v_step int;
  v_ids uuid[];
  v_t timestamptz;
  v_ms numeric[] := array[0, 0];
  v_all jsonb[] := array['{}'::jsonb, '{}'::jsonb];
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select array_agg(distinct i.user_id) into v_ids from public.income_documents i join public.users u on u.id = i.user_id
   where not coalesce(u.is_test, false) and coalesce(u.loan_access_status::text, '') <> 'rejected' and jsonb_typeof(i.questions) = 'array' and greatest(i.created_at, i.questions_asked_at) > now() - interval '15 days';
  for v_step in 1..2 loop
    if v_step = 2 then
      execute $mig$
PASTE_THE_MIGRATION_HERE
      $mig$;
    end if;
    for who in select unnest(v_ids) as u loop
      perform set_config('request.jwt.claims', jsonb_build_object('sub', who.u, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', who.u::text, true);
      v_t := clock_timestamp();
      v_all[v_step] := v_all[v_step] || jsonb_build_object('form ' || who.u, public.my_papers_for('', 15), 'home ' || who.u, public.my_paper_questions(),
        'documents ' || who.u, (select to_jsonb(g) from public.get_my_income_document() g));
      v_ms[v_step] := greatest(v_ms[v_step], extract(epoch from clock_timestamp() - v_t) * 1000);
    end loop;
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  end loop;

  with x as (
    select split_part(b.key, ' ', 1) as place, b.value as before, v_all[2] -> b.key as after from jsonb_each(v_all[1]) b
  ), y as (
    -- "again" and "items" are never in an answer from before, so they come out as text
    select x.*, regexp_replace(regexp_replace(x.after::text, '"again": true, |, "again": true', '', 'g'), '"items": \[[^\]]*\], |, "items": \[[^\]]*\]', '', 'g')::jsonb as same from x
  )
  select jsonb_build_object(
    'people', coalesce(cardinality(v_ids), 0),
    'other_changes', (select jsonb_object_agg(g.place, g.n) from (select y.place, count(*) filter (where coalesce(y.same, 'null') is distinct from coalesce(y.before, 'null')) as n from y group by y.place) g),
    'again', (select jsonb_object_agg(g.place, g.n) from (select y.place, count(*) filter (where y.after::text like '%"again": true%') as n from y group by y.place) g),
    'items', (select count(*) from y where y.after::text like '%"items": [%'),
    'old_words', (select coalesce(jsonb_object_agg(g.k, g.n), '{}'::jsonb) from (
       select regexp_replace(q ->> 'id', '^r[0-9]+_', '') as k, count(*) as n from public.income_documents d cross join lateral jsonb_array_elements(case when jsonb_typeof(d.questions) = 'array' then d.questions else '[]'::jsonb end) q
        where d.user_id = any(v_ids) and greatest(d.created_at, d.questions_asked_at) > now() - interval '15 days'
          and q ->> 'en' ~ 'why did you send this paper|or whose is it|when is the last payment|or is it paid off|If they are loans|If it is a loan|the lowest and the highest|daily, weekly or monthly|how often are they paid|and are they OK with helping|when did it last come in|type “only me”|and what was it for|Where does your employer send your pay first|Which loans are these'
          and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.answers) = 'array' then d.answers else '[]'::jsonb end) a where a ->> 'id' = q ->> 'id')
        group by 1) g),
    'slowest_ms', jsonb_build_array(round(v_ms[1]), round(v_ms[2])))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
