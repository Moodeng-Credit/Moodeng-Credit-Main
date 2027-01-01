-- DRY RUN of 20261231140000_saw_list_top. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement. The last line raises an error on purpose:
-- everything is rolled back (the migration too) and the answer comes back in the error text. It only reads: nothing is sent.
-- For everybody with a money history of the last 30 days: the one list (still_needed) and the loan form's rows (paper_states) before and after.
-- "with_top"       rows whose "saw" now has top or as_of. 0 until papers are read by the new reader.
-- "other_changes"  must be 0: anything else.
do $do$
declare
  who record;
  v_r jsonb[] := array['{}'::jsonb, '{}'::jsonb];
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  for n in 1 .. 2 loop
    if n = 2 then
      execute $mig$
PASTE_THE_MIGRATION_HERE
      $mig$;
    end if;
    for who in select u.id from public.users u where not coalesce(u.is_test, false) and u.market is distinct from 'ID'
                  and (exists (select 1 from public.income_documents i where i.user_id = u.id and i.doc_type in ('gcash_history', 'maya_history', 'bank_statement') and i.created_at > now() - interval '30 days')
                       or exists (select 1 from public.document_scans s where s.user_id = u.id and s.origin = 'proof_request' and s.created_at > now() - interval '30 days')) loop
      v_r[n] := v_r[n] || jsonb_build_object(who.id::text, coalesce(app_private.paper_states(who.id, ''), '[]') || coalesce(app_private.still_needed(who.id) -> 'papers', '[]'));
    end loop;
  end loop;
  with pairs as (
    select x.p as was, v_r[2] -> b.key -> (x.o::int - 1) as now_is from jsonb_each(v_r[1]) b cross join lateral jsonb_array_elements(b.value) with ordinality x(p, o)
  )
  select jsonb_build_object('people', (select count(*) from jsonb_object_keys(v_r[1])), 'rows', count(*),
    'with_top', count(*) filter (where now_is -> 'saw' ?| array['top', 'as_of']),
    'other_changes', count(*) filter (where was is distinct from now_is
       and (was - 'saw' is distinct from now_is - 'saw' or coalesce(nullif(was -> 'saw', 'null'), '{}') is distinct from coalesce(nullif(now_is -> 'saw', 'null'), '{}') - '{top,as_of}'::text[])))
    into v_out from pairs;
  raise exception 'DRYRUN %', v_out;
end
$do$;
