-- Papers before send (George, 2026-12-15: borrowers "cant finish the request unless they submit all the info"; it asks
-- "before she is even allowed to send the request in"). Same switch as 20261215220000_papers_rule: papers_rule
-- (off | on; missing or odd = off). The loan FORM stops and collects the papers before the request goes out
-- (src/views/dashboard/components/PapersStep.tsx); the trigger and the proof guard stay as the backstop.
--
-- 1) public.paper_sends: which paper a send from the loan form was for (an unread send has no doc_type yet).
-- 2) public.submit_my_paper(paper, files, amount, repay): the /documents send (submit_income_document, the same AI
--    read, the locked-PDF password ask) plus that note. History, payslips, where the pay arrives.
-- 3) app_private.papers_history_ok: a document's 28 days must fall inside the last 90 days (a history sent today
--    covering March no longer counts); statements and sign-up reads as before.
-- 4) app_private.papers_check: as in 20261215220000 with (3) for the history (the /proof link's words unchanged).
-- 5) app_private.paper_states(user, reason) and public.my_papers(reason): each paper with a state
--      missing | reading (a send for it is being read) | not_enough (read; code short_history, old_history,
--      half_month, unreadable, wrong_paper, locked_pdf, no_money) | waiting_team (our read failed, or took over 3 minutes) |
--      done. Never team notes, reasons the team typed, scores, flags, limits or amounts.
-- 6) app_private.papers_ask: asks on the link only what has nothing (enough) sent for it; when everything was sent from
--    the form and some is still being read, the request is parked for a person (a 'submitted' row, no message).
-- 7) public.evidence_card_begin: also open while papers_rule is on (the bill and GScore sends from the form).
--
-- 8) public.paper_passes + papers_pass_set / papers_pass_get: the team lets one person send ONE loan without the papers
--    (paid in cash, no way to get one), for 7 days, with the reason and who did it. app_private.papers_pass reads it.
--
-- SECURITY DEFINER, search_path ''. Safe to run twice. Edge functions: none (check-loan-input already reads the bill
-- and GScore; kyc-cross-check already reads income documents).
-- ROLLBACK: re-run 20261215220000 (papers_check, papers_ask) and 20261214140000 (evidence_card_begin);
--           drop function public.my_papers(text), app_private.paper_states(uuid, text), public.submit_my_paper(text, jsonb, numeric, numeric),
--           app_private.papers_history_ok(uuid); drop table public.paper_sends.
-- Tests: supabase/tests/papers_before_send.test.sql.

-- 1) Which paper a form send was for ---------------------------------------------------------------------------------
create table if not exists public.paper_sends (
  doc_id uuid primary key references public.income_documents(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  paper text not null check (paper in ('papers_history', 'papers_payslips', 'papers_pay_lands')),
  created_at timestamptz not null default now()
);
create index if not exists paper_sends_user_idx on public.paper_sends (user_id, paper, created_at desc);
alter table public.paper_sends enable row level security;
revoke all on public.paper_sends from public, anon, authenticated;
grant select on public.paper_sends to service_role;

-- 2) A send from the loan form: the /documents send, plus which paper it was for ------------------------------------
create or replace function public.submit_my_paper(p_paper text, p_files jsonb, p_amount numeric default null, p_repay numeric default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if p_paper is null or p_paper not in ('papers_history', 'papers_payslips', 'papers_pay_lands') then
    raise exception 'unknown paper';
  end if;
  -- Same checks, same read, same daily cap as a /documents send.
  v_id := public.submit_income_document(p_files, null, p_amount, p_repay);
  insert into public.paper_sends (doc_id, user_id, paper) values (v_id, v_uid, p_paper) on conflict (doc_id) do nothing;
  return v_id;
end;
$$;

-- 3) A month of history inside the last 90 days -------------------------------------------------------------------------
-- A document counts when at least 28 of its days fall in the last 90 (its own dates, not the day it was sent).
-- The statement step and the sign-up history card keep raise_proof_parts' rule (sent in the last 90 days).
create or replace function app_private.papers_history_ok(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since timestamptz := now() - interval '90 days';
begin
  return exists (
      select 1 from public.income_documents d
      where d.user_id = p_user and d.status = 'done' and d.created_at >= v_since
        and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
        and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
        and coalesce(d.extracted->>'readable', 'true') <> 'false'
        and coalesce(app_private.paper_days_in_window(d.extracted, d.created_at), 0) >= 28)
    or exists (
      select 1 from public.borrower_statements b
      where b.user_id = p_user and b.status in ('complete', 'partial') and b.submitted_at >= v_since and coalesce(b.days_covered, 0) >= 28)
    or exists (
      select 1 from public.pre_screenings p
      cross join lateral (select app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'gcash') as read) r
      where p.user_id = p_user and p.created_at >= v_since and r.read is not null and app_private.evidence_read_days(r.read) >= 28);
