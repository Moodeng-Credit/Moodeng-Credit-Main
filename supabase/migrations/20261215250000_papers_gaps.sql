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
--    fees (not fare), …; the school bus / service, a business and a processing or delivery fee are not bills; "school"
--    counts when they pay / enrol for it (never an allowance or baon) and as the sign-up purpose "school".
--    papers_reason_is_medical (words for something that costs money there, or illness with nothing else asked for, or
--    purpose "health"; never someone who WORKS at a hospital or clinic; when it is not clear, not asked) picks the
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
--    covers payday to payday + 7, or to the day it was sent when that comes first, less 3 quiet days (pay_history_covers,
--    twin of payLanding.ts coversPayday; shared cases payCoverCases.json), with the dates in the hint ("from 30 Nov to today"); "I'm paid in cash" works on it.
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
--    borrower), and the request is parked on it. papers_for_prescreen returns "waiting" too.
--  * Faults are named only when the read shows them (a send after "ask again" is waiting_team until read; a payslip
--    is one half only when recent, in pesos and dated). remittance and the team's p_… items with a file wait for the
--    team (never asked blindly, never "done"); typed text alone is never a paper, except "I can't get this" ticked ok.
--  * Lending app names that are also people, banks or shops (Tala, Tonik, OLP, Sloan, Mabilis Cash) count only with a
--    loan word on the same line; G-Loan, Peso Loan, Una Cash, Ok Peso are accepted.
--  * Emma's list reads history, payslips and bill from paper_states, as the form does (papers_states).
--  * Every `exception when others` here says why in the database log (raise warning, function name + SQLERRM).
--
-- Third pass (second independent review, 2026-12-15; still not applied):
--  * One open link per person: an open one is used again and gets the papers it lacks; they are told only about papers
--    they were not told about (proof_requests.told_papers, items added_at). The rule's own link closes by itself when the
--    papers came in another way; a link that only waits for a person posts to the team at once ('papers_waiting').
--  * A hold lifted by itself (call, missed call, cap, a link reviewed or run out) is looked at again before the request
--    is free; a person's decision (ticked ok, also on a link nothing was sent on; "Fund anyway"; a pass; a cap override)
--    never is. Section 5b.
--  * A send we could not read waits for the team for 14 days (a fault we can name: 1 day). A medical paper sent by an
--    app from before this file (a plain bill-…) waits for the team for a day.
--  * The link rule of the proof guard lives in one place, proof_link_holds, with the decisions of 20261216101000.
--
-- ORDER: edge functions first (kyc-cross-check must know 'papers_waiting' and the new landing words), then the app, then
-- this file. On live 20261216101000_proof_hold_late_papers.sql is already there; its number is higher, but this file
-- starts from its proof_hold_needed. (Run by number instead, 20261216101000 puts its own body back: same decisions.)
--
-- SECURITY DEFINER, search_path ''. Safe to run twice. Functions replaced from their newest bodies: papers_check
-- (20261215230000), paper_states (20261215240000), papers_reason_is_bill (20261215220000), screening_papers_for_team
-- (20261215205000), papers_ask (20261215230000), papers_for_prescreen (20261215220000), papers_history_ok
-- (20261215230000), hold_request_papers (20261215220000), sync_proof_holds (20261215170000), proof_hold_needed
-- (20261216101000), papers_pass_set (20261215230000). Edge functions: check-loan-input (evidenceCardRead.ts purpose
-- 'medical'), kyc-cross-check and the functions that bundle documentScans.ts / payLanding.ts (pay landing after a
-- proof-link read, bank names, the days a history covers), proofRequests.ts (only the added papers are named), the
-- pre-screening functions that bundle papersRule.ts ("waiting").
-- ROLLBACK: drop trigger papers_after_landing on public.pay_landings; drop trigger zz_hold_request_papers on public.loans;
--           create trigger zz_hold_request_papers before insert on public.loans for each row execute function
--           app_private.hold_request_papers(); re-run those eleven bodies from their migrations; then drop function
--           app_private.papers_after_landing(), app_private.papers_recheck(public.loans),
--           app_private.papers_settle_links(uuid, text), app_private.papers_items(jsonb, text[], boolean),
--           app_private.papers_own_link(public.proof_requests), app_private.papers_link_parks(uuid),
--           app_private.proof_link_holds(public.proof_requests, uuid), public.say_paid_in_cash(),
--           app_private.lending_apps_seen(uuid), app_private.papers_reason_is_medical(text),
--           app_private.papers_reason_text(text), app_private.paper_link_items(text), app_private.paper_link_scans(uuid),
--           app_private.paper_of_item(jsonb), app_private.paper_link_ok(uuid), app_private.paper_slips_full(uuid),
--           app_private.paper_link_state(uuid, text, boolean), app_private.pay_lands_from(uuid),
--           app_private.pay_history_covers(date, date, date, date); drop table public.paid_in_cash_says;
--           alter table public.proof_requests drop column told_papers.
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

