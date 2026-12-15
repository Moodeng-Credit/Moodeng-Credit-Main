-- Papers rule: three gaps (George, 2026-12-15). papers_rule (off | on) is unchanged; everyone it does not touch here
-- sees exactly what they saw before.
--
-- 0) Papers sent on a TEAM proof link count. Reviewed fine (90 days) with a file: cf_bank / cf_payslips / cf_bills /
--    cf_gscore are those papers done (as wallet already was). Link reads (document_scans origin proof_request) count
--    under the income_documents rules: a history = 28 of its days inside the last 90; payslips = a whole month, two
--    halves in one file or across sends (link + /documents). Sent on a link nobody reviewed yet, with a FILE for it:
--    waiting_team (or the one thing its read shows to fix), never "missing" — so the form, papers_ask and
--    papers_for_prescreen do not ask for it again. Typed text alone never counts.
--
-- 1) Lending apps in their own history. app_private.lending_apps_seen(user): the lending app names (GLoan, Atome,
--    Home Credit, …; whole words, named apps only, never a bare "loan" or "credit", never Moodeng) found in the last 90
--    days of history lines they sent (income_documents.extracted.transactions: description + source_text, done, not
--    declined), plus the lender names the statement step (borrower_statements.lender_names) and the sign-up history
--    read (pre_screenings.intake_reads.<card>.history.bet.lenders) already matched; those two keep NO lines, only
--    names, and a name counts only when it is on this list too. Never throws: an error is an empty list.
--    papers_check asks for the GScore when that list is not empty, even if they said "no" (same words; they are not
--    told what we saw). The team sees apps_seen (private.screening_papers_for_team).
-- 2) Medicine, hospital and other fees are a bill. papers_reason_is_bill: + medicine, hospital, clinic, prescription,
--    fees (not fare), …; the school bus / service and a water refilling business or pump are not bills; "school" counts
--    when they pay / enrol for it (never an allowance or baon) and as the sign-up purpose "school". papers_reason_is_medical
--    (sickReason.ts ILLNESS + papers words + purpose "health"; never someone who WORKS at a hospital or clinic) picks the
--    medical ones: that row is "The prescription or hospital bill", read with the medical words (check-loan-input
--    evidence_card_read, purpose 'medical') and kept as borrower_evidence need:loan_paper. The app names that upload
--    <uid>/evidence/bill-med-<id>, so the electricity bill and the prescription never stand in for each other.
--    The example reasons both sides are tested on: src/test/fixtures/papersBillReasons.json (emmaChecklist.ts twin).
-- 3) Paid in cash. public.say_paid_in_cash(): the signed-in borrower says so, only while their pay landing is
--    not_landed or asked under 3b (anything else: nothing saved). public.paid_in_cash_says keeps the time; for 90 days the "Where your pay
--    arrives" paper is waiting_team, so the request is parked for a person like every other waiting paper. History and
--    payslips are still asked for. The team sees paid_in_cash (Manila date) in screening_papers_for_team, and
--    medical_paper (the prescription / hospital bill read) for Emma's list.
-- 3b) pay_landings 'unclear' was never asked. Now asked too when the newest payday is 3–60 days ago and no history
--    covers payday to payday + 7, or to today when that comes first (app_private.pay_lands_from; the same days as
--    payLanding.ts coversPayday), with the dates in the hint ("from 30 Nov to today"); "I'm paid in cash" works on it.
--    A history sent that stops before those days = old_history ("Send it from 30 Nov to today"). A new history — on the
--    form or on a team link — waits ("being read" / waiting_team) until the landing is worked out again with it
--    (kyc-cross-check, and documentScans.ts after a proof-link read), then the row goes or turns not_landed. A payslip
--    paid to bank A with only bank B histories (payLanding.ts 'unclear', both banks known) is asked even though B covers
--    the days.
--
-- Second pass (independent review, 2026-12-15; this migration was not applied yet):
--  * A request never goes out with a paper missing or waiting. papers_ask stood down when ANY link was submitted, but
--    proof_hold_needed parks only on the NEWEST link: a missing paper behind an older unreviewed link went out free.
--    Now papers_ask stands down only when the guard really parks on the newest link (app_private.papers_link_parks);
--    otherwise it opens a link for what is missing, or a "sent" link holding the waiting papers (nothing asked of the
--    borrower), and the request is parked on it. When the team reviews a link while a request is parked, the papers
--    rule looks again first (trigger papers_reask_after_review). papers_for_prescreen returns "waiting" too.
--  * Faults are named only when the read shows them (a send after "ask again" is waiting_team until read; a payslip
--    is one half only when recent, in pesos and dated). remittance and the team's p_… items with a file wait for the
--    team (never asked blindly, never "done"); typed text alone is never a paper, except "I can't get this" ticked ok.
--  * Lending app names that are also people, banks or shops (Tala, Tonik, OLP, Sloan, Mabilis Cash) count only with a
--    loan word on the same line; G-Loan, Peso Loan, Una Cash, Ok Peso are accepted.
--  * Emma's list reads history, payslips and bill from paper_states, as the form does (papers_states).
--  * Every `exception when others` here says why in the database log (raise warning, function name + SQLERRM).
--
-- SECURITY DEFINER, search_path ''. Safe to run twice. Functions replaced from their newest bodies: papers_check
-- (20261215230000), paper_states (20261215240000), papers_reason_is_bill (20261215220000), screening_papers_for_team
-- (20261215205000), papers_ask (20261215230000), papers_for_prescreen (20261215220000), papers_history_ok
-- (20261215230000). Edge functions: check-loan-input (evidenceCardRead.ts purpose 'medical'), kyc-cross-check and the
-- functions that bundle documentScans.ts / payLanding.ts (pay landing after a proof-link read, bank names), the
-- pre-screening functions that bundle papersRule.ts ("waiting").
-- ROLLBACK: re-run those seven bodies from their migrations; drop trigger papers_reask_after_review on
--           public.proof_requests; drop function app_private.papers_reask_after_review(), public.say_paid_in_cash(),
--           app_private.lending_apps_seen(uuid), app_private.papers_reason_is_medical(text),
--           app_private.papers_reason_text(text), app_private.paper_link_items(text), app_private.paper_link_scans(uuid),
--           app_private.paper_link_ok(uuid), app_private.paper_slips_full(uuid),
--           app_private.paper_link_state(uuid, text, boolean), app_private.papers_link_parks(uuid),
--           app_private.pay_lands_from(uuid); drop table public.paid_in_cash_says.
-- Tests: supabase/tests/papers_before_send.test.sql (and papers_rule.test.sql).

