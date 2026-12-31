-- DRY RUN of 20261231120000_month_end_leftovers. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For everybody with a money history of the last 30 days, or that the papers rule asks now: the rule's answer (papers_history_ok), the list
--    of days, and the one list (still_needed). For everybody: who the ask-again job would ask, and which links would close by themselves.
-- 2. The migration is put in, inside this transaction, and the same is read again.
-- 3. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back in the error
--    text. People are 6 letters of a hash. All of this only reads: nothing is sent.
-- "becomes_done"    each person who is done now and was not: only the 3 days can do that. LOOK AT EACH ONE: a request of theirs that waits
--                   for this paper can go on at its next check.
-- "no_longer_done"  must be 0.  "list_changed" must be 0: the list of days itself does not change.
-- "quiet"           people whose card changes to "send the history of the account you use now".
-- "other_changes"   must be 0: anything else in the lists.
-- "would_write"     must be 0: links the ask-again job would ask about after, and would not have before.
-- "now_clean"       links that would close by themselves after and not before. Closing sends nothing.
--                   "as" = photos or pdf, null = a file from a link, or one we can't tell.
-- "until_differs"   must be 0: days on which history_until answers another day than before (three years, every newest day up to 95 days back).
--                   It is the loan form's one use of the rule this file rewrites. With "list_changed" and "other_changes" 0 as well, the
--                   loan form is the same for everybody, but for "becomes_done" and "quiet".
-- "statements"      sign-up statements not sent in yet, with 28 days: how many could be sent before, and now.
--                   "photos_by_last_month" must be 0: screenshots only, taken now and not before, that stop more than 14 days before each of the
--                   days we may have asked on. "step_uses" = the rule statement_submit has now: must be history_quiet_until only.
--                   The days are counted by the reader (an upload), so who it will count differently does not show here.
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
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_st jsonb;
  v_until jsonb;
  v_differs int;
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
  select jsonb_agg(app_private.history_until(d.t - k, d.t) order by d.t, k) into v_until
    from (select v_today - 550 + i as t from generate_series(0, 1100) i) d, generate_series(-5, 95) k;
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
      v_r[n] := v_r[n] || jsonb_build_object(who.u::text, jsonb_build_object('ok', v_ok, 'papers', app_private.still_needed(who.u) -> 'papers',
        'list', (select md5(coalesce(string_agg(l::text, ',' order by l), '')) from app_private.history_days_list(who.u) l)));
    end loop;
    v_ask[n] := coalesce(app_private.links_ask_missing(true) -> 'would', '[]');
    if to_regprocedure('app_private.links_mark_themselves(boolean)') is not null then
      execute $q$select coalesce(jsonb_agg(m ->> 'link'), '[]') from jsonb_array_elements(app_private.links_mark_themselves(true) -> 'marks') m where m ->> 'mark' = 'clean'$q$ into v_one;
      v_clean[n] := v_one;
    end if;
  end loop;
  select count(*) into v_differs
    from (select o.d, row_number() over (order by o.t, o.k) - 1 as i
            from (select d.t, k, app_private.history_until(d.t - k, d.t) as d from (select v_today - 550 + i as t from generate_series(0, 1100) i) d, generate_series(-5, 95) k) o) n
    join (select a.v, a.o - 1 as i from jsonb_array_elements_text(v_until) with ordinality a(v, o)) b on b.i = n.i
   where b.v is distinct from n.d::text;
  select jsonb_build_object('with_28_days', count(*), 'before', count(*) filter (where x.was), 'now', count(*) filter (where x.was or x.tail),
                            'photos_by_last_month', count(*) filter (where x.tail and not x.was and not x.pdf and s.date_to < v_today - 17),
                            'step_uses', (select jsonb_agg(distinct m[1]) from regexp_matches(pg_get_functiondef('public.statement_submit(uuid)'::regprocedure), 'app_private\.(history_\w*until)\(', 'g') m)) into v_st
    from public.borrower_statements s
   cross join lateral (select exists (select 1 from jsonb_array_elements(case when jsonb_typeof(s.files) = 'array' then s.files else '[]'::jsonb end) f where f ->> 'mime' = 'application/pdf') as pdf,
                              app_private.history_quiet_until(s.date_to, v_today - app_private.history_ask_good_days()) = s.date_to as tail,
                              s.date_to >= v_today - 6 or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(s.files) = 'array' then s.files else '[]'::jsonb end) f
                                where f ->> 'mime' = 'application/pdf' and f ->> 'from' <= to_char(date_trunc('month', v_today) - interval '1 month', 'YYYY-MM-DD')
                                  and f ->> 'to' >= to_char(date_trunc('month', v_today) - interval '1 day', 'YYYY-MM-DD')) as was) x
   where s.status = 'open' and coalesce(s.days_covered, 0) >= 28;

  with pairs as (
    -- by place in the list: the bill and the medical bill share an id
    select b.key as u, x.p as was, v_r[2] -> b.key -> 'papers' -> (x.o::int - 1) as now_is, v_r[2] -> b.key -> 'ok' is distinct from b.value -> 'ok' as moved
      from jsonb_each(v_r[1]) b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.value -> 'papers') = 'array' then b.value -> 'papers' else '[]'::jsonb end) with ordinality x(p, o)
  )
  select jsonb_build_object(
    'people', coalesce(cardinality(v_ids), 0),
    'becomes_done', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(b.key), 6), 'files', (
         select jsonb_agg(jsonb_build_object('kind', f.kind, 'from', f.day_from, 'to', f.day_to, 'sent', f.sent, 'as', (select app_private.sent_as(i.files) from public.income_documents i where i.id = f.src)) order by f.sent) from app_private.history_files(b.key::uuid) f where f.day_from is not null))), '[]')
       from jsonb_each(v_r[1]) b where b.value -> 'ok' = 'false' and v_r[2] -> b.key -> 'ok' = 'true'),
    'no_longer_done', (select count(*) from jsonb_each(v_r[1]) b where b.value -> 'ok' = 'true' and v_r[2] -> b.key -> 'ok' is distinct from 'true'::jsonb)
      + (select count(*) from pairs where was -> 'done' = 'true' and now_is -> 'done' is distinct from 'true'::jsonb),
    'list_changed', (select count(*) from jsonb_each(v_r[1]) b where b.value -> 'list' is distinct from v_r[2] -> b.key -> 'list'),
    'quiet', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(p.u), 6), 'since', p.now_is -> 'saw' -> 'quiet_since')), '[]') from pairs p where p.now_is -> 'saw' ? 'quiet_since'),
    'other_changes', (select count(*) from pairs p where p.was is distinct from p.now_is
        and not (p.was ->> 'id' = 'papers_history' and p.moved and p.was -> 'done' is distinct from 'true'::jsonb and p.now_is -> 'done' = 'true')
        and jsonb_set(p.was, '{saw}', coalesce(p.was -> 'saw', 'null')) is distinct from jsonb_set(p.now_is, '{saw}', coalesce((p.now_is -> 'saw') - 'quiet_since', 'null'))),
    'until_differs', v_differs,
    'would_write', (select count(*) from jsonb_array_elements(v_ask[2]) a where not v_ask[1] @> jsonb_build_array(jsonb_build_object('id', a -> 'id'))),
    'now_clean', (select count(*) from jsonb_array_elements(v_clean[2]) c where not v_clean[1] @> jsonb_build_array(c)),
    'statements', v_st, 'ms', jsonb_build_array(round(v_ms[1]), round(v_ms[2])))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