-- The paper one link item stands for (papers_bill_medical = the medical loan's paper, never their utility bill), or
-- null when it is not one of the papers.
create or replace function app_private.paper_of_item(i jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
           when i->>'id' in ('papers_history', 'cf_bank', 'wallet') then 'papers_history'
           when i->>'id' in ('papers_payslips', 'cf_payslips') then 'papers_payslips'
           when i->>'id' = 'papers_bill' and (i->>'paper_kind' = 'medical' or i->>'kind' = 'medical'
                                              or i->>'label' = 'The prescription or hospital bill') then 'papers_bill_medical'
           when i->>'id' in ('papers_bill', 'cf_bills') then 'papers_bill'
           when i->>'id' in ('papers_gscore', 'cf_gscore') then 'papers_gscore'
           when i->>'id' = 'papers_pay_lands' then 'papers_pay_lands' end;
$$;
revoke all on function app_private.paper_of_item(jsonb) from public, anon, authenticated;

-- The papers the team reviewed as fine on a link in the last 90 days, by paper id. An item counts
--   * with a FILE, or when they tapped "I can't get this" and the team still ticked it ok (a person's decision);
--   * on a link that was not sent in since it was last asked: the team tapped "We have what we need" (it came in the
--     chat, on the call…). That is a person's decision about every paper on that link. Never when the papers rule
--     closed the link by itself (reviewed_by 'Papers rule' / 'Papers pass');
--   * marked waiting (papers_ask, papers_settle_links: it was sent elsewhere and the team looked).
-- An item left empty on a link they did send in is not a paper; typed text alone never counts. Read-only.
create or replace function app_private.paper_link_ok(p_user uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct m.paper) filter (where m.paper is not null), '{}')
  from (
    select app_private.paper_of_item(i) as paper
    from public.proof_requests p
    cross join lateral jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
    cross join lateral (select case when jsonb_typeof(p.answers) = 'object' and jsonb_typeof(p.answers->(i->>'id')) = 'object'
                                    then p.answers->(i->>'id') end as a) ans
    where p.user_id = p_user and p.status = 'reviewed' and p.review = 'ok' and coalesce(p.reviewed_at, p.created_at) >= now() - interval '90 days'
      and coalesce(p.reviewed_by, '') not in ('Papers rule', 'Papers pass') and jsonb_typeof(i) = 'object'
      and (exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end) f
                   where jsonb_typeof(f) = 'object' and f->>'item' = i->>'id' and coalesce(f->>'path', '') <> '')
           or ans.a->>'missing' = 'true'
           or i->>'waiting' = 'true'
           or coalesce(p.submitted_at, '-infinity'::timestamptz) < coalesce(p.sent_at, p.created_at))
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
    select p.id, p.status, p.review, p.reviewed_at, coalesce(p.submitted_at, p.created_at) as sent, x->>'item' as item, x->>'path' as path,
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
    return jsonb_build_object('state', 'waiting_team', 'sent', f.sent);
  end loop;
  -- "I can't get this" on a link nobody has looked at yet: a person decides, so not asked again either.
  select coalesce(p.submitted_at, p.created_at) as sent into f
  from public.proof_requests p
  cross join lateral jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
  where p.user_id = p_user and p.status = 'submitted' and coalesce(p.submitted_at, p.created_at) >= now() - interval '90 days'
    and app_private.paper_of_item(i) = case when p_paper = 'papers_bill' and p_medical then 'papers_bill_medical' else p_paper end
    and jsonb_typeof(p.answers) = 'object' and p.answers->(i->>'id')->>'missing' = 'true'
  order by coalesce(p.submitted_at, p.created_at) desc limit 1;
  if found then return jsonb_build_object('state', 'waiting_team', 'sent', f.sent); end if;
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
-- ago (Manila) and no history we hold covers it. An older payday (one row is from April) is not asked.
--
-- Does a history cover a payday? Twin of payLanding.ts coversPayday; both are tested on
-- supabase/functions/_shared/payCoverCases.json. It must start by payday and reach payday + 7, or the day it was SENT
-- when that came first, less 3 days: a history's last day is its last transaction, and many people have none on the
-- day they take the screenshots. The day it was sent, not today: a history that was enough today is enough tomorrow.
-- Sent within 2 days of payday = too early to show anything (the paper is asked from payday + 3).
create or replace function app_private.pay_history_covers(p_start date, p_end date, p_payday date, p_sent date)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_start <= p_payday
                  and (p_end >= p_payday + 7
                       or (p_sent >= p_payday + 3 and p_end >= greatest(p_payday, least(p_payday + 7, p_sent) - 3))), false);
$$;
revoke all on function app_private.pay_history_covers(date, date, date, date) from public, anon, authenticated;