exception when others then
  return false;
end;
$$;

-- A history read's days: all of them (span) and those inside the last 90 days (window). Its end = its printed end,
-- else the day it was sent (as raise_proof_parts). Null when no start date was read.
create or replace function app_private.paper_span_days(p_extracted jsonb, p_sent timestamptz)
returns integer
language sql
stable
set search_path = ''
as $$
  select (coalesce(app_private.evidence_try_date(p_extracted->>'period_end'), p_sent::date)
          - app_private.evidence_try_date(p_extracted->>'period_start') + 1)::int;
$$;
create or replace function app_private.paper_days_in_window(p_extracted jsonb, p_sent timestamptz)
returns integer
language sql
stable
set search_path = ''
as $$
  -- No start date read = no days (greatest() would skip the null and count the whole window).
  select case when app_private.evidence_try_date(p_extracted->>'period_start') is not null then
    greatest(0, (least(coalesce(app_private.evidence_try_date(p_extracted->>'period_end'), p_sent::date), current_date)
          - greatest(app_private.evidence_try_date(p_extracted->>'period_start'), current_date - 89) + 1))::int end;
$$;

-- 4) The papers (as 20261215220000, history from (3)) -------------------------------------------------------------------
create or replace function app_private.papers_check(p_user uuid, p_reason text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since timestamptz := now() - interval '90 days';
  v_parts jsonb := app_private.raise_proof_parts(p_user);
  v_ok text[];                -- item ids of links the team reviewed as fine in the last 90 days
  v_intake jsonb;             -- newest sign-up answers (src/lib/intake/cards.ts IntakeAnswers)
  v_reads jsonb;
  v_work text;
  v_type text;
  v_kind text;
  v_pay boolean;
  v_used boolean;
  v_gscore boolean;
  v_checkin jsonb;           -- newest returning check-in (src/lib/loanCheckin.ts CheckinAnswers), when there is one
  v_landing text;
  out jsonb := '[]'::jsonb;
begin
  -- Sent on a proof link and reviewed fine: never asked again for 90 days (the uploads are not read into the tables
  -- below). A team link's "GCash or Maya history" counts as the history.
  select coalesce(array_agg(distinct i->>'id'), '{}') into v_ok
  from public.proof_requests p, jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
  where p.user_id = p_user and p.status = 'reviewed' and p.review = 'ok' and coalesce(p.reviewed_at, p.created_at) >= v_since;
  if 'wallet' = any(v_ok) then v_ok := v_ok || 'papers_history'::text; end if;

  select coalesce(p.intake, p.draft_intake), p.intake_reads into v_intake, v_reads
  from public.pre_screenings p where p.user_id = p_user order by p.created_at desc limit 1;
  -- The returning borrower's check-in (builder A's table; may not be there yet). Every row holds all its answers.
  if to_regclass('public.loan_checkins') is not null then
    execute 'select c.answers from public.loan_checkins c where c.user_id = $1 order by c.created_at desc limit 1'
      into v_checkin using p_user;
  end if;
  -- What they do: the check-in is newer than the sign-up, so it decides when it says (job | sell | family | none).
  -- Sign-up keeps it as a plain string (IntakeAnswers.work: job | sell | family | student | none).
  if v_checkin->>'work' in ('job', 'sell', 'family', 'none') then
    v_kind := case v_checkin->>'work' when 'job' then 'payslip' when 'sell' then 'earnings' else 'none' end;
  else
    v_work := v_intake->>'work';
    select lower(coalesce(u.income_type, '')) into v_type from public.users u where u.id = p_user;
    v_kind := case
      when v_work in ('family', 'student', 'none') or v_type = 'none' then 'none'
      when v_work = 'sell' or v_type in ('freelance', 'self-employed', 'self_employed', 'business', 'gig') then 'earnings'
      else 'payslip' end;
  end if;

  -- (a) a month of history
  out := out || jsonb_build_array(jsonb_build_object('id', 'papers_history', 'label', 'One month of GCash or bank history',
    'hint', 'Screenshots or a PDF of the last 30 days, with the dates showing',
    'done', app_private.papers_history_ok(p_user) or 'papers_history' = any(v_ok)));

  -- (b) what they earn: the whole month of payslips (or an agreed COE) for a job, earnings papers otherwise
  if v_kind = 'payslip' then
    v_pay := 'papers_payslips' = any(v_ok)
      or exists (
        select 1 from public.income_documents d
        where d.user_id = p_user and d.status = 'done' and d.created_at >= v_since
          and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
          and coalesce(d.extracted->>'readable', 'true') <> 'false'
          and (
            (d.doc_type = 'payslip' and (
               d.metrics->'pay_month'->>'status' = 'full'
               or d.decision = 'approved'
               -- read before the month was worked out: a payslip whose own period is a month
               or (d.metrics->'pay_month' is null
                   and app_private.evidence_try_date(d.extracted->>'period_end') - app_private.evidence_try_date(d.extracted->>'period_start') + 1 >= 27)))
            or exists (
              select 1 from jsonb_array_elements(case when jsonb_typeof(d.metrics->'pay_papers') = 'array' then d.metrics->'pay_papers' else '[]'::jsonb end) pp
              where pp->'agreed' = 'true'::jsonb and pp->'name_matches' = 'true'::jsonb
                and jsonb_typeof(pp->'amount') = 'number' and (pp->>'amount')::numeric > 0
                and pp->>'kind' in ('coe', 'salary_notice', 'contract'))))
      or exists (
        select 1 from public.pre_screenings p
        where p.user_id = p_user and p.created_at >= v_since
          and ((p.payslip_month->>'status' = 'full' and p.payslip_month->>'agreed' = 'true')
               or app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'proof')->'pay_halves'->>'full' = 'true'));
    out := out || jsonb_build_array(jsonb_build_object('id', 'papers_payslips', 'label', 'Payslips for the whole month',
      'hint', 'Paid twice a month? Send both payslips. A COE with your pay also works', 'done', v_pay));
  elsif v_kind = 'earnings' then
    out := out || jsonb_build_array(jsonb_build_object('id', 'papers_payslips', 'label', 'Proof of what you earn',
      'hint', 'Your earnings or payout screen, or your sales records for the month',
      'done', coalesce((v_parts->>'income')::boolean, false) or 'papers_payslips' = any(v_ok)));
  end if;

  -- (c) the bill, only when the loan is for one; sent in the last 90 days
  if app_private.papers_reason_is_bill(p_reason) then
    out := out || jsonb_build_array(jsonb_build_object('id', 'papers_bill', 'label', 'The bill', 'hint', 'A photo of the bill this loan will pay',
      'done', 'papers_bill' = any(v_ok)
        or exists (select 1 from public.pre_screenings p where p.user_id = p_user and p.created_at >= v_since
                     and app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'bill') is not null)
        or exists (select 1 from public.borrower_evidence e where e.user_id = p_user and e.key = 'bills:bill'
                     and e.value->'readable' = 'true'::jsonb and e.updated_at >= v_since)));
  end if;

  -- (d) GScore: they said they borrowed from a lending app (owe one now, or used one before) and we have no score
  -- Used an app: the newer check-in decides when it answered (app.used yes | no, or owes an app now); else sign-up
  -- (apphist.used, or debts.who has 'app').
  if v_checkin->'app'->>'used' in ('yes', 'no') then
    v_used := v_checkin->'app'->>'used' = 'yes'
      or coalesce(v_checkin->'debts'->>'has' = 'yes' and (v_checkin->'debts'->'who') ? 'app', false);
  else
    v_used := coalesce(v_intake->'apphist'->>'used' = 'yes', false)
      or coalesce(v_intake->'debts'->>'has' = 'yes' and (v_intake->'debts'->'who') ? 'app', false);
  end if;
  -- A score on file anywhere: typed (check-in app.gscore, sign-up apphist / appdebt.gscore), or a GScore screenshot
  -- read (intake_reads.gscore, borrower_evidence debts:gscore), or a proof link reviewed fine.
  v_gscore := jsonb_typeof(v_checkin->'app'->'gscore') = 'number'
    or jsonb_typeof(v_intake->'apphist'->'gscore') = 'number' or jsonb_typeof(v_intake->'appdebt'->'gscore') = 'number'
    or (v_reads->'gscore'->>'status' = 'read' and v_reads->'gscore'->'readable' = 'true'::jsonb)
    or exists (select 1 from public.borrower_evidence e where e.user_id = p_user and e.key = 'debts:gscore' and e.value->>'status' = 'read')
    or 'papers_gscore' = any(v_ok);
  if v_used then
    out := out || jsonb_build_array(jsonb_build_object('id', 'papers_gscore', 'label', 'Your GScore',
      'hint', 'A screenshot of the GScore screen in your GCash app', 'done', coalesce(v_gscore, false)));
  end if;

  -- (e) where the pay arrives, only when a history covers the payday and the pay is not in it
  select l.status into v_landing from public.pay_landings l where l.user_id = p_user;
  if v_landing = 'not_landed' then
    out := out || jsonb_build_array(jsonb_build_object('id', 'papers_pay_lands', 'label', 'Where your pay arrives',
      'hint', 'The history of the account your pay goes into, showing your last payday. Paid in cash? Tap “I don’t have this” and tell us',
      'done', 'papers_pay_lands' = any(v_ok)));
  end if;
  return out;
