-- A paper that waits for Claude is our software's turn, not the team's (George, 2026-12-28).
--
-- Since 2026-12-28 Claude reads the loan form's papers in batches. Until the next batch a paper sits in Claude's waiting
-- line: income_documents.status = 'failed', read_retry_at set, error holding "waits for Claude" (claudeLine.ts
-- WAITS_WORDS). Nothing is broken and no person can speed it up. But the paper counted as "waits for our team": the
-- person stood under "Needs you", and Telegram posted "A loan request waits for you" every 3 hours.
--
--   app_private.paper_states      the paper's row gets 'wait': 'claude'. Its state stays 'waiting_team', so the loan
--                                 form lets the request go out exactly as before (papersCanSend).
--   app_private.stage_papers      a new list 'waits': the names of those papers.
--   app_private.person_stage      a held request (awaiting_proof) whose only open papers are in the line: stage
--                                 'papers', whose 'system', blocker 'paper_reading', detail.reader = 'claude'. A paper
--                                 that is still missing stays the borrower's move, a paper a person must look at
--                                 stays the team's.
--   app_private.requests_waiting  no "a request waits for you" post while detail.reader = 'claude'.
--   app_private.stage_team_line   "Claude reads their Payslips at the next batch. Nothing to do."
--
-- It ends by itself: once the paper is read, given up (read_retry_at empty) or older than 24 hours, the mark is gone
-- and the old rules apply. Every function below is the live one of 2026-12-28 with only these lines changed.
-- To undo: run the functions of the migrations before this one again (20261215250000 papers_gaps and later for
-- paper_states, 20261226000000 for stage_papers, 20261225219000 and later for person_stage and stage_team_line,
-- 20261228010000 for requests_waiting).

CREATE OR REPLACE FUNCTION app_private.paper_states(p_user uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  x jsonb;
  d record;
  a record;
  v_state text;
  v_code text;
  v_days int;
  v_doc uuid;
  v_landing timestamptz;
  v_link jsonb;
  v_medical boolean;
  v_sent timestamptz;
  v_cash text;
  v_file text;
  v_again timestamptz;
  v_none text;
  v_ask text;
  v_wait boolean;
  out jsonb := '[]'::jsonb;
  v_held text[] := app_private.papers_held_only(p_user, p_reason);
begin
  for x in select * from jsonb_array_elements(app_private.papers_check(p_user, p_reason)) loop
    v_medical := x->>'kind' is not distinct from 'medical';
    v_state := 'missing'; v_code := null; v_days := null; v_doc := null; v_link := null; v_sent := null; v_cash := null; v_file := null; v_none := null; v_wait := false;
    v_again := app_private.paper_asked_again(p_user, x);
    -- They tapped "paid in cash" but named a bank before: one screenshot of it is asked for (cash_screenshot_ask).
    v_ask := case when x->>'id' = 'papers_pay_lands' then app_private.cash_screenshot_ask(p_user, (x->>'from')::date) end;
    if (x->>'done')::boolean then
      v_state := 'done';
    elsif x->>'id' = any(v_held) then
      v_state := 'waiting_team';
    elsif x->>'id' = 'papers_pay_lands' and v_ask is null and exists (select 1 from public.paid_in_cash_says c
                                                   where c.user_id = p_user and c.said_at > now() - interval '90 days') then
      -- They said they are paid in cash (say_paid_in_cash): a person checks it with the employer. Only this paper.
      v_state := 'waiting_team'; v_cash := 'said';
    elsif x->>'id' = 'papers_electric' and exists (select 1 from public.no_electric_bill_says n
                                                   where n.user_id = p_user and n.said_at > now() - interval '90 days' and n.said_at > v_again) then
      -- They have no electric bill and wrote how they pay for it (say_no_electric_bill): a person decides. Only this paper.
      v_state := 'waiting_team'; v_none := 'said';
    elsif x->>'id' in ('papers_history', 'papers_payslips', 'papers_pay_lands') then
      select i.id, i.status, i.doc_type, i.verdict, i.resend_reason, i.decision, i.extracted, i.metrics, i.questions, i.answers, i.created_at, i.error, i.read_retry_at,
             greatest(i.created_at, coalesce(i.password_at, i.created_at)) as started, s.created_at as sent_at
        into d
      from public.paper_sends s join public.income_documents i on i.id = s.doc_id
      where s.user_id = p_user and s.paper = x->>'id' and s.created_at > now() - interval '14 days'
      order by s.created_at desc limit 1;
      if found and d.sent_at > v_again then
        v_doc := d.id; v_sent := d.sent_at;
        if d.verdict = 'resend' and d.resend_reason = 'password_protected' and d.decision is null then
          v_state := 'not_enough'; v_code := 'locked_pdf';
        elsif d.status in ('pending', 'processing') then
          v_state := case when d.started > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        elsif d.status in ('failed', 'skipped') and d.verdict is distinct from 'resend' then
          v_state := 'waiting_team';
          -- In Claude's waiting line (claudeLine.ts WAITS_WORDS): it is read at the next batch. Nobody of the team has
          -- to look, and nothing is broken. Still "waiting_team" for the form, so the request can go out as before.
          v_wait := d.status = 'failed' and d.read_retry_at is not null and d.decision is null
                    and position('waits for Claude' in coalesce(d.error, '')) > 0
                    and d.created_at > now() - interval '24 hours';
        elsif d.decision = 'declined' then
          v_state := 'not_enough'; v_code := 'wrong_paper';
        elsif d.verdict = 'resend' then
          -- The read's own "send again" reason (incomeDocs.ts ResendReason) as the one thing to fix.
          v_state := 'not_enough';
          v_code := case d.resend_reason
                      when 'old_document' then 'old_history'
                      when 'short_history' then 'short_history'
                      when 'not_financial' then 'wrong_paper'
                      when 'cut_off' then 'cut_off'
                      when 'garbled_print' then 'garbled_print'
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
          if app_private.history_two_months(p_user) then v_code := 'short_history'; v_days := app_private.history_days_together(p_user); end if;
        elsif x->>'id' = 'papers_pay_lands' then
          -- The pay landing is worked out again just after the read (kyc-cross-check): wait for it.
          select l.checked_at into v_landing from public.pay_landings l where l.user_id = p_user;
          if v_landing is null or v_landing < d.created_at then
            v_state := case when d.started > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
          elsif x->>'from' is not null
                and not exists (select 1 from app_private.paper_periods(d.extracted) p
                                where app_private.pay_history_covers(p.day_from, p.day_to, (x->>'from')::date, (d.created_at at time zone 'Asia/Manila')::date)) then
            -- (3b) it does not reach from that payday to the day it was sent: the fix line says the dates
            v_state := 'not_enough'; v_code := 'old_history';
          else
            v_state := 'not_enough'; v_code := 'wrong_paper';
          end if;
        elsif d.doc_type = 'payslip' and d.metrics->'pay_month'->>'status' = 'part' then
          v_state := 'not_enough'; v_code := 'half_month';
        elsif x->>'id' = 'papers_payslips' and d.doc_type = 'other' and d.verdict = 'needs_review' then
          v_state := 'waiting_team';   -- their own sales record, or an invoice they wrote
        elsif x->>'id' = 'papers_payslips' and x->>'label' = 'Payslips for the whole month' and app_private.is_earnings_paper(d.doc_type) then
          if (select count(*) > 0 and bool_and(f.answered) from app_private.paper_form_questions(d.questions, d.answers) f) then
            v_state := 'waiting_team';
          else
            v_state := 'not_enough'; v_code := 'short_earnings';
          end if;
        elsif d.doc_type = 'payslip' or d.doc_type in ('coe', 'salary_notice', 'contract') then
          -- Read, but the month is not worked out (or it waits on the team's look): a person decides.
          v_state := 'waiting_team';
        else
          v_state := 'not_enough'; v_code := 'wrong_paper';
        end if;
        -- A fault named more than a day ago: the paper is simply missing again.
        if v_state <> 'waiting_team' and d.sent_at <= now() - interval '1 day' then
          v_state := 'missing'; v_code := null; v_days := null; v_doc := null;
        end if;
      end if;
      -- Sent in batches: all of them read first, and a fault in an earlier one is named (history_batch).
      if x->>'id' = 'papers_history' and v_doc is not null and v_state <> 'done' then
        select b.state, b.code, b.doc into v_state, v_code, v_doc from app_private.history_batch(p_user, v_doc, v_state, v_code) b;
      end if;
      if v_state in ('missing', 'not_enough') then v_link := app_private.paper_link_state(p_user, x->>'id'); end if;
      -- (item 2 of the review) Where the pay arrives: a history sent on a team link after the landing was last worked
      -- out, or read since, waits until kyc-cross-check works it out again with it (payLanding.ts, documentScans.ts).
      if x->>'id' = 'papers_pay_lands' and v_state = 'missing' and v_link is null then
        select l.checked_at into v_landing from public.pay_landings l where l.user_id = p_user;
        if exists (select 1 from public.proof_requests p
                   cross join lateral jsonb_array_elements(case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end) f
                   where p.user_id = p_user and (p.status = 'submitted' or (p.status = 'reviewed' and p.review = 'ok'))
                     and coalesce(p.submitted_at, p.created_at) > coalesce(v_landing, '-infinity'::timestamptz)
                     and jsonb_typeof(f) = 'object' and coalesce(f->>'path', '') <> ''
                     and f->>'item' in ('cf_bank', 'wallet', 'papers_history', 'papers_pay_lands'))
           or exists (select 1 from app_private.paper_link_scans(p_user) s
                      where s.s_type in ('gcash_history', 'maya_history', 'bank_statement')
                        and s.s_created > coalesce(v_landing, '-infinity'::timestamptz)) then
          v_state := 'waiting_team';
        end if;
      end if;
    elsif x->>'id' in ('papers_bill', 'papers_electric', 'papers_gscore') then
      -- The medical loan's paper is sent as bill-med-… (src/lib/evidence/cardSend.ts): it and the utility bill never
      -- stand in for each other, not even while one is being read.
      select e.readable, e.created_at, e.failed, e.path into a from public.evidence_card_attempts e
      where e.user_id = p_user and e.card = case when x->>'id' in ('papers_bill', 'papers_electric') then 'bill' else 'gscore' end
        and e.created_at > now() - interval '14 days'
        and (x->>'id' <> 'papers_bill' or (e.path ~ '/evidence/bill-med-') = v_medical)
        -- The electric row's sends are bill-elec-…: its own, and never the bill this loan will pay.
        and (x->>'id' = 'papers_gscore' or (e.path ~ '/evidence/bill-elec-') = (x->>'id' = 'papers_electric'))
      order by e.created_at desc limit 1;
      if found and a.created_at > v_again then
        v_sent := a.created_at;
        if a.failed or a.readable is null or a.readable then
          v_file := a.path;
          v_state := case when not a.failed and a.created_at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        elsif a.created_at > now() - interval '1 day' then
          v_state := 'not_enough'; v_code := 'unreadable';
        end if;
      end if;
      -- An app from before this migration sends the prescription as a plain bill-…, read with the utility words: a
      -- person looks at it. Without this the medical paper would be missing for ever on an old app.
      if v_medical and v_state = 'missing' then
        select e.readable, e.created_at, e.failed into a from public.evidence_card_attempts e
        where e.user_id = p_user and e.card = 'bill' and e.path !~ '/evidence/bill-(med|elec)-' and e.created_at > now() - interval '1 day'
        order by e.created_at desc limit 1;
        if found and a.created_at > v_again then
          v_state := case when not a.failed and a.readable is null and a.created_at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        end if;
      end if;
      if v_state in ('missing', 'not_enough') then
        v_link := app_private.paper_link_state(p_user, x->>'id', v_medical);
      end if;
    end if;
    -- Sent on a link nobody has reviewed yet (a file, not typed text): never "missing" again. Next to a faulty send on
    -- the form, the newer of the two counts.
    if v_state = 'not_enough' and (v_link->>'sent')::timestamptz <= v_sent then v_link := null; end if;
    if v_link is not null then
      v_doc := null;
      v_state := v_link->>'state'; v_code := v_link->>'code'; v_days := (v_link->>'days')::int;
    end if;
    -- What they sent before the tap is not the answer to it: the row says which screenshot, not what was wrong before.
    if v_ask is not null and v_state = 'not_enough' and v_code in ('wrong_paper', 'old_history', 'short_history', 'no_money') then
      v_state := 'missing'; v_code := null; v_days := null; v_doc := null;
    end if;
    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', x->>'id', 'label', x->>'label', 'kind', x->>'kind',
      -- The form has no "I don't have this" (that is the /proof link's button): its own words for this one.
      'hint', case when v_ask is not null then v_ask
                   when x->>'id' = 'papers_pay_lands' and x->>'account' is not null then x->>'hint'
                   when x->>'id' = 'papers_pay_lands' and x->>'from' is not null
                   then 'The history of the account your pay goes into, from ' || to_char((x->>'from')::date, 'FMDD Mon') || ' to today'
                   when x->>'id' = 'papers_pay_lands' then 'The history of the account your pay goes into, showing your last payday'
                   else x->>'hint' end,
      -- what the same paper says on a proof link, where there is an "I don't have this" button (papers_items)
      'link_hint', case when x->>'id' = 'papers_pay_lands' then x->>'hint' end,
      'done', v_state = 'done',
      'state', v_state, 'code', v_code, 'days', v_days, 'doc', v_doc,
      -- 'claude' = sent and in Claude's waiting line: our software's turn, not a person's
      'wait', case when v_wait and v_state = 'waiting_team' and v_link is null then 'claude' end,
      'file', case when v_state = 'waiting_team' and v_link is null then v_file end,
      -- (3b) the payday asked from: the form's fix line says "Send it from 30 Nov to today"
      'from', x->>'from',
      -- "letter": done by a certificate or contract, no payslip (papers_check)
      'by', case when v_state = 'done' then x->>'by' end,
      'cash', case when v_ask is not null then null when x->>'id' = 'papers_pay_lands' and v_state in ('missing', 'not_enough') then 'offer' else v_cash end,
      -- "I don't have one" on the electric bill row (say_no_electric_bill)
      'none', case when x->>'id' = 'papers_electric' and v_state in ('missing', 'not_enough') then 'offer' else v_none end)));
  end loop;
  return out;
