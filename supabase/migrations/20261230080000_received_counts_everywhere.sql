-- A paper that arrived is not "missing", whichever door it came in by.
--
-- Before: only a send on the loan form or on a team link counted before it was read. A file from the Documents page, the
-- bot's send link or the Messenger chat stayed "missing" until its read, and with Claude as the reader that takes 50 to
-- 110 minutes. In that time every asker (they all read app_private.still_needed) asked for the paper just sent.
--
-- Now: 1. app_private.papers_received: what arrived and is not read yet, from every door.
--      2. app_private.paper_states: when we know which paper it is, it holds that paper as a send on the loan form does.
--         When we do not know, the paper stays "missing" (the form still takes it, nobody is held up) and the row only
--         says that such a file is there ("received", "unsure"), so that nobody asks for the paper just now.
--      3. app_private.still_needed: also says whose turn it is, the one thing to fix, and the unread file.
-- After 24 hours an unread file no longer holds a paper: the person is asked again, not left stuck.
--
-- Nothing here sends a message or changes a row. Safe to run again.
--
-- ROLLBACK: paper_states from 20261229020000_keep_or_new_limit.sql, still_needed from
-- 20261230020000_asks_counted_exactly.sql, then drop function app_private.papers_received(uuid, int).

-- ── 1 ── what arrived and is not read yet ──────────────────────────────────────────────────────────────────────────
-- One row per send. "paper" is a guess before the read; null = it can be any paper. A file we know is something else (a
-- bill, an ID, a permit) is left out: it must never stand for a history.
-- A chat photo and the paper made from it (messengerPhotoIntake.ts) share no id and no path. So:
--   what a paper from the chat is = the labels of the photos sent around the time it was made (more photos join it for 3 minutes);
--   a chat photo counts for 30 minutes at most, and only until a paper is made from the chat at that time or later: from
--   then on the paper speaks for it, read or not.
create or replace function app_private.papers_received(p_user uuid, p_hours int default 24)
returns table (at timestamptz, door text, ref text, files int, paper text, why text)
language sql
stable
security definer
set search_path = ''
as $$
  with docs as (
    select d.id, d.created_at, s.paper, d.note,
           case when s.doc_id is not null then 'form' when d.note like 'Sent on Messenger%' then 'messenger_file' else 'documents' end as door,
           case when jsonb_typeof(d.files) = 'array' then jsonb_array_length(d.files) else 0 end as files,
           case when d.status <> 'failed' then 'unread' when d.read_retry_at is not null then 'waits_retry' else 'failed_ours' end as why
      from public.income_documents d
      left join public.paper_sends s on s.doc_id = d.id
     where d.user_id = p_user and d.decision is null and d.created_at > now() - make_interval(hours => p_hours)
       -- a failed read that says "send it again" is an answer
       and (d.status in ('pending', 'processing') or (d.status = 'failed' and d.verdict is distinct from 'resend'))
  ),
  -- The photo sorter's words (messengerAttachmentRelevance.ts). A PDF is 'file', and a photo it could not name has none.
  chat as (
    select m.id, coalesce(m.sent_at, m.created_at) as at, m.skipped,
           case when m.category = 'money_history' then 'papers_history'
                when m.category in ('payslip', 'job_paper') then 'papers_payslips'
                when coalesce(m.category, 'unchecked') in ('file', 'unchecked', 'unsorted') then 'unknown'
                else 'none' end as is_a
      from public.messenger_attachments m
     where m.user_id = p_user and m.kind is distinct from 'video'
       and coalesce(m.sent_at, m.created_at) > now() - make_interval(hours => p_hours) - interval '5 minutes'
  )
  select d.created_at, d.door, d.id::text, d.files, d.paper, d.why from docs d where d.door = 'form'
  union all
  -- The Documents page keeps what they picked in the note: "I have a job · Payslip — their own words" (incomeDocKinds.ts
  -- sendNote). The send link and the sign-up's history step keep nothing.
  select d.created_at, d.door, d.id::text, d.files,
         case when k.title in ('GCash or Maya history', 'Bank statement') then 'papers_history'
              when k.title in ('Payslip', 'Earnings screen', 'Shop income screen') then 'papers_payslips' end, d.why
    from docs d
   cross join lateral (select split_part(split_part(coalesce(d.note, ''), ' — ', 1), ' · ', 2) as title) k
   where d.door = 'documents' and k.title not in ('SSS contributions', 'Business permit', 'Remittance receipts')
     -- "Send something else" on the loan form: other_proofs holds the one paper it stands for
     and coalesce(d.note, '') not like 'Instead of %'
  union all
  select d.created_at, d.door, d.id::text, d.files,
         case when g.history and not g.payslips then 'papers_history' when g.payslips and not g.history then 'papers_payslips' end, d.why
    from docs d
   cross join lateral (select coalesce(bool_or(c.is_a = 'papers_history'), false) as history, coalesce(bool_or(c.is_a = 'papers_payslips'), false) as payslips,
                              coalesce(bool_and(c.is_a = 'none'), false) as other
                         from chat c where c.at between d.created_at - interval '5 minutes' and d.created_at + interval '3 minutes') g
   where d.door = 'messenger_file' and not g.other
  union all
  select c.at, 'messenger', min(c.id::text), count(*)::int, nullif(c.is_a, 'unknown'), 'unread'
    from chat c
   where c.skipped is null and c.is_a <> 'none' and c.at > now() - interval '30 minutes'
     and not exists (select 1 from public.income_documents i
                      where i.user_id = p_user and i.note like 'Sent on Messenger%' and i.created_at >= c.at - interval '1 minute')
   group by c.at, c.is_a;