-- The payday to ask from, else null. Only histories the pay landing has already looked at count (created before
-- pay_landings.checked_at): a new one is "being read" until kyc-cross-check works the landing out again, so a covering
-- history without the pay never frees the request in between. Pages of one history (document_scans of one origin +
-- pre-screening + slot + bank + currency whose dates touch) are one history, as payLanding.ts historiesOf merges them;
-- and when payLanding.ts itself said a history covers it (detail "A history covers payday …"), it does. When the
-- payslip names the bank it is paid to and only other banks' histories cover payday (detail "The payslip says it is
-- paid to …"), the coverage does not count: asked. Read-only; never throws.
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
  v_detail text;
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  select l.payday, l.checked_at, coalesce(l.detail, '') into v_day, v_checked, v_detail
  from public.pay_landings l where l.user_id = p_user and l.status = 'unclear';
  if v_day is null or v_day > v_today - 3 or v_day < v_today - 60 then return null; end if;
  if v_detail like 'The payslip says it is paid to %' then return v_day; end if;
  if v_detail like 'A history covers payday ' || v_day::text || ' %' then return null; end if;
  if exists (
    with pages as (
      select 'doc ' || d.id::text as grp, d.extracted as x, d.created_at as sent
      from public.income_documents d
      where d.user_id = p_user and d.status = 'done' and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
        and coalesce(d.decision, '') <> 'declined' and d.created_at <= v_checked
      union all
      select concat_ws('|', d.origin, coalesce(d.pre_screening_id::text, '-'), coalesce(d.slot, '-'),
                       lower(regexp_replace(coalesce(d.extracted->>'institution', ''), '[^a-zA-Z0-9]', '', 'g')),
                       upper(coalesce(d.extracted->>'currency', 'PHP'))), d.extracted, d.created_at
      from public.document_scans d
      where d.user_id = p_user and coalesce(d.doc_type, d.extracted->>'doc_type') in ('gcash_history', 'maya_history', 'bank_statement')
        and d.created_at <= v_checked
      union all
      select concat_ws(' ', 'statement', b.date_from, b.date_to), jsonb_build_object('period_start', b.date_from, 'period_end', b.date_to), coalesce(b.submitted_at, b.created_at)
      from public.borrower_statements b where b.user_id = p_user and coalesce(b.submitted_at, b.created_at) <= v_checked
    ), dated as (
      select grp, app_private.evidence_try_date(x->>'period_start') as s, app_private.evidence_try_date(x->>'period_end') as e, sent from pages
    ), edges as (
      select *, s > max(e) over (partition by grp order by s, e rows between unbounded preceding and 1 preceding) + 1 as gap
      from dated where s is not null and e is not null
    ), runs as (
      select *, count(*) filter (where gap) over (partition by grp order by s, e rows unbounded preceding) as run from edges
    )
    select 1 from runs group by grp, run
    having app_private.pay_history_covers(min(s), max(e), v_day, (max(sent) at time zone 'Asia/Manila')::date)) then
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
-- Named lending apps only, whole words, one history line at a time. A name that is also a person, a bank or a shop
-- counts only with a loan word right next to it ("Tala loan"), never because the line says "loan" somewhere ("Sent to
-- Tala S. - loan repayment", "Ana S. Loan"). Ruled out by what follows: "Maya credit memo", "Una cash in", "Atome L."
-- (a person), "Moca Moca cafe", "Ok Peso store", "Mabilis Cash Padala". The statement step's and the sign-up read's
-- lender names keep no lines, so for them those names never count. When unsure, no match.
-- Fast (my_papers is polled): each history's lines are joined once and only the lines that could name an app are
-- looked at one by one.
create or replace function app_private.lending_apps_seen(p_user uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  out text[] := '{}';
begin
  with lines as (
    -- the lines of the histories they sent (a broken transactions value is skipped, never an error). A dot stays a word
    -- of its own, so "Ana S. Loan" is never "s loan".
    select distinct regexp_replace(regexp_replace(m[1], '\.', ' . ', 'g'), '[_/\s]+', ' ', 'g') as t, true as has_context
    from (
      select lower(string_agg(concat_ws(' | ', e->>'description', e->>'source_text'), E'\n')) as x
      from public.income_documents d
      cross join lateral jsonb_array_elements(case when jsonb_typeof(d.extracted->'transactions') = 'array'
                                                   then d.extracted->'transactions' else '[]'::jsonb end) e
      where d.user_id = p_user and d.status = 'done' and d.created_at >= now() - interval '90 days'
        and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
        and coalesce(d.decision, '') <> 'declined' and jsonb_typeof(e) = 'object'
      group by d.id) q
    cross join lateral regexp_matches(q.x, '([^\n]*(?:g[-_/ ]*loan|g[-_/ ]*credit|g[-_/ ]*gives|tala|bill[-_/ ]*ease|juan[-_/ ]*hand|cashalo|atome|home[-_/ ]*credit|pay[-_/ ]*later|s[-_/ ]*loan|shopee[-_/ ]*loan|digido|moca|peso[-_/ ]*loan|pilipinas|olp|tonik|maya[-_/ ]+(?:easy[-_/ ]+)?credit|una[-_/ ]*cash|finbro|tendo|skyro|plentina|ok[-_/ ]*peso|mabilis|kviku)[^\n]*)', 'g') m
    union all
    -- the statement step's lender names (it keeps no lines)
    select regexp_replace(lower(n), '[_./\s]+', ' ', 'g'), false
    from public.borrower_statements s, unnest(s.lender_names) n
    where s.user_id = p_user and coalesce(s.submitted_at, s.created_at) >= now() - interval '90 days'
    union all
    -- the sign-up history read's lender names (it keeps no lines either)
    select regexp_replace(lower(n #>> '{}'), '[_./\s]+', ' ', 'g'), false
    from public.pre_screenings p
    cross join lateral jsonb_each(case when jsonb_typeof(p.intake_reads) = 'object' then p.intake_reads else '{}'::jsonb end) r(card, v)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(r.v->'history'->'bet'->'lenders') = 'array'
                                                 then r.v->'history'->'bet'->'lenders' else '[]'::jsonb end) n
    where p.user_id = p_user and p.created_at >= now() - interval '90 days' and jsonb_typeof(n) = 'string'
  ), apps(o, name, pat, needs_line) as (
    values
      -- "g loan" in two words only at the start or after a payment word: "Ana G loan" is a person
      (1, 'GLoan', '\mg-?loan\M|(^|\| |\m(to|for|from|via|payment|pay|paid|gcash|your) )g loan\M', false),
      (2, 'GCredit', '\mg-?credit\M|(^|\| |\m(to|for|from|via|payment|pay|paid|gcash|your) )g credit\M', false),
      (3, 'GGives', '\mg-?gives\M|\mg gives\M', false),
      (4, 'Tala', '\mtala (ph |philippines |app |financing |lending )?(loans?|lending|financing|repayment|utang|installment)\M|\m(loans?|repayment)( payment| repayment)? tala\M(?! ([a-z]|\.))', true),
      (5, 'BillEase', '\mbill[- ]?ease\M', false), (6, 'JuanHand', '\mjuan[- ]?hand\M', false),
      (7, 'Cashalo', '\mcashalo\M', false), (8, 'Atome', '\matome\M(?! [a-z]( |$|\|))', false), (9, 'Home Credit', '\mhome[- ]?credit\M', false),
      (10, 'SPayLater', '\m(spay[- ]?later|shopee[- ]?pay[- ]?later)\M', false),
      (11, 'SLoan', '\mshopee (pay )?s?[- ]?loans?\M|\ms-?loan (payment|repayment|disbursement|installment|loans?)\M|\m(payment|repayment|pay|paid|spay)( for)? s-?loan\M(?! [a-z])', true),
      (12, 'LazPayLater', '\m(laz[- ]?pay[- ]?later|lazada[- ]?pay[- ]?later)\M', false), (13, 'Digido', '\mdigido\M', false),
      (14, 'MocaMoca', '\mmoca[- ]?moca\M(?! (cafe|coffee|kape|milk\w*|tea|resto\w*|restaurant|shop|store|bakery|food))', false),
      (15, 'PesoLoan', '(?<![0-9] )(?<![0-9])\mpeso[- ]?loan\M', false),
      (16, 'OLP', '\monline loans pilipinas\M', false), (16, 'OLP', '\molp (loans?|lending|payment|repayment)\M|\mloans?( payment| repayment)? olp\M', true),
      (17, 'Tonik', '\mtonik (quick |shop |flex |big )?(loans?|installment)\M|\mloans?( payment| repayment)? tonik\M', true),
      (18, 'Maya Easy Credit', '\mmaya easy credit\M', false),
      (19, 'Maya Credit', '\mmaya credit\M(?! (memo\w*|advice|note|adj\w*|transfer|from|to)\M)', false),
      (20, 'UnaCash', '\muna[- ]?cash\M(?![- ](in|out)\M)', false), (21, 'Finbro', '\mfinbro\M', false), (22, 'TendoPay', '\mtendo[- ]?pay\M', false),
      (23, 'Skyro', '\mskyro\M', false), (24, 'Plentina', '\mplentina\M', false),
      (25, 'OKPeso', '\mok[- ]?peso\M(?! (store|shop|mart|grocery|sari|tindahan))', false),
      (26, 'Mabilis Cash', '\mmabilis[- ]?cash (app )?(loans?|lending|repayment|payment)\M|\mloans?( payment| repayment)? mabilis[- ]?cash\M(?! padala)', true),
      (27, 'Kviku', '\mkviku\M', false)
  )
  select coalesce(array_agg(m.name order by m.o), '{}') into out
  from (select distinct on (a.name) a.name, a.o from apps a
        where exists (select 1 from lines l where l.t ~ a.pat and (l.has_context or not a.needs_line))
        order by a.name, a.o) m;
  return out;
exception when others then
  raise warning 'lending_apps_seen(%): %', p_user, sqlerrm;
  return '{}';
end;
$$;
revoke all on function app_private.lending_apps_seen(uuid) from public, anon, authenticated;

-- 2) Medicine, hospital and fees ------------------------------------------------------------------------------------------
-- Twins, word for word: src/app/admin/scorecard/emmaChecklist.ts isMedicalReason / isBillReason (the illness words and the
-- school-or-job rule are src/lib/sickReason.ts ILLNESS and SCHOOL_OR_JOB). Shared examples, both sides tested:
-- src/test/fixtures/papersBillReasons.json. When it is not clear, nothing is asked.
-- The text both rules read: lower case, with a hospital or clinic that is their school or their job taken out, and the
-- medical exam or certificate for a job.
create or replace function app_private.papers_reason_text(p_reason text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when t.r ~ ('\y(?:pre-?\s?employment|new\s+job|job\s+(?:requirements?|application)|requirements?|for\s+(?:my\s+)?(?:work|job))\y')
              then regexp_replace(t.r, '\y(?:medical(?:\s+(?:certificates?|exams?|tests?))?|check-?\s?ups?|laborator(?:y|ies)|lab\s?tests?)\y', ' ', 'g') else t.r end
  from (select regexp_replace(lower(coalesce(p_reason, '')),
    '\y(?:school|nursing|student)\s+(?:hospital|ospital|clinics?|doctors?|medical)\y'
    || '|\y(?:hospital|ospital|clinics?|doctors?|medical)\s+(?:duty|duties|uniforms?|materials|supplies|requirements?|internship|ojt|job|work|staff|exams?|school|books?)\y'
    || '|\y(?:work|working|job|duty|ojt|internship)\s+(?:in|at|for|as)\s+(?:an?\s+|the\s+|our\s+|my\s+)?(?:hospital|ospital|clinics?|doctors?|medical)\y'
    || '|\y(?:nagtatrabaho|nagwowork|nagduduty|trabaho|works)\s+(?:ako\s+)?(?:sa|in|at)\s+(?:an?\s+|the\s+|isang\s+)?(?:hospital|ospital|clinics?|doctors?|medical)\y'
    || '|\y(?:hospital|ospital|clinics?|doctors?|medical)\s+(?:kung\s+saan|where)\s+(?:ako\s+|i\s+)?(?:nagtatrabaho|nagwowork|nagduduty|work|works|working|duty)\y'
    || '|\y(?:nurse|caregiver|med\s?tech|staff|empleyado|employee|janitor|guard|cashier)\s+(?:ako\s+)?(?:sa|in|at|of)\s+(?:an?\s+|the\s+|isang\s+)?(?:hospital|ospital|clinics?|doctors?|medical)\y',
    ' ', 'g') as r) t;
$$;
revoke all on function app_private.papers_reason_text(text) from public, anon, authenticated;

-- The medical reasons: the paper is the prescription or the hospital bill. Something that costs money there (medicine, a
-- check-up, a hospital bill), or the sign-up purpose "health". "Sick", "hospital" or "doctor" on its own counts only when
-- the reason names no job and nothing else the money is for. A business is never one.
create or replace function app_private.papers_reason_is_medical(p_reason text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    btrim(lower(p_reason)) = 'health'
    or (t.r !~ ('\y(?:puhunan|capital|negosyo|business|paninda|sell|selling|nagtitinda|nagbebenta|resell\w*)\y')
        and (t.r ~ ('\y(?:gamot|medicines?|medications?|medisina|meds|prescri\w+|reseta|check-?\s?ups?|laborator(?:y|ies)|lab\s?tests?|surger(?:y|ies)|operasyon|pampa-?opera\w*|dialysis|chemo\w*|confine\w*|panganganak|manganganak|nanganak|(?:give|giving|gave)\s+birth|maternity|pampagamot|pagpapagamot|magpagamot|ipagamot|na-?ospital|hospitali[sz]\w*|dental|dentists?)\y'
    || '|\y(?:hospital|ospital|clinic|doctor''?s?|doktor|medical)\s+(?:bills?|fees?|expenses?|costs?|gastos|gastusin|payment|bayarin|consultation)\y'
    || '|\y(?:pay|paying|payment|pambayad|pangbayad|bayad|bayaran|babayaran)\W+(?:\w+\W+){0,2}(?:hospital|ospital|clinic|doctors?|doktor)\y')
             or (t.r ~ ('\y(?:sick(?:ness)?|illness(?:es)?|(?:is|am|are|was|got|fell|been|very|seriously|critically|terminally)\s+ill|disease|hospital\w*|ospital|medic(?:al|ine|ines|ation|ations)\w*|meds?|surgery|surgeries|operasyon|dialysis|chemo\w*|cancer|stroke|fever|dengue|pneumonia|injur(?:y|ies|ed)|confine[dm]\w*|check-?\s?ups?|doctors?|clinics?|therapy|prescri\w+|pregnan\w+|gamot|may\s?sakit|nagkasakit|doktor)\y')
                 and t.r !~ ('\y(?:works?|working|nagtatrabaho|nagwowork|nagduduty|trabaho|job|duty|ojt|intern(?:ship)?|employ(?:ed|ee|er|ment)|empleyado|nurse|nars|caregiver|aide|staff|janitor|guard|cashier|secretary|technologist|technician|med\s?tech|therapist|receptionist|agent|encoder|pharmacist|midwife)\y')
                 and t.r !~ ('\y(?:foods?|pagkain|ulam|bigas|gatas|diapers?|grocer(?:y|ies)|allowance|baon|school|eskwela|projects?|rent|rental|upa|renta|load|pamasahe|fare)\y')))),
    false)
  from (select app_private.papers_reason_text(p_reason) as r) t;
$$;
revoke all on function app_private.papers_reason_is_medical(text) from public, anon, authenticated;

-- Is the loan FOR a bill, rent, school fees, medicine or another fee? loans.reason is free text (English / Taglish).
-- Whole words only, so "parent" is not rent and "upang" is not upa. "School" counts only when they pay or enrol for it,
-- never an allowance or baon, and never the school bus or service. Not a bill either: a water refilling business, an
-- internet cafe, a billing job, a processing / transfer / delivery fee (unless for an official paper or a school), any
-- fee of a business. The sign-up purposes "school" and "bills" on their own are a bill.
create or replace function app_private.papers_reason_is_bill(p_reason text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  with a as (
    select regexp_replace(app_private.papers_reason_text(p_reason),
    '\y(?:school|eskwela|paaralan)\s+(?:bus|service|van|shuttle|transpo\w*)\y'
    || '|\ywater\s+(?:refill\w*|pumps?|station|business|tank|dispenser)\y'
    || '|\yinternet\s+(?:cafe|shop)\y'
    || '|\y(?:do|doing|in|as|medical)\s+billing\y'
    || '|\ybilling\s+(?:for|at|sa|job|work|agent|staff|clerk|specialist|assistant|officer)\y',
    ' ', 'g') as r
  ), b as (
    select case when a.r ~ '\y(?:visa|passport|licen[sc]e|permit|nbi|psa|birth\s+certificate|documents?|papers|school|college|university|enrol\w*)\y' then a.r
                else regexp_replace(a.r, '\y(?:processing|transfer|delivery|shipping|transaction|remittance|cash-?\s?in|cash-?\s?out|entrance|platform|listing|convenience|handling|franchise)\s+fees?\y', ' ', 'g') end as r from a
  ), t as (
    select case when b.r ~ '\y(?:puhunan|capital|negosyo|business|paninda|sell|selling|nagtitinda|nagbebenta|resell\w*)\y' then regexp_replace(b.r, '\yfees?\y', ' ', 'g') else b.r end as r from b
  )
  select coalesce(
    btrim(lower(p_reason)) in ('school', 'bills')
    or t.r ~ ('\y(?:bills?|bayarin|billing|electric(?:ity)?|meralco|water|internet|wifi|wi-fi|rent|rental|miscellaneous\s+fee|fees?)\y'
    || '|\y(?:pang-?|pam-?)?(?:kuryente|tubig|upa|renta|tuition|enroll?(?:ment)?|matrikula)\y')
    or app_private.papers_reason_is_medical(p_reason)
    or (t.r !~ '\y(allowance|baon)\y' and t.r ~ ('\y(?:pay|payment|pambayad|pangbayad|bayad|bayaran|babayaran|enrol\w*)\y(?:\W+\w+){0,4}\W+(?:school|eskwela|paaralan)\y'
    || '|\y(?:school|eskwela|paaralan)\y(?:\W+\w+){0,2}\W+(?:payment|bayad|bayarin|enrol\w*)\y')),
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
-- A send with a fault we can name counts for a day, then the paper is missing again. A send that failed, was never read
-- or needs a person stays waiting_team for 14 days: they did their part, so it is not asked again tomorrow.
-- 'cash' on the pay row: 'offer' = this database takes "I'm paid in cash" (say_paid_in_cash), so the form shows the button
-- (never on an older database); 'said' = they said it, and the form lets the request go even with the proof guard off.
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
  v_medical boolean;
  v_sent timestamptz;
  v_cash text;
  out jsonb := '[]'::jsonb;
begin
  for x in select * from jsonb_array_elements(app_private.papers_check(p_user, p_reason)) loop
    v_medical := x->>'kind' is not distinct from 'medical';
    v_state := 'missing'; v_code := null; v_days := null; v_doc := null; v_link := null; v_sent := null; v_cash := null;
    if (x->>'done')::boolean then
      v_state := 'done';
    elsif x->>'id' = 'papers_pay_lands' and exists (select 1 from public.paid_in_cash_says c
                                                   where c.user_id = p_user and c.said_at > now() - interval '90 days') then
      -- They said they are paid in cash (say_paid_in_cash): a person checks it with the employer. Only this paper.
      v_state := 'waiting_team'; v_cash := 'said';
    elsif x->>'id' in ('papers_history', 'papers_payslips', 'papers_pay_lands') then
      select i.id, i.status, i.doc_type, i.verdict, i.resend_reason, i.decision, i.extracted, i.metrics, i.created_at,
             greatest(i.created_at, coalesce(i.password_at, i.created_at)) as started, s.created_at as sent_at
        into d
      from public.paper_sends s join public.income_documents i on i.id = s.doc_id
      where s.user_id = p_user and s.paper = x->>'id' and s.created_at > now() - interval '14 days'
      order by s.created_at desc limit 1;
      if found then
        v_doc := d.id; v_sent := d.sent_at;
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
                and not app_private.pay_history_covers(app_private.evidence_try_date(d.extracted->>'period_start'),
                      app_private.evidence_try_date(d.extracted->>'period_end'), (x->>'from')::date, (d.created_at at time zone 'Asia/Manila')::date) then
            -- (3b) it does not reach from that payday to the day it was sent: the fix line says the dates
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
        -- A fault named more than a day ago: the paper is simply missing again.
        if v_state <> 'waiting_team' and d.sent_at <= now() - interval '1 day' then
          v_state := 'missing'; v_code := null; v_days := null; v_doc := null;
        end if;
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
    elsif x->>'id' in ('papers_bill', 'papers_gscore') then
      -- The medical loan's paper is sent as bill-med-… (src/lib/evidence/cardSend.ts): it and the utility bill never
      -- stand in for each other, not even while one is being read.
      select e.readable, e.created_at into a from public.evidence_card_attempts e
      where e.user_id = p_user and e.card = case when x->>'id' = 'papers_bill' then 'bill' else 'gscore' end
        and e.created_at > now() - interval '14 days'
        and (x->>'id' <> 'papers_bill' or (e.path ~ '/evidence/bill-med-') = v_medical)
      order by e.created_at desc limit 1;
      if found then
        v_sent := a.created_at;
        if a.readable is null or a.readable then
          v_state := case when a.created_at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        elsif a.created_at > now() - interval '1 day' then
          v_state := 'not_enough'; v_code := 'unreadable';
        end if;
      end if;
      -- An app from before this migration sends the prescription as a plain bill-…, read with the utility words: a
      -- person looks at it. Without this the medical paper would be missing for ever on an old app.
      if v_medical and v_state = 'missing' then
        select e.readable, e.created_at into a from public.evidence_card_attempts e
        where e.user_id = p_user and e.card = 'bill' and e.path !~ '/evidence/bill-med-' and e.created_at > now() - interval '1 day'
        order by e.created_at desc limit 1;
        if found then
          v_state := case when a.readable is null and a.created_at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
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
      'from', x->>'from',
      'cash', case when x->>'id' = 'papers_pay_lands' and v_state in ('missing', 'not_enough') then 'offer' else v_cash end)));
  end loop;
  return out;
end;
$$;
revoke all on function app_private.paper_states(uuid, text) from public, anon, authenticated;


-- 5b) The ask, the hold and the form agree ------------------------------------------------------------------------------
-- One rule everywhere: no request goes on the board with a paper missing or waiting, unless a person decided it.
--   papers_ask         one open link per person. An open link they have is reused (the missing papers are added to it
--                      and it becomes the newest); a new one only when there is none. Told only about papers added.
--   papers_settle_links the rule's own unanswered link is closed when the papers came in another way, or when the team
--                      gave a pass; when all that is left waits for a person, it turns into a "sent" link (the team looks).
--   papers_recheck     both of them for one request. Called for a new request, a hold lifted by itself (call, cap: the
--                      loans trigger), a link reviewed or expired (sync_proof_holds) and a pay landing that changed.
--   A person's decision wins and is never checked again: a pass, "Fund anyway", a ticked-ok paper (paper_link_ok), and
--   a cap override (loan_cap_overrides, a written reason for that request).

-- The papers this link already told them about: one that came in, was taken off and is needed again goes back on the link
-- without a second message.
alter table public.proof_requests add column if not exists told_papers text[] not null default '{}';

-- Does this link hold its borrower's requests? Open and not run out, or sent and not reviewed, and not settled by a loan
-- funded since. A funded loan settles an ask only if the papers were there when it was funded (20261216101000): papers
-- sent later hold the next request until the team looks. The ONE copy of that rule: proof_hold_needed (a request that
-- is there) and papers_link_parks (one that is not there yet) both read it.
create or replace function app_private.proof_link_holds(p_link public.proof_requests, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_link.id is not null
    and p_link.status <> 'reviewed' and not (p_link.status = 'open' and p_link.expires_at <= now())
    and not exists (select 1 from public.loans f
                    where f.borrower_user_id = p_user
                      and f.funded_at > case when p_link.status = 'submitted' then greatest(p_link.submitted_at, p_link.sent_at, p_link.created_at)
                                             else coalesce(p_link.sent_at, p_link.created_at) end);
$$;
revoke all on function app_private.proof_link_holds(public.proof_requests, uuid) from public, anon, authenticated;

-- As 20261216101000, and it decides exactly the same: only the link part moved to proof_link_holds.
create or replace function app_private.proof_hold_needed(p_loan public.loans)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  pr public.proof_requests;
begin
  if p_loan.loan_status is distinct from 'Requested' or p_loan.lender_user_id is not null or p_loan.funded_at is not null
     or p_loan.borrower_user_id is null or coalesce(p_loan.is_test, false) or p_loan.market is not distinct from 'ID'
     or not (select s.is_on from app_private.proof_guard_settings() s) then
    return false;
  end if;
  if exists (select 1 from public.users u where u.id = p_loan.borrower_user_id and (coalesce(u.is_test, false) or u.market is not distinct from 'ID')) then
    return false;
  end if;
  select * into pr from public.proof_requests p
  where p.user_id = p_loan.borrower_user_id
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
  if not found or pr.funded_anyway_loan is not distinct from p_loan.id then
    return false;
  end if;
  return app_private.proof_link_holds(pr, p_loan.borrower_user_id);
end;
$$;
revoke all on function app_private.proof_hold_needed(public.loans) from public, anon, authenticated;

-- Would the proof guard park a request on their newest link?
create or replace function app_private.papers_link_parks(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  n public.proof_requests;
begin
  select * into n from public.proof_requests p
  where p.user_id = p_user
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
  return app_private.proof_link_holds(n, p_user);
end;
$$;
revoke all on function app_private.papers_link_parks(uuid) from public, anon, authenticated;

-- A link the papers rule made, that they did not answer and no person touched: the rule may change or close it. (Open, or
-- its own "sent" link that only holds waiting papers.) A link with files, "ask again", or a team item is a person's.
create or replace function app_private.papers_own_link(p public.proof_requests)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p.created_by is not distinct from 'Papers rule' and p.review is null and p.status in ('open', 'submitted')
    and coalesce(p.files, '[]'::jsonb) = '[]'::jsonb and coalesce(p.answers, '{}'::jsonb) = '{}'::jsonb
    and jsonb_typeof(p.items) = 'array'
    and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
                    where coalesce(i->>'id', '') not like 'papers\_%' or (p.status = 'submitted' and i->>'waiting' is distinct from 'true'));
$$;
revoke all on function app_private.papers_own_link(public.proof_requests) from public, anon, authenticated;

create or replace function app_private.papers_items(p_papers jsonb, p_states text[], p_waiting boolean default false)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  -- The medical row keeps its kind, so a ticked-ok link counts for that paper only (paper_link_ok).
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', x->>'id', 'kind', 'proof', 'label', x->>'label', 'hint', x->>'hint',
                                                                  'paper_kind', x->>'kind', 'waiting', case when p_waiting then true end)) order by o), '[]'::jsonb)
  from jsonb_array_elements(p_papers) with ordinality t(x, o) where x->>'state' = any(p_states);
