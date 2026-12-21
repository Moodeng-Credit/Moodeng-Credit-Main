-- Papers before send: a photo that is not a money document is saved as status 'failed' + verdict 'resend'
-- (not_financial). paper_states (20261215230000) read every 'failed' as OUR failure, so a random photo let the request
-- go out, parked for a person. Now only a failed read with no "send again" answer waits for the team; the rest say
-- what to fix and "Send request" stays off. Only that condition changed. Safe to run twice.
-- ROLLBACK: re-run section 5's paper_states from 20261215230000.
-- Tests: supabase/tests/papers_before_send.test.sql.

create or replace function app_private.paper_states(p_user uuid, p_reason text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  x jsonb;
  d record;
  a record;
  v_state text;
  v_code text;
  v_days int;
  v_doc uuid;
  v_landing timestamptz;
  out jsonb := '[]'::jsonb;
begin
  for x in select * from jsonb_array_elements(app_private.papers_check(p_user, p_reason)) loop
    v_state := 'missing'; v_code := null; v_days := null; v_doc := null;
    if (x->>'done')::boolean then
      v_state := 'done';
    elsif x->>'id' in ('papers_history', 'papers_payslips', 'papers_pay_lands') then
      select i.id, i.status, i.doc_type, i.verdict, i.resend_reason, i.decision, i.extracted, i.metrics, i.created_at,
             greatest(i.created_at, coalesce(i.password_at, i.created_at)) as started
        into d
      from public.paper_sends s join public.income_documents i on i.id = s.doc_id
      where s.user_id = p_user and s.paper = x->>'id' and s.created_at > now() - interval '1 day'
      order by s.created_at desc limit 1;
      if found then
        v_doc := d.id;
        if d.verdict = 'resend' and d.resend_reason = 'password_protected' and d.decision is null then
          v_state := 'not_enough'; v_code := 'locked_pdf';
        elsif d.status in ('pending', 'processing') then
          v_state := case when d.started > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        elsif d.status in ('failed', 'skipped') and d.verdict is distinct from 'resend' then
          v_state := 'waiting_team';
        elsif d.decision = 'declined' then
          v_state := 'not_enough'; v_code := 'wrong_paper';
        elsif d.verdict = 'resend' then
          -- The read's own "send again" reason (incomeDocs.ts ResendReason) as the one thing to fix.
          v_state := 'not_enough';
          v_code := case d.resend_reason
                      when 'old_document' then 'old_history'
                      when 'short_history' then 'short_history'
                      when 'not_financial' then 'wrong_paper'
                      when 'no_income' then case when x->>'id' = 'papers_history' then 'no_money' else 'wrong_paper' end
                      else 'unreadable' end;
          if v_code = 'short_history' then v_days := app_private.paper_span_days(d.extracted, d.created_at); end if;
        elsif coalesce(d.extracted->>'readable', 'true') = 'false' then
          v_state := 'not_enough'; v_code := 'unreadable';
        elsif x->>'id' in ('papers_history', 'papers_pay_lands') and d.doc_type not in ('gcash_history', 'maya_history', 'bank_statement') then
          v_state := 'not_enough'; v_code := 'wrong_paper';
        elsif x->>'id' = 'papers_history' then
          v_days := app_private.paper_span_days(d.extracted, d.created_at);
          v_state := 'not_enough';
          v_code := case when coalesce(v_days, 0) >= 28 then 'old_history' else 'short_history' end;
        elsif x->>'id' = 'papers_pay_lands' then
          -- The pay landing is worked out again just after the read (kyc-cross-check): wait for it.
          select l.checked_at into v_landing from public.pay_landings l where l.user_id = p_user;
          if v_landing is null or v_landing < d.created_at then
            v_state := case when d.started > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
          else
            v_state := 'not_enough'; v_code := 'wrong_paper';
          end if;
        elsif d.doc_type = 'payslip' and d.metrics->'pay_month'->>'status' = 'part' then
          v_state := 'not_enough'; v_code := 'half_month';
        elsif d.doc_type = 'payslip' or d.doc_type in ('coe', 'salary_notice', 'contract') then
          -- Read, but the month is not worked out (or it waits on the team's look): a person decides.
          v_state := 'waiting_team';
        else
          v_state := 'not_enough'; v_code := 'wrong_paper';
        end if;
      end if;
    elsif x->>'id' in ('papers_bill', 'papers_gscore') then
      select e.readable, e.created_at into a from public.evidence_card_attempts e
      where e.user_id = p_user and e.card = case when x->>'id' = 'papers_bill' then 'bill' else 'gscore' end
        and e.created_at > now() - interval '1 day'
      order by e.created_at desc limit 1;
      if found then
        if a.readable is null or a.readable then
          v_state := case when a.created_at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        else
          v_state := 'not_enough'; v_code := 'unreadable';
        end if;
      end if;
    end if;
    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', x->>'id', 'label', x->>'label',
      -- The form has no "I don't have this" (that is the /proof link's button): its own words for this one.
      'hint', case when x->>'id' = 'papers_pay_lands' then 'The history of the account your pay goes into, showing your last payday' else x->>'hint' end,
      'done', v_state = 'done',
      'state', v_state, 'code', v_code, 'days', v_days, 'doc', v_doc)));
  end loop;
  return out;
end;
$$;
revoke all on function app_private.paper_states(uuid, text) from public, anon, authenticated;
