-- The loan form asks the AI's questions, and takes earnings from Deel, Upwork and the like from people with a job
-- (George, 2026-12-17: a borrower paid through Deel was told "This isn't a payslip", and never saw the two questions
-- the AI had about it: they only showed on /documents).
--   1. my_papers says, next to each paper, the questions still open about what they sent for it. The form waits for the
--      answers (src/lib/papersStep.ts papersCanSend). Only my_papers: the proof guard, the links and paper_states do not
--      know about questions, so nothing is parked, asked by message or removed because of one.
--   2. answer_my_paper_question: the same save as /documents, so the last answer sends them all to the team with a
--      fresh AI read.
--   3. "Payslips for the whole month" is done with two months of payments from an earnings platform. Less = the new
--      code short_earnings; when they answered everything we asked about it, a person decides (waiting_team): somebody
--      who started last month has no older payments to send.
-- Safe to run twice.

-- The document types that are a list of payments from a platform.
create or replace function app_private.is_earnings_paper(p_type text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select coalesce(p_type in ('freelance_earnings', 'gig_earnings', 'seller_payout'), false) $$;
revoke all on function app_private.is_earnings_paper(text) from public, anon, authenticated;

-- How many days of pay their earnings papers show together: from the first payment to the last, plus one usual gap (two
-- monthly payments are two months of pay, eight weekly ones are eight weeks). One payment, or none = 0. Payments from
-- several sends count together, the same day once. Nothing newer than 60 days = 0.
create or replace function app_private.earnings_paid_days(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  with paid as (
    select distinct app_private.evidence_try_date(t->>'date') as day
    from public.income_documents d
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.extracted->'transactions') = 'array' then d.extracted->'transactions' else '[]'::jsonb end) t
    where d.user_id = p_user and d.status = 'done' and d.created_at >= now() - interval '90 days'
      and app_private.is_earnings_paper(d.doc_type)
      and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
      and coalesce(d.extracted->>'readable', 'true') <> 'false'
      and case when jsonb_typeof(t->'amount') = 'number' then (t->>'amount')::numeric > 0 else false end
  ), seen as (
    select count(*) as n, min(day) as first_day, max(day) as last_day from paid
    where day is not null and day <= (now() at time zone 'Asia/Manila')::date + 1
  )
  select case when n >= 2 and last_day >= (now() at time zone 'Asia/Manila')::date - 60
              then round((last_day - first_day) * n::numeric / (n - 1))::int else 0 end
  from seen
$$;
revoke all on function app_private.earnings_paid_days(uuid) from public, anon, authenticated;

-- The AI's questions about one send that the loan form asks, with the answer state. Not the three fixed ones that ask for
-- a paper the form has its own row for: p0 the other payslip, p3 the history with the payday, p4 a paper with the pay.
create or replace function app_private.paper_form_questions(p_questions jsonb, p_answers jsonb)
returns table (q jsonb, answered boolean, ord bigint)
language sql
immutable
set search_path = ''
as $$
  select t.q, exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_answers) = 'array' then p_answers else '[]'::jsonb end) a
                      where a->>'id' = t.q->>'id'), t.ord
  from jsonb_array_elements(case when jsonb_typeof(p_questions) = 'array' then p_questions else '[]'::jsonb end) with ordinality t(q, ord)
  where t.q->>'id' not in ('p0', 'p3', 'p4')
$$;
revoke all on function app_private.paper_form_questions(jsonb, jsonb) from public, anon, authenticated;