-- 0) Papers sent on a TEAM proof link count ----------------------------------------------------------------------------
-- The team's links ask with their own item ids (callFollowups.ts FOLLOWUP_MENU cf_bank / cf_payslips / cf_bills /
-- cf_gscore; src/lib/proofRequests.ts presets wallet, work, remittance, …, and their own p_… items; the papers rule's
-- own papers_*). A file is in proof_requests.files [{item, path, …}]; with document_scans on, its AI read is
-- document_scans origin 'proof_request', slot = the link's id, paths = that item's files. An answer is in
-- proof_requests.answers {item: {text, missing}}: missing = they tapped "I can't get this".
-- A link the team sent back ("ask again") is open again: its reads do not count until they send again, and then only
-- the reads of the new send (made after reviewed_at).

-- The item ids that stand for each paper on a link. 'work' (proof of the job) counts for the payslips only through its
-- read (a payslip), never as reviewed. remittance and the team's own p_… items: paper_link_state.
create or replace function app_private.paper_link_items(p_paper text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_paper
    when 'papers_history' then array['papers_history', 'cf_bank', 'wallet']
    when 'papers_payslips' then array['papers_payslips', 'cf_payslips', 'work']
    when 'papers_bill' then array['papers_bill', 'cf_bills']
    when 'papers_gscore' then array['papers_gscore', 'cf_gscore']
    when 'papers_pay_lands' then array['papers_pay_lands'] end;
$$;
revoke all on function app_private.paper_link_items(text) from public, anon, authenticated;

-- The AI reads of their link files that count: theirs (user_id), last 90 days, readable, and not from a send the team
-- sent back (a re-sent link: only the reads made after the send-back). Read-only.
create or replace function app_private.paper_link_scans(p_user uuid)
returns table (s_slot text, s_paths text[], s_type text, s_extracted jsonb, s_created timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select d.slot, d.paths, coalesce(d.doc_type, d.extracted->>'doc_type'), d.extracted, d.created_at
  from public.document_scans d
  where d.user_id = p_user and d.origin = 'proof_request' and d.created_at >= now() - interval '90 days'
    and coalesce(d.readable, true) and coalesce(d.extracted->>'readable', 'true') <> 'false'
    and not exists (select 1 from public.proof_requests r
                    where r.user_id = p_user and r.id::text = d.slot and r.review = 'ask_again'
                      and (r.status = 'open' or d.created_at <= coalesce(r.reviewed_at, '-infinity'::timestamptz)));
$$;
revoke all on function app_private.paper_link_scans(uuid) from public, anon, authenticated;

-- The papers the team reviewed as fine on a link in the last 90 days, by paper id (papers_bill_medical = the medical
-- loan's paper, never their utility bill). An item counts with a FILE, or when they tapped "I can't get this" and the
-- team still ticked it ok (a person's decision), or when it is an item of the papers rule's own "waiting" link (marked
-- waiting: the papers were sent elsewhere — the loan form, a team link — and the team looked). An item left empty on
-- any other link is not a paper; typed text alone never counts. Read-only.
create or replace function app_private.paper_link_ok(p_user uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct m.paper) filter (where m.paper is not null), '{}')
  from (
    select case
             when i->>'id' in ('papers_history', 'cf_bank', 'wallet') then 'papers_history'
             when i->>'id' in ('papers_payslips', 'cf_payslips') then 'papers_payslips'
             when i->>'id' = 'papers_bill' and (i->>'paper_kind' = 'medical' or i->>'label' = 'The prescription or hospital bill') then 'papers_bill_medical'
             when i->>'id' in ('papers_bill', 'cf_bills') then 'papers_bill'
             when i->>'id' in ('papers_gscore', 'cf_gscore') then 'papers_gscore'
             when i->>'id' = 'papers_pay_lands' then 'papers_pay_lands' end as paper
    from public.proof_requests p
    cross join lateral jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
    cross join lateral (select case when jsonb_typeof(p.answers) = 'object' and jsonb_typeof(p.answers->(i->>'id')) = 'object'
                                    then p.answers->(i->>'id') end as a) ans
    where p.user_id = p_user and p.status = 'reviewed' and p.review = 'ok' and coalesce(p.reviewed_at, p.created_at) >= now() - interval '90 days'
      and jsonb_typeof(i) = 'object'
      and (exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end) f
                   where jsonb_typeof(f) = 'object' and f->>'item' = i->>'id' and coalesce(f->>'path', '') <> '')
           or ans.a->>'missing' = 'true'
           or (p.created_by = 'Papers rule' and i->>'waiting' = 'true'))
  ) m;
$$;
revoke all on function app_private.paper_link_ok(uuid) from public, anon, authenticated;

-- A month of history inside the last 90 days (as 20261215230000), plus a history read from a link's files under the
-- same rule (28 of its days inside the last 90).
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
      where p.user_id = p_user and p.created_at >= v_since and r.read is not null and app_private.evidence_read_days(r.read) >= 28)
    or exists (
      select 1 from app_private.paper_link_scans(p_user) s
      where s.s_type in ('gcash_history', 'maya_history', 'bank_statement')
        and coalesce(app_private.paper_days_in_window(s.s_extracted, s.s_created), 0) >= 28);
exception when others then
  raise warning 'papers_history_ok(%): %', p_user, sqlerrm;
  return false;
end;
$$;
revoke all on function app_private.papers_history_ok(uuid) from public, anon, authenticated;

