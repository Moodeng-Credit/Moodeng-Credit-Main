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
-- 2) Medicine, hospital and other fees are a bill. papers_reason_is_bill: + medicine(s), meds, medical, gamot,
--    hospital(ized), ospital, clinic, prescription, reseta, check-up, fee(s) (not fare); "school" alone no longer: only
--    when they pay / enrol for it (and not an allowance or baon). papers_reason_is_medical picks the medical ones: that
--    row is "The prescription or hospital bill", read with the medical words (check-loan-input evidence_card_read,
--    purpose 'medical' — a prescription has no amount due, the bill reader would answer not_bill) and kept as
--    borrower_evidence need:loan_paper, so it never counts as their electricity bill anywhere else.
--    The example reasons both sides are tested on: src/test/fixtures/papersBillReasons.json (emmaChecklist.ts twin).
-- 3) Paid in cash. public.say_paid_in_cash(): the signed-in borrower says so, only while their pay landing is
--    not_landed or asked under 3b (anything else: nothing saved). public.paid_in_cash_says keeps the time; for 90 days the "Where your pay
--    arrives" paper is waiting_team, so the request is parked for a person like every other waiting paper. History and
--    payslips are still asked for. The team sees paid_in_cash (Manila date) in screening_papers_for_team, and
--    medical_paper (the prescription / hospital bill read) for Emma's list.
-- 3b) pay_landings 'unclear' was never asked. Now asked too when the newest payday is 3–60 days ago and no history
--    covers payday to payday + 3 (app_private.pay_lands_from), with the dates in the hint ("from 30 Nov to today");
--    "I'm paid in cash" works on it. A history sent that stops before payday + 3 = old_history. A new history waits
--    ("being read") until kyc-cross-check works the landing out again (seconds after the read), then the row goes or
--    turns not_landed the same day. A payslip paid to bank A with only bank B histories (payLanding.ts 'unclear') is
--    asked even though B covers the days.
--
-- SECURITY DEFINER, search_path ''. Safe to run twice. Functions replaced from their newest bodies: papers_check
-- (20261215230000), paper_states (20261215240000), papers_reason_is_bill (20261215220000), screening_papers_for_team
-- (20261215205000). Edge functions: check-loan-input (evidenceCardRead.ts purpose 'medical'),
-- kyc-cross-check (payLanding.ts: printed pay date, the payslip's bank).
-- ROLLBACK: re-run those four bodies from their migrations; drop function public.say_paid_in_cash(),
--           app_private.lending_apps_seen(uuid), app_private.papers_reason_is_medical(text), app_private.paper_link_items(text),
--           app_private.paper_slips_full(uuid), app_private.paper_link_state(uuid, text),
--           app_private.pay_lands_from(uuid); drop table public.paid_in_cash_says;
--           papers_history_ok from 20261215230000.
-- Tests: supabase/tests/papers_before_send.test.sql.

-- 0) Papers sent on a TEAM proof link count ----------------------------------------------------------------------------
-- The team's links ask with their own item ids (callFollowups.ts FOLLOWUP_MENU cf_bank / cf_payslips / cf_bills /
-- cf_gscore; src/lib/proofRequests.ts presets wallet, work, …; the papers rule's own papers_*). A file is in
-- proof_requests.files [{item, path, …}]; with document_scans on, its AI read is document_scans origin 'proof_request',
-- slot = the link's id, paths = that item's files. Typed answers never count as a paper (the bill's "My name is on it"
-- is text, not a file).

-- The item ids that stand for each paper on a link. 'work' (proof of the job) counts for the payslips only through its
-- read (a payslip), never as reviewed.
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

-- A month of history inside the last 90 days (as 20261215230000), plus a history read from a link's files under the
-- same rule (28 of its days inside the last 90). A link the team sent back ("ask again") does not count.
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
      select 1 from public.document_scans d
      where d.user_id = p_user and d.origin = 'proof_request' and d.created_at >= v_since
        and coalesce(d.doc_type, d.extracted->>'doc_type') in ('gcash_history', 'maya_history', 'bank_statement')
        and coalesce(d.readable, true) and coalesce(d.extracted->>'readable', 'true') <> 'false'
        and not exists (select 1 from public.proof_requests r where r.id::text = d.slot and r.review = 'ask_again')
        and coalesce(app_private.paper_days_in_window(d.extracted, d.created_at), 0) >= 28);