end;
$function$;


CREATE OR REPLACE FUNCTION app_private.stage_papers(p_user uuid, p_reason text, p_market text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v jsonb;
  v_park boolean;
begin
  if not coalesce(app_private.papers_rule_on(), false) or p_market = 'ID' then return null; end if;
  if exists (select 1 from public.paper_passes p where p.user_id = p_user and p.cancelled_at is null and now() < p.ends_at) then
    return null;
  end if;
  v_park := coalesce((select g.is_on from app_private.proof_guard_settings() g), false);
  v := app_private.papers_with_names(p_user,
         app_private.papers_with_questions(p_user, app_private.paper_states(p_user, coalesce(p_reason, ''))));
  return (
    select jsonb_build_object(
      'missing', coalesce(jsonb_agg(t.label order by t.o) filter (where t.tone = 'theirs'), '[]'::jsonb),
      'papers', coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'label', t.label) order by t.o) filter (where t.tone = 'theirs'), '[]'::jsonb),
      'reading', coalesce(jsonb_agg(t.label order by t.o) filter (where t.tone = 'reading'), '[]'::jsonb),
      'ours', coalesce(jsonb_agg(t.label order by t.o) filter (where t.tone = 'ours'), '[]'::jsonb),
      -- of "ours": the ones in Claude's waiting line (paper_states 'wait'). Our software's turn, not a person's.
      'waits', coalesce(jsonb_agg(t.label order by t.o) filter (where t.tone = 'ours' and t.wait), '[]'::jsonb),
      'blocks', coalesce(jsonb_agg(t.label order by t.o) filter (where t.tone = 'ours' and not v_park and not t.said), '[]'::jsonb),
      'question', coalesce(bool_or(t.asked), false))
    from (
      select o, p ->> 'id' as id, coalesce(nullif(p ->> 'label', ''), p ->> 'id', 'a paper') as label,
             coalesce(p ->> 'none' = 'said', false) or coalesce(p ->> 'cash' = 'said', false) as said,
             jsonb_array_length(case when jsonb_typeof(p -> 'ask' -> 'open') = 'array' then p -> 'ask' -> 'open' else '[]'::jsonb end) > 0 as asked,
             app_private.paper_tone(p) as tone,
             coalesce(p ->> 'wait' = 'claude', false) as wait
        from jsonb_array_elements(case when jsonb_typeof(v) = 'array' then v else '[]'::jsonb end) with ordinality x(p, o)
    ) t);
exception when others then
  raise warning 'stage_papers(%): %', p_user, sqlerrm;
  return null;
end;
$function$;