-- A whole month of payslips when a link's read is part of it: the payslips read from link files plus their other
-- payslip sends (income_documents) in the last 90 days, added up the way payslipMonth.ts payMonth does (newest first,
-- back to back, the same payslip once, two pay-date-only slips 12–18 days apart = two halves; 27+ days = a month).
-- Only when a link payslip read exists: everyone else keeps their income_documents pay_month as before. Never throws.
create or replace function app_private.paper_slips_full(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r record;
  n int := 0;
  v_end date[] := '{}';
  v_days numeric[] := '{}';
  v_emp text[] := '{}';
  v_keys text[] := '{}';
  v_key text;
  v_d numeric;
  v_used int[];
  v_total numeric;
  v_last int;
  v_step numeric;
  v_gap numeric;
  i int;
begin
  if not exists (select 1 from app_private.paper_link_scans(p_user) s where s.s_type = 'payslip') then
    return false;
  end if;
  for r in
    with docs as (
      select s.s_extracted x from app_private.paper_link_scans(p_user) s where s.s_type = 'payslip'
      union all
      select i.extracted from public.income_documents i
      where i.user_id = p_user and i.status = 'done' and i.doc_type = 'payslip' and i.created_at >= now() - interval '90 days'
        and coalesce(i.decision, '') <> 'declined' and i.verdict is distinct from 'resend'
        and coalesce(i.extracted->>'readable', 'true') <> 'false'
    ), slips as (
      -- slipsOf: the list, else the single payslip
      select sl from docs, jsonb_array_elements(case when jsonb_typeof(x->'slips') = 'array' then x->'slips' else '[]'::jsonb end) sl
      where upper(coalesce(x->>'currency', 'PHP')) = 'PHP' and jsonb_typeof(sl) = 'object'
      union all
      select jsonb_build_object('period_start', x->>'period_start', 'period_end', x->>'period_end', 'gross_pay', x->'payslip'->'gross_pay',
                                'net_pay', x->'payslip'->'net_pay', 'employer', x->'payslip'->>'employer')
      from docs
      where upper(coalesce(x->>'currency', 'PHP')) = 'PHP' and jsonb_typeof(x->'payslip') = 'object'
        and (jsonb_typeof(x->'slips') is distinct from 'array' or jsonb_array_length(x->'slips') = 0)
    )
    select app_private.evidence_try_date(sl->>'period_start') as s, app_private.evidence_try_date(sl->>'period_end') as e,
           app_private.safe_num(sl->>'gross_pay') as g, app_private.safe_num(sl->>'net_pay') as nt,
           lower(regexp_replace(regexp_replace(coalesce(sl->>'employer', ''), '\m(inc|corp|corporation|co|company|ltd|opc)\M', '', 'gi'), '[^a-zA-Z0-9]', '', 'g')) as emp,
           sl->>'frequency' as fr
    from slips
    where coalesce(app_private.safe_num(sl->>'gross_pay'), 0) > 0 or coalesce(app_private.safe_num(sl->>'net_pay'), 0) > 0
    order by app_private.evidence_try_date(sl->>'period_end') desc nulls last
  loop
    v_key := coalesce(r.e::text, r.s::text, '') || '|' || coalesce(r.nt::text, '') || '|' || coalesce(r.g::text, '');
    continue when v_key = any(v_keys);
    v_keys := v_keys || v_key;
    n := n + 1;
    v_end := v_end || r.e;
    v_d := case when r.s is not null and r.e is not null and r.e > r.s then (r.e - r.s) + 1
                else case r.fr when 'monthly' then 30 when 'semi_monthly' then 15 when 'biweekly' then 14 when 'weekly' then 7 end end;
    v_days := v_days || v_d;
    v_emp := v_emp || r.emp;
  end loop;
  if n = 0 then return false; end if;
  -- Two pay-date-only slips 12–18 days apart (same employer) are the two halves of a month.
  for i in 1 .. n - 1 loop
    v_gap := v_end[i] - v_end[i + 1];
    if v_days[i] is null and v_days[i + 1] is null and v_gap between 12 and 18
       and (v_emp[i] = '' or v_emp[i + 1] = '' or strpos(v_emp[i], v_emp[i + 1]) > 0 or strpos(v_emp[i + 1], v_emp[i]) > 0) then
      v_days[i] := 15; v_days[i + 1] := 15;
    end if;
  end loop;
  if v_days[1] is null then return false; end if;
  -- The newest payslip at most 75 days old (incomeDocs.ts old_document): an old month is not this month's pay.
  if v_end[1] is null or v_end[1] < (now() at time zone 'Asia/Manila')::date - 75 then return false; end if;
  v_used := array[1];
  v_total := v_days[1];
  for i in 2 .. n loop
    exit when v_total >= 27;
    v_last := v_used[array_length(v_used, 1)];
    continue when v_days[i] is null or v_days[v_last] is null
      or not (v_emp[1] = '' or v_emp[i] = '' or strpos(v_emp[1], v_emp[i]) > 0 or strpos(v_emp[i], v_emp[1]) > 0);
    v_step := v_end[v_last] - v_end[i];
    continue when v_step is null or abs(v_step - v_days[v_last]) > 4;
    v_used := v_used || i;
    v_total := v_total + v_days[i];
  end loop;
  return v_total >= 27;
exception when others then
  raise warning 'paper_slips_full(%): %', p_user, sqlerrm;
  return false;
end;
$$;
revoke all on function app_private.paper_slips_full(uuid) from public, anon, authenticated;

-- A paper sent on a link with a FILE for it, sent (submitted) or reviewed fine, last 90 days: {state, code, days}, or
-- null when there is none. Never "missing" again: waiting_team (a person looks), unless the read of a SENT file of
-- that paper itself shows the one thing to fix:
--   history  read as a history with dates: shorter than 28 days (short_history, its days) or its days are old (old_history)
--   payslips read as peso payslips, all dated, the newest under 75 days old, and together under 27 days (half_month)
-- Anything else (no read, a read of another kind, a foreign currency, an old payslip) is waiting_team.
-- remittance and the team's own p_… items count for the history and the payslips (we cannot tell which they asked
-- for): waiting_team, never a fault, unless their read shows they are neither (then they do not count).
-- 'work' counts for the payslips only when it was read as one. The bill: the medical loan's paper and the utility
-- bill never stand in for each other (p_medical). Read-only; never throws.
-- (An earlier draft of this file had a two-argument version; a call with two arguments must not be ambiguous.)
drop function if exists app_private.paper_link_state(uuid, text);
create or replace function app_private.paper_link_state(p_user uuid, p_paper text, p_medical boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
begin
  if v_own is null then return null; end if;
  for f in
    select p.id, p.status, p.review, p.reviewed_at, x->>'item' as item, x->>'path' as path,
           (select i from jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
            where jsonb_typeof(i) = 'object' and i->>'id' = x->>'item' limit 1) as spec
    from public.proof_requests p
    cross join lateral jsonb_array_elements(case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end) x
    where p.user_id = p_user and coalesce(p.submitted_at, p.created_at) >= now() - interval '90 days'
      and (p.status = 'submitted' or (p.status = 'reviewed' and p.review = 'ok'))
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
        if v_span is not null then
          return jsonb_build_object('state', 'not_enough', 'code', case when v_span >= 28 then 'old_history' else 'short_history' end,
                                    'days', case when v_span < 28 then v_span end);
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
          return jsonb_build_object('state', 'not_enough', 'code', 'half_month');
        end if;
      end if;
    end if;
    return jsonb_build_object('state', 'waiting_team');
  end loop;
  return null;
exception when others then
  raise warning 'paper_link_state(%, %): %', p_user, p_paper, sqlerrm;
  return null;
end;
$$;
revoke all on function app_private.paper_link_state(uuid, text, boolean) from public, anon, authenticated;

-- 3b) A pay landing we cannot settle ('unclear') is asked too, with its dates -------------------------------------------
-- pay_landings 'unclear' (no history covers a payday, or only another bank's) was never asked. Ask "where your pay
-- arrives" when the newest payslip's payday (payLanding.ts: the printed pay date, else the period end) is 3 to 60 days
-- ago (Manila) and no history we hold covers it: from payday to payday + 7, or to today when that is earlier
-- (payLanding.ts PAY_COVER_DAYS / coversPayday, the same days: a history that ends between the two can never be
-- "covered" here and "not covered" there). An older payday (one row is from April) is not asked.
-- Only histories the pay landing has already looked at count (created before pay_landings.checked_at): a new one is
-- "being read" until kyc-cross-check works the landing out again, so a covering history without the pay never frees
-- the request in between. When the payslip names the bank it is paid to and only other banks' histories cover payday
-- (payLanding.ts says so in detail: "The payslip says it is paid to …"), the coverage does not count: asked.
-- Returns that payday, else null. Read-only; never throws.
create or replace function app_private.pay_lands_from(p_user uuid)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_day date;
  v_checked timestamptz;
  v_other_bank boolean;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_to date;
begin
  select l.payday, l.checked_at, coalesce(l.detail, '') like 'The payslip says it is paid to %'
    into v_day, v_checked, v_other_bank
  from public.pay_landings l where l.user_id = p_user and l.status = 'unclear';
  if v_day is null or v_day > v_today - 3 or v_day < v_today - 60 then return null; end if;
  if v_other_bank then return v_day; end if;
  v_to := least(v_day + 7, v_today);
  if exists (select 1 from public.income_documents d
             where d.user_id = p_user and d.status = 'done' and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
               and coalesce(d.decision, '') <> 'declined' and d.created_at <= v_checked
               and app_private.evidence_try_date(d.extracted->>'period_start') <= v_day
               and app_private.evidence_try_date(d.extracted->>'period_end') >= v_to)
     or exists (select 1 from public.document_scans d
                where d.user_id = p_user and coalesce(d.doc_type, d.extracted->>'doc_type') in ('gcash_history', 'maya_history', 'bank_statement')
                  and d.created_at <= v_checked
                  and app_private.evidence_try_date(d.extracted->>'period_start') <= v_day
                  and app_private.evidence_try_date(d.extracted->>'period_end') >= v_to)
     or exists (select 1 from public.borrower_statements b
                where b.user_id = p_user and coalesce(b.submitted_at, b.created_at) <= v_checked
                  and b.date_from <= v_day and b.date_to >= v_to) then
    return null;
  end if;
  return v_day;
exception when others then
  raise warning 'pay_lands_from(%): %', p_user, sqlerrm;
  return null;
end;
$$;
revoke all on function app_private.pay_lands_from(uuid) from public, anon, authenticated;

-- 1) Lending apps in their own history ------------------------------------------------------------------------------------
-- Named lending apps only, whole words, one history line at a time. A few names are also ordinary words or other
-- businesses (a person called Tala, the Tonik bank, OLP, a shop called Sloan, Mabilis Cash Padala): those count only
-- when the same line also says loan, lending, repayment, credit or utang. The statement step's and the sign-up read's
-- lender names keep no lines, so for them those few names never count. When unsure, no match.
create or replace function app_private.lending_apps_seen(p_user uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  out text[] := '{}';
  v_any boolean;
begin
  -- Any app name anywhere in their lines? (One test over all of them together.)
  select coalesce(lower(string_agg(concat_ws(' ', e->>'description', e->>'source_text'), ' | '))
                  ~ '\m(g[-_./\s]*loan|g[-_./\s]*credit|g[-_./\s]*gives|tala|bill[-_./\s]*ease|juan[-_./\s]*hand|cashalo|atome|home[-_./\s]*credit|spay[-_./\s]*later|shopee[-_./\s]*pay[-_./\s]*later|s[-_./\s]*loan|shopee[-_./\s]*loan|laz[-_./\s]*pay[-_./\s]*later|lazada[-_./\s]*pay[-_./\s]*later|digido|moca[-_./\s]*moca|peso[-_./\s]*loan|online[-_./\s]+loans[-_./\s]+pilipinas|olp|tonik|maya[-_./\s]+easy[-_./\s]+credit|maya[-_./\s]+credit|una[-_./\s]*cash|finbro|tendo[-_./\s]*pay|skyro|plentina|ok[-_./\s]*peso|mabilis[-_./\s]*cash|kviku)\M', false)
    into v_any
  from public.income_documents d
  cross join lateral jsonb_array_elements(case when jsonb_typeof(d.extracted->'transactions') = 'array'
                                               then d.extracted->'transactions' else '[]'::jsonb end) e
  where d.user_id = p_user and d.status = 'done' and d.created_at >= now() - interval '90 days'
    and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
    and coalesce(d.decision, '') <> 'declined' and jsonb_typeof(e) = 'object';
  with lines as (
    -- the lines of the histories they sent (a broken transactions value is skipped, never an error)
    -- (one look at all their lines first: most people name no app, and then no line is looked at one by one)
    select x.t, true as has_context
    from (
      select regexp_replace(lower(concat_ws(' ', e->>'description', e->>'source_text')), '[-_./\s]+', ' ', 'g') as t
      from public.income_documents d
      cross join lateral jsonb_array_elements(case when jsonb_typeof(d.extracted->'transactions') = 'array'
                                                   then d.extracted->'transactions' else '[]'::jsonb end) e
      where v_any and d.user_id = p_user and d.status = 'done' and d.created_at >= now() - interval '90 days'
        and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
        and coalesce(d.decision, '') <> 'declined' and jsonb_typeof(e) = 'object') x
    where x.t ~ '\m(g ?loan|g ?credit|g ?gives|tala|bill ?ease|juan ?hand|cashalo|atome|home ?credit|spay ?later|shopee ?pay ?later|s ?loan|shopee ?loan|laz ?pay ?later|lazada ?pay ?later|digido|moca ?moca|peso ?loan|online loans pilipinas|olp|tonik|maya easy credit|maya credit|una ?cash|finbro|tendo ?pay|skyro|plentina|ok ?peso|mabilis ?cash|kviku)\M'
    union all
    -- the statement step's lender names (it keeps no lines)
    select regexp_replace(lower(n), '[-_./\s]+', ' ', 'g'), false
    from public.borrower_statements s, unnest(s.lender_names) n
    where s.user_id = p_user and coalesce(s.submitted_at, s.created_at) >= now() - interval '90 days'
    union all
    -- the sign-up history read's lender names (it keeps no lines either)
    select regexp_replace(lower(n #>> '{}'), '[-_./\s]+', ' ', 'g'), false
    from public.pre_screenings p
    cross join lateral jsonb_each(case when jsonb_typeof(p.intake_reads) = 'object' then p.intake_reads else '{}'::jsonb end) r(card, v)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(r.v->'history'->'bet'->'lenders') = 'array'
                                                 then r.v->'history'->'bet'->'lenders' else '[]'::jsonb end) n
    where p.user_id = p_user and p.created_at >= now() - interval '90 days' and jsonb_typeof(n) = 'string'
  ), apps(o, name, pat, needs_loan_word) as (
    values
      (1, 'GLoan', '\mg ?loan\M', false), (2, 'GCredit', '\mg ?credit\M', false), (3, 'GGives', '\mg ?gives\M', false),
      (4, 'Tala', '\mtala\M', true), (5, 'BillEase', '\mbill ?ease\M', false), (6, 'JuanHand', '\mjuan ?hand\M', false),
      (7, 'Cashalo', '\mcashalo\M', false), (8, 'Atome', '\matome\M', false), (9, 'Home Credit', '\mhome ?credit\M', false),
      (10, 'SPayLater', '\m(spay ?later|shopee ?pay ?later)\M', false), (11, 'SLoan', '\m(s ?loan|shopee ?loan)\M', true),
      (12, 'LazPayLater', '\m(laz ?pay ?later|lazada ?pay ?later)\M', false), (13, 'Digido', '\mdigido\M', false),
      (14, 'MocaMoca', '\mmoca ?moca\M', false), (15, 'PesoLoan', '\mpeso ?loan\M', false),
      (16, 'OLP', '\monline loans pilipinas\M', false), (16, 'OLP', '\molp\M', true),
      (17, 'Tonik', '\mtonik\M', true), (18, 'Maya Easy Credit', '\mmaya easy credit\M', false), (19, 'Maya Credit', '\mmaya credit\M', false),
      (20, 'UnaCash', '\muna ?cash\M', false), (21, 'Finbro', '\mfinbro\M', false), (22, 'TendoPay', '\mtendo ?pay\M', false),
      (23, 'Skyro', '\mskyro\M', false), (24, 'Plentina', '\mplentina\M', false), (25, 'OKPeso', '\mok ?peso\M', false),
      (26, 'Mabilis Cash', '\mmabilis ?cash\M', true), (27, 'Kviku', '\mkviku\M', false)
  )
  select coalesce(array_agg(m.name order by m.o), '{}') into out
  from (select distinct on (a.name) a.name, a.o from apps a
  where exists (
    select 1 from lines l
    where l.t ~ a.pat
      and (not a.needs_loan_word
           or (l.has_context
               -- the loan word must be its own word, not the app's name ("sloan", "s loan", "online loans")
               and regexp_replace(l.t, a.pat, ' ', 'g') ~ '\m(loans?|lending|lender|repayment|repay|credit|utang|installment|hulog|financing)\M')))
  order by a.name, a.o) m;
  return out;
exception when others then
  raise warning 'lending_apps_seen(%): %', p_user, sqlerrm;
  return '{}';
end;
$$;
revoke all on function app_private.lending_apps_seen(uuid) from public, anon, authenticated;

-- 2) Medicine, hospital and fees ------------------------------------------------------------------------------------------
-- Twins: src/app/admin/scorecard/emmaChecklist.ts isMedicalReason / isBillReason (src/lib/sickReason.ts ILLNESS and
-- SCHOOL_OR_JOB are the shared word lists). Shared examples, both sides tested: src/test/fixtures/papersBillReasons.json.
-- The text both rules read: lower case, with a hospital or clinic that is their school or their job taken out
-- (sickReason.ts SCHOOL_OR_JOB, plus the Tagalog "kung saan ako nagtatrabaho" / "nagtatrabaho sa ospital").
create or replace function app_private.papers_reason_text(p_reason text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(lower(coalesce(p_reason, '')),
    '\y(school|nursing|student)\s+(hospital|ospital|clinics?|doctors?|medical)\y'
    || '|\y(hospital|ospital|clinics?|doctors?|medical)\s+(duty|duties|uniforms?|materials|supplies|requirements?|internship|ojt|job|work|staff|exams?|school|books?)\y'
    || '|\y(work|working|job|duty|ojt|internship)\s+(in|at|for|as)\s+(an?\s+|the\s+|our\s+|my\s+)?(hospital|ospital|clinics?|doctors?|medical)\y'
    || '|\y(nagtatrabaho|nagwowork|nagduduty|trabaho|works)\s+(ako\s+)?(sa|in|at)\s+(an?\s+|the\s+|isang\s+)?(hospital|ospital|clinics?|doctors?|medical)\y'
    || '|\y(hospital|ospital|clinics?|doctors?|medical)\s+(kung\s+saan|where)\s+(ako\s+|i\s+)?(nagtatrabaho|nagwowork|nagduduty|work|works|working|duty)\y'
    || '|\y(nurse|caregiver|med\s?tech|staff|empleyado|employee|janitor|guard|cashier)\s+(ako\s+)?(sa|in|at|of)\s+(an?\s+|the\s+|isang\s+)?(hospital|ospital|clinics?|doctors?|medical)\y',
    ' ', 'g');
$$;
revoke all on function app_private.papers_reason_text(text) from public, anon, authenticated;

-- The medical reasons: the paper is the prescription or the hospital bill. sickReason.ts ILLNESS, plus the papers words
-- (laboratory, pampagamot, medisina, confine, panganganak, dental, doktor, reseta …), plus the sign-up purpose "health".
create or replace function app_private.papers_reason_is_medical(p_reason text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    btrim(lower(p_reason)) = 'health'
    or app_private.papers_reason_text(p_reason) ~ ('\y(sick(ness)?|illness(es)?|(is|am|are|was|got|fell|been|very|seriously|critically|terminally)\s+ill|disease|hospital\w*|ospital|medic(al|ine|ines|ation|ations)\w*|meds?|surgery|surgeries|operasyon|dialysis|chemo\w*|cancer|stroke|fever|dengue|pneumonia|injur(y|ies|ed)|confine[dm]\w*|check-?\s?ups?|doctors?|clinics?|therapy|prescri\w+|pregnan\w+|gamot|may\s?sakit|nagkasakit)\y')
    or app_private.papers_reason_text(p_reason) ~ ('\y(laborator(y|ies)|lab\s?tests?|pampagamot|pagpapagamot|magpagamot|ipagamot|medisina|confine|panganganak|manganganak|give\s+birth|giving\s+birth|maternity|doktor|dental|dentist|pampa-?opera\w*|reseta)\y'),
    false);
$$;
revoke all on function app_private.papers_reason_is_medical(text) from public, anon, authenticated;

-- Is the loan FOR a bill, rent, school fees, medicine or another fee? loans.reason is free text (English / Taglish).
-- Whole words only, so "parent" is not rent and "upang" is not upa. "School" counts only when they pay or enrol for it
-- ("pay my son's school", "school payment"), never an allowance or baon, and never the school bus or school service
-- (fare is not a fee); a water refilling business or a water pump is not the water bill. The sign-up purposes
-- "school" and "bills" on their own are a bill.
create or replace function app_private.papers_reason_is_bill(p_reason text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  with t as (
    select regexp_replace(app_private.papers_reason_text(p_reason),
             '\y(school|eskwela|paaralan)\s+(bus|service|van|shuttle|transpo\w*)\y|\ywater\s+(refill\w*|pumps?|station|business|tank|dispenser)\y',
             ' ', 'g') as r
  )
  select coalesce(
    btrim(lower(p_reason)) in ('school', 'bills')
    or t.r ~ ('\y(bills?|bayarin|billing|electric(ity)?|kuryente|meralco|water|tubig|internet|wifi|wi-fi|'
              || 'rent|rental|upa|renta|tuition|enroll?(ment)?|matrikula|miscellaneous fee|fees?)\y')
    or app_private.papers_reason_is_medical(p_reason)
    or (t.r !~ '\y(allowance|baon)\y'
        and (t.r ~ '\y(pay|payment|pambayad|bayad|bayaran|babayaran|enrol\w*)\y(\W+\w+){0,4}\W+(school|eskwela|paaralan)\y'
             or t.r ~ '\y(school|eskwela|paaralan)\y(\W+\w+){0,2}\W+(payment|bayad|bayarin|enrol\w*)\y')),
    false)
  from t;
$$;
revoke all on function app_private.papers_reason_is_bill(text) from public, anon, authenticated;

-- 3) Paid in cash -----------------------------------------------------------------------------------------------------------
create table if not exists public.paid_in_cash_says (
  user_id uuid primary key references public.users(id) on delete cascade,
  -- When they last tapped "I'm paid in cash". Counts for 90 days.
  said_at timestamptz not null default now()
);
alter table public.paid_in_cash_says enable row level security;
revoke all on public.paid_in_cash_says from public, anon, authenticated;
grant select on public.paid_in_cash_says to service_role;

-- The borrower's own "I'm paid in cash" on the "Where your pay arrives" paper. Only for themselves, only while that
-- paper is asked (their pay landing is not_landed); otherwise nothing is saved. Nothing else is loosened.
create or replace function public.say_paid_in_cash()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'reason', 'signed_out'); end if;
  -- Only when "where your pay arrives" is asked: the pay is not where a history shows payday, or we cannot tell (3b).
  if not exists (select 1 from public.pay_landings l where l.user_id = v_uid and l.status = 'not_landed')
     and app_private.pay_lands_from(v_uid) is null then
    return jsonb_build_object('ok', false, 'reason', 'not_needed');
  end if;
  insert into public.paid_in_cash_says (user_id, said_at) values (v_uid, now())
  on conflict (user_id) do update set said_at = excluded.said_at;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.say_paid_in_cash() from public, anon;
grant execute on function public.say_paid_in_cash() to authenticated;

-- 4) The papers (as 20261215230000, plus the medical row and the apps seen) ---------------------------------------------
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
  v_ok text[];                -- papers the team reviewed as fine on a link in the last 90 days (paper_link_ok)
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
  v_from date;
  out jsonb := '[]'::jsonb;