-- paper_states' list with, for a paper sent from the form, `ask` = the open questions about the newest send for it, and
-- `checking` = that newest send is still being read while an older one already ticks the paper.
create or replace function app_private.papers_with_questions(p_user uuid, p_papers jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  x jsonb;
  d record;
  v_open jsonb;
  v_total int;
  out jsonb := '[]'::jsonb;
begin
  for x in select * from jsonb_array_elements(p_papers) loop
    if x->>'id' in ('papers_history', 'papers_payslips', 'papers_pay_lands') then
      select i.id, i.status, i.verdict, i.decision, i.decided_by, i.questions, i.answers, s.created_at as sent_at,
             greatest(i.created_at, coalesce(i.password_at, i.created_at)) as started, u.preferred_locale, u.market
        into d
      from public.paper_sends s join public.income_documents i on i.id = s.doc_id join public.users u on u.id = i.user_id
      where s.user_id = p_user and s.paper = x->>'id' and s.created_at > now() - interval '14 days'
      order by s.created_at desc limit 1;
      if found and d.sent_at > app_private.paper_asked_again(p_user, x) then
        if x->>'state' = 'done' and d.status in ('pending', 'processing') and d.started > now() - interval '3 minutes' then
          x := x || jsonb_build_object('checking', true);
        elsif (x->>'state' in ('done', 'waiting_team') or x->>'code' = 'short_earnings')
              -- Open as on /documents: undecided, or approved by itself. A send to do again has none.
              and d.status = 'done' and d.verdict is distinct from 'resend'
              and (d.decision is null or (d.decision = 'approved' and coalesce(d.decided_by, '') like 'auto%')) then
          select jsonb_agg(jsonb_build_object('id', f.q->>'id', 'q', public.income_doc_question_text(f.q, d.preferred_locale, d.market),
                                              'kind', coalesce(f.q->>'kind', 'text')) order by f.ord) filter (where not f.answered), count(*)
            into v_open, v_total
          from app_private.paper_form_questions(d.questions, d.answers) f;
          if v_open is not null then
            x := x || jsonb_build_object('ask', jsonb_build_object('doc', d.id, 'total', v_total, 'open', v_open));
          end if;
        end if;
      end if;
    end if;
    out := out || jsonb_build_array(x);
  end loop;
  return out;
end;
$$;
revoke all on function app_private.papers_with_questions(uuid, jsonb) from public, anon, authenticated;

-- Their answer from the loan form. How many questions the form still asks about this send (-1: closed or not theirs).
-- When only the fixed ones with their own row are left, those are closed too, so the fresh read with the answers runs.
create or replace function public.answer_my_paper_question(p_doc uuid, p_qid text, p_answer text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_left integer;
  v_open integer;
  r record;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  v_left := public.save_income_doc_answer(p_doc, v_uid, p_qid, p_answer, 'page');
  if v_left < 0 then return v_left; end if;
  select count(*) into v_open
  from public.income_documents d cross join lateral app_private.paper_form_questions(d.questions, d.answers) f
  where d.id = p_doc and d.user_id = v_uid and not f.answered;
  if v_open = 0 and v_left > 0 then
    for r in
      select q->>'id' as id from public.income_documents d cross join lateral jsonb_array_elements(d.questions) with ordinality t(q, o)
      where d.id = p_doc and d.user_id = v_uid
        and not exists (select 1 from jsonb_array_elements(d.answers) a where a->>'id' = q->>'id')
      order by o
    loop
      perform public.save_income_doc_answer(p_doc, v_uid, r.id, '(not asked here: the loan form asks for this paper by itself)', 'page');
    end loop;
  end if;
  return v_open;
end;
$$;
revoke all on function public.answer_my_paper_question(uuid, text, text) from public, anon;
grant execute on function public.answer_my_paper_question(uuid, text, text) to authenticated;

-- The papers rule, patched in place so nothing newer in those functions is overwritten. A piece that is not found once
-- stops the whole migration.
do $do$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      -- (a) two months of payments (56 days), or an earnings paper a person approved, is the month of pay
      (1, 'app_private.papers_check(uuid, text)',
       E'      or app_private.paper_slips_full(p_user)\n',
       E'      or app_private.paper_slips_full(p_user)\n'
       || E'      -- paid through Deel, Upwork and the like: two months of payments, or one a person approved\n'
       || E'      or app_private.earnings_paid_days(p_user) >= 56\n'
       || E'      or exists (select 1 from public.income_documents d\n'
       || E'                 where d.user_id = p_user and d.status = ''done'' and d.created_at >= v_since and app_private.is_earnings_paper(d.doc_type)\n'
       || E'                   and d.decision = ''approved'' and coalesce(d.decided_by, ''auto'') not like ''auto%'')\n'),
      (2, 'app_private.paper_states(uuid, text)',
       E'i.extracted, i.metrics, i.created_at,\n',
       E'i.extracted, i.metrics, i.questions, i.answers, i.created_at,\n'),
      -- (b) fewer: more payments, not "this isn't a payslip"; every question about it answered = a person decides
      (3, 'app_private.paper_states(uuid, text)',
       E'        elsif d.doc_type = ''payslip'' or d.doc_type in (''coe'', ''salary_notice'', ''contract'') then\n',
       E'        elsif x->>''id'' = ''papers_payslips'' and x->>''label'' = ''Payslips for the whole month'' and app_private.is_earnings_paper(d.doc_type) then\n'
       || E'          if (select count(*) > 0 and bool_and(f.answered) from app_private.paper_form_questions(d.questions, d.answers) f) then\n'
       || E'            v_state := ''waiting_team'';\n'
       || E'          else\n'
       || E'            v_state := ''not_enough''; v_code := ''short_earnings'';\n'
       || E'          end if;\n'
       || E'        elsif d.doc_type = ''payslip'' or d.doc_type in (''coe'', ''salary_notice'', ''contract'') then\n'),
      (4, 'public.my_papers(text)',
       E'    ''papers'', app_private.paper_states(v_uid, p_reason));\n',
       E'    ''papers'', app_private.papers_with_questions(v_uid, app_private.paper_states(v_uid, p_reason)));\n')
    ) t(n, fn, old, new) order by n
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if length(v_def) - length(replace(v_def, r.old, '')) <> length(r.old) then
      raise exception 'loan_form_questions: piece % of % not found once', r.n, r.fn;
    end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end;
$do$;