CREATE OR REPLACE FUNCTION app_private.person_stage(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u public.users;
  s public.pre_screenings;
  l public.loans;
  lo public.loans;
  lx public.loans;
  d public.loan_request_drafts;
  k public.proof_requests;
  ii public.intake_interviews;
  v_access text;
  v_stage text;
  v_whose text;
  v_blocker text;
  v_since timestamptz;
  v_detail jsonb := '{}'::jsonb;
  v_told timestamptz;
  v_via text;
  v_reach jsonb;
  v_contact boolean;
  v_papers jsonb;
  v_missing jsonb := '[]'::jsonb;
  v_ours jsonb := '[]'::jsonb;
  v_hold text;
  v_locked boolean := false;
  v_call jsonb;
  v_loop jsonb;
  v_asked timestamptz;
  v_answered boolean;
  v_link_open boolean := false;
  v_link_answered boolean := false;
  v_total integer;
  v_done integer;
  v_next_id text;
  v_next_kind text;
  v_seen timestamptz;
  v_market text;
  v_closed boolean;
  v_unread boolean := false;
  v_reading jsonb := '[]'::jsonb;
  v_waits jsonb := '[]'::jsonb;
  v_decided timestamptz;
  v_after text;
  v_part text;
  v_first timestamptz;
  v_booking jsonb;
  v_nudge jsonb := '{}'::jsonb;
  v_app jsonb := '{}'::jsonb;
  v_last timestamptz;
  v_cannot jsonb;
  v_call_waits boolean := false;
  v_wrong jsonb;
  v_betting jsonb;
begin
  select * into u from public.users x where x.id = p_user_id;
  if not found then return null; end if;
  v_access := coalesce(u.loan_access_status::text, 'none');
  v_market := coalesce(u.market, 'PH');
  v_reach := app_private.person_reach(u);
  -- the app's own test for "contact step done" (authSlice hasVerifiedContact): Messenger or WhatsApp confirmed
  v_contact := u.messenger_verified_at is not null or u.whatsapp_verified_at is not null;

  select * into s from public.pre_screenings x
   where x.user_id = u.id order by (x.status <> 'open') desc, x.created_at desc limit 1;
  select * into d from public.loan_request_drafts x
   where x.user_id = u.id and x.sent_at is null
     and not exists (select 1 from public.loans n where n.borrower_user_id = u.id and n.created_at >= x.updated_at);
  -- the newest proof link, as the Requests page takes it. After 30 days it is forgotten, except an answer nobody has looked
  -- at: that one never goes away by itself.
  select * into k from public.proof_requests x where x.user_id = u.id order by x.created_at desc limit 1;
  if k.created_at < now() - interval '30 days'
     and not (k.status = 'submitted' and k.submitted_at is not null and (k.reviewed_at is null or k.submitted_at > k.reviewed_at)) then
    k := null;
  end if;
  v_link_open := k.id is not null and k.status = 'open' and k.expires_at > now();
  v_link_answered := k.id is not null and k.submitted_at is not null
     and (k.status = 'submitted'
          or (k.status = 'reviewed' and jsonb_typeof(k.items) = 'array' and k.items @> '[{"id": "applicant_ask"}]'));

  -- sent back and nobody has looked since. "Ask again" leaves reviewed_at on the link, so a second answer is newer than it.
  v_unread := k.id is not null and k.status = 'submitted' and (k.reviewed_at is null or k.submitted_at > k.reviewed_at);
  -- they sent another paper than we asked for: that one is still theirs to send
  if v_unread then v_wrong := app_private.link_wrong_papers(u.id, k.id); end if;

  -- the last thing they did that we can see
  v_seen := greatest(
    (select max(a.last_sign_in_at) from auth.users a where a.id = u.id),
    (select max(g.last_seen_at) from public.auth_ip_log g where g.user_id = u.id),
    (select max(e.occurred_at) from public.messenger_contact_events e
      where e.kind = 'message' and (e.user_id = u.id or (u.messenger_psid is not null and e.contact_id = u.messenger_psid))),
    (select max(i.created_at) from public.income_documents i where i.user_id = u.id),
    (select max(n.created_at) from public.loans n where n.borrower_user_id = u.id),
    s.draft_at, s.sent_at, s.created_at, d.updated_at, k.opened_at, k.submitted_at,
    u.about_you_at, u.household_pledge_at, u.messenger_verified_at, u.created_at);

  -- 1. A loan is out: nothing on the way to a loan is stuck, unless they also have a request waiting (it is still on the
  --    board or held, and somebody has to fund it or take it off). An old form they never sent does not count: they
  --    cannot borrow again until this loan is repaid.
  v_closed := u.blocked_for_good_at is not null or u.account_status::text <> 'active' or v_access = 'rejected' or u.ghosted_at is not null;
  select * into l from public.loans x
   where x.borrower_user_id = u.id and x.loan_status::text = 'Requested' and x.funded_at is null
     and not coalesce(x.is_test, false)
     -- after 7 days it has run out, except while Moodeng is paying it out (Indonesia)
     and (x.created_at > now() - interval '7 days' or x.on_hold_reason = 'id_payout_in_progress')
   order by x.created_at desc limit 1;
  select * into lo from public.loans x
   where x.borrower_user_id = u.id and x.funded_at is not null and x.repaid_at is null and x.refunded_at is null
     and x.repayment_status::text is distinct from 'Paid' and not coalesce(x.is_test, false)
   order by x.created_at desc limit 1;
  -- their last request when it ran out and nothing came after it
  if l.id is null and lo.id is null then
    select * into lx from public.loans x
     where x.borrower_user_id = u.id and x.loan_status::text = 'Requested' and x.funded_at is null and not coalesce(x.is_test, false)
       and not exists (select 1 from public.loans n where n.borrower_user_id = u.id and n.created_at > x.created_at and not coalesce(n.is_test, false))
     order by x.created_at desc limit 1;
  end if;
  -- A call that still waits for somebody comes before a request that ran out. For someone approved, only a call after that
  -- request counts: the one they were approved on is history.
  if lx.id is not null then
    v_call := app_private.stage_call(u);
    v_call_waits := v_call is not null and (v_access <> 'approved'
      or (v_call ->> 'blocker' in ('call_booked', 'call_no_outcome') and u.video_call_starts_at > lx.created_at));
  end if;
  -- the team's last yes or no, and when: an answer to a question asked after it still waits for us. A loan funded later
  -- settles what was asked before it, so for someone approved the newest funding counts as the decision.
  v_after := case when v_access = 'rejected' then 'rejected' when u.ghosted_at is not null then 'ghosted'
                  when v_access = 'approved' then 'approved' else s.team_decision end;
  v_decided := case v_after
    when 'rejected' then (select max(e.created_at) from public.state_events e where e.user_id = u.id and e.kind = 'loan_access' and e.to_state = 'rejected')
    when 'ghosted' then u.ghosted_at
    when 'approved' then greatest(coalesce(u.loan_access_approved_at,
      (select max(e.created_at) from public.state_events e where e.user_id = u.id and e.kind = 'loan_access' and e.to_state = 'approved')),
      (select max(n.funded_at) from public.loans n where n.borrower_user_id = u.id and not coalesce(n.is_test, false)))
    else coalesce(s.team_decided_at, s.team_rejected_at) end;
  if lo.id is not null and (l.id is null or v_closed) then
    v_stage := 'active'; v_whose := 'nobody'; v_blocker := 'repaying'; v_since := lo.funded_at;
    v_detail := jsonb_build_object('amount', lo.loan_amount, 'due_date', lo.due_date);

  -- 2. Closed.
  elsif u.blocked_for_good_at is not null or u.account_status::text <> 'active' then
    v_stage := 'closed'; v_whose := 'nobody'; v_blocker := 'blocked';
    v_since := coalesce(u.blocked_for_good_at,
      (select max(e.created_at) from public.state_events e where e.user_id = u.id and e.kind = 'account'));
  -- 2b. They answered a link the team made after its last yes or no, and nobody has looked: our move, whatever came
  --     before. A "Papers rule" link belongs to a request (the hold reads it) and goes with it.
  elsif v_unread and (l.id is null or v_closed) and k.created_at > v_decided and k.created_by is distinct from 'Papers rule'
        and (v_market <> 'ID' or v_access = 'approved') then
    v_stage := 'decision'; v_whose := 'us'; v_blocker := 'answer_not_read'; v_since := k.submitted_at;
    v_detail := jsonb_strip_nulls(jsonb_build_object('answered_at', k.submitted_at, 'asked_at', coalesce(k.sent_at, k.created_at),
      'asked_by', k.created_by, 'after', v_after, 'decided_at', v_decided,
      'call_at', case when u.video_call_starts_at > now() then u.video_call_starts_at end));
    if v_after = 'good' and u.video_call_starts_at is null then
      v_detail := v_detail || app_private.stage_last_booking(u.id);
    end if;
  elsif v_access = 'rejected' then
    v_stage := 'closed'; v_whose := 'nobody'; v_blocker := 'rejected';
    v_since := (select max(e.created_at) from public.state_events e
                 where e.user_id = u.id and e.kind = 'loan_access' and e.to_state = 'rejected');
    v_detail := jsonb_strip_nulls(jsonb_build_object('reason', u.loan_access_reject_reason, 'retry_at', u.loan_access_retry_at));
  elsif u.ghosted_at is not null then
    v_stage := 'closed'; v_whose := 'nobody'; v_blocker := 'ghosted'; v_since := u.ghosted_at;

  else
    if l.id is not null then
      -- 3. A request they sent. Held = on_hold_since is set, as the board reads it. A reason left with no "since" is
      --    only a mark: 'rebooked' = back on the board after a missed call, held again if they cancel.
      v_hold := case when l.on_hold_since is not null then coalesce(nullif(btrim(l.on_hold_reason), ''), 'unknown') end;
      v_detail := jsonb_strip_nulls(jsonb_build_object('request_id', l.id, 'amount', l.loan_amount, 'hold', v_hold, 'sent_at', l.created_at,
        'mark', case when l.on_hold_since is null then nullif(btrim(l.on_hold_reason), '') end,
        'loan_out', case when lo.id is not null then jsonb_build_object('amount', lo.loan_amount, 'funded_at', lo.funded_at, 'due_date', lo.due_date) end));
      if l.on_hold_reason = 'id_payout_in_progress' then
        -- written with no "since", and still not waiting for a lender: record_loan_payment refuses them
        v_stage := 'team_check'; v_whose := 'us'; v_blocker := 'team_check_id_payout_in_progress'; v_since := coalesce(l.on_hold_since, l.created_at);
      elsif v_hold in ('awaiting_call', 'no_show') then
        -- the request waits for a call: "since" is the day the request was held, the call facts say who moves
        v_call := app_private.stage_call(u);
        v_stage := 'call'; v_since := l.on_hold_since;
        v_blocker := coalesce(v_call ->> 'blocker', 'call_not_booked');
        v_whose := coalesce(v_call ->> 'whose', 'them');
        if v_call is not null then
          v_detail := v_detail || jsonb_strip_nulls(jsonb_build_object('call_at', v_call -> 'call_at', 'confirmed', v_call -> 'confirmed'));
        else
          v_booking := app_private.stage_last_booking(u.id);
          v_detail := v_detail || v_booking;
          if v_booking ? 'released_at' then v_blocker := 'call_slot_released'; end if;
        end if;
      elsif v_hold is null and v_access <> 'approved' then
        v_stage := 'team_check'; v_whose := 'us'; v_blocker := 'team_check_not_approved'; v_since := l.created_at;
      elsif v_hold is null then
        v_stage := 'board'; v_whose := 'us'; v_blocker := 'not_funded'; v_since := l.created_at;
        if v_detail ->> 'mark' = 'rebooked' and u.video_call_starts_at > now() then
          v_detail := v_detail || jsonb_build_object('call_at', u.video_call_starts_at);
        end if;
      elsif v_hold = 'awaiting_proof' then
        -- an old answer that a later yes or a later loan settled is not about this request
        if v_unread and k.created_at <= v_decided and k.created_at < l.created_at then
          k := null; v_unread := false;
        end if;
        v_papers := app_private.stage_papers(u.id, l.reason, v_market);
        v_missing := coalesce(v_papers -> 'missing', '[]'::jsonb);
        v_ours := coalesce(v_papers -> 'ours', '[]'::jsonb);
        v_reading := coalesce(v_papers -> 'reading', '[]'::jsonb);
        -- A paper in Claude's waiting line is read at the next batch: it counts as being read, not as waiting for a person.
        v_waits := coalesce(v_papers -> 'waits', '[]'::jsonb);
        if jsonb_array_length(v_waits) > 0 then
          v_ours := coalesce((select jsonb_agg(o.x order by o.n) from jsonb_array_elements(v_ours) with ordinality o(x, n)
                               where not v_waits @> jsonb_build_array(o.x)), '[]'::jsonb);
          v_reading := v_reading || v_waits;
          v_detail := v_detail || jsonb_build_object('reader', 'claude');
        end if;
        v_cannot := app_private.stage_cannot_get(u.id,
          case when jsonb_array_length(v_missing) > 0 then v_papers -> 'papers' when k.status = 'open' then k.items end,
          case when k.status = 'open' then k.sent_at end);
        v_detail := v_detail || jsonb_build_object('missing', v_missing, 'waiting_on_us', v_ours, 'reading', v_reading) || v_cannot;
        if (jsonb_array_length(v_missing) > 0 or (k.id is not null and k.status = 'open'))
           and not v_unread
           and jsonb_array_length(v_ours) = 0 then
          v_stage := 'papers'; v_whose := 'them';
          v_locked := exists (
              select 1 from (select i.decision, i.verdict, i.resend_reason from public.income_documents i
                              where i.user_id = u.id order by i.created_at desc limit 1) n
               where n.decision is null and n.verdict = 'resend' and n.resend_reason = 'password_protected')
            or (k.id is not null and app_private.link_pdf_waits(k.id) is not null);
          v_blocker := case when v_locked then 'locked_pdf'
                            when coalesce((v_papers ->> 'question')::boolean, false) then 'paper_question_open'
                            else 'paper_missing' end;
          v_since := case when k.id is not null and k.status = 'open' then coalesce(k.sent_at, k.created_at)
                          else coalesce(l.on_hold_since, l.created_at) end;
          if coalesce((v_cannot ->> 'cannot_get_all')::boolean, false) then
            -- nothing left that they can send: a person of the team says what now
            v_whose := 'us'; v_blocker := 'paper_cannot_get'; v_since := app_private.stage_ts(v_cannot ->> 'cannot_get_at');
          end if;
        elsif jsonb_array_length(v_reading) > 0 and jsonb_array_length(v_ours) = 0 then
          -- our AI is reading it now (3 minutes at most, then it waits for a person)
          v_stage := 'papers'; v_whose := 'system'; v_blocker := 'paper_reading';
          v_since := coalesce(case when v_unread then k.submitted_at end, l.on_hold_since, l.created_at);
        else
          v_stage := 'team_check'; v_whose := 'us'; v_blocker := 'team_check_papers';
          v_since := case when v_unread then k.submitted_at else coalesce(l.on_hold_since, l.created_at) end;
          if v_unread then
            v_detail := v_detail || jsonb_build_object('answered_at', k.submitted_at);
          end if;
        end if;
        if k.id is not null then
          v_told := greatest(k.sent_at, k.reminded_at);
          v_via := nullif(array_to_string(k.sent_via, '+'), '');
          v_detail := v_detail || jsonb_build_object('asked_at', coalesce(k.sent_at, k.created_at), 'opened', k.opened_at is not null,
                                                     'reminded', k.reminded_at is not null);
        end if;
      else
        -- every other hold, known or new: held, and it says which one. Never "on the board".
        v_stage := 'team_check';
        v_whose := case when v_hold = 'not_sent' then 'system' else 'us' end;
        v_blocker := 'team_check_' || case when v_hold = 'team_check' then 'betting' else v_hold end;
        v_since := l.on_hold_since;
      end if;

    elsif lx.id is not null and d.user_id is null and not v_call_waits and (v_access = 'approved' or s.id is null) then
      -- 3b. Their request ran out after 7 days and nothing came after it: no new request, no new form, no call. How long
      --     ago is for the list to judge.
      v_stage := 'form'; v_whose := 'them'; v_blocker := 'request_expired'; v_since := lx.created_at + interval '7 days';
      v_detail := jsonb_strip_nulls(jsonb_build_object('amount', lx.loan_amount, 'sent_at', lx.created_at,
        'held_for', case when lx.on_hold_since is not null then coalesce(nullif(btrim(lx.on_hold_reason), ''), 'unknown') end));

    elsif lx.id is not null and d.user_id is null and v_call_waits and v_access = 'approved' then
      -- 3c. Approved, the request ran out, and the call it waited for is booked or nobody marked how it went.
      v_stage := 'call'; v_blocker := v_call ->> 'blocker'; v_whose := v_call ->> 'whose';
      v_since := (v_call ->> 'since')::timestamptz;
      v_detail := jsonb_strip_nulls(jsonb_build_object('call_at', v_call -> 'call_at', 'confirmed', v_call -> 'confirmed'));

    elsif v_access = 'approved' then
      -- 4. Approved, nothing sent.
      if d.user_id is not null then
        v_detail := jsonb_build_object('amount', d.amount, 'stopped_at', d.stopped_at, 'form_opened_at', d.started_at);
        v_since := d.updated_at;
        v_papers := app_private.stage_papers(u.id, d.reason, v_market);
        v_missing := coalesce(v_papers -> 'missing', '[]'::jsonb);
        v_ours := coalesce(v_papers -> 'blocks', '[]'::jsonb);
        v_reading := coalesce(v_papers -> 'reading', '[]'::jsonb);
        if jsonb_array_length(v_missing) > 0 then
          v_stage := 'papers'; v_whose := 'them';
          v_locked := exists (
              select 1 from (select i.decision, i.verdict, i.resend_reason from public.income_documents i
                              where i.user_id = u.id order by i.created_at desc limit 1) n
               where n.decision is null and n.verdict = 'resend' and n.resend_reason = 'password_protected');
          v_blocker := case when v_locked then 'locked_pdf'
                            when coalesce((v_papers ->> 'question')::boolean, false) then 'paper_question_open'
                            else 'paper_missing' end;
          v_cannot := app_private.stage_cannot_get(u.id, v_papers -> 'papers');
          v_detail := v_detail || jsonb_build_object('missing', v_missing, 'waiting_on_us', v_ours) || v_cannot;
          if coalesce((v_cannot ->> 'cannot_get_all')::boolean, false) then
            v_whose := 'us'; v_blocker := 'paper_cannot_get'; v_since := app_private.stage_ts(v_cannot ->> 'cannot_get_at');
          end if;
        elsif jsonb_array_length(v_reading) > 0 then
          v_stage := 'papers'; v_whose := 'system'; v_blocker := 'paper_reading';
          v_detail := v_detail || jsonb_build_object('reading', v_reading);
        -- Papers a person still has to look at do not stop them: the form sends, and the request is held for our look.
        -- Our move only when the form really refuses (proof guard off).
        elsif jsonb_array_length(v_ours) > 0 then
          v_stage := 'papers'; v_whose := 'us'; v_blocker := 'paper_team_check';
          v_detail := v_detail || jsonb_build_object('missing', v_missing, 'waiting_on_us', v_ours);
        else
          v_stage := 'form'; v_whose := 'them';
          v_blocker := case when coalesce(d.amount, 0) < 1 then 'form_no_amount'
                            else 'form_stopped_at_' || coalesce(nullif(d.stopped_at, ''), 'unknown') end;
        end if;
        v_nudge := app_private.stage_paper_nudge(u.id, 'draft', null, d.started_at);
      elsif exists (select 1 from public.loans n where n.borrower_user_id = u.id and n.funded_at is not null) then
        v_stage := 'active'; v_whose := 'nobody'; v_blocker := 'no_open_loan';
        v_since := (select max(coalesce(n.repaid_at, n.funded_at)) from public.loans n
                     where n.borrower_user_id = u.id and n.funded_at is not null);
      else
        v_stage := 'form'; v_whose := 'them'; v_blocker := 'form_not_opened';
        v_since := coalesce(u.loan_access_approved_at, (select max(e.created_at) from public.state_events e
                     where e.user_id = u.id and e.kind = 'loan_access' and e.to_state = 'approved'));
        v_detail := jsonb_build_object('id_check', coalesce(u.is_didit = 'ACTIVE', false));
      end if;

    elsif v_market = 'ID' then
      -- The Indonesia track has its own steps (docs/INDONESIA_TRACK.md): not judged here.
      v_stage := 'signup'; v_whose := 'nobody'; v_blocker := 'other_market'; v_since := u.created_at;

    else
      -- 5. Not approved yet: the way in.
      v_call := app_private.stage_call(u);
      if s.id is not null and s.team_decision = 'not_fit' then
        v_stage := 'closed'; v_whose := 'nobody'; v_blocker := 'not_fit'; v_since := coalesce(s.team_decided_at, s.team_rejected_at);

      elsif v_call is not null and (s.id is null or s.team_decision = 'good' or not coalesce(u.prescreen_path, false)) then
        v_stage := 'call'; v_blocker := v_call ->> 'blocker'; v_whose := v_call ->> 'whose';
        v_since := (v_call ->> 'since')::timestamptz;
        v_detail := jsonb_strip_nulls(jsonb_build_object('call_at', v_call -> 'call_at', 'confirmed', v_call -> 'confirmed'));

      elsif s.id is not null and s.team_decision = 'good' then
        v_stage := 'book_call'; v_whose := 'them'; v_blocker := 'call_not_booked'; v_since := s.team_decided_at;
        v_told := greatest(case when s.good_sms_result = 'sent' then s.good_sms_at end,
                           case when coalesce(s.book_nudge_result, '') not in ('', 'unreached') then s.book_nudged_at end);
        v_via := case when v_told is null then null
                      when v_told = s.book_nudged_at then s.book_nudge_result else 'text' end;
        v_booking := app_private.stage_last_booking(u.id);
        v_detail := jsonb_build_object('reminders', coalesce(s.book_nudges, 0), 'good_at', s.team_decided_at) || v_booking;
        if v_booking ? 'released_at' then
          v_blocker := 'call_slot_released';
          v_since := greatest(app_private.stage_ts(v_booking ->> 'released_at'), s.team_decided_at);
        elsif v_booking ? 'cancelled_at' then
          v_since := greatest(app_private.stage_ts(v_booking ->> 'cancelled_at'), s.team_decided_at);
        end if;
        if v_told is null and s.book_nudged_at is not null then
          v_detail := v_detail || jsonb_build_object('tried_at', s.book_nudged_at);
        end if;

      elsif s.id is not null and s.status = 'sent' then
        v_stage := 'grading'; v_whose := 'system'; v_blocker := 'ai_not_graded'; v_since := s.sent_at;
        v_detail := jsonb_build_object('too_long', s.sent_at < now() - interval '15 minutes', 'tries', coalesce(s.ai_retries, 0));

      elsif s.id is not null and s.status = 'failed' then
        v_stage := 'grading'; v_blocker := 'ai_grade_failed'; v_since := s.sent_at;
        v_whose := case when coalesce(s.ai_retries, 0) >= 3 then 'us' else 'system' end;
        v_detail := jsonb_build_object('tries', coalesce(s.ai_retries, 0));

      elsif s.id is not null and s.status <> 'open' then
        -- graded, nobody said yes or no
        v_loop := case when jsonb_typeof(s.asks -> '_loop') = 'object' then s.asks -> '_loop' else '{}'::jsonb end;
        v_asked := s.followup_sent_at;
        -- the same "did they answer" as New applicants (newApplicants.ts standingOf)
        v_answered := coalesce(v_loop ->> 'stopped', '') <> ''
          or coalesce(app_private.stage_ts(v_loop ->> 'thanked_for') = v_asked, false)
          or coalesce(app_private.stage_ts(v_loop ->> 'evaluated_through') >= v_asked, false)
          or coalesce(app_private.stage_ts(case when jsonb_typeof(s.asks -> '_followups') = 'array'
                                                then s.asks -> '_followups' -> -1 ->> 'at' end) >= v_asked, false);
        v_detail := jsonb_strip_nulls(jsonb_build_object(
          'flags', case when jsonb_typeof(s.auto_check -> 'flags') = 'array' and jsonb_array_length(s.auto_check -> 'flags') > 0 then s.auto_check -> 'flags' end,
          'holds', case when jsonb_typeof(s.intake_result -> 'holds') = 'array' and jsonb_array_length(s.intake_result -> 'holds') > 0 then s.intake_result -> 'holds' end,
          'stopped', nullif(v_loop ->> 'stopped', '')));
        -- When the team could first decide. Every full re-grade writes graded_at again, so graded_at alone restarts the wait:
        -- no failed try and graded over an hour after it was sent = a re-grade, the first grade came within minutes.
        v_first := case when coalesce(s.ai_retries, 0) = 0 and s.ai_retried_at is null and s.graded_at > s.sent_at + interval '1 hour' then s.sent_at
                        else greatest(least(coalesce(s.graded_at, s.sent_at), s.team_reminded_at), s.sent_at) end;
        -- the list of betting questions (bettingGoal.ts), unless the team asked something newer
        v_betting := app_private.betting_goal_words(s.id);
        if v_betting is not null then
          v_detail := v_detail || jsonb_build_object('betting', v_betting);
        end if;
        if v_betting ->> 'state' = 'asked' and not (v_link_open and coalesce(k.sent_at, k.created_at) > app_private.stage_ts(v_betting ->> 'asked_at')) then
          v_stage := 'asked'; v_whose := 'them'; v_blocker := 'ai_question_open'; v_since := app_private.stage_ts(v_betting ->> 'asked_at');
          v_told := v_since; v_via := 'Messenger';
          v_detail := v_detail || jsonb_build_object('asked_at', v_since);
        elsif v_betting ->> 'state' = 'person' and not (v_link_open and coalesce(k.sent_at, k.created_at) > app_private.stage_ts(v_betting ->> 'ended_at')) then
          v_stage := 'decision'; v_whose := 'us'; v_blocker := 'team_decision'; v_since := app_private.stage_ts(v_betting ->> 'ended_at');
        elsif v_link_open then
          v_stage := 'asked'; v_whose := 'them'; v_blocker := 'team_question_open';
          v_since := coalesce(k.sent_at, k.created_at);
          v_told := greatest(k.sent_at, k.reminded_at);
          v_via := nullif(array_to_string(k.sent_via, '+'), '');
          v_detail := v_detail || jsonb_build_object('asked_at', v_since, 'opened', k.opened_at is not null,
            'reminded', k.reminded_at is not null, 'asked_by', k.created_by,
            'things', jsonb_array_length(case when jsonb_typeof(k.items) = 'array' then k.items else '[]'::jsonb end))
            || app_private.stage_cannot_get(u.id, k.items, k.sent_at);
          if coalesce((v_detail ->> 'cannot_get_all')::boolean, false) then
            v_whose := 'us'; v_blocker := 'paper_cannot_get'; v_since := app_private.stage_ts(v_detail ->> 'cannot_get_at');
          end if;
          v_nudge := app_private.stage_paper_nudge(u.id, 'link', k.id, k.created_at);
        elsif v_wrong is not null then
          v_stage := 'asked'; v_whose := 'them'; v_blocker := 'wrong_paper'; v_since := k.submitted_at;
          v_detail := v_detail || jsonb_build_object('answered_at', k.submitted_at, 'missing', v_wrong);
        elsif v_link_answered and k.submitted_at >= v_first then
          v_stage := 'decision'; v_whose := 'us'; v_blocker := 'team_decision'; v_since := k.submitted_at;
          v_detail := v_detail || jsonb_build_object('answered_at', k.submitted_at);
        elsif v_asked is not null and not v_answered and v_asked > now() - interval '3 days' then
          v_stage := 'asked'; v_whose := 'them'; v_blocker := 'ai_question_open'; v_since := v_asked;
          v_told := greatest(v_asked, s.followup_nudged_at); v_via := 'Messenger';
          v_detail := v_detail || jsonb_build_object('asked_at', v_asked, 'reminded', s.followup_nudged_at is not null,
            'questions', jsonb_array_length(case when jsonb_typeof(s.followup_questions) = 'array' then s.followup_questions else '[]'::jsonb end));
        else
          v_stage := 'decision'; v_whose := 'us'; v_blocker := 'team_decision';
          v_since := greatest(v_first,
                              case when v_asked is not null and not v_answered then v_asked + interval '3 days' end,
                              case when v_asked is not null and v_answered
                                   then coalesce(app_private.stage_ts(v_loop ->> 'evaluated_through'), v_asked) end);
          if v_asked is not null then
            v_detail := v_detail || jsonb_build_object('asked_at', v_asked, 'answered', v_answered);
          end if;
        end if;

      elsif s.id is not null then
        -- interview opened, not sent
        v_stage := 'interview_open'; v_whose := 'them'; v_since := s.created_at;
        select * into ii from public.intake_interviews x where x.pre_screening_id = s.id;
        v_seen := greatest(v_seen, ii.updated_at);
        select count(*), count(*) filter (where coalesce(s.draft_answers ? q.id, false)),
               (array_agg(q.id order by q.o) filter (where not coalesce(s.draft_answers ? q.id, false)))[1],
               (array_agg(q.kind order by q.o) filter (where not coalesce(s.draft_answers ? q.id, false)))[1]
          into v_total, v_done, v_next_id, v_next_kind
          from (select coalesce(e ->> 'id', e ->> 'q') as id,
                       case when coalesce(e ->> 'id', e ->> 'q') = 'intro' then 'video' else coalesce(e ->> 'kind', e ->> 'type', 'text') end as kind, o
                  from jsonb_array_elements(case when jsonb_typeof(s.questions) = 'array' then s.questions else '[]'::jsonb end)
                       with ordinality t(e, o)) q
         where q.id is not null;
        -- The money questions and the talk after them come BEFORE the last question, 'medical' (src/app/screen/page.tsx).
        if s.intake_flow and s.intake is null and ii.finished_at is null and (v_next_id is null or v_next_kind = 'medical') then
          v_part := case when ii.pre_screening_id is null then 'money' else 'interview' end;
          v_next_id := null; v_next_kind := null;
        end if;
        v_blocker := case
          when coalesce(v_done, 0) = 0 and s.draft_at is null then 'nothing_answered'
          when v_next_id is not null and v_next_kind = 'video' then 'videos_left'
          when v_next_id is not null and v_next_kind in ('photo', 'doc') then 'papers_left'
          when v_next_id is not null then 'questions_left'
          when v_part is not null then 'questions_left'
          else 'not_sent' end;
        v_detail := jsonb_strip_nulls(jsonb_build_object(
          'answered', coalesce(v_done, 0), 'total', coalesce(v_total, 0), 'next', v_next_id, 'next_kind', v_next_kind,
          'part', coalesce(v_part, case when v_next_id is not null then 'questions' else 'send' end),
          'last_answer_at', greatest(s.draft_at, ii.updated_at)));
        v_told := greatest(
          case when s.intake_remind_result = 'sent' then s.intake_reminded_at end,
          (select max(n.sent_at) from public.signup_no_papers_steps n where n.user_id = u.id and n.voided_at is null),
          case when coalesce(u.prescreen_start_nudge_result, '') not in ('', 'unreached') and u.prescreen_start_nudged_at > s.created_at
               then u.prescreen_start_nudged_at end);
        v_via := case when v_told is null then null
                      when v_told = u.prescreen_start_nudged_at then u.prescreen_start_nudge_result
                      when v_told = s.intake_reminded_at then 'Messenger'
                      else (select nullif(array_to_string(n.ways, '+'), '') from public.signup_no_papers_steps n
                             where n.user_id = u.id and n.voided_at is null and n.sent_at = v_told limit 1) end;
        if v_told is null and u.prescreen_start_nudge_result = 'unreached' and u.prescreen_start_nudged_at > s.created_at then
          v_detail := v_detail || jsonb_build_object('tried_at', u.prescreen_start_nudged_at);
        end if;
        -- Our interview told them "not yet" and a day to come back: nothing is expected from them before it.
        if ii.not_now_until > (now() at time zone 'Asia/Manila')::date then
          v_stage := 'closed'; v_whose := 'nobody'; v_blocker := 'not_yet'; v_since := coalesce(ii.finished_at, ii.updated_at);
          v_detail := jsonb_build_object('retry_on', ii.not_now_until);
        end if;

      elsif v_contact and not coalesce(u.prescreen_path, false) then
        -- not on the interview path (they did not come in by a /screen link): the app tells them to book the call
        v_stage := 'book_call'; v_whose := 'them'; v_blocker := 'call_not_booked';
        v_since := coalesce(least(u.messenger_verified_at, u.whatsapp_verified_at), u.created_at);
        v_booking := app_private.stage_last_booking(u.id);
        v_detail := jsonb_build_object('old_path', true, 'connected_at', v_since) || v_booking;
        if v_booking ? 'released_at' then
          v_blocker := 'call_slot_released'; v_since := app_private.stage_ts(v_booking ->> 'released_at');
        elsif v_booking ? 'cancelled_at' then
          v_since := greatest(app_private.stage_ts(v_booking ->> 'cancelled_at'), v_since);
        end if;

      elsif v_contact then
        v_stage := 'interview_start'; v_whose := 'them'; v_blocker := 'not_started';
        v_since := coalesce(least(u.messenger_verified_at, u.whatsapp_verified_at), u.created_at);
        v_told := case when coalesce(u.prescreen_start_nudge_result, '') not in ('', 'unreached') then u.prescreen_start_nudged_at end;
        v_via := case when v_told is not null then u.prescreen_start_nudge_result end;
        v_detail := jsonb_build_object('reminders', coalesce(u.prescreen_start_nudges, 0));
        if v_told is null and u.prescreen_start_nudged_at is not null then
          v_detail := v_detail || jsonb_build_object('tried_at', u.prescreen_start_nudged_at);
        end if;

      -- A code asked for = they stand at the Messenger step, also when the first questions are empty: the app let people
      -- past them, and before Nov 25 and Dec 2, 2026 they did not exist.
      elsif (u.about_you_at is not null and u.household_pledge_at is not null)
            or u.messenger_stuck_alerted_at is not null or exists (select 1 from public.contact_verification_codes c where c.user_id = u.id) then
        v_stage := 'contact'; v_whose := 'them'; v_blocker := 'no_contact';
        -- old codes are cleared away; our alert about a code they did not finish says they asked before it
        v_first := least((select min(c.created_at) from public.contact_verification_codes c where c.user_id = u.id), u.messenger_stuck_alerted_at);
        v_since := case when u.about_you_at is not null and u.household_pledge_at is not null
                        then greatest(u.about_you_at, u.household_pledge_at) else v_first end;
        v_detail := jsonb_strip_nulls(jsonb_build_object('skipped', u.contact_step_skipped_at is not null, 'tried_messenger', v_first is not null,
          'questions_open', case when u.about_you_at is null or u.household_pledge_at is null then true end,
          'help_at', case when u.messenger_stuck_alerted_at >= u.created_at then u.messenger_stuck_alerted_at end));
        v_nudge := app_private.stage_signup_email(u.id);
        if u.prescreen_start_nudged_at is not null then
          v_detail := v_detail || jsonb_build_object('tried_at', u.prescreen_start_nudged_at);
        end if;

      else
        v_stage := 'signup'; v_whose := 'them'; v_blocker := 'first_questions'; v_since := u.created_at;
        -- the household promise is asked since Dec 2, 2026: nothing is said about it for people from before
        v_detail := jsonb_strip_nulls(jsonb_build_object('about_you', u.about_you_at is not null,
          'household', case when u.created_at >= '2026-12-03 00:00+00' or u.household_pledge_at is not null then u.household_pledge_at is not null end,
          'help_at', case when u.messenger_stuck_alerted_at >= u.created_at then u.messenger_stuck_alerted_at end));
        v_nudge := app_private.stage_signup_email(u.id);
        if u.prescreen_start_nudged_at is not null then
          v_detail := v_detail || jsonb_build_object('tried_at', u.prescreen_start_nudged_at);
        end if;
      end if;
    end if;
  end if;

  -- a request that ran out and is not what they are stuck on now: still worth a word
  if lx.id is not null and v_blocker <> 'request_expired' and v_stage not in ('active', 'closed') and lx.created_at > now() - interval '52 days' then
    v_detail := v_detail || jsonb_build_object('ran_out_at', lx.created_at + interval '7 days');
  end if;

  -- a reminder about papers, or the sign-up email, that reached them after the last one we know of, or one that reached nobody
  if v_nudge ? 'told_at' and app_private.stage_ts(v_nudge ->> 'told_at') > coalesce(v_told, '-infinity'::timestamptz) then
    v_told := app_private.stage_ts(v_nudge ->> 'told_at'); v_via := v_nudge ->> 'via';
    v_detail := v_detail || jsonb_build_object('reminded', true);
  elsif v_nudge ? 'tried_at' then
    v_detail := v_detail || jsonb_build_object('tried_at', v_nudge -> 'tried_at');
  end if;

  -- where the app itself saw them stop: better than what we can work out from the answers
  if v_stage in ('signup', 'contact', 'interview_start', 'interview_open', 'book_call') then
    v_app := app_private.stage_signup_stuck(u.id);
    v_last := coalesce(app_private.stage_ts(v_detail ->> 'last_answer_at'), '-infinity'::timestamptz);
    if v_stage in ('signup', 'contact') and u.messenger_verified_at is null and v_app ? 'contact' then
      v_detail := v_detail || jsonb_build_object('contact_stuck', v_app -> 'contact' -> 'label', 'contact_stuck_at', v_app -> 'contact' -> 'at');
    end if;
    -- An answer saved long after the screen was noted = they moved on and the newer note never came: not used.
    if v_stage in ('interview_start', 'interview_open') and v_app ? 'screen'
       and app_private.stage_ts(v_app -> 'screen' ->> 'at') > v_last - interval '1 hour' then
      v_detail := v_detail || jsonb_build_object('stuck_at', v_app -> 'screen' -> 'label', 'stuck_since', v_app -> 'screen' -> 'at');
    end if;
    -- A camera or sound problem counts only when nothing came after it.
    if v_stage in ('interview_start', 'interview_open') and v_app ? 'problem'
       and app_private.stage_ts(v_app -> 'problem' ->> 'at')
           >= greatest(v_last, coalesce(app_private.stage_ts(v_app -> 'screen' ->> 'at'), '-infinity'::timestamptz)) then
      v_detail := v_detail || jsonb_build_object('problem', v_app -> 'problem' -> 'label', 'problem_at', v_app -> 'problem' -> 'at');
    end if;
    if v_app ? 'no_push' and not coalesce((v_reach ->> 'push')::boolean, false) then
      v_detail := v_detail || jsonb_build_object('no_push', v_app -> 'no_push' -> 'label');
    end if;
  end if;

  return jsonb_build_object(
    'stage', v_stage,
    'since', v_since,
    'whose', v_whose,
    'blocker', v_blocker,
    'detail', coalesce(v_detail, '{}'::jsonb),
    'reach', v_reach,
    'last_seen_at', v_seen,
    'last_told_at', v_told,
    'last_told_via', case when v_told is not null then v_via end);
end;
$function$;


CREATE OR REPLACE FUNCTION app_private.requests_waiting()
 RETURNS TABLE(loan_id uuid, user_id uuid, name text, since timestamp with time zone, line text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select l.id, u.id,
         coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''), nullif(btrim(u.username), ''), 'No name'),
         s.since, app_private.stage_team_line(p.st)
    from public.loans l
    join public.users u on u.id = l.borrower_user_id
    cross join lateral (select app_private.person_stage(u.id) as st offset 0) p
    cross join lateral (select coalesce(app_private.stage_ts(p.st ->> 'since'), l.on_hold_since, l.created_at) as since) s
   where l.loan_status::text = 'Requested' and l.funded_at is null and not coalesce(l.is_test, false) and u.is_test is not true
     -- a request runs out after 7 days
     and (l.created_at > now() - interval '8 days' or l.on_hold_reason = 'id_payout_in_progress')
     and p.st -> 'detail' ->> 'request_id' = l.id::text
     and p.st ->> 'stage' <> 'board'
     and (p.st ->> 'whose' = 'us'
          -- our own software has a few minutes; after an hour it is stuck, and that is ours too
          or (p.st ->> 'whose' = 'system' and s.since < now() - interval '1 hour'
              -- a paper in Claude's waiting line is not stuck: it is read at the next batch, and no person can speed it up
              and p.st -> 'detail' ->> 'reader' is distinct from 'claude'));