begin
  -- Sent on a proof link and reviewed fine (a file, "I can't get this" ticked ok, or the papers rule's own waiting
  -- link): never asked again for 90 days (app_private.paper_link_ok). Typed text alone never counts.
  v_ok := app_private.paper_link_ok(p_user);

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
      -- payslips read from a link's files, alone or with their other payslips (two halves across sends)
      or app_private.paper_slips_full(p_user)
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
  -- For medicine or a hospital: the prescription or hospital bill, read with the medical words (check-loan-input
  -- evidence_card_read purpose 'medical', kept as need:loan_paper). A utility bill on file does not count for it.
  if app_private.papers_reason_is_medical(p_reason) then
    out := out || jsonb_build_array(jsonb_build_object('id', 'papers_bill', 'label', 'The prescription or hospital bill',
      'hint', 'A photo of what this loan will pay for', 'kind', 'medical',
      'done', 'papers_bill_medical' = any(v_ok)
        or exists (select 1 from public.borrower_evidence e where e.user_id = p_user and e.key = 'need:loan_paper'
                     and e.value->'readable' = 'true'::jsonb and e.updated_at >= v_since)));
  elsif app_private.papers_reason_is_bill(p_reason) then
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
  -- Not said, but a lending app is in their own history (GLoan, Atome, …): asked for the GScore the same way, with the
  -- same words; they are never told what we saw. Only worked out when it could change the answer (my_papers is polled).
  if not coalesce(v_used, false) then
    v_used := cardinality(app_private.lending_apps_seen(p_user)) > 0;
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
  elsif v_landing = 'unclear' then
    -- (3b) no history settles it: ask for the account the pay goes into, from that payday to today
    v_from := app_private.pay_lands_from(p_user);
    if v_from is not null then
      out := out || jsonb_build_array(jsonb_build_object('id', 'papers_pay_lands', 'label', 'Where your pay arrives',
        'hint', 'The history of the account your pay goes into, from ' || to_char(v_from, 'FMDD Mon') || ' to today. Paid in cash? Tap “I don’t have this” and tell us',
        'from', v_from, 'done', 'papers_pay_lands' = any(v_ok)));
    end if;
  end if;
  return out;