$$;
revoke all on function app_private.papers_items(jsonb, text[], boolean) from public, anon, authenticated;

-- The one ask (as 20261215230000; now it reuses an open link, and stands down only while a person has a sent link to look
-- at). Returns the link the papers are on, or null when nothing was asked.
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
  v_keep jsonb;
  v_new jsonb;
  v_told text[];
  v_parks boolean;
  v_own boolean;
  v_id uuid;
  n public.proof_requests;   -- their newest link
  t public.proof_requests;   -- the open link to use again
begin
  -- Two requests at the same moment must not make two asks.
  perform pg_advisory_xact_lock(hashtextextended('papers_rule:' || p_user::text, 0));
  select * into n from public.proof_requests p where p.user_id = p_user
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
  v_parks := app_private.papers_link_parks(p_user);
  -- The request already waits on their newest link, and that one is a person's: sent and not looked at yet, or the
  -- team's own ask. The papers are looked at again when it is reviewed (no second message next to the team's).
  if v_parks and (n.status = 'submitted' or not app_private.papers_own_link(n)) then return null; end if;
  if p_pre_screening is not null and exists (select 1 from public.proof_requests p where p.pre_screening_id = p_pre_screening) then
    return null;
  end if;
  -- The team funded them without the papers ("Fund anyway") in the last 90 days: they decided, so not asked again.
  if exists (select 1 from public.proof_requests p where p.user_id = p_user and p.funded_anyway_loan is not null
             and p.funded_anyway_at > now() - interval '90 days') then
    return null;
  end if;
  -- Each paper with its state: one with nothing sent for it (or a send that is not enough) is asked; one that was sent
  -- and a person has to look at is NOT asked again: the request waits for a person, with no message to them.
  v_papers := app_private.paper_states(p_user, p_reason);
  v_items := app_private.papers_items(v_papers, array['missing', 'not_enough']);
  v_waiting := app_private.papers_items(v_papers, array['reading', 'waiting_team'], true);

  if jsonb_array_length(v_items) > 0 then
    -- Never a second link next to an open one. The newest open link; or, while their request waits on it, the newest
    -- link that ran out with one of these papers on it: opened again, so they are not told about the same paper twice.
    select p.id into v_id from public.proof_requests p
    where p.user_id = p_user
      and ((p.status = 'open' and p.expires_at > now())
           -- the rule's own "sent" link (only waiting papers on it) whose papers turned out not to be enough: open again
           or (p.status = 'submitted' and app_private.papers_own_link(p))
           or (p.status = 'open' and p.id = n.id
               and exists (select 1 from jsonb_array_elements(p.items) i cross join jsonb_array_elements(v_items) x
                           where app_private.paper_of_item(i) = app_private.paper_of_item(x))
               and exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.loan_status = 'Requested' and l.on_hold_reason = 'awaiting_proof')))
    -- Two open ones (the team made one next to the rule's): the one that already asks for most of these papers.
    order by (select count(*) from jsonb_array_elements(v_items) x
              where exists (select 1 from jsonb_array_elements(p.items) i where app_private.paper_of_item(i) = app_private.paper_of_item(x))) desc,
             coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
    if v_id is not null then
      select * into t from public.proof_requests p where p.id = v_id for update skip locked;
      if not found then return null; end if;                        -- they are sending it right now: the next look settles it
      v_own := app_private.papers_own_link(t);
      -- The papers it lacks, by paper (cf_bank on a team link is the history). On the rule's own link a paper that came
      -- in since is taken off, so they are not stopped by something we have.
      select t.told_papers || coalesce(array_agg(app_private.paper_of_item(i)) filter (where app_private.paper_of_item(i) is not null and i->>'waiting' is distinct from 'true'), '{}') into v_told
      from jsonb_array_elements(t.items) i;
      t.items := (select coalesce(jsonb_agg(i - 'waiting' order by o), '[]'::jsonb) from jsonb_array_elements(t.items) with ordinality a(i, o));
      select coalesce(jsonb_agg(case when app_private.paper_of_item(x) = any(v_told) then x else x || jsonb_build_object('added_at', now()) end order by o), '[]'::jsonb)
        into v_new
      from jsonb_array_elements(v_items) with ordinality a(x, o)
      where not exists (select 1 from jsonb_array_elements(t.items) i where app_private.paper_of_item(i) = app_private.paper_of_item(x));
      select coalesce(jsonb_agg(case when app_private.paper_of_item(i) is null or app_private.paper_of_item(i) = any(v_told) then i
                                     else i || jsonb_build_object('added_at', now()) end order by o), '[]'::jsonb) into v_keep
      from jsonb_array_elements(t.items) with ordinality a(i, o)
      where (not v_own
             or exists (select 1 from jsonb_array_elements(v_items) x where app_private.paper_of_item(x) = app_private.paper_of_item(i)))
        -- one item per id: the bill of an earlier request gives way to the prescription of this one
        and not exists (select 1 from jsonb_array_elements(v_new) x where x->>'id' = i->>'id');
      v_items := v_keep || v_new;
      if v_items is distinct from t.items or not v_parks or t.expires_at <= now() then
        update public.proof_requests p
        set items = v_items, papers = v_papers, status = 'open', submitted_at = case when t.status = 'open' then p.submitted_at end,
            told_papers = array(select distinct unnest(v_told || array(select app_private.paper_of_item(x) from jsonb_array_elements(v_items) x
                                                                       where app_private.paper_of_item(x) is not null))),
            pre_screening_id = coalesce(p.pre_screening_id, p_pre_screening),
            sent_at = case when v_parks then p.sent_at else now() end,
            expires_at = greatest(p.expires_at, now() + interval '7 days')
        where p.id = t.id;
      end if;
      -- Told only about what is new (proofRequests.ts names the items added since it was last sent).
      if exists (select 1 from jsonb_array_elements(v_items) x where not app_private.paper_of_item(x) = any(v_told)) then perform app_private.proof_request_call('proof_request_send', t.id); end if;
      return t.id;
    end if;
    insert into public.proof_requests (user_id, items, created_by, papers, pre_screening_id, told_papers)
    values (p_user, v_items, 'Papers rule', v_papers, p_pre_screening, array(select app_private.paper_of_item(x) from jsonb_array_elements(v_items) x))
    returning id into v_id;
    perform app_private.proof_request_call('proof_request_send', v_id);
    return v_id;
  end if;

  if jsonb_array_length(v_waiting) = 0 or v_parks then return null; end if;
  -- Everything not done was sent (the loan form, a team link, "paid in cash"); a person looks. "Submitted" = the proof
  -- guard parks the request (awaiting_proof); the team is told now, nothing is sent to them.
  insert into public.proof_requests (user_id, items, created_by, papers, pre_screening_id, status, submitted_at, sent_at)
  values (p_user, v_waiting, 'Papers rule', v_papers, p_pre_screening, 'submitted', now(), now())
  returning id into v_id;
  perform app_private.proof_request_call('papers_waiting', v_id);
  return v_id;
end;
$$;
revoke all on function app_private.papers_ask(uuid, text, uuid) from public, anon, authenticated;

-- The rule's own links nobody has to answer any more. reviewed_by 'Papers rule' / 'Papers pass' = closed by itself: it
-- proves nothing about a paper (paper_link_ok).
create or replace function app_private.papers_settle_links(p_user uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pass boolean;
  v_papers jsonb;
  v_waiting jsonb := '[]'::jsonb;
  v_first boolean := true;
  r public.proof_requests;
begin
  v_pass := app_private.papers_pass(p_user);
  if not exists (select 1 from public.proof_requests p where p.user_id = p_user and p.status in ('open', 'submitted')
                 and (app_private.papers_own_link(p) or (v_pass and p.created_by = 'Papers rule'))) then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('papers_rule:' || p_user::text, 0));
  if not v_pass then
    v_papers := app_private.paper_states(p_user, p_reason);
    -- Something to ask for, or a read that finishes in a moment: nothing to settle yet.
    if exists (select 1 from jsonb_array_elements(v_papers) x where x->>'state' in ('missing', 'not_enough', 'reading')) then return; end if;
    v_waiting := app_private.papers_items(v_papers, array['waiting_team'], true);
  end if;
  for r in
    select * from public.proof_requests p
    where p.user_id = p_user and p.status in ('open', 'submitted')
      -- With a pass the papers are not needed at all: the rule's link closes even when they sent something on it.
      and (app_private.papers_own_link(p) or (v_pass and p.created_by = 'Papers rule'))
    order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc
    for update skip locked
  loop
    if v_first and jsonb_array_length(v_waiting) > 0 then
      v_first := false;
      if r.status = 'open' then
        update public.proof_requests p
        set items = v_waiting, papers = v_papers, status = 'submitted', submitted_at = now(),
            sent_at = case when app_private.papers_link_parks(p_user) then p.sent_at else now() end
        where p.id = r.id;
        perform app_private.proof_request_call('papers_waiting', r.id);
      elsif r.items is distinct from v_waiting then
        update public.proof_requests p set items = v_waiting, papers = v_papers where p.id = r.id;
      end if;
      continue;
    end if;
    update public.proof_requests p
    set status = 'reviewed', review = 'ok', reviewed_at = now(), reviewed_by = case when v_pass then 'Papers pass' else 'Papers rule' end,
        papers = coalesce(v_papers, p.papers)
    where p.id = r.id;
  end loop;
end;
$$;
revoke all on function app_private.papers_settle_links(uuid, text) from public, anon, authenticated;

-- One request: settle the rule's own links, then ask for what is missing. Does nothing when a person decided (see
-- above), when a switch is off, for someone turned down, or for a request that ran out (7 days, as the board: it keeps
-- loan_status 'Requested'). A link belongs to the PERSON, so all their live requests are looked at together: with one
-- reason at a time, "food" closed the link that "pay my rent" needs, and the two undid each other without end.
-- Changing a link runs sync_proof_holds, which calls this again: never while it already runs for them (moodeng.papers_recheck,
-- gone with the transaction, and put back by the savepoint of the caller on an error). The caller catches errors.
create or replace function app_private.papers_recheck(p_loan public.loans)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
begin
  if current_setting('moodeng.papers_recheck', true) is not distinct from p_loan.borrower_user_id::text then return; end if;
  if not app_private.papers_rule_on() or not (select s.is_on from app_private.proof_guard_settings() s) then return; end if;
  if p_loan.loan_status is distinct from 'Requested' or p_loan.lender_user_id is not null or p_loan.funded_at is not null
     or p_loan.borrower_user_id is null or coalesce(p_loan.is_test, false) or p_loan.market is not distinct from 'ID'
     or p_loan.created_at <= now() - interval '7 days' then
    return;
  end if;
  if not exists (select 1 from public.users u where u.id = p_loan.borrower_user_id and not coalesce(u.is_test, false)
                 and u.market is distinct from 'ID' and coalesce(u.loan_access_status::text, '') <> 'rejected') then
    return;
  end if;
  if exists (select 1 from public.proof_requests p where p.user_id = p_loan.borrower_user_id and p.funded_anyway_loan = p_loan.id)
     or exists (select 1 from public.loan_cap_overrides o where o.loan_id = p_loan.id) then
    return;
  end if;
  -- p_loan itself is not in the table yet when it is being made.
  select string_agg(q.reason, ' / ' order by q.created_at, q.id) into v_reason
  from (select p_loan.reason, p_loan.created_at, p_loan.id
        union all
        select x.reason, x.created_at, x.id from public.loans x
        where x.borrower_user_id = p_loan.borrower_user_id and x.id <> p_loan.id and x.loan_status = 'Requested'
          and x.lender_user_id is null and x.funded_at is null and not coalesce(x.is_test, false)
          and x.created_at > now() - interval '7 days') q;
  perform set_config('moodeng.papers_recheck', p_loan.borrower_user_id::text, true);
  perform app_private.papers_settle_links(p_loan.borrower_user_id, v_reason);
  if not app_private.papers_pass(p_loan.borrower_user_id) then
    perform app_private.papers_ask(p_loan.borrower_user_id, v_reason, null);
  end if;
  perform set_config('moodeng.papers_recheck', '', true);