$$;
revoke all on function app_private.papers_received(uuid, int) from public, anon, authenticated;

-- ── 2 ── the state of each paper ───────────────────────────────────────────────────────────────────────────────────
-- As 20261229020000 (the text live on 2026-12-30). What is new is marked "20261230080000", plus the field "received".
create or replace function app_private.paper_states(p_user uuid, p_reason text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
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
  v_in record;
  v_received jsonb;
  out jsonb := '[]'::jsonb;
  v_held text[] := app_private.papers_held_only(p_user, p_reason);
begin
  for x in select * from jsonb_array_elements(app_private.papers_check(p_user, p_reason)) loop
    v_medical := x->>'kind' is not distinct from 'medical';
    v_state := 'missing'; v_code := null; v_days := null; v_doc := null; v_link := null; v_sent := null; v_cash := null; v_file := null; v_none := null; v_wait := false; v_received := null;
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
    elsif x->>'id' <> 'papers_history' and exists (select 1 from public.other_proofs o
                                                   where o.user_id = p_user and o.paper = x->>'id' and o.sent_at > now() - interval '90 days' and o.sent_at > v_again) then
      -- They can't get this one and sent something else for it (say_other_proof): a person decides. Only this paper.
      v_state := 'waiting_team';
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
    -- 20261230080000: a file of this paper came in by any door and is not read yet: not "missing". The same as a send on
    -- this form: "reading" for 3 minutes, then "waiting_team", so the request can go out. Sent before we last asked again,
    -- or before they tapped "paid in cash" when we ask for one screenshot = not it.
    -- A file that can be any paper changes nothing here: the row stays "missing" and only says the file is there.
    if v_state = 'missing' and x->>'id' in ('papers_history', 'papers_payslips', 'papers_pay_lands') then
      select r.at, r.door, r.ref, r.files, r.paper, r.why into v_in from app_private.papers_received(p_user) r
      where r.at > v_again
        and (v_ask is null or r.at > (select max(c.said_at) from public.paid_in_cash_says c where c.user_id = p_user))
        and (r.paper is null or r.paper = x->>'id' or (x->>'id' = 'papers_pay_lands' and r.paper = 'papers_history'))
      order by (r.paper is not null) desc, r.at desc limit 1;
      if found and v_in.paper is not null then
        v_state := case when v_in.at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        v_wait := v_in.why in ('unread', 'waits_retry');   -- our read failed for good = a person's turn
      end if;
      if found then
        -- "ref": the read of this very file must not take it for another one (fileAsks.ts)
        v_received := jsonb_strip_nulls(jsonb_build_object('at', v_in.at, 'door', v_in.door, 'files', v_in.files, 'ref', v_in.ref,
                                                           'unsure', case when v_in.paper is null then true end));
      end if;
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
      -- the unread file that is this paper, or may be it (papers_received)
      'received', v_received,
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
revoke all on function app_private.paper_states(uuid, text) from public, anon, authenticated;

-- ── 3 ── the one list ──────────────────────────────────────────────────────────────────────────────────────────────
-- As 20261230020000, with three optional fields more on each paper.
create or replace function app_private.still_needed(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_reason text;
  v_rows jsonb := '[]'::jsonb;
  x jsonb;
  v_done boolean;
  v_have jsonb;
  v_missing jsonb;
  v_account text;
  v_n int;
  v_last timestamptz;
  v_papers jsonb := '[]'::jsonb;
  v_asks jsonb;
  v_all int;
  v_open int;
begin
  if app_private.papers_rule_on() and not app_private.papers_pass(p_user)
     and exists (select 1 from public.users u where u.id = p_user and u.market is distinct from 'ID') then
    -- The same reason as person_papers: the request, else the one they are writing, else the interview.
    v_reason := coalesce(
      (select l.reason from public.loans l
        where l.borrower_user_id = p_user and l.loan_status::text = 'Requested' and l.funded_at is null and not coalesce(l.is_test, false)
          and l.created_at > now() - interval '7 days' order by l.created_at desc limit 1),
      (select d.reason from public.loan_request_drafts d
        where d.user_id = p_user and d.sent_at is null
          and not exists (select 1 from public.loans n where n.borrower_user_id = p_user and n.created_at >= d.updated_at)
        order by d.updated_at desc limit 1),
      (select app_private.prescreen_reason(coalesce(p.intake, p.draft_intake)) from public.pre_screenings p
        where p.user_id = p_user and p.sent_at is not null order by p.sent_at desc limit 1), '');
    -- The rule's own list WITH what they did on the loan form: said "I have no electric bill" or "paid in cash", sent
    -- another proof, or sent the paper there and it waits for a person ("waiting_team"). papers_check alone calls
    -- all of those not done, the same as a paper never sent.
    v_rows := coalesce(app_private.paper_states(p_user, v_reason), '[]'::jsonb);
  end if;

  for x in select t.p from jsonb_array_elements(v_rows) with ordinality t(p, o) order by t.o loop
    v_done := coalesce((x ->> 'done')::boolean, false);
    v_have := '[]'::jsonb;
    v_missing := '[]'::jsonb;
    v_account := null;
    if x ->> 'id' = 'papers_history' then
      v_have := coalesce(app_private.history_two_months_seen(p_user) -> 'seen', '[]'::jsonb);
      -- The same pick as history_two_months_seen: the account with the most days.
      select case b.kind when 'gcash_history' then 'gcash' when 'maya_history' then 'maya' else 'bank' end into v_account
        from (select l.kind from app_private.history_days_list(p_user) l
               group by l.kind, l.until order by count(*) desc, l.until desc, l.kind limit 1) b;
      -- Two months: the rule gives its first day ("from"). One month gives none.
      if not v_done and x ->> 'from' is not null then
        select coalesce(jsonb_agg(jsonb_build_object('from', r.a, 'to', r.z) order by r.a), '[]'::jsonb) into v_missing
          from (select min(m.day) as a, max(m.day) as z
                  from (select g.day, g.day - (row_number() over (order by g.day))::int as run
                          from (select t::date as day from generate_series((x ->> 'from')::date::timestamp, v_today::timestamp, interval '1 day') t) g
                         where not exists (select 1 from jsonb_array_elements(v_have) h
                                            where g.day between (h ->> 'from')::date and (h ->> 'to')::date)) m
                 group by m.run) r
         where not (r.z >= v_today and r.z - r.a < 2);
      end if;
    end if;
    select count(distinct (a.ref, a.at)), max(a.at) into v_n, v_last from app_private.paper_asks(p_user) a
     where a.paper = case when x ->> 'id' = 'papers_bill' and x ->> 'kind' = 'medical' then 'papers_bill_medical' else x ->> 'id' end;
    v_papers := v_papers || jsonb_build_array(jsonb_build_object(
      'id', x ->> 'id', 'label', x ->> 'label', 'done', v_done,
      'state', case when not v_done then x ->> 'state' end, 'kind', x ->> 'kind',
      'account', v_account, 'have', v_have, 'missing', v_missing, 'asked', v_n, 'last_asked_at', v_last)
      -- 20261230080000: whose turn it is, the one thing to fix, and the unread file. Only when the form's row has them.
      || jsonb_strip_nulls(jsonb_build_object('wait', x -> 'wait', 'code', x -> 'code', 'received', x -> 'received')));
  end loop;

  select count(distinct (a.ref, a.at)) into v_all from app_private.paper_asks(p_user) a;
  select coalesce(jsonb_agg(jsonb_build_object('at', a.at, 'by', a.by, 'paper', a.paper, 'words', left(coalesce(a.words, ''), 200), 'ref', a.ref) order by a.at desc), '[]'::jsonb)
    into v_asks from (select * from app_private.paper_asks(p_user) s order by s.at desc limit 20) a;
  -- A link they can still use or have sent, and nobody has decided it: not looked at, looked at by the app only, or
  -- asked again (by the app or by a person).
  select count(*) into v_open from public.proof_requests q
   where q.user_id = p_user and (q.reviewed_by is null or q.reviewed_by like 'Papers %' or q.review = 'ask_again')
     and (q.status = 'submitted' or (q.status = 'open' and q.declined_at is null and q.expires_at > now()));

  return jsonb_build_object('papers', v_papers, 'asks', v_asks, 'asked_24h', v_all, 'open_links', v_open);
end;
$$;
revoke all on function app_private.still_needed(uuid) from public, anon, authenticated;