end;
$$;

revoke all on function app_private.papers_check(uuid, text) from public, anon, authenticated;

-- 5) Each paper and where it stands (as 20261215240000, plus paid in cash and the row's kind) ---------------------------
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
  v_link jsonb;
  out jsonb := '[]'::jsonb;
begin
  for x in select * from jsonb_array_elements(app_private.papers_check(p_user, p_reason)) loop
    v_state := 'missing'; v_code := null; v_days := null; v_doc := null; v_link := null;
    if (x->>'done')::boolean then
      v_state := 'done';
    elsif x->>'id' = 'papers_pay_lands' and exists (select 1 from public.paid_in_cash_says c
                                                   where c.user_id = p_user and c.said_at > now() - interval '90 days') then
      -- They said they are paid in cash (say_paid_in_cash): a person checks it with the employer. Only this paper.
      v_state := 'waiting_team';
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
          elsif x->>'from' is not null
                and app_private.evidence_try_date(d.extracted->>'period_end')
                    < least((x->>'from')::date + 7, (now() at time zone 'Asia/Manila')::date) then
            -- (3b) it stops before payday + 7 (or today): too old for this one (pay_lands_from's own days)
            v_state := 'not_enough'; v_code := 'old_history';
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
      if v_state = 'missing' then v_link := app_private.paper_link_state(p_user, x->>'id'); end if;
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
    elsif x->>'id' in ('papers_bill', 'papers_gscore') then
      -- The medical loan's paper is sent as bill-med-… (src/lib/evidence/cardSend.ts): it and the utility bill never
      -- stand in for each other, not even while one is being read.
      select e.readable, e.created_at into a from public.evidence_card_attempts e
      where e.user_id = p_user and e.card = case when x->>'id' = 'papers_bill' then 'bill' else 'gscore' end
        and e.created_at > now() - interval '1 day'
        and (x->>'id' <> 'papers_bill' or (e.path ~ '/evidence/bill-med-') = (x->>'kind' is not distinct from 'medical'))
      order by e.created_at desc limit 1;
      if found then
        if a.readable is null or a.readable then
          v_state := case when a.created_at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        else
          v_state := 'not_enough'; v_code := 'unreadable';
        end if;
      end if;
      if v_state = 'missing' then
        v_link := app_private.paper_link_state(p_user, x->>'id', x->>'kind' is not distinct from 'medical');
      end if;
    end if;
    -- Sent on a team link nobody has reviewed yet (a file, not typed text): never "missing" again.
    if v_link is not null then
      v_state := v_link->>'state'; v_code := v_link->>'code'; v_days := (v_link->>'days')::int;
    end if;
    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', x->>'id', 'label', x->>'label', 'kind', x->>'kind',
      -- The form has no "I don't have this" (that is the /proof link's button): its own words for this one.
      'hint', case when x->>'id' = 'papers_pay_lands' and x->>'from' is not null
                   then 'The history of the account your pay goes into, from ' || to_char((x->>'from')::date, 'FMDD Mon') || ' to today'
                   when x->>'id' = 'papers_pay_lands' then 'The history of the account your pay goes into, showing your last payday'
                   else x->>'hint' end,
      'done', v_state = 'done',
      'state', v_state, 'code', v_code, 'days', v_days, 'doc', v_doc,
      -- (3b) the payday asked from: the form's fix line says "Send it from 30 Nov to today"
      'from', x->>'from')));
  end loop;
  return out;