exception when others then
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
  if not exists (select 1 from public.document_scans d where d.user_id = p_user and d.origin = 'proof_request'
                   and d.created_at >= now() - interval '90 days' and coalesce(d.doc_type, d.extracted->>'doc_type') = 'payslip') then
    return false;
  end if;
  for r in
    with docs as (
      select d.extracted x from public.document_scans d
      where d.user_id = p_user and d.origin = 'proof_request' and d.created_at >= now() - interval '90 days'
        and coalesce(d.doc_type, d.extracted->>'doc_type') = 'payslip' and coalesce(d.readable, true)
        and coalesce(d.extracted->>'readable', 'true') <> 'false'
        and not exists (select 1 from public.proof_requests q where q.id::text = d.slot and q.review = 'ask_again')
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
  return false;
end;
$$;
revoke all on function app_private.paper_slips_full(uuid) from public, anon, authenticated;

-- A paper sent on a link nobody reviewed yet (status submitted, last 90 days) with a FILE for it: {state, code, days}.
-- waiting_team, unless its read clearly shows the one thing to fix (a history too short or too old; one half of the
-- month's payslips). Null when no such file. Read-only; never throws.
create or replace function app_private.paper_link_state(p_user uuid, p_paper text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_items text[] := app_private.paper_link_items(p_paper);
  v_pr uuid;
  v_paths text[];
  v_span int;
  v_any_full boolean;
begin
  if v_items is null then return null; end if;
  select p.id, array_agg(f->>'path') into v_pr, v_paths
  from public.proof_requests p
  cross join lateral jsonb_array_elements(case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end) f
  where p.user_id = p_user and p.status = 'submitted' and coalesce(p.submitted_at, p.created_at) >= now() - interval '90 days'
    and jsonb_typeof(f) = 'object' and f->>'item' = any(v_items) and coalesce(f->>'path', '') <> ''
    -- 'work' (proof of the job) is a payslip send only when it was read as one
    and (f->>'item' <> 'work' or exists (select 1 from public.document_scans d where d.origin = 'proof_request' and d.slot = p.id::text
                                          and (f->>'path') = any(d.paths) and coalesce(d.doc_type, d.extracted->>'doc_type') = 'payslip'))
  group by p.id, p.submitted_at, p.created_at
  order by coalesce(p.submitted_at, p.created_at) desc
  limit 1;
  if v_pr is null then return null; end if;
  if p_paper = 'papers_history' then
    -- Read as a history with dates, none of them 28 days inside the last 90 (else it is done already).
    select max(app_private.paper_span_days(d.extracted, d.created_at)) into v_span
    from public.document_scans d
    where d.origin = 'proof_request' and d.slot = v_pr::text and d.paths && v_paths
      and coalesce(d.doc_type, d.extracted->>'doc_type') in ('gcash_history', 'maya_history', 'bank_statement')
      and app_private.evidence_try_date(d.extracted->>'period_start') is not null;
    if v_span is not null then
      return jsonb_build_object('state', 'not_enough', 'code', case when v_span >= 28 then 'old_history' else 'short_history' end,
                                'days', case when v_span < 28 then v_span end);
    end if;
  elsif p_paper = 'papers_payslips' then
    -- Read as payslips with their days printed, and they do not make a month (else it is done already): one half.
    if exists (select 1 from public.document_scans d
               cross join lateral jsonb_array_elements(case when jsonb_typeof(d.extracted->'slips') = 'array' and jsonb_array_length(d.extracted->'slips') > 0
                                                            then d.extracted->'slips'
                                                            else jsonb_build_array(jsonb_build_object('period_start', d.extracted->>'period_start', 'period_end', d.extracted->>'period_end')) end) sl
               where d.origin = 'proof_request' and d.slot = v_pr::text and d.paths && v_paths
                 and coalesce(d.doc_type, d.extracted->>'doc_type') = 'payslip'
                 and app_private.evidence_try_date(sl->>'period_start') is not null and app_private.evidence_try_date(sl->>'period_end') is not null) then
      return jsonb_build_object('state', 'not_enough', 'code', 'half_month');
    end if;
  end if;
  return jsonb_build_object('state', 'waiting_team');
exception when others then
  return null;
end;
$$;
revoke all on function app_private.paper_link_state(uuid, text) from public, anon, authenticated;

-- 3b) A pay landing we cannot settle ('unclear') is asked too, with its dates -------------------------------------------
-- pay_landings 'unclear' (no history covers a payday, or only another bank's) was never asked. Ask "where your pay
-- arrives" when the newest payslip's payday (payLanding.ts: the printed pay date, else the period end) is 3 to 60 days
-- ago (Manila) and no history we hold covers payday to payday + 3. An older payday (one row is from April) is not asked.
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
begin
  select l.payday, l.checked_at, coalesce(l.detail, '') like 'The payslip says it is paid to %'
    into v_day, v_checked, v_other_bank
  from public.pay_landings l where l.user_id = p_user and l.status = 'unclear';
  if v_day is null or v_day > v_today - 3 or v_day < v_today - 60 then return null; end if;
  if v_other_bank then return v_day; end if;
  if exists (select 1 from public.income_documents d
             where d.user_id = p_user and d.status = 'done' and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
               and coalesce(d.decision, '') <> 'declined' and d.created_at <= v_checked
               and app_private.evidence_try_date(d.extracted->>'period_start') <= v_day
               and app_private.evidence_try_date(d.extracted->>'period_end') >= v_day + 3)
     or exists (select 1 from public.document_scans d
                where d.user_id = p_user and coalesce(d.doc_type, d.extracted->>'doc_type') in ('gcash_history', 'maya_history', 'bank_statement')
                  and d.created_at <= v_checked
                  and app_private.evidence_try_date(d.extracted->>'period_start') <= v_day
                  and app_private.evidence_try_date(d.extracted->>'period_end') >= v_day + 3)
     or exists (select 1 from public.borrower_statements b
                where b.user_id = p_user and coalesce(b.submitted_at, b.created_at) <= v_checked
                  and b.date_from <= v_day and b.date_to >= v_day + 3) then
    return null;
  end if;
  return v_day;
exception when others then
  return null;
end;
$$;
revoke all on function app_private.pay_lands_from(uuid) from public, anon, authenticated;

-- 1) Lending apps in their own history ------------------------------------------------------------------------------------
create or replace function app_private.lending_apps_seen(p_user uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_text text;
  out text[] := '{}';
begin
  select lower(string_agg(t, ' | ')) into v_text from (
    -- the lines of the histories they sent (a broken transactions value is skipped, never an error)
    select concat_ws(' ', case when jsonb_typeof(e) = 'object' then e->>'description' end,
                          case when jsonb_typeof(e) = 'object' then e->>'source_text' end) as t
    from public.income_documents d
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.extracted->'transactions') = 'array'
                                                 then d.extracted->'transactions' else '[]'::jsonb end) e
    where d.user_id = p_user and d.status = 'done' and d.created_at >= now() - interval '90 days'
      and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
      and coalesce(d.decision, '') <> 'declined'
    union all
    -- the statement step's lender names (it keeps no lines)
    select array_to_string(s.lender_names, ' | ') from public.borrower_statements s
    where s.user_id = p_user and coalesce(s.submitted_at, s.created_at) >= now() - interval '90 days'
    union all
    -- the sign-up history read's lender names (it keeps no lines either)
    select n #>> '{}'
    from public.pre_screenings p
    cross join lateral jsonb_each(case when jsonb_typeof(p.intake_reads) = 'object' then p.intake_reads else '{}'::jsonb end) r(card, v)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(r.v->'history'->'bet'->'lenders') = 'array'
                                                 then r.v->'history'->'bet'->'lenders' else '[]'::jsonb end) n
    where p.user_id = p_user and p.created_at >= now() - interval '90 days' and jsonb_typeof(n) = 'string'
  ) x;
  if v_text is null then return out; end if;
  -- Named lending apps only, whole words (\m \M), so "Italian" is not Tala and "credit to account" is nothing.
  -- The team sees the names this returns (Emma's list). Keep the list to named apps.
  select coalesce(array_agg(a.name order by a.o), '{}') into out
  from (values
    (1, 'GLoan', '\mg ?loan\M'), (2, 'GCredit', '\mg ?credit\M'), (3, 'GGives', '\mg ?gives\M'),
    (4, 'Tala', '\mtala\M'), (5, 'BillEase', '\mbill ?ease\M'), (6, 'JuanHand', '\mjuan ?hand\M'),
    (7, 'Cashalo', '\mcashalo\M'), (8, 'Atome', '\matome\M'), (9, 'Home Credit', '\mhome ?credit\M'),
    (10, 'SPayLater', '\m(spay ?later|shopee ?pay ?later)\M'), (11, 'SLoan', '\m(sloan|shopee ?loan)\M'),
    (12, 'LazPayLater', '\m(laz ?pay ?later|lazada ?pay ?later)\M'), (13, 'Digido', '\mdigido\M'),
    (14, 'MocaMoca', '\mmoca ?moca\M'), (15, 'PesoLoan', '\mpesoloan\M'), (16, 'OLP', '\m(olp|online loans pilipinas)\M'),
    (17, 'Tonik', '\mtonik\M'), (18, 'Maya Easy Credit', '\mmaya easy credit\M'), (19, 'Maya Credit', '\mmaya credit\M'),
    (20, 'UnaCash', '\munacash\M'), (21, 'Finbro', '\mfinbro\M'), (22, 'TendoPay', '\mtendo ?pay\M'),
    (23, 'Skyro', '\mskyro\M'), (24, 'Plentina', '\mplentina\M'), (25, 'OKPeso', '\mokpeso\M'),
    (26, 'Mabilis Cash', '\mmabilis ?cash\M'), (27, 'Kviku', '\mkviku\M')
  ) a(o, name, pat)
  where regexp_replace(v_text, '\s+', ' ', 'g') ~ a.pat;
  return out;
exception when others then
  return '{}';
end;
$$;
revoke all on function app_private.lending_apps_seen(uuid) from public, anon, authenticated;

-- 2) Medicine, hospital and fees ------------------------------------------------------------------------------------------
-- The medical reasons: the paper is the prescription or the hospital bill.
create or replace function app_private.papers_reason_is_medical(p_reason text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(lower(p_reason) ~ ('\m(medicines?|meds|medical|medication|gamot|hospital|hospitali[sz]ed|hospitali[sz]ation|ospital|'
                                     || 'clinic|prescriptions?|reseta|check-?up)\M'), false);
$$;
revoke all on function app_private.papers_reason_is_medical(text) from public, anon, authenticated;

-- Is the loan FOR a bill, rent, school fees, medicine or another fee? loans.reason is free text (English / Taglish).
-- Whole words only, so "parent" is not rent and "upang" is not upa. "School" counts only when they pay or enrol for it
-- ("pay my son's school", "school payment"), never an allowance or baon for school. Fare is not a fee.
-- Twin: src/app/admin/scorecard/emmaChecklist.ts isBillReason (shared examples: src/test/fixtures/papersBillReasons.json).
create or replace function app_private.papers_reason_is_bill(p_reason text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    lower(p_reason) ~ ('\m(bills?|bayarin|billing|electric(ity)?|kuryente|meralco|water|tubig|internet|wifi|wi-fi|'
                       || 'rent|rental|upa|renta|tuition|enroll?(ment)?|matrikula|miscellaneous fee|fees?)\M')
    or app_private.papers_reason_is_medical(p_reason)
    or (lower(p_reason) !~ '\m(allowance|baon)\M'
        and (lower(p_reason) ~ '\m(pay|payment|pambayad|bayad|bayaran|babayaran|enrol\w*)\M(\W+\w+){0,4}\W+(school|eskwela|paaralan)\M'
             or lower(p_reason) ~ '\m(school|eskwela|paaralan)\M(\W+\w+){0,2}\W+(payment|bayad|bayarin|enrol\w*)\M')),
    false);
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
  v_from date;
  out jsonb := '[]'::jsonb;
begin
  -- Sent on a proof link and reviewed fine: never asked again for 90 days (the uploads are not read into the tables
  -- below). A team link's "GCash or Maya history" counts as the history.
  select coalesce(array_agg(distinct i->>'id'), '{}') into v_ok
  from public.proof_requests p, jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
  where p.user_id = p_user and p.status = 'reviewed' and p.review = 'ok' and coalesce(p.reviewed_at, p.created_at) >= v_since;
  if 'wallet' = any(v_ok) then v_ok := v_ok || 'papers_history'::text; end if;
  -- The team's own links (cf_bank, cf_payslips, cf_bills, cf_gscore), reviewed fine, with a FILE for that item: the
  -- paper is done. 'work' never counts this way (it does not show the whole month): its read does, below.
  v_ok := v_ok || coalesce((
    select array_agg(distinct case i->>'id' when 'cf_bank' then 'papers_history' when 'cf_payslips' then 'papers_payslips'
                                            when 'cf_bills' then 'papers_bill' when 'cf_gscore' then 'papers_gscore' end)
    from public.proof_requests p
    cross join lateral jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
    where p.user_id = p_user and p.status = 'reviewed' and p.review = 'ok' and coalesce(p.reviewed_at, p.created_at) >= v_since
      and i->>'id' in ('cf_bank', 'cf_payslips', 'cf_bills', 'cf_gscore')
      and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end) f
                  where jsonb_typeof(f) = 'object' and f->>'item' = i->>'id' and coalesce(f->>'path', '') <> '')), '{}');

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
      'done', 'papers_bill' = any(v_ok)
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
                and app_private.evidence_try_date(d.extracted->>'period_end') < (x->>'from')::date + 3 then
            -- (3b) it stops before payday + 3: too old for this one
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
      if v_state = 'missing' then v_link := app_private.paper_link_state(p_user, x->>'id'); end if;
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
      'state', v_state, 'code', v_code, 'days', v_days, 'doc', v_doc)));
  end loop;
  return out;