$function$;


CREATE OR REPLACE FUNCTION app_private.stage_team_line(p jsonb)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  b text := coalesce(p ->> 'blocker', '');
  dt jsonb := coalesce(p -> 'detail', '{}'::jsonb);
  r jsonb := coalesce(p -> 'reach', '{}'::jsonb);
  v_since timestamptz := app_private.stage_ts(p ->> 'since');
  v_ago text := coalesce(app_private.stage_ago(app_private.stage_ts(p ->> 'since')), 'some time');
  v_told timestamptz := app_private.stage_ts(p ->> 'last_told_at');
  v_money text := app_private.stage_money((dt ->> 'amount')::numeric);
  v_req text;
  v_form text;
  v_told_words text;
  v_missing text := app_private.stage_list(dt -> 'missing');
  v_ours text := app_private.stage_list(dt -> 'waiting_on_us');
  v_reading text := app_private.stage_list(dt -> 'reading');
  v_cannot text := app_private.stage_list(dt -> 'cannot_get');
  -- job F: "Stopped at: the photo at work (Dec 24). Camera or microphone not allowed."
  v_app text := concat_ws(' ', (dt ->> 'stuck_at') || coalesce(' (' || app_private.stage_day(app_private.stage_ts(dt ->> 'stuck_since')) || ')', '') || '.',
                               (dt ->> 'problem') || '.');
  v_ask text;
  v_call text := to_char(app_private.stage_ts(dt ->> 'call_at') at time zone 'Asia/Bangkok', 'Mon FMDD, FMHH12:MI AM');
  v_flag text := app_private.stage_flag_words(dt -> 'flags' ->> 0);
  v_push text := coalesce(' ' || (dt ->> 'no_push') || ': better to call them.', '');
  -- the Messenger alert saves only the moment: it may have gone out, reached nobody, or told only the team
  v_help text := 'Messenger help was sent or tried ' || app_private.stage_day(app_private.stage_ts(dt ->> 'help_at')) || '.';
  -- a booking that is gone, who cancelled it when we know
  v_cancel text := case
    when dt ? 'cancelled_at' then case when dt ->> 'cancelled_by' = 'us' then 'we' else 'they' end || ' cancelled their call '
      || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'cancelled_at')), '(day not saved)')
    when dt ? 'booked_at' then 'the call they booked ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'booked_at')), 'before') || ' was cancelled' end;
  -- "Oct 2 (84 days)": the day and how long, never a weekday
  v_since_words text;
  v_no_reach boolean := not (coalesce((r ->> 'push')::boolean, false) or coalesce((r ->> 'messenger')::boolean, false)
    or coalesce((r ->> 'whatsapp')::boolean, false) or coalesce((r ->> 'viber')::boolean, false) or coalesce((r ->> 'telegram')::boolean, false));
  out text;
