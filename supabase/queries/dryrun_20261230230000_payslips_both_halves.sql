-- DRY RUN of 20261230230000_payslips_both_halves. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For everybody the papers rule asks, or with a payslip on a link or in the app lately, the one list (app_private.still_needed) is read as
--    it is.
-- 2. The migration is put in, inside this transaction, and the same list is read again.
-- 3. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back in the error
--    text. People are 6 letters of a hash. still_needed only reads: nothing is sent.
-- "payslips_changed"  whose payslips row changes its state or is done now. "app_ask" = they have a link the app asked again on; false = A does
--                     not explain it: do not apply.
-- "rows"              every payslips row that gets a "paid": with "want" as it will be sent. "unsure" = rows with no "paid" at all.
-- "other_changes"     must be 0: any row that changed in another way than "paid", "want" and the line above.
-- "no_longer_done"    must be 0. "odd_values" must be 0: a value that is none of the set words and no date.
-- "answers"           where the newest payday answer comes from, over ALL people who are not turned down: exact days (the loan form), the
--                     sign-up card, only the interview.
-- "cut_offs"          the half-month payslips we hold: how many run from the 1st or the 16th, and how many from another day. When many
--                     do not, "1 to 15" is the wrong word for people whose payslip we have not seen.
-- "slowest_ms"        the slowest list before and after.
do $do$
declare
  r record;
  v_ids uuid[];
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_t timestamptz;
  v_ms0 numeric := 0;
  v_ms1 numeric := 0;
  v_new text[] := '{paid,want}';
  v_free text[] := '{paid,want,done,state,code,days,saw,wait,received}';
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select array_agg(u.id order by u.id) into v_ids
    from public.users u
   where not coalesce(u.is_test, false) and u.market is distinct from 'ID'
     and coalesce(u.loan_access_status::text, '') <> 'rejected'
     and (exists (select 1 from public.document_scans s where s.user_id = u.id and s.origin = 'proof_request' and s.doc_type = 'payslip' and s.created_at > now() - interval '90 days')
          or exists (select 1 from public.income_documents i where i.user_id = u.id and i.doc_type = 'payslip' and i.created_at > now() - interval '30 days')
          or exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status::text = 'Requested' and l.funded_at is null and l.created_at > now() - interval '7 days')
          or exists (select 1 from public.loan_request_drafts d where d.user_id = u.id and d.sent_at is null and d.updated_at > now() - interval '14 days'));

  for r in select unnest(v_ids) as u loop
    v_t := clock_timestamp();
    v_before := v_before || jsonb_build_object(r.u::text, app_private.still_needed(r.u) -> 'papers');
    v_ms0 := greatest(v_ms0, extract(epoch from clock_timestamp() - v_t) * 1000);
  end loop;

  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;

  for r in select unnest(v_ids) as u loop
    v_t := clock_timestamp();
    v_after := v_after || jsonb_build_object(r.u::text, app_private.still_needed(r.u) -> 'papers');
    v_ms1 := greatest(v_ms1, extract(epoch from clock_timestamp() - v_t) * 1000);
  end loop;

  with pairs as (
    -- by place in the list: the bill and the medical bill share an id
    select b.key as u, x.p as was, v_after -> b.key -> (x.o::int - 1) as now_is
      from jsonb_each(v_before) b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.value) = 'array' then b.value else '[]'::jsonb end) with ordinality x(p, o)
  ), changed as (
    select p.*, p.was ->> 'id' = 'papers_payslips' and p.was - v_free = p.now_is - v_free as slips from pairs p where p.was - v_new is distinct from p.now_is - v_new
  ), slips as (
    select p.u, p.now_is as x from pairs p where p.now_is ->> 'id' = 'papers_payslips' and p.now_is ->> 'label' = 'Payslips for the whole month'
  )
  select jsonb_build_object(
    'people', coalesce(cardinality(v_ids), 0),
    'payslips_changed', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(c.u), 6), 'was', concat_ws(' ', c.was ->> 'done', c.was ->> 'state', c.was ->> 'code'), 'is', concat_ws(' ', c.now_is ->> 'done', c.now_is ->> 'state', c.now_is ->> 'code'),
        'app_ask', exists (select 1 from public.proof_requests q where q.user_id = c.u::uuid and q.review = 'ask_again' and q.reviewed_by = 'Papers ask again'))), '[]'::jsonb) from changed c where c.slips),
    'other_changes', (select count(*) from changed where slips is not true)
      + (select count(*) from jsonb_each(v_before) b where jsonb_typeof(b.value) = 'array' and jsonb_array_length(b.value) is distinct from jsonb_array_length(v_after -> b.key)),
    'no_longer_done', (select count(*) from pairs where was -> 'done' = 'true'::jsonb and now_is -> 'done' is distinct from 'true'::jsonb),
    'payslip_rows', (select count(*) from slips),
    'unsure', (select count(*) from slips where not x ? 'paid'),
    'odd_values', (select count(*) from slips where x ? 'paid' and x ->> 'paid' not in ('twice', 'month', 'week', 'day'))
      + (select count(*) from slips s cross join lateral jsonb_array_elements(case when jsonb_typeof(s.x -> 'want') = 'array' then s.x -> 'want' else '[]'::jsonb end) w
          where w::text !~ '^\{"to": "\d{4}-\d{2}-\d{2}", "from": "\d{4}-\d{2}-\d{2}"(, "have": true)?\}$'),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('person', left(md5(s.u), 6), 'state', coalesce(s.x ->> 'state', 'done'), 'paid', s.x -> 'paid', 'want', s.x -> 'want') order by s.x ->> 'paid', left(md5(s.u), 6)), '[]'::jsonb) from slips s where s.x ? 'paid'),
    'answers', (select jsonb_build_object('people', count(*), 'exact_days', count(*) filter (where a.exact), 'card', count(*) filter (where a.card), 'interview_only', count(*) filter (where a.talk and not a.card),
                                          'any', count(*) filter (where a.exact or a.card or a.talk))
       from (select cardinality(coalesce(u.payday_days, '{}')) > 0 as exact,
                    exists (select 1 from public.pre_screenings p where p.user_id = u.id and coalesce(p.intake ->> 'payday', p.draft_intake ->> 'payday') is not null) as card,
                    exists (select 1 from public.pre_screenings p join public.intake_interviews i on i.pre_screening_id = p.id where p.user_id = u.id and i.state -> 'facts' -> 'payday' ->> 'status' = 'said') as talk
               from public.users u where not coalesce(u.is_test, false) and u.market is distinct from 'ID' and coalesce(u.loan_access_status::text, '') <> 'rejected') a),
    'cut_offs', (select jsonb_build_object('from_1_or_16', count(*) filter (where c.d in (1, 16)), 'from_another_day', count(*) filter (where c.d not in (1, 16)))
       from (select distinct u.id, extract(day from h.day_from)::int as d from unnest(v_ids) u(id) cross join lateral app_private.payslips_held(u.id) h where h.day_to - h.day_from + 1 between 13 and 16) c),
    'slowest_ms', jsonb_build_array(round(v_ms0), round(v_ms1)))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