end;
$$;
revoke all on function app_private.paper_states(uuid, text) from public, anon, authenticated;


-- 6) What Emma's list counts (as 20261215205000, plus apps_seen and paid_in_cash) ---------------------------------------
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
BEGIN
  IF to_regprocedure('app_private.raise_proof_parts(uuid)') IS NOT NULL THEN
    BEGIN
      EXECUTE 'SELECT app_private.raise_proof_parts($1)' INTO v_parts USING p_user;
    EXCEPTION WHEN OTHERS THEN
      v_parts := NULL;
    END;
  END IF;
  IF to_regprocedure('app_private.pay_landing_for_team(uuid)') IS NOT NULL THEN
    BEGIN
      EXECUTE 'SELECT app_private.pay_landing_for_team($1)' INTO v_landing USING p_user;
    EXCEPTION WHEN OTHERS THEN
      v_landing := NULL;
    END;
  END IF;
  -- Lending apps in their own history (never throws), and the day they said they are paid in cash (Manila date).
  v_apps := to_jsonb(app_private.lending_apps_seen(p_user));
  SELECT to_char(c.said_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD') INTO v_cash
    FROM public.paid_in_cash_says c WHERE c.user_id = p_user AND c.said_at > now() - interval '90 days';
  RETURN jsonb_build_object(
    'history', CASE WHEN jsonb_typeof(v_parts -> 'history') = 'boolean' THEN v_parts -> 'history' END,
    'history_days', v_parts -> 'history_days',
    'pay_paper', CASE WHEN jsonb_typeof(v_parts -> 'income') = 'boolean' THEN v_parts -> 'income' END,
    'income_kind', v_parts -> 'income_kind',
    'bill', CASE WHEN jsonb_typeof(v_parts -> 'bill') = 'boolean' THEN v_parts -> 'bill' END,
    'landing', v_landing,
    'apps_seen', coalesce(v_apps, '[]'::jsonb),
    'paid_in_cash', v_cash,
    -- a medical loan's paper read in the last 90 days (need:loan_paper); never counted as their bill above
    'medical_paper', EXISTS (SELECT 1 FROM public.borrower_evidence e WHERE e.user_id = p_user AND e.key = 'need:loan_paper'
                               AND e.value->'readable' = 'true'::jsonb AND e.updated_at >= now() - interval '90 days'));
END;
$$;

REVOKE ALL ON FUNCTION private.screening_papers_for_team(uuid) FROM PUBLIC, anon, authenticated;