begin
  v_req := 'Request' || coalesce(' for ' || v_money, '');
  v_since_words := coalesce(app_private.stage_day(v_since) || ' (' || v_ago || ')', 'a day we could not read');
  v_form := 'Loan form' || coalesce(' for ' || v_money, '');
  v_told_words := case
    when v_told is not null then 'Reminded ' || app_private.stage_day(v_told) || coalesce(' (' || replace(p ->> 'last_told_via', '+', ', ') || ')', '') || '.'
    when dt ? 'tried_at' then 'A reminder was tried ' || app_private.stage_day(app_private.stage_ts(dt ->> 'tried_at')) || ', nothing reached them.'
    when v_help is not null then v_help
    when v_no_reach and coalesce((r ->> 'email')::boolean, false) then 'No reminder on record, we only have their email.'
    when v_no_reach then 'No reminder: we have no way to reach them.'
    else 'No reminder on record.' end
    || case when v_help is not null and (v_told is not null or dt ? 'tried_at') then ' ' || v_help else '' end || v_push;
  v_ask := case
    when dt ? 'asked_at' then 'Asked ' || app_private.stage_day(app_private.stage_ts(dt ->> 'asked_at'))
      || coalesce(' (' || replace(p ->> 'last_told_via', '+', ', ') || ')', '')
      || case when coalesce((dt ->> 'opened')::boolean, false) then ', opened' else ', not opened' end
      || case when coalesce((dt ->> 'reminded')::boolean, false) then ', reminded'
              when dt ? 'tried_at' then ', a reminder reached nobody' else '' end || ', no answer.'
    else 'Nobody asked them yet.' end;

  out := case
    when b = 'first_questions' then
      'Signed up ' || v_ago || ' ago, first questions not finished'
      || case when dt ->> 'about_you' = 'true' and dt ->> 'household' = 'false' then ' (about you done, the household promise is not)' else '' end || '. '
      || coalesce((dt ->> 'contact_stuck') || '. ', '') || v_told_words
    when b = 'no_contact' then
      case when coalesce((dt ->> 'questions_open')::boolean, false) then 'Asked for a Messenger code ' else 'First questions done ' end
      || v_ago || ' ago, Messenger not connected'
      || case when dt ? 'contact_stuck' then ': ' || (dt ->> 'contact_stuck')
                || coalesce(' (' || app_private.stage_day(app_private.stage_ts(dt ->> 'contact_stuck_at')) || ')', '')
              when coalesce((dt ->> 'tried_messenger')::boolean, false) and not coalesce((dt ->> 'questions_open')::boolean, false) then ' (they started, it did not finish)' else '' end
      || case when coalesce((r ->> 'push')::boolean, false) then '. We can still reach them by notification.'
              when not v_no_reach then '. We can still reach them another way.'
              when coalesce((r ->> 'email')::boolean, false) then '. We only have their email.'
              else '. We cannot reach them.' end
      || case when v_told is not null or dt ? 'tried_at' or v_help is not null then ' ' || v_told_words else v_push end
    when b = 'not_started' then 'Ready for the interview for ' || v_ago
      || case when v_app <> '' then ', opened it and answered nothing. ' || v_app || ' ' else ', never opened it. ' end || v_told_words
    when b = 'other_market' then 'Indonesia track: not followed on this list.'
    when b = 'nothing_answered' then 'Opened the interview ' || v_ago || ' ago, answered nothing. ' || coalesce(nullif(v_app, '') || ' ', '') || v_told_words
    when b in ('videos_left', 'questions_left', 'papers_left') then
      'Interview started ' || v_ago || ' ago' || case when dt ? 'stuck_at' then '. ' || rtrim(v_app, '.') else ', stopped at '
      || case when dt ->> 'part' = 'money' then 'the money questions'
              when dt ->> 'part' = 'interview' then 'the interview after the money questions'
              when b = 'videos_left' then 'a video'
              when b = 'papers_left' then case when dt ->> 'next_kind' = 'photo' then 'a photo' else 'a paper' end
              else 'a question' end || case when dt ? 'problem' then ': ' || (dt ->> 'problem') else '' end end
      || ' (' || coalesce(dt ->> 'answered', '0') || ' of ' || coalesce(dt ->> 'total', '0') || ' answered'
      || coalesce(', last one ' || app_private.stage_day(app_private.stage_ts(dt ->> 'last_answer_at')), '') || '). ' || v_told_words
    when b = 'not_sent' then 'Interview answered, never sent. Started ' || v_ago || ' ago. ' || coalesce(nullif(v_app, '') || ' ', '') || v_told_words
    when b = 'ai_not_graded' then
      'Sent the interview ' || v_ago || ' ago, our AI has not graded it'
      || case when coalesce((dt ->> 'too_long')::boolean, false) then ': too long, our system is stuck.' else ' yet.' end
    when b = 'ai_grade_failed' then
      'Sent the interview ' || v_ago || ' ago, our AI could not grade it'
      || case when p ->> 'whose' = 'us' then ' after ' || coalesce(dt ->> 'tries', '3') || ' tries: look yourself.' else ', it tries again by itself.' end
    when b = 'team_decision' then
      case when dt ? 'answered_at' then 'They answered your question ' || app_private.stage_day(app_private.stage_ts(dt ->> 'answered_at')) || ': waiting ' || v_ago || ' for your yes or no.'
           when dt ? 'asked_at' and not coalesce((dt ->> 'answered')::boolean, false) then 'Asked on Messenger ' || app_private.stage_day(app_private.stage_ts(dt ->> 'asked_at')) || ', never answered: waiting for your yes or no.'
           else 'Waiting ' || v_ago || ' for your yes or no.' end
      || coalesce(' To look at: ' || v_flag || '.', '')
    when b = 'wrong_paper' then
      'They sent another paper than we asked for (' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'answered_at')), 'day not saved')
      || '). Still missing: ' || coalesce(v_missing, 'a paper') || '. Their page asks for it again, nothing new yet (' || v_ago || ').'
    when b = 'answer_not_read' then
      'They answered what ' || coalesce(nullif(dt ->> 'asked_by', ''), 'the team') || ' asked ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'answered_at')), 'them')
      || ', nobody has looked (' || v_ago || '). '
      || case dt ->> 'after'
           when 'rejected' then 'They were turned down ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'decided_at')), 'before') || ' and asked again after that.'
           when 'not_fit' then 'They were "not a fit" ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'decided_at')), 'before') || ' and asked again after that.'
           when 'approved' then 'Approved, no open request.'
           when 'good' then 'Good fit since ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'decided_at')), 'a while')
             || case when dt ? 'call_at' then ', call booked for ' || v_call || ' (Bangkok).'
                     when dt ? 'released_at' then ', did not confirm the call they booked: slot given up '
                       || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'released_at')), '') || ', none booked now.'
                     when v_cancel is not null then ', ' || v_cancel || ', none booked now.'
                     else ', no call booked now.' end
           else 'Asked again after we closed it.' end
    when b = 'ai_question_open' and dt ? 'betting' then
      'Our AI asked them on Messenger ' || v_ago || ' ago, no answer yet.'
    when b = 'ai_question_open' then
      'Our AI asked ' || coalesce(nullif(dt ->> 'questions', '0'), 'a few') || ' questions on Messenger ' || v_ago || ' ago, no answer yet'
      || case when coalesce((dt ->> 'reminded')::boolean, false) then ' (reminded once).' else '.' end
    when b = 'team_question_open' then
      coalesce(nullif(dt ->> 'asked_by', ''), 'The team') || ' asked them for ' || coalesce(dt ->> 'things', '1') || ' thing'
      || case when dt ->> 'things' = '1' then '' else 's' end || ' ' || v_ago || ' ago'
      || case when coalesce((dt ->> 'opened')::boolean, false) then ': opened, no answer' else ': not opened' end
      || case when coalesce((dt ->> 'reminded')::boolean, false) then ', reminded.'
              when dt ? 'tried_at' then ', a reminder reached nobody.' else '.' end
      || coalesce(' They say they cannot get: ' || v_cannot || '.', '')

    -- a request that waits for a call: holds awaiting_call, no_show
    when dt ? 'request_id' and b in ('call_not_booked', 'call_slot_released', 'call_booked', 'call_missed', 'call_no_outcome', 'call_done_no_decision') then
      v_req || ' held since ' || v_since_words || ': '
      || case when b = 'call_booked' then
                case when dt ->> 'hold' = 'awaiting_call' then 'first call' else 'new call' end
                || ' booked for ' || coalesce(v_call, 'a day we could not read') || ' (Bangkok)'
                || case when coalesce((dt ->> 'confirmed')::boolean, false) then ', confirmed.' else ', not confirmed.' end
              when b = 'call_no_outcome' then 'the call was ' || coalesce(v_call, 'booked') || ', nobody marked how it went.'
              when b = 'call_done_no_decision' then 'the call is done (' || coalesce(v_call, 'day not saved') || ') but the request is still held: a person must look.'
              when b = 'call_slot_released' then case when dt ->> 'hold' = 'no_show' then 'they missed their call, booked again,' else 'they booked their first call,' end
                || ' did not confirm it and the slot was given up ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'released_at')), '') || '.'
              when v_cancel is not null and b = 'call_not_booked' then 'waiting for a call: ' || v_cancel || ', none booked now.'
              when dt ->> 'hold' = 'awaiting_call' and b = 'call_not_booked' then 'waiting for their first call, none booked.'
              when dt ->> 'hold' = 'awaiting_call' then 'waiting for their first call. They missed the one on ' || coalesce(v_call, 'a day we could not read') || ' and have not booked again.'
              else 'they missed their call' || coalesce(' on ' || v_call, '') || ' and have not booked a new one.' end
    when b = 'call_not_booked' then
      case when coalesce((dt ->> 'old_path')::boolean, false) then
                'Messenger connected ' || coalesce(app_private.stage_ago(app_private.stage_ts(dt ->> 'connected_at')), v_ago) || ' ago, '
                || coalesce(v_cancel || ', none booked now', 'no call booked') || ' (not on the interview path).'
           else 'Good fit since ' || coalesce(app_private.stage_day(coalesce(app_private.stage_ts(dt ->> 'good_at'), v_since)), 'a while')
                || coalesce(', ' || v_cancel || ', none booked now. ', ', told to book a call, none booked. ') || v_told_words end
    when b = 'call_slot_released' then
      'Booked a call, did not confirm it: the slot was given up ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'released_at')), 'since')
      || '. They have to book again. '
      || case when coalesce((dt ->> 'old_path')::boolean, false) then 'Not on the interview path.'
              else 'Good fit since ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'good_at')), 'a while') || '. ' || v_told_words end
    when b = 'call_booked' then
      'Call booked for ' || coalesce(v_call, 'a day we could not read') || ' (Bangkok)'
      || case when coalesce((dt ->> 'confirmed')::boolean, false) then ', confirmed.' else ', not confirmed.' end
    when b = 'call_missed' then 'Missed their call on ' || coalesce(v_call, app_private.stage_day(v_since), 'a day we could not read') || '. They have to book again.'
    when b = 'call_no_outcome' then 'Call was ' || coalesce(v_call, app_private.stage_day(v_since), 'booked') || ', nobody marked how it went.'
    when b = 'call_done_no_decision' then 'Call done ' || coalesce(app_private.stage_day(v_since), '') || ', not approved or turned down yet.'

    when b = 'form_not_opened' then
      -- Loan forms are saved since late Nov 18, 2026: before that, no form on record says nothing.
      'Approved ' || v_ago || ' ago, ' || case when v_since >= '2026-11-19 00:00+00' then 'never opened the loan form.' else 'no loan request on record.' end
      || case when dt ->> 'id_check' = 'false' then ' ID check not done.' else '' end
    when b = 'form_no_amount' then 'Loan form open for ' || v_ago || ', no amount typed.'
    when b like 'form_stopped_at_%' then
      v_form || ' not sent: stopped ' || v_ago || ' ago at "' || replace(substr(b, length('form_stopped_at_') + 1), '_', ' ') || '".'
      || case when v_told is not null or dt ? 'tried_at' then ' ' || v_told_words else '' end
    when b = 'request_expired' then
      'Their request' || coalesce(' for ' || v_money, '') || ' ran out ' || coalesce(app_private.stage_day(v_since), 'a while ago') || ' after 7 days, no new one sent.'
      || coalesce(' It was held, waiting for ' || case dt ->> 'held_for'
           when 'awaiting_call' then 'their video call'
           when 'no_show' then 'a new call (they missed theirs)'
           when 'awaiting_proof' then 'papers, or for our look at them'
           when 'team_check' then 'our decision (betting in their history)'
           when 'over_cap' then 'our decision (more than their cap)'
           when 'risk_stop' then 'our decision (our risk check said stop)'
           when 'team_hidden' then 'us (our team had hidden it)'
           when 'paid_scammer' then 'us (an old scam hold)'
           when 'not_sent' then 'nothing: a rule had turned it down'
           else 'us (' || replace(dt ->> 'held_for', '_', ' ') || ')' end || '.', '')
    when b = 'paper_missing' then
      case when dt ? 'request_id' then v_req || ' held, ' || coalesce('still missing: ' || v_missing, 'waiting for what we asked') || '. ' || v_ask
           else v_form || ' not sent, still missing: ' || coalesce(v_missing, 'a paper') || ' (' || v_ago || ').'
                || case when v_told is not null or dt ? 'tried_at' then ' ' || v_told_words else '' end end
      || coalesce(' They say they cannot get: ' || v_cannot || '.', '')
    when b = 'paper_cannot_get' then
      case when dt ? 'request_id' then v_req || ' held'
           when dt ? 'things' then coalesce(nullif(dt ->> 'asked_by', ''), 'The team') || ' asked them ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'asked_at')), 'before')
           else v_form || ' not sent' end
      || ': they say they cannot get ' || coalesce(v_cannot, 'what is missing')
      || coalesce(' (told us ' || app_private.stage_day(app_private.stage_ts(dt ->> 'cannot_get_at')) || ')', '') || '. You decide what they can send instead.'
    when b = 'paper_reading' then
      case when dt ? 'request_id' then v_req || ' held' else v_form || ' not sent yet' end || case when dt ->> 'reader' = 'claude'
              then ': Claude reads their ' || coalesce(v_reading, 'papers') || ' at the next batch. Nothing to do.'
              else ': our AI is reading their ' || coalesce(v_reading, 'papers') || '.' end
    when b = 'paper_question_open' then
      case when dt ? 'request_id' then v_req || ' held' else v_form || ' not sent' end
      || ': our AI asked about ' || coalesce(v_missing, 'a paper') || ', not answered (' || v_ago || ').'
    when b = 'locked_pdf' then
      case when dt ? 'request_id' then v_req || ' held' else v_form || ' not sent' end
      || ': their PDF is locked, we wait for the password (' || v_ago || ').'
    when b = 'paper_team_check' then v_form || ' not sent, waiting for our check: ' || coalesce(v_ours, 'a paper') || ' (' || v_ago || ').'

    -- a held request, one true sentence for each loans.on_hold_reason
    when b = 'team_check_papers' then
      v_req || ' held: '
      || case when dt ? 'answered_at' then 'they sent back what we asked ' || app_private.stage_day(app_private.stage_ts(dt ->> 'answered_at')) || ', nobody has looked'
              when v_ours is not null then 'waiting for our check: ' || v_ours
              else 'nobody has looked yet' end
      || ' (' || v_ago || ').' || coalesce(' Still missing: ' || v_missing || '.', '') || coalesce(' They say they cannot get: ' || v_cannot || '.', '')
    when b = 'team_check_betting' then v_req || ' held since ' || v_since_words || ': betting in their history, you decide.'
    when b = 'team_check_over_cap' then v_req || ' held since ' || v_since_words || ': they asked for more than their cap, you decide.'
    when b = 'team_check_not_sent' then v_req || ' turned down by a rule ' || v_ago || ' ago: it closes by itself.'
      || case when v_since < now() - interval '1 hour' then ' Still here after an hour: a person must look.' else '' end
    when b = 'team_check_id_payout_in_progress' then v_req || ' (Indonesia), sent ' || v_ago || ' ago: Moodeng started paying it out. Check that it went out: if it failed, pay it by hand.'
    when b = 'team_check_rebooked' then v_req || ' held since ' || v_since_words || ': they booked a new call, so it should be back on the board. A person must look.'
    when b = 'team_check_team_hidden' then v_req || ' held since ' || v_since_words || ': our team hid it and they are not told. Put it back or remove it.'
    when b = 'team_check_risk_stop' then v_req || ' held since ' || v_since_words || ': our risk check says stop, you decide.'
    when b = 'team_check_paid_scammer' then v_req || ' held since ' || v_since_words || ': an old scam hold we stopped using on Dec 22. A person must look.'
    when b = 'team_check_not_approved' then v_req || ' sent ' || v_ago || ' ago, but they are not approved to borrow: decide on their page.'
    when b like 'team_check_%' then
      v_req || ' held: ' || replace(substr(b, length('team_check_') + 1), '_', ' ') || ', a person must look. Since ' || v_since_words || '.'
    when b = 'not_funded' then
      v_req || ' sent ' || v_ago || ' ago, on the board, not funded yet.'
      || case when dt ->> 'mark' = 'rebooked' then ' Back on the board after a missed call' || coalesce(': new call ' || v_call, '') || '.' else '' end
    when b = 'repaying' then 'Has a loan out.'
    when b = 'no_open_loan' then 'Repaid, no new request.'
    when b = 'not_yet' then 'Our interview told them "not yet": they can come back ' || coalesce(to_char((dt ->> 'retry_on')::date, 'Mon FMDD'), 'later') || '.'
    when b in ('rejected', 'not_fit', 'blocked', 'ghosted') then 'Closed (' || replace(b, '_', ' ') || ').'
    else null end;
  if b in ('ai_question_open', 'team_question_open', 'team_decision') and dt ? 'betting' then
    out := out || app_private.betting_goal_line(dt -> 'betting');
  end if;
  if dt ? 'loan_out' then
    out := out || ' They also have a ' || coalesce(app_private.stage_money((dt -> 'loan_out' ->> 'amount')::numeric) || ' ', '') || 'loan out since '
      || coalesce(app_private.stage_day(app_private.stage_ts(dt -> 'loan_out' ->> 'funded_at')), 'a day we could not read') || '.';
  end if;
  if dt ? 'ran_out_at' then
    out := rtrim(out) || ' Their last request ran out ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'ran_out_at')), 'before') || '.';
  end if;
  return coalesce(out, 'Stage: ' || coalesce(p ->> 'stage', 'unknown') || '.');
exception when others then
  -- odd saved data never takes the list down
  return 'Stage: ' || coalesce(p ->> 'stage', 'unknown') || '. Open the person to see why.';
end;
$function$;