end;
$$;
revoke all on function app_private.papers_recheck(public.loans) from public, anon, authenticated;

-- A new request, or one whose other hold (call, no-show, cap…) was just lifted (as 20261215220000, which only looked at
-- new ones: a request held for something else came free without its papers). Named to run before zz_hold_request_proof,
-- which then parks it on the link. An awaiting_proof hold is lifted by sync_proof_holds, which looks first.
create or replace function app_private.hold_request_papers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    if new.on_hold_since is null
       and (tg_op = 'INSERT' or (old.on_hold_since is not null and old.on_hold_reason is distinct from 'awaiting_proof')) then
      perform app_private.papers_recheck(new);
    end if;
  exception when others then
    -- Never stop someone from asking for a loan because of this. The savepoint drops a half-made ask with it.
    raise warning 'hold_request_papers(%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function app_private.hold_request_papers() from public, anon, authenticated;
drop trigger if exists zz_hold_request_papers on public.loans;
create trigger zz_hold_request_papers before insert or update of on_hold_since on public.loans
  for each row execute function app_private.hold_request_papers();

-- Park or put back one person's waiting requests (as 20261215170000). New: a parked request is looked at again before it
-- goes back (a link reviewed, or run out), so it never comes free with a paper missing; and it does come free when the
-- papers came in another way. Runs on every link change and in the 15-minute sweep.
create or replace function app_private.sync_proof_holds(p_user uuid default null)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.loans;
  needed boolean;
  rejected boolean;
  starts timestamptz;
  missed boolean;
  back uuid[] := '{}';
