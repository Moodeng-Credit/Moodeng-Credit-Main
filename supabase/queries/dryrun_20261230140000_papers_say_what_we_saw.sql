-- DRY RUN of 20261230140000_papers_say_what_we_saw. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For every person the papers rule asks (a request, a loan form not sent, a file in the last 90 days that was not enough or a
--    history that was) the one list (app_private.still_needed) is read as it is now, and the days of two months.
-- 2. The migration is put in, inside this transaction, and the same is read again.
-- 3. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back in the
--    error text. People are 6 letters of a hash. still_needed only reads: nothing is sent and no row is written.
-- "history_done"     who goes from not done to done: the days held of the account that does it (of its last 30), how many files, and
--                    "one_account" (true = every file with a day in it is that account). LOOK AT EACH ONE before this goes live.
-- "other_changes"    must be 0: any other change than "saw", that step to done, and the have / missing / account of a one-month history.
-- "no_longer_done"   must be 0.  "two_months_changed" must be 0: people whose list of days for two months is another one.
-- "saw"              every row that is not enough: which keys it gets, with the dates and the set words only.
-- "saw_unknown"      must be 0: values that are no date, no small number, no true and none of the set words.
-- "slowest_ms"       the slowest list before and after, in milliseconds.
do $do$
declare
  r record;
  v_ids uuid[];
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_days jsonb := '{}'::jsonb;
  v_days_changed int := 0;
  v_t timestamptz;
  v_ms0 numeric := 0;
  v_ms1 numeric := 0;
  v_new text[] := '{saw}';
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select array_agg(u.id order by u.id) into v_ids
    from public.users u
   where not coalesce(u.is_test, false) and u.market is distinct from 'ID'
     and coalesce(u.loan_access_status::text, '') <> 'rejected' and not app_private.papers_pass(u.id)
     and (exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status::text = 'Requested' and l.funded_at is null and l.created_at > now() - interval '7 days')
          or exists (select 1 from public.loan_request_drafts d where d.user_id = u.id and d.sent_at is null and d.updated_at > now() - interval '14 days')
          or exists (select 1 from public.paper_sends s where s.user_id = u.id and s.created_at > now() - interval '30 days')
          or (select count(*) from public.income_documents i where i.user_id = u.id and i.created_at > now() - interval '90 days'
               and i.doc_type in ('gcash_history', 'maya_history', 'bank_statement')) > 1);

  for r in select unnest(v_ids) as u loop
    v_t := clock_timestamp();
    v_before := v_before || jsonb_build_object(r.u::text, app_private.still_needed(r.u) -> 'papers');
    v_ms0 := greatest(v_ms0, extract(epoch from clock_timestamp() - v_t) * 1000);
    v_days := v_days || jsonb_build_object(r.u::text, (select md5(coalesce(string_agg(l.kind || l.until || l.day, ',' order by l.kind, l.day), '')) from app_private.history_days_list(r.u) l));
  end loop;

  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;

  for r in select unnest(v_ids) as u loop
    v_t := clock_timestamp();
    v_after := v_after || jsonb_build_object(r.u::text, app_private.still_needed(r.u) -> 'papers');
    v_ms1 := greatest(v_ms1, extract(epoch from clock_timestamp() - v_t) * 1000);
    if v_days ->> r.u::text is distinct from (select md5(coalesce(string_agg(l.kind || l.until || l.day, ',' order by l.kind, l.day), '')) from app_private.history_days_list(r.u) l) then
      v_days_changed := v_days_changed + 1;
    end if;
  end loop;

  with pairs as (
    -- by place in the list: the bill and the medical bill share an id
    select b.key as u, x.p as was, v_after -> b.key -> (x.o::int - 1) as now_is
      from jsonb_each(v_before) b cross join lateral jsonb_array_elements(b.value) with ordinality x(p, o)
  ), changed as (
    select p.*, p.was ->> 'id' = 'papers_history' and p.was -> 'done' is distinct from 'true'::jsonb and p.now_is -> 'done' = 'true'::jsonb as to_done,
           p.was ->> 'id' = 'papers_history' and p.was -> 'done' is distinct from 'true'::jsonb and p.now_is -> 'done' is distinct from 'true'::jsonb
             and p.was - '{saw,have,missing,account}'::text[] = p.now_is - '{saw,have,missing,account}'::text[] as days_named
      from pairs p where p.was - v_new is distinct from p.now_is - v_new
  ), saws as (
    select p.u, p.now_is ->> 'id' as paper, p.now_is ->> 'code' as code, p.now_is -> 'saw' as saw from pairs p where p.now_is ->> 'state' = 'not_enough'
  ), vals as (
    select k.key, k.value from saws s cross join lateral jsonb_each(case when jsonb_typeof(s.saw) = 'object' then s.saw else '{}'::jsonb end) k
  )
  select jsonb_build_object(
    'people', coalesce(cardinality(v_ids), 0),
    'history_done', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(c.u), 6), 'was', concat_ws(' ', c.was ->> 'state', c.was ->> 'code'), 'by', d.by_account) order by left(md5(c.u), 6)), '[]'::jsonb)
       from changed c cross join lateral (
         select jsonb_agg(jsonb_build_object('days', a.days, 'files', a.files, 'one_account', a.accounts = 1)) as by_account from (
           select (select count(distinct l.day) from app_private.history_days_list(c.u::uuid, h.a) l where l.day > l.until - 30) as days,
                  (select count(*) from app_private.history_files(c.u::uuid) f where f.account = h.a) as files,
                  (select count(distinct coalesce(f.account, '?')) from app_private.history_files(c.u::uuid) f) as accounts
             from app_private.history_accounts(c.u::uuid) h(a)) a where a.days >= 28) d
      where c.to_done),
    'days_named_now', (select count(*) from changed where days_named),
    'other_changes', (select count(*) from changed where to_done is not true and days_named is not true)
      + (select count(*) from jsonb_each(v_before) b where jsonb_array_length(b.value) is distinct from jsonb_array_length(v_after -> b.key)),
    'other_list', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(u), 6), 'paper', was ->> 'id', 'state', concat_ws(' ', was ->> 'state', was ->> 'code', '->', now_is ->> 'state', now_is ->> 'code'))), '[]'::jsonb)
                     from changed where to_done is not true and days_named is not true),
    'no_longer_done', (select count(*) from pairs where was -> 'done' = 'true'::jsonb and now_is -> 'done' is distinct from 'true'::jsonb),
    'two_months_changed', v_days_changed,
    'not_enough_rows', (select count(*) from saws),
    'with_saw', (select count(*) from saws where jsonb_typeof(saw) = 'object'),
    'saw_unknown', (select count(*) from vals v where not case
        when v.key in ('from', 'to') then v.value #>> '{}' ~ '^\d{4}-\d{2}-\d{2}$'
        when v.key in ('tries', 'files') then v.value::text ~ '^\d{1,2}$'
        when v.key = 'slips' then v.value::text ~ '^\[(\{"to": "[-0-9]{10}", "from": "[-0-9]{10}"\}(, )?)+\]$'
        when v.key in ('same', 'adds_up', 'other_name', 'is_file') then v.value = 'true'::jsonb
        when v.key = 'provider' then v.value #>> '{}' in ('gcash', 'maya', 'bpi', 'bdo', 'unionbank', 'landbank', 'gotyme', 'cimb', 'maribank', 'metrobank', 'securitybank')
        when v.key = 'kind' then v.value #>> '{}' in ('payslip', 'history', 'receipt', 'home_screen')
        when v.key = 'why' then v.value #>> '{}' in ('blur', 'dark', 'glare', 'small', 'file')
        when v.key = 'cut' then v.value = '"amounts"'::jsonb else false end),
    'saw', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(s.u), 6), 'paper', s.paper, 'code', s.code, 'saw', s.saw) order by s.code, s.paper), '[]'::jsonb) from saws s),
    'slowest_ms', jsonb_build_array(round(v_ms0), round(v_ms1)))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
