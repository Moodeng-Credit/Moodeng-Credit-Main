-- DRY RUN of 20261231130000_statement_step_quiet_days. Changes nothing. Not before the owner's word, and after 20261231120000.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement. The last line raises an error on purpose:
-- everything is rolled back (the migration too) and the answer comes back in the error text. It only reads: nothing is sent.
-- "until_differs"   must be 0: days on which history_until, the loan form's rule, answers another day than before (three years, every newest
--                   day up to 95 days back). The file changes nothing else the loan form asks.
-- "statements"      sign-up statements not sent in yet, with 28 days: how many could be sent before, and now.
--                   "photos_by_last_month" must be 0: screenshots only, taken now and not before, that stop more than 14 days before each of the
--                   days we may have asked on. "step_uses" = the rule statement_submit has now: must be history_quiet_until only.
--                   The days are counted by the reader (an upload), so who it will count differently does not show here.
do $do$
declare
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_st jsonb;
  v_until jsonb;
  v_differs int;
begin
  set local lock_timeout = '3s';
  select jsonb_agg(app_private.history_until(d.t - k, d.t) order by d.t, k) into v_until
    from (select v_today - 550 + i as t from generate_series(0, 1100) i) d, generate_series(-5, 95) k;
  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;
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
  raise exception 'DRYRUN %', jsonb_build_object('until_differs', v_differs, 'statements', v_st);
end
$do$;