end;
$$;

-- 5) Each paper and where it stands ---------------------------------------------------------------------------------------
-- From papers_check (done) and the newest send for it in the last day: a form send (paper_sends) for history, payslips
-- and where the pay arrives; the newest bill / GScore read attempt (evidence_card_attempts) for those two.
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
        elsif d.status in ('failed', 'skipped') then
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

-- The signed-in borrower's papers for this loan reason. {on:false}: switch off, signed out, a test account, the
-- Indonesia track, or a pass (income_doc_passes): the form is exactly as before. park = the proof guard is on, so a
-- request whose papers we could not read in time can go out and wait for a person (otherwise they wait for the read).
create or replace function public.my_papers(p_reason text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not app_private.papers_rule_on() then return jsonb_build_object('on', false); end if;
  if exists (select 1 from public.users u where u.id = v_uid and (coalesce(u.is_test, false) or u.market is not distinct from 'ID')) then
    return jsonb_build_object('on', false);
  end if;
  if app_private.papers_pass(v_uid) then return jsonb_build_object('on', false, 'pass', true); end if;
  -- The team funded them without the papers in the last 90 days: the backstop does not ask them (papers_ask),
  -- so the form does not either.
  if exists (select 1 from public.proof_requests p where p.user_id = v_uid and p.funded_anyway_loan is not null
             and p.funded_anyway_at > now() - interval '90 days') then
    return jsonb_build_object('on', false);
  end if;
  return jsonb_build_object('on', true, 'pass', false,
    'park', coalesce((select s.is_on from app_private.proof_guard_settings() s), false),
    'papers', app_private.paper_states(v_uid, p_reason));
end;
$$;

-- 6) The backstop's one ask ---------------------------------------------------------------------------------------------
create or replace function app_private.papers_ask(p_user uuid, p_reason text, p_pre_screening uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_papers jsonb;
  v_items jsonb;
  v_waiting jsonb;
  v_id uuid;
begin
  -- Two requests at the same moment must not make two asks.
  perform pg_advisory_xact_lock(hashtextextended('papers_rule:' || p_user::text, 0));
  -- A link they have not answered, or answered and nobody reviewed yet: that one stands (the proof guard parks on it).
  if exists (select 1 from public.proof_requests p where p.user_id = p_user
             and (p.status = 'submitted' or (p.status = 'open' and p.expires_at > now()))) then
    return null;
  end if;
  if p_pre_screening is not null and exists (select 1 from public.proof_requests p where p.pre_screening_id = p_pre_screening) then
    return null;
  end if;
  -- The team funded them without the papers ("Fund anyway") in the last 90 days: they decided, so not asked again.
  if exists (select 1 from public.proof_requests p where p.user_id = p_user and p.funded_anyway_loan is not null
             and p.funded_anyway_at > now() - interval '90 days') then
    return null;
  end if;
  -- Each paper with its state (app_private.paper_states): one with nothing sent for it (or a send that is not
  -- enough) is asked on the link; one the loan form sent and we are still reading (or could not read) is NOT asked
  -- again: the request is parked for a person instead, with no message to them.
  v_papers := app_private.paper_states(p_user, p_reason);
  select coalesce(jsonb_agg(jsonb_build_object('id', x->>'id', 'kind', 'proof', 'label', x->>'label', 'hint', x->>'hint') order by o), '[]'::jsonb)
    into v_items
  from jsonb_array_elements(v_papers) with ordinality t(x, o) where x->>'state' in ('missing', 'not_enough');
  select coalesce(jsonb_agg(jsonb_build_object('id', x->>'id', 'kind', 'proof', 'label', x->>'label', 'hint', x->>'hint') order by o), '[]'::jsonb)
    into v_waiting
  from jsonb_array_elements(v_papers) with ordinality t(x, o) where x->>'state' in ('reading', 'waiting_team');
  if jsonb_array_length(v_items) > 0 then
    insert into public.proof_requests (user_id, items, created_by, papers, pre_screening_id)
    values (p_user, v_items, 'Papers rule', v_papers, p_pre_screening)
    returning id into v_id;
    perform app_private.proof_request_call('proof_request_send', v_id);
    return v_id;
  end if;
  if jsonb_array_length(v_waiting) = 0 then return null; end if;
  -- Everything was sent from the loan form; some of it is still being read, or we could not read it. "Submitted"
  -- = the proof guard parks the request (awaiting_proof) and reminds the team to look; nothing is sent to them.
  insert into public.proof_requests (user_id, items, created_by, papers, pre_screening_id, status, submitted_at, sent_at)
  values (p_user, v_waiting, 'Papers rule', v_papers, p_pre_screening, 'submitted', now(), now())
  returning id into v_id;
  return v_id;
end;
$$;

-- 7) The bill and GScore read gate (as 20261214140000, plus the papers rule) -------------------------------------------
create or replace function public.evidence_card_begin(p_user uuid, p_card text, p_path text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila';
  v_count int;
  v_id bigint;
begin
  if p_user is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  if p_card is null or p_card not in ('bill', 'gscore') then
    return jsonb_build_object('ok', false, 'reason', 'bad_card');
  end if;
  if p_path is null or p_path !~ ('^' || p_user::text || '/evidence/' || p_card || '-[A-Za-z0-9-]{1,64}\.(jpg|png|webp|heic|heif|pdf)$') then
    return jsonb_build_object('ok', false, 'reason', 'bad_path');
  end if;
  if not (app_private.evidence_switch_on('evidence_dashboard', p_user)
          or (p_card = 'bill'
              and lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'raise_needs_proof'), 'off'))) = 'on')
          -- The loan form's papers step (20261215230000): the bill and the GScore are sent from there.
          or app_private.papers_rule_on())
     or exists (select 1 from public.users u where u.id = p_user and u.market = 'ID') then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('evidence_card_begin:' || p_user::text || ':' || p_card, 0));
  select count(*) into v_count from public.evidence_card_attempts a
   where a.user_id = p_user and a.card = p_card and a.created_at >= v_day;
  if v_count >= 6 then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  insert into public.evidence_card_attempts (user_id, card, path) values (p_user, p_card, p_path) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$function$;