begin
  for l in
    select * from public.loans x
    where x.loan_status = 'Requested' and x.lender_user_id is null and x.funded_at is null
      and (p_user is null or x.borrower_user_id = p_user)
      and (x.on_hold_since is null or x.on_hold_reason = 'awaiting_proof')
  loop
    if l.on_hold_reason = 'awaiting_proof' then
      begin
        perform app_private.papers_recheck(l);
      exception when others then
        raise warning 'sync_proof_holds(%): %', l.id, sqlerrm;
      end;
      -- Closing a link above runs this again for them (proof_request_syncs_holds): it may be back on the board already.
      select * into l from public.loans x where x.id = l.id and x.loan_status = 'Requested' and x.on_hold_reason = 'awaiting_proof';
      if not found then continue; end if;
    end if;
    needed := app_private.proof_hold_needed(l);
    if needed and l.on_hold_since is null then
      update public.loans set on_hold_since = now(), on_hold_reason = 'awaiting_proof' where id = l.id and on_hold_since is null;
    elsif not needed and l.on_hold_reason = 'awaiting_proof' then
      select coalesce(u.loan_access_status::text, '') = 'rejected', u.video_call_starts_at into rejected, starts
      from public.users u where u.id = l.borrower_user_id;
      if rejected then continue; end if;                           -- turned down: never back on the board
      -- A missed call is its own hold (same rule as hold_requests_on_call_change): parking for info may have covered it.
      select v.kind = 'no_show' and v.recorded_at > coalesce(
               (select max(f.funded_at) from public.loans f where f.borrower_user_id = l.borrower_user_id), '-infinity'::timestamptz)
        into missed
      from public.video_call_no_shows v
      where v.user_id = l.borrower_user_id and v.active order by v.recorded_at desc limit 1;
      if not coalesce(missed, false) then
        update public.loans set on_hold_since = null, on_hold_reason = null where id = l.id and on_hold_reason = 'awaiting_proof';
        back := back || l.id;
      elsif starts > now() then                                    -- they booked again: shown, and held if they cancel
        update public.loans set on_hold_since = null, on_hold_reason = 'rebooked' where id = l.id and on_hold_reason = 'awaiting_proof';
        back := back || l.id;
      else
        update public.loans set on_hold_since = now(), on_hold_reason = 'no_show' where id = l.id and on_hold_reason = 'awaiting_proof';
      end if;
    end if;
  end loop;
  return back;
