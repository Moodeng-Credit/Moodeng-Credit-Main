-- A paper that was fine stays "with us" while the app asks for another paper of the same link (2027-01-01).
--
-- When a paper on a sent link is not complete, the app sends the link back with one sentence about THAT paper (links_ask_missing). The
-- link is then open again, and until they send it once more none of its files counted: a bill the read had found fine showed as
-- "missing" on their list, on the loan form and for every other asker. Seen on the first link of 20270101130000, and on 5 of the 7
-- links the app had sent back that morning.
--
-- paper_link_state now also counts a file on such a link when the read's own mark for its paper is "ok". Only links the app sent
-- back ('Papers ask again'), only papers marked ok: the paper it asked for stays missing, and a link a person sent back is as before.
-- Live definition of 2027-01-01 (after 20270101130000) with only the marked lines added. Nothing is sent. Safe to run again.
-- ROLLBACK: take the lines marked 20270101220000 out again.

CREATE OR REPLACE FUNCTION app_private.paper_link_state(p_user uuid, p_paper text, p_medical boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_own text[] := app_private.paper_link_items(p_paper);
  v_types text[] := case p_paper when 'papers_history' then array['gcash_history', 'maya_history', 'bank_statement']
                                 when 'papers_payslips' then array['payslip', 'coe', 'salary_notice', 'contract'] end;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  f record;
  q record;
  v_reads int;
  v_match int;
  v_span int;
  v_another timestamptz;
begin
  if v_own is null then return null; end if;
  for f in
    select p.id, p.status, p.review, p.reviewed_at, coalesce(p.submitted_at, p.created_at) as sent, x->>'item' as item, x->>'path' as path,
           (select i from jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
            where jsonb_typeof(i) = 'object' and i->>'id' = x->>'item' limit 1) as spec
    from public.proof_requests p
    cross join lateral jsonb_array_elements(case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end) x
    where p.user_id = p_user and coalesce(p.submitted_at, p.created_at) >= now() - interval '90 days'
      and (p.status = 'submitted' or (p.status = 'reviewed' and p.review = 'ok' and x->>'item' is distinct from 'web_pay_pdf')
           -- 20270101220000: the app sent the link back for ANOTHER paper. A file of a paper the read found fine still counts, as it
           -- did a minute before: else the list calls a paper they sent "missing" until they send the link again.
           or (p.status = 'open' and p.review = 'ask_again' and p.reviewed_by = 'Papers ask again'
               and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.ai_read -> 'marks') = 'array' then p.ai_read -> 'marks' else '[]'::jsonb end) m
                            where m ->> 'item' = x ->> 'item' and m ->> 'mark' = 'ok')))
      and jsonb_typeof(x) = 'object' and coalesce(x->>'path', '') <> ''
      and (x->>'item' = any(v_own)
           or (v_types is not null and (x->>'item' = 'remittance' or x->>'item' like 'p\_%')))
    order by coalesce(p.submitted_at, p.created_at) desc
  loop
    -- The bill: the medical row counts only the medical paper, the bill row never it.
    if p_paper = 'papers_bill' and ((f.item = 'cf_bills' and p_medical)
        or (f.item = 'papers_bill' and (coalesce(f.spec->>'paper_kind', '') = 'medical' or f.spec->>'label' = 'The prescription or hospital bill') <> p_medical)) then
      continue;
    end if;
    -- 20261231110000: it came back after "ask again". A new file that waits for its read comes first; an old one next to a newer answer never.
    if f.status = 'submitted' and f.review = 'ask_again' then
      if f.item = any(v_own) and exists (select 1 from app_private.link_files_now(f.id, p_paper) n where n.own and n.turn = 'unread') then
        return jsonb_build_object('state', app_private.unread_state(f.sent), 'sent', f.sent);
      end if;
      continue when exists (select 1 from app_private.link_files_now(f.id, p_paper) n where n.path = f.path and n.turn = 'old');
    end if;
    -- This file's reads (after a send-back, only those of the new send).
    select count(*), count(*) filter (where v_types is null or t.typ = any(v_types)) into v_reads, v_match
    from (select coalesce(d.doc_type, d.extracted->>'doc_type') as typ from public.document_scans d
          where d.user_id = p_user and d.origin = 'proof_request' and d.slot = f.id::text and f.path = any(d.paths)
            and (f.review is distinct from 'ask_again' or d.created_at > coalesce(f.reviewed_at, '-infinity'::timestamptz))) t;
    continue when f.item = 'work' and v_match = 0;
    continue when (f.item = 'remittance' or f.item like 'p\_%') and v_reads > 0 and v_match = 0;
    -- A sent file of this paper whose read itself shows the one thing to fix.
    if f.status = 'submitted' and f.item = any(v_own) and v_match > 0 then
      if p_paper = 'papers_history' then
        select max(app_private.paper_span_days(d.extracted, d.created_at)) into v_span
        from public.document_scans d
        where d.user_id = p_user and d.origin = 'proof_request' and d.slot = f.id::text and f.path = any(d.paths)
          and (f.review is distinct from 'ask_again' or d.created_at > coalesce(f.reviewed_at, '-infinity'::timestamptz))
          and coalesce(d.doc_type, d.extracted->>'doc_type') = any(v_types)
          and coalesce(d.readable, true) and coalesce(d.extracted->>'readable', 'true') <> 'false'
          and app_private.evidence_try_date(d.extracted->>'period_start') is not null;
        if v_span is not null and app_private.history_two_months(p_user) then
          return jsonb_build_object('state', 'not_enough', 'code', 'short_history', 'days', app_private.history_days_together(p_user), 'sent', f.sent);
        end if;
        if v_span is not null then
          return jsonb_build_object('state', 'not_enough', 'code', case when v_span >= 28 then 'old_history' else 'short_history' end,
                                    'days', case when v_span < 28 then v_span end, 'sent', f.sent);
        end if;
      elsif p_paper = 'papers_payslips' then
        select count(*) as n,
               count(*) filter (where upper(coalesce(d.extracted->>'currency', 'PHP')) <> 'PHP') as foreign_pay,
               count(*) filter (where app_private.evidence_try_date(sl->>'period_start') is null
                                   or app_private.evidence_try_date(sl->>'period_end') is null) as undated,
               max(app_private.evidence_try_date(sl->>'period_end')) as newest,
               sum(app_private.evidence_try_date(sl->>'period_end') - app_private.evidence_try_date(sl->>'period_start') + 1) as days
          into q
        from public.document_scans d
        cross join lateral jsonb_array_elements(case when jsonb_typeof(d.extracted->'slips') = 'array' and jsonb_array_length(d.extracted->'slips') > 0
                                                     then d.extracted->'slips'
                                                     else jsonb_build_array(jsonb_build_object('period_start', d.extracted->>'period_start', 'period_end', d.extracted->>'period_end')) end) sl
        where d.user_id = p_user and d.origin = 'proof_request' and d.slot = f.id::text and f.path = any(d.paths)
          and (f.review is distinct from 'ask_again' or d.created_at > coalesce(f.reviewed_at, '-infinity'::timestamptz))
          and coalesce(d.doc_type, d.extracted->>'doc_type') = 'payslip';
        if q.n > 0 and q.foreign_pay = 0 and q.undated = 0 and q.newest >= v_today - 75 and q.days < 27 then
          return jsonb_build_object('state', 'not_enough', 'code', 'half_month', 'sent', f.sent);
        end if;
      end if;
    end if;
    -- All of it was read and is clearly another paper: still missing, unless an earlier link of theirs has it.
    if f.status = 'submitted' and f.item = any(v_own) and v_reads > 0 and v_match = 0 and app_private.link_paper_is_another(f.id, p_paper) then
      v_another := coalesce(v_another, f.sent);
      continue;
    end if;
    return jsonb_build_object('state', 'waiting_team', 'sent', f.sent);
  end loop;
  -- "I can't get this" on a link nobody has looked at yet: a person decides, so not asked again either.
  select coalesce(p.submitted_at, p.created_at) as sent into f
  from public.proof_requests p
  cross join lateral jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
  -- 20270101130000: also while the app has sent the link back for ANOTHER paper: what they said about this one stands
  where p.user_id = p_user and (p.status = 'submitted' or (p.status = 'open' and p.review = 'ask_again' and p.reviewed_by = 'Papers ask again')) and coalesce(p.submitted_at, p.created_at) >= now() - interval '90 days'
    and i->>'id' is distinct from 'web_pay_pdf' and app_private.paper_of_item(i) = case when p_paper = 'papers_bill' and p_medical then 'papers_bill_medical' else p_paper end
    and jsonb_typeof(p.answers) = 'object' and p.answers->(i->>'id')->>'missing' = 'true'
  order by coalesce(p.submitted_at, p.created_at) desc limit 1;
  if found then return jsonb_build_object('state', 'waiting_team', 'sent', f.sent); end if;
  if v_another is not null then return jsonb_build_object('state', 'not_enough', 'code', 'wrong_paper', 'sent', v_another); end if;
  return null;
exception when others then
  raise warning 'paper_link_state(%, %): %', p_user, p_paper, sqlerrm;
  return null;
end;
$function$;