end;
$$;
revoke all on function app_private.paper_states(uuid, text) from public, anon, authenticated;


-- 5b) The ask, the hold and the form agree (review item 1) ---------------------------------------------------------------
-- The proof guard parks a request on the NEWEST link only (proof_hold_needed: open and not expired, or sent and not
-- reviewed; and nobody funded them since it was sent). papers_ask used to stand down when ANY link was sent and not
-- reviewed, so an older unreviewed link next to a newer reviewed one let a request out with a paper missing (and "paid
-- in cash" the same). Now papers_ask stands down only when the guard will really park on the newest link; otherwise it
-- makes its own link (missing papers asked; only waiting ones = a link already "sent", so the team looks), which is then
-- the newest, and the request is parked on it. Same rule as proof_hold_needed, for a request that is not there yet.
create or replace function app_private.papers_link_parks(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from (
      select p.status, p.expires_at, p.sent_at, p.created_at from public.proof_requests p
      where p.user_id = p_user
      order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1) n
    where (n.status = 'submitted' or (n.status = 'open' and n.expires_at > now()))
      and not exists (select 1 from public.loans f where f.borrower_user_id = p_user and f.funded_at > coalesce(n.sent_at, n.created_at)));
$$;
revoke all on function app_private.papers_link_parks(uuid) from public, anon, authenticated;

-- The backstop's one ask (as 20261215230000; it stands down only when the newest link parks the request).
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
  -- Their newest link is not answered, or answered and nobody reviewed it yet: the proof guard parks on that one.
  if app_private.papers_link_parks(p_user) then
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
  -- enough) is asked on the link; one that was sent and a person has to look at is NOT asked again: the request is
  -- parked for a person instead, with no message to them. The medical row keeps its kind, so a ticked-ok link
  -- counts for that paper only (paper_link_ok).
  v_papers := app_private.paper_states(p_user, p_reason);
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', x->>'id', 'kind', 'proof', 'label', x->>'label', 'hint', x->>'hint',
                                                                  'paper_kind', x->>'kind')) order by o), '[]'::jsonb)
    into v_items
  from jsonb_array_elements(v_papers) with ordinality t(x, o) where x->>'state' in ('missing', 'not_enough');
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', x->>'id', 'kind', 'proof', 'label', x->>'label', 'hint', x->>'hint',
                                                                  'paper_kind', x->>'kind', 'waiting', true)) order by o), '[]'::jsonb)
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
  -- Everything not done was sent (the loan form, a team link, "paid in cash"); a person looks. "Submitted" = the proof
  -- guard parks the request (awaiting_proof) and reminds the team to look; nothing is sent to them.
  insert into public.proof_requests (user_id, items, created_by, papers, pre_screening_id, status, submitted_at, sent_at)
  values (p_user, v_waiting, 'Papers rule', v_papers, p_pre_screening, 'submitted', now(), now())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function app_private.papers_ask(uuid, text, uuid) from public, anon, authenticated;