end;
$$;
revoke all on function app_private.sync_proof_holds(uuid) from public, anon, authenticated;

-- The pay landing was worked out again (kyc-cross-check, after a read). Now landed: a request that waited for it comes
-- back at once. Now not there, or we cannot tell: a request already on the board is looked at again — but not when a
-- person said "Looks good" on a link since that request was made: they decided.
create or replace function app_private.papers_after_landing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.loans;
begin
  begin
    if not app_private.papers_rule_on() then return new; end if;
    if new.status in ('not_landed', 'unclear') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
      for l in select * from public.loans x
               where x.borrower_user_id = new.user_id and x.loan_status = 'Requested' and x.on_hold_since is null
                 and not exists (select 1 from public.proof_requests p
                                 where p.user_id = new.user_id and p.status = 'reviewed' and p.review = 'ok' and p.reviewed_at >= x.created_at
                                   and coalesce(p.reviewed_by, '') not in ('Papers rule', 'Papers pass')) loop
        perform app_private.papers_recheck(l);
      end loop;
    end if;
    perform app_private.sync_proof_holds(new.user_id);
  exception when others then
    raise warning 'papers_after_landing(%): %', new.user_id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function app_private.papers_after_landing() from public, anon, authenticated;
drop trigger if exists papers_after_landing on public.pay_landings;
create trigger papers_after_landing after insert or update on public.pay_landings
  for each row execute function app_private.papers_after_landing();