revoke all on function public.submit_my_paper(text, jsonb, numeric, numeric) from public, anon;
grant execute on function public.submit_my_paper(text, jsonb, numeric, numeric) to authenticated;
revoke all on function app_private.papers_history_ok(uuid) from public, anon, authenticated;
revoke all on function app_private.paper_span_days(jsonb, timestamptz) from public, anon, authenticated;
revoke all on function app_private.paper_days_in_window(jsonb, timestamptz) from public, anon, authenticated;
revoke all on function app_private.papers_check(uuid, text) from public, anon, authenticated;
revoke all on function app_private.paper_states(uuid, text) from public, anon, authenticated;
revoke all on function app_private.papers_ask(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.my_papers(text) from public, anon;
grant execute on function public.my_papers(text) to authenticated;
revoke all on function public.evidence_card_begin(uuid, text, text) from public, anon, authenticated;
grant execute on function public.evidence_card_begin(uuid, text, text) to service_role;

-- 8) The team's "Let them send without papers" ------------------------------------------------------------------------
create table if not exists public.paper_passes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  given_by uuid,
  reason text not null,
  created_at timestamptz not null default now(),
  ends_at timestamptz not null,
  cancelled_at timestamptz
);
create index if not exists paper_passes_user_idx on public.paper_passes (user_id, created_at desc);
alter table public.paper_passes enable row level security;
revoke all on public.paper_passes from public, anon, authenticated;
grant select on public.paper_passes to service_role;