-- A link reviewed while a request waits on it: the guard would put the request back on the board, even when that link
-- was about something else and a paper is still missing or still waits for a look. Before the guard runs (triggers
-- run in name order: papers_… before proof_request_syncs_holds), the papers rule asks again the same way as for a new
-- request; a new link is then the newest and the request stays parked. Nothing missing = nothing made, and the guard
-- puts the request back as before. Errors never stop a review (raise warning).
create or replace function app_private.papers_reask_after_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.loans;
begin
  begin
    if new.status = 'reviewed' and old.status is distinct from 'reviewed' and app_private.papers_rule_on()
       and (select s.is_on from app_private.proof_guard_settings() s) then
      select * into l from public.loans x
      where x.borrower_user_id = new.user_id and x.loan_status = 'Requested' and x.lender_user_id is null and x.funded_at is null
        and x.on_hold_reason = 'awaiting_proof' and not coalesce(x.is_test, false) and x.market is distinct from 'ID'
      order by x.created_at desc limit 1;
      if found and new.funded_anyway_loan is distinct from l.id
         and exists (select 1 from public.users u where u.id = new.user_id and not coalesce(u.is_test, false) and u.market is distinct from 'ID')
         and not app_private.papers_pass(new.user_id) then
        perform app_private.papers_ask(new.user_id, l.reason, null);
      end if;
    end if;
  exception when others then
    raise warning 'papers_reask_after_review(%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function app_private.papers_reask_after_review() from public, anon, authenticated;
drop trigger if exists papers_reask_after_review on public.proof_requests;
create trigger papers_reask_after_review after update of status on public.proof_requests
  for each row execute function app_private.papers_reask_after_review();