-- The team's pass (as 20261215230000). Given: the rule's own link closes and the request it held comes back now. Taken
-- back: the papers are asked for again, on a request still waiting for money too.
create or replace function public.papers_pass_set(p_user uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_had boolean;
  l public.loans;
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if p_reason is not null and length(btrim(p_reason)) < 3 then raise exception 'a reason is needed'; end if;
  perform pg_advisory_xact_lock(hashtextextended('papers_pass:' || p_user::text, 0));
  v_had := app_private.papers_pass(p_user);
  update public.paper_passes set cancelled_at = now() where user_id = p_user and cancelled_at is null;
  if p_reason is not null then
    insert into public.paper_passes (user_id, given_by, reason, ends_at)
    values (p_user, auth.uid(), left(btrim(p_reason), 300), now() + interval '7 days');
  end if;
  begin
    if p_reason is null and v_had then
      for l in select * from public.loans x where x.borrower_user_id = p_user and x.loan_status = 'Requested' and x.on_hold_since is null loop
        perform app_private.papers_recheck(l);
      end loop;
    end if;
    perform app_private.sync_proof_holds(p_user);
  exception when others then
    raise warning 'papers_pass_set(%): %', p_user, sqlerrm;
  end;
  return public.papers_pass_get(p_user);
end;
$$;
revoke all on function public.papers_pass_set(uuid, text) from public, anon;
grant execute on function public.papers_pass_set(uuid, text) to authenticated;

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
    case v_intake->'purpose'->>'v' when 'school' then 'school fees' when 'health' then 'medicine' else v_intake->'purpose'->>'v' end,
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
