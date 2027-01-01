-- DRY RUN of 20261231050000_history_ask_follows_rule. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For everybody with a money history of the last 30 days, or that the papers rule asks now, the one list (still_needed), the answer of the
--    rule (papers_history_ok) and the month we ask for (history_month_seen) are read as they are.
-- 2. The migration is put in, inside this transaction, and the same is read again.
-- 3. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back in the error
--    text. People are 6 letters of a hash. All of this only reads: nothing is sent.
-- "becomes_done"    who is done now and was not: the newest day shown, the day of the newest send, the days of that month and of two months.
--                   Only the 14 days in history_until can do that. LOOK AT EACH ONE.
-- "no_longer_done"  must be 0.  "fewer_days" must be 0: people whose list of days for the rule got shorter.
-- "other_changes"   must be 0: anything else than have / missing / account of a history of one month that is not done, or that row being done.
-- "asks"            the people with a history of one month that is not done: how many are asked for other days now ("moved", of those "earlier" =
--                   for days before), and for the same ("same").
-- "moved"           each of them: the month and the missing days before and after.
-- "turns_with_the_month"  the month turns: everybody who is asked for days today, with the clock on 1 January 2027 (after that day: today).
--                   "before" / "after" = whose month then ends on another day, with the functions as they were and as they are now;
--                   "after_within_14" must be 0: of those after, the ones whose newest day is at most 14 days before 1 January.
--                   The clock: inside this transaction, and undone at once, the functions that ask for the time get a copy of their own text
--                   with now() and current_date moved on.
do $do$
declare
  r record;
  v_ids uuid[];
  v_b jsonb := '{}'::jsonb;
  v_a jsonb := '{}'::jsonb;
  v_out jsonb;
  v_days int := greatest(0, date '2027-01-01' - (now() at time zone 'Asia/Manila')::date);
  v_turn0 jsonb := '{}'::jsonb;
  v_turn1 jsonb := '{}'::jsonb;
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
      'list', (select count(*) from app_private.history_days_list(r.u) l)));
  end loop;

  -- 1 January with the functions as they are
  begin
    for r in select p.oid from pg_proc p where p.pronamespace = 'app_private'::regnamespace and p.proname in ('history_month_seen', 'history_days_list', 'history_files', 'paper_link_scans_days') loop
      execute replace(replace(pg_get_functiondef(r.oid), 'now()', format('(now() + interval ''%s days'')', v_days)), 'current_date', format('(current_date + %s)', v_days));
    end loop;
    for r in select unnest(v_ids) as u loop
      v_turn0 := v_turn0 || jsonb_build_object(r.u::text, app_private.history_month_seen(r.u));
    end loop;
    raise exception 'clock back';
  exception when others then
    -- the functions are as they were again; what was read stays in the variable
    if sqlerrm <> 'clock back' then raise; end if;
  end;

  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;

  for r in select unnest(v_ids) as u loop
    v_a := v_a || jsonb_build_object(r.u::text, jsonb_build_object('papers', app_private.still_needed(r.u) -> 'papers', 'ok', app_private.papers_history_ok(r.u), 'month', app_private.history_month_seen(r.u),
      'list', (select count(*) from app_private.history_days_list(r.u) l)));
  end loop;

  -- and with the new ones
  begin
    for r in select p.oid from pg_proc p where p.pronamespace = 'app_private'::regnamespace and p.proname in ('history_month_seen', 'history_days_list', 'history_files', 'paper_link_scans_days') loop
      execute replace(replace(pg_get_functiondef(r.oid), 'now()', format('(now() + interval ''%s days'')', v_days)), 'current_date', format('(current_date + %s)', v_days));
    end loop;
    for r in select unnest(v_ids) as u loop
      v_turn1 := v_turn1 || jsonb_build_object(r.u::text, app_private.history_month_seen(r.u));
    end loop;
    raise exception 'clock back';
  exception when others then
    -- the functions are as they were again; what was read stays in the variable
    if sqlerrm <> 'clock back' then raise; end if;
  end;

  with pairs as (
    select b.key as u, x.p as was, v_a -> b.key -> 'papers' -> (x.o::int - 1) as now_is
      from jsonb_each(v_b) b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.value -> 'papers') = 'array' then b.value -> 'papers' else '[]'::jsonb end) with ordinality x(p, o)
  ), one as (
    -- no month = {} : somebody with nothing that adds up, or with no papers at all
    select p.*, case when jsonb_typeof(v_b -> p.u -> 'month') = 'object' then v_b -> p.u -> 'month' else '{}'::jsonb end as m0,
           case when jsonb_typeof(v_a -> p.u -> 'month') = 'object' then v_a -> p.u -> 'month' else '{}'::jsonb end as m1,
           case when jsonb_typeof(v_turn0 -> p.u) = 'object' then v_turn0 -> p.u else '{}'::jsonb end as t0,
           case when jsonb_typeof(v_turn1 -> p.u) = 'object' then v_turn1 -> p.u else '{}'::jsonb end as t1
      from pairs p
     where p.was ->> 'id' = 'papers_history' and coalesce(p.was ->> 'label', '') not like 'Two months%' and p.was -> 'done' is distinct from 'true'::jsonb
  ), asked as (
    select o.*, o.was -> 'missing' is distinct from o.now_is -> 'missing' as moved,
           (select max((y ->> 'to')::date) from jsonb_array_elements(case when jsonb_typeof(o.m1 -> 'seen') = 'array' then o.m1 -> 'seen' else '[]'::jsonb end) y) as newest
      from one o
     where o.now_is -> 'done' is distinct from 'true'::jsonb
       and (coalesce(o.was -> 'missing', '[]'::jsonb) <> '[]'::jsonb or coalesce(o.now_is -> 'missing', '[]'::jsonb) <> '[]'::jsonb)
  )
  select jsonb_build_object(
    'people', coalesce(cardinality(v_ids), 0),
    'becomes_done', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(b.key), 6),
         'accounts', (select jsonb_agg(jsonb_build_object('kind', e.kind, 'newest', e.newest, 'sent', e.sent, 'days_before', e.sent - e.newest)) from (
            select f.kind, max(least(coalesce(f.day_to, f.sent), f.sent)) as newest, max(f.sent) as sent from app_private.history_files(b.key::uuid) f where f.day_from is not null group by f.kind) e),
         'days_of_two_months', jsonb_build_array(b.value -> 'list', v_a -> b.key -> 'list'), 'month', case when jsonb_typeof(v_a -> b.key -> 'month') = 'object' then (v_a -> b.key -> 'month') - '{account}'::text[] end)), '[]'::jsonb)
       from jsonb_each(v_b) b where b.value -> 'ok' = 'false'::jsonb and v_a -> b.key -> 'ok' = 'true'::jsonb),
    'no_longer_done', (select count(*) from jsonb_each(v_b) b where b.value -> 'ok' = 'true'::jsonb and v_a -> b.key -> 'ok' is distinct from 'true'::jsonb)
      + (select count(*) from pairs where was -> 'done' = 'true'::jsonb and now_is -> 'done' is distinct from 'true'::jsonb),
    'fewer_days', (select count(*) from jsonb_each(v_b) b where (b.value ->> 'list')::int > (v_a -> b.key ->> 'list')::int),
    'other_changes', (select count(*) from pairs p where p.was is distinct from p.now_is
        and not (p.was ->> 'id' = 'papers_history' and p.was -> 'done' is distinct from 'true'::jsonb and p.now_is -> 'done' = 'true'::jsonb)
        and not (exists (select 1 from one o where o.u = p.u and o.was = p.was) and p.was - '{have,missing,account}'::text[] = p.now_is - '{have,missing,account}'::text[])
        -- two months, not done: only the days we have (more of them)
        and not (p.was ->> 'id' = 'papers_history' and p.was ->> 'label' like 'Two months%' and p.was - '{have,missing,account,saw,days}'::text[] = p.now_is - '{have,missing,account,saw,days}'::text[])),
    'asks', (select jsonb_build_object('people', count(*), 'moved', count(*) filter (where moved), 'earlier', count(*) filter (where moved and (m1 ->> 'to')::date < (m0 ->> 'to')::date), 'same', count(*) filter (where not moved)) from asked),
    'moved', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(a.u), 6), 'state', a.now_is -> 'state', 'code', a.now_is -> 'code', 'account', jsonb_build_array(a.was -> 'account', a.now_is -> 'account'), 'month', jsonb_build_array(a.m0 - '{kind,account}'::text[], a.m1 - '{kind,account}'::text[]),
        'missing', jsonb_build_array(a.was -> 'missing', a.now_is -> 'missing')) order by left(md5(a.u), 6)), '[]'::jsonb) from asked a where a.moved),
    'turns_with_the_month', (select jsonb_build_object('asked', count(*), 'days_moved_on', v_days,
        'before', count(*) filter (where a.newest = (a.m1 ->> 'to')::date and a.t0 ->> 'to' is distinct from a.m1 ->> 'to'),
        'after', count(*) filter (where a.newest = (a.m1 ->> 'to')::date and a.t1 ->> 'to' is distinct from a.m1 ->> 'to'),
        'after_within_14', count(*) filter (where a.newest = (a.m1 ->> 'to')::date and a.t1 ->> 'to' is distinct from a.m1 ->> 'to' and a.newest >= (now() at time zone 'Asia/Manila')::date + v_days - 14)) from asked a))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
