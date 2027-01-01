-- DRY RUN of 20261231030000_history_window_app. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For everybody the papers rule asks, or with a money history lately, public.my_papers_for is read as each of them gets it ($15, one month).
-- 2. The migration is put in, inside this transaction, and the same is read again.
-- 3. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back in the error
--    text. my_papers_for only reads: nothing is sent.
-- "other_changes"   must be 0: people whose answer differs in anything else than "app" in the window of their history.
-- "odd_values"      must be 0: an "app" that is none of the fixed ids.
-- "windows"         people who get a window, "apps" how many of them by app; "none" = no name for it.
-- "none_why"        those without one: a paper in another name, a bank we have no name for, a bank no page prints (only a guess).
-- "slowest_ms"      the slowest answer before and after.
do $do$
declare
  r record;
  v_ids uuid[];
  v_one jsonb;
  v_t timestamptz;
  v_ms0 numeric := 0;
  v_ms1 numeric := 0;
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select array_agg(u.id order by u.id) into v_ids
    from public.users u
   where not coalesce(u.is_test, false) and u.market is distinct from 'ID' and coalesce(u.loan_access_status::text, '') <> 'rejected'
     and (exists (select 1 from public.income_documents i where i.user_id = u.id and i.doc_type in ('gcash_history', 'maya_history', 'bank_statement') and i.created_at > now() - interval '30 days')
          or exists (select 1 from public.document_scans s where s.user_id = u.id and s.origin = 'proof_request' and s.doc_type in ('gcash_history', 'maya_history', 'bank_statement') and s.created_at > now() - interval '30 days')
          or exists (select 1 from public.loan_request_drafts d where d.user_id = u.id and d.sent_at is null and d.updated_at > now() - interval '14 days'));
  for r in select unnest(v_ids) as u loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', r.u, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', r.u::text, true);
    v_t := clock_timestamp();
    v_before := v_before || jsonb_build_object(r.u::text, public.my_papers_for('', 15));
    v_ms0 := greatest(v_ms0, extract(epoch from clock_timestamp() - v_t) * 1000);
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);

  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;

  for r in select unnest(v_ids) as u loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', r.u, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', r.u::text, true);
    v_t := clock_timestamp();
    v_after := v_after || jsonb_build_object(r.u::text, public.my_papers_for('', 15));
    v_ms1 := greatest(v_ms1, extract(epoch from clock_timestamp() - v_t) * 1000);
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);

  with w as (
    select a.key as u, x.p -> 'window' as win, app_private.history_month_seen(a.key::uuid) ->> 'account' as account
      from jsonb_each(v_after) a cross join lateral jsonb_array_elements(case when jsonb_typeof(a.value -> 'papers') = 'array' then a.value -> 'papers' else '[]'::jsonb end) x(p)
     where x.p ->> 'id' = 'papers_history' and jsonb_typeof(x.p -> 'window') = 'object'
  )
  select jsonb_build_object(
    'people', coalesce(cardinality(v_ids), 0),
    'with_papers', (select count(*) from jsonb_each(v_before) b where jsonb_typeof(b.value -> 'papers') = 'array'),
    'other_changes', (select count(*) from jsonb_each(v_before) b
       where b.value is distinct from case when jsonb_typeof(v_after -> b.key -> 'papers') = 'array' then jsonb_set(v_after -> b.key, '{papers}',
         coalesce((select jsonb_agg(case when jsonb_typeof(x.p -> 'window') = 'object' then jsonb_set(x.p, '{window}', (x.p -> 'window') - 'app') else x.p end order by x.o)
                     from jsonb_array_elements(v_after -> b.key -> 'papers') with ordinality x(p, o)), '[]'::jsonb)) else v_after -> b.key end),
    'odd_values', (select count(*) from w where w.win ? 'app' and w.win ->> 'app' not in ('gcash', 'maya', 'bpi', 'bdo', 'unionbank', 'landbank', 'gotyme', 'cimb', 'maribank', 'metrobank', 'securitybank')),
    'windows', (select count(*) from w),
    'apps', (select coalesce(jsonb_object_agg(g.app, g.n), '{}'::jsonb) from (select coalesce(w.win ->> 'app', 'none') as app, count(*) as n from w group by 1) g),
    'none_why', (select coalesce(jsonb_object_agg(g.why, g.n), '{}'::jsonb) from (select case when w.account like '% other name' then 'other_name' when w.account like 'bank %' then 'no_name_for_it' else 'only_a_guess' end as why, count(*) as n
                                                                                    from w where not w.win ? 'app' group by 1) g),
    'slowest_ms', jsonb_build_array(round(v_ms0), round(v_ms1)))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