-- As 20261215220000 (the income_doc_passes setting), or a team pass: until it ends, is taken back, or a loan is funded.
create or replace function app_private.papers_pass(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.paper_passes p
             where p.user_id = p_user and p.cancelled_at is null and now() < p.ends_at
               and not exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.funded_at > p.created_at)) then
    return true;
  end if;
  return exists (
    select 1
    from public.telegram_bot_settings s, jsonb_array_elements(s.value::jsonb) p
    where s.key = 'income_doc_passes'
      and p->>'user' = p_user::text
      and now() between (p->>'from')::timestamptz and (p->>'until')::timestamptz
      and not exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.funded_at > (p->>'from')::timestamptz));
exception when others then
  return false;
end;
$$;

-- Admins only. {rule_on, pass: {reason, ends_at, by} | null}: the button shows only while the rule is on.
create or replace function public.papers_pass_get(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return jsonb_build_object('rule_on', app_private.papers_rule_on(), 'pass', (
    select jsonb_build_object('reason', p.reason, 'ends_at', p.ends_at, 'by', (select coalesce(u.display_name, u.username) from public.users u where u.id = p.given_by))
    from public.paper_passes p
    where p.user_id = p_user and p.cancelled_at is null and now() < p.ends_at
      and not exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.funded_at > p.created_at)
    order by p.created_at desc limit 1));
end;
$$;

-- Admins only. A reason (3+ letters) gives a 7-day pass; null takes it back.
create or replace function public.papers_pass_set(p_user uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if p_reason is not null and length(btrim(p_reason)) < 3 then raise exception 'a reason is needed'; end if;
  perform pg_advisory_xact_lock(hashtextextended('papers_pass:' || p_user::text, 0));
  update public.paper_passes set cancelled_at = now() where user_id = p_user and cancelled_at is null;
  if p_reason is not null then
    insert into public.paper_passes (user_id, given_by, reason, ends_at)
    values (p_user, auth.uid(), left(btrim(p_reason), 300), now() + interval '7 days');
  end if;
  return public.papers_pass_get(p_user);
end;
$$;
revoke all on function app_private.papers_pass(uuid) from public, anon, authenticated;
revoke all on function public.papers_pass_get(uuid) from public, anon;
grant execute on function public.papers_pass_get(uuid) to authenticated;
revoke all on function public.papers_pass_set(uuid, text) from public, anon;
grant execute on function public.papers_pass_set(uuid, text) to authenticated;