-- A new user's pre-screening, before an auto ✅ (as 20261215220000). The sign-up purpose is a choice: "school" is
-- school fees, "health" the doctor or medicine, so both get their paper asked (review item 5). A paper that was sent
-- and waits for a person is "waiting", never "missing" (review item 10): {on, missing, waiting, asked, proof_id,
-- asked_before}. Either one stops the auto ✅ (supabase/functions/_shared/papersRule.ts).
create or replace function public.papers_for_prescreen(p_pre_screening uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_intake jsonb;
  v_reason text;
  v_states jsonb;
  v_missing jsonb;
  v_waiting jsonb;
  v_id uuid;
begin
  if not app_private.papers_rule_on() then return jsonb_build_object('on', false); end if;
  select p.user_id, coalesce(p.intake, p.draft_intake) into v_user, v_intake from public.pre_screenings p where p.id = p_pre_screening;
  if v_user is null then return jsonb_build_object('on', true, 'no_account', true, 'missing', '[]'::jsonb); end if;
  if exists (select 1 from public.users u where u.id = v_user and (coalesce(u.is_test, false) or u.market is not distinct from 'ID'))
     or app_private.papers_pass(v_user) then
    return jsonb_build_object('on', true, 'missing', '[]'::jsonb);
  end if;
  v_reason := concat_ws(' ',
    case v_intake->'purpose'->>'v' when 'school' then 'school fees' when 'health' then 'medical' else v_intake->'purpose'->>'v' end,
    v_intake->'purpose'->>'other');
  v_states := app_private.paper_states(v_user, v_reason);
  select coalesce(jsonb_agg(x->'label' order by o) filter (where x->>'state' in ('missing', 'not_enough')), '[]'::jsonb),
         coalesce(jsonb_agg(x->'label' order by o) filter (where x->>'state' in ('reading', 'waiting_team')), '[]'::jsonb)
    into v_missing, v_waiting
  from jsonb_array_elements(v_states) with ordinality t(x, o);
  if jsonb_array_length(v_missing) = 0 and jsonb_array_length(v_waiting) = 0 then
    return jsonb_build_object('on', true, 'missing', '[]'::jsonb);
  end if;
  v_id := app_private.papers_ask(v_user, v_reason, p_pre_screening);
  return jsonb_build_object(
    'on', true,
    'missing', v_missing,
    'waiting', v_waiting,
    'asked', v_id is not null,
    'proof_id', v_id,
    'asked_before', v_id is null and exists (select 1 from public.proof_requests p where p.pre_screening_id = p_pre_screening));
end;
$$;
revoke all on function public.papers_for_prescreen(uuid) from public, anon, authenticated;
grant execute on function public.papers_for_prescreen(uuid) to service_role;

-- 6) What Emma's list counts (as 20261215205000, plus apps_seen and paid_in_cash) ---------------------------------------
-- Review item 9: Emma's list shows what the borrower's form shows. history, pay_paper and bill come from the papers
-- rule's own paper_states (the same sources as papers_check: link files and reads, reviewed links, the loan form's
-- sends), and papers_states says where each one stands (done | missing | not_enough | reading | waiting_team).
-- raise_proof_parts is only the fallback when the papers check fails (and for history_days / income_kind).
CREATE OR REPLACE FUNCTION private.screening_papers_for_team(p_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_parts jsonb;
  v_landing jsonb;
  v_apps jsonb;
  v_cash text;
  v_rows jsonb;
  v_med jsonb;
  v_states jsonb := '{}'::jsonb;
  v_state text;
BEGIN
  IF to_regprocedure('app_private.raise_proof_parts(uuid)') IS NOT NULL THEN
    BEGIN
      EXECUTE 'SELECT app_private.raise_proof_parts($1)' INTO v_parts USING p_user;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'screening_papers_for_team(%): raise_proof_parts: %', p_user, SQLERRM;
      v_parts := NULL;
    END;
  END IF;
  IF to_regprocedure('app_private.pay_landing_for_team(uuid)') IS NOT NULL THEN
    BEGIN
      EXECUTE 'SELECT app_private.pay_landing_for_team($1)' INTO v_landing USING p_user;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'screening_papers_for_team(%): pay_landing_for_team: %', p_user, SQLERRM;
      v_landing := NULL;
    END;
  END IF;
  -- The form's rows: 'bills' asks the utility bill row, 'medical' the prescription row (history and payslips do not
  -- depend on the reason).
  BEGIN
    v_rows := app_private.paper_states(p_user, 'bills');
    SELECT x INTO v_med FROM jsonb_array_elements(app_private.paper_states(p_user, 'medical')) x WHERE x->>'id' = 'papers_bill';
    SELECT coalesce(jsonb_object_agg(CASE x->>'id' WHEN 'papers_history' THEN 'history' WHEN 'papers_payslips' THEN 'payslips'
                                                   WHEN 'papers_bill' THEN 'bill' END, x->>'state'), '{}'::jsonb)
      INTO v_states
    FROM jsonb_array_elements(v_rows) x WHERE x->>'id' IN ('papers_history', 'papers_payslips', 'papers_bill');
    IF v_med IS NOT NULL THEN v_states := v_states || jsonb_build_object('medical', v_med->>'state'); END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'screening_papers_for_team(%): paper_states: %', p_user, SQLERRM;
    v_rows := NULL;
    v_states := '{}'::jsonb;
  END;
  -- Lending apps in their own history (never throws), and the day they said they are paid in cash (Manila date).
  v_apps := to_jsonb(app_private.lending_apps_seen(p_user));
  SELECT to_char(c.said_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD') INTO v_cash
    FROM public.paid_in_cash_says c WHERE c.user_id = p_user AND c.said_at > now() - interval '90 days';
  RETURN jsonb_build_object(
    'history', CASE WHEN v_states ? 'history' THEN to_jsonb(v_states->>'history' = 'done')
                    WHEN jsonb_typeof(v_parts -> 'history') = 'boolean' THEN v_parts -> 'history' END,
    'history_days', v_parts -> 'history_days',
    -- payslips: done = the whole month (or an agreed COE), as the form; earnings people: their earnings papers
    'pay_paper', CASE WHEN v_states ? 'payslips' THEN to_jsonb(v_states->>'payslips' = 'done')
                      WHEN jsonb_typeof(v_parts -> 'income') = 'boolean' THEN v_parts -> 'income' END,
    'pay_month_rule', v_states ? 'payslips',
    'income_kind', v_parts -> 'income_kind',
    'bill', CASE WHEN v_states ? 'bill' THEN to_jsonb(v_states->>'bill' = 'done')
                 WHEN jsonb_typeof(v_parts -> 'bill') = 'boolean' THEN v_parts -> 'bill' END,
    'landing', v_landing,
    'apps_seen', coalesce(v_apps, '[]'::jsonb),
    'paid_in_cash', v_cash,
    -- the medical loan's paper (prescription or hospital bill); never their utility bill, and the other way round
    'medical_paper', CASE WHEN v_states ? 'medical' THEN v_states->>'medical' = 'done'
                          ELSE EXISTS (SELECT 1 FROM public.borrower_evidence e WHERE e.user_id = p_user AND e.key = 'need:loan_paper'
                                         AND e.value->'readable' = 'true'::jsonb AND e.updated_at >= now() - interval '90 days') END,
    'papers_states', v_states);
END;
$$;

REVOKE ALL ON FUNCTION private.screening_papers_for_team(uuid) FROM PUBLIC, anon, authenticated;
