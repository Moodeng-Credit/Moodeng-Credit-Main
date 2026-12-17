-- The electric bill on every loan request (George 2026-12-17: "always ask, we need it for deduction analysis").
--
-- Until now the papers step asked for a bill only when the loan was for one. What is left after the bills needs the
-- electric bill each time, so every request now has its own "Your electric bill" row (papers_electric).
--   * Its own row, not "The bill": a loan for school fees or the wifi still needs that bill, and a school bill is not an
--     electric bill. Sent as bill-elec-<id> and kept as bills:bill (what the team's sum reads); the bill the loan will pay
--     then goes next to it as bills:loan_bill (supabase/functions/_shared/evidenceCardRead.ts).
--   * Counts for 90 days, like the other bills. A Meralco bill sent as "The bill" counts here too.
--   * Anything readable sent on this row is enough. The company's name only saves asking; it never holds anyone back.
--   * No bill (a submeter, rent with everything in it, with their parents): "I don't have one" + how they pay for it
--     (say_no_electric_bill). That row then waits for a person, like "I'm paid in cash". Their words are the paper's note.
--   * Approved borrowers only. Sign-up (papers_for_prescreen) asks nobody new.
--   * Never for a request already open when it was switched on: no new paper, message or clock on those.
--
-- SWITCH: telegram_bot_settings 'electric_bill_always' = the time it was switched on (2026-12-17T18:00:00Z); anything
-- else, or no row = off, and every answer is exactly as before. This file does not switch it on. ON only after the app
-- (an older app has no such row) and check-loan-input are out.
-- ROLLBACK: set it to off.
-- Tests: supabase/tests/electric_bill_always.test.sql

-- 1) The switch, and who is asked ---------------------------------------------------------------------------------------
create or replace function app_private.electric_bill_since()
returns timestamptz
language plpgsql
stable security definer
set search_path = ''
as $$
begin
  return (select btrim(s.value)::timestamptz from public.telegram_bot_settings s
          where s.key = 'electric_bill_always' and btrim(s.value) ~ '^\d{4}-\d{2}-\d{2}T');
exception when others then
  return null;
end;
$$;

-- On, approved, and no request from before it was switched on still open (papers_recheck looks at 7 days).
create or replace function app_private.electric_bill_asked(p_user uuid)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select coalesce((
    select now() >= s.since
       and exists (select 1 from public.users u where u.id = p_user and u.loan_access_status::text = 'approved')
       and not exists (select 1 from public.loans l
                       where l.borrower_user_id = p_user and l.loan_status = 'Requested' and l.lender_user_id is null and l.funded_at is null
                         and l.created_at < s.since and l.created_at > now() - interval '7 days')
    from (select app_private.electric_bill_since() as since) s), false);
$$;

-- An electric company by its name: the same list as ELECTRICITY in src/app/admin/scorecard/billPhoto.ts.
create or replace function app_private.is_electric_company(p_biller text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_biller ~* '\m(electric|electricity|meralco|enerzone|decorp|[a-z]+elco|batelec|moelci|inec|(?:light|electric) (?:and|&) power|power (?:and|&) light|(?:davao|cotabato|bohol) light|cepalco|sfelapco|lueco|more power|veco|moresco|cebeco|casureco|canoreco|soreco|aleco|ileco|ceneco|noceco|noneco|negreco|vresco|noreco|boheco|bileco|leyeco|soleco|ormeco|omeco|paleco|zameco|lasureco|suleco|nordeco|apec|albay power|negros power|fleco|iseco|anteco|neeco|presco|beneco|abreco|mopreco|socoteco|dasureco|daneco|doreco|aneco|surneco|surseco|fibeco|buseco|laneco|zaneco|zamsureco)\M'
    and p_biller !~* '\m(store|shop|mart|trading|hardware|school|college|academy|university|hospital|clinic)\M', false);
$$;

-- The loan itself is for the electric bill, or for "my bills": then one photo does for both rows.
create or replace function app_private.reason_takes_electric_bill(p_reason text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_reason ~* '\m(electric|electricity|electrical|meralco|kuryente|koryente|bills)\M', false);
$$;

-- 2) "I don't have one" -------------------------------------------------------------------------------------------------
create table if not exists public.no_electric_bill_says (
  user_id uuid primary key references public.users(id) on delete cascade,
  -- When they last said so. Counts for 90 days.
  said_at timestamptz not null default now()
);
comment on table public.no_electric_bill_says is 'They said they have no electric bill (loan form). How they pay for it is their note on papers_electric.';
alter table public.no_electric_bill_says enable row level security;
revoke all on public.no_electric_bill_says from public, anon, authenticated;
grant select on public.no_electric_bill_says to service_role;

alter table public.paper_notes drop constraint if exists paper_notes_paper_check;
alter table public.paper_notes add constraint paper_notes_paper_check
  check (paper in ('papers_history', 'papers_payslips', 'papers_bill', 'papers_electric', 'papers_gscore', 'papers_pay_lands'));

-- 3) The papers functions, as live on 2026-12-17, with the electric row -----------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.papers_check(p_user uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      -- paid through Deel, Upwork and the like: two months of payments, or one a person approved
      or app_private.earnings_paid_days(p_user) >= 56
      or exists (select 1 from public.income_documents d
                 where d.user_id = p_user and d.status = 'done' and d.created_at >= v_since and app_private.is_earnings_paper(d.doc_type)
                   and d.decision = 'approved' and coalesce(d.decided_by, 'auto') not like 'auto%')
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
      'done', coalesce((v_parts->>'income')::boolean, false) or 'papers_payslips' = any(v_ok)
        or exists (select 1 from public.income_documents d
                   where d.user_id = p_user and d.doc_type = 'other' and d.status = 'done' and d.created_at >= v_since
                     and d.decision = 'approved' and coalesce(d.decided_by, 'auto') not like 'auto%')));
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
        or exists (select 1 from public.borrower_evidence e where e.user_id = p_user and e.key in ('bills:bill', 'bills:loan_bill')
                     and e.value->'readable' = 'true'::jsonb and e.updated_at >= v_since
                     -- the bill sent on the electric row is not the school or wifi bill this loan is for
                     and (coalesce(e.value->>'path', '') !~ '/evidence/bill-elec-' or app_private.reason_takes_electric_bill(p_reason)))));
  end if;

  -- (c2) their electric bill, on every request (electric_bill_asked): sent on its own row, or an electric company's bill
  -- sent as "the bill". Never asked because we did not know the company: anything readable sent on this row is enough.
  if app_private.electric_bill_asked(p_user) then
    out := out || jsonb_build_array(jsonb_build_object('id', 'papers_electric', 'label', 'Your electric bill',
      'hint', 'The newest one, whole page. Another name on it is fine',
      'done', 'papers_electric' = any(v_ok)
        or ('papers_bill' = any(v_ok) and not app_private.papers_reason_is_bill(p_reason))
        or exists (select 1 from public.borrower_evidence e where e.user_id = p_user and e.key in ('bills:bill', 'bills:loan_bill')
                     and e.value->'readable' = 'true'::jsonb and e.updated_at >= v_since
                     and (coalesce(e.value->>'path', '') ~ '/evidence/bill-elec-' or app_private.is_electric_company(e.value->>'biller')))));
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
  elsif v_landing is distinct from 'landed' then
    -- (3b) no history settles it: ask for the account the pay goes into, from that payday to today
    v_from := app_private.pay_lands_from(p_user);
    if v_from is null and app_private.pay_route_from(p_user) is not null then
      v_from := app_private.pay_route_from(p_user);
      out := out || jsonb_build_array(jsonb_build_object('id', 'papers_pay_lands', 'label', 'Where your pay arrives',
        'hint', 'The history of your ' || app_private.pay_route_account(p_user) || ', from ' || to_char(v_from, 'FMDD Mon') || ' to today',
        'from', v_from, 'account', app_private.pay_route_account(p_user), 'done', 'papers_pay_lands' = any(v_ok)));
    elsif v_from is not null then
      out := out || jsonb_build_array(jsonb_build_object('id', 'papers_pay_lands', 'label', 'Where your pay arrives',
        'hint', 'The history of the account your pay goes into, from ' || to_char(v_from, 'FMDD Mon') || ' to today. Paid in cash? Tap “I don’t have this” and tell us',
        'from', v_from, 'done', 'papers_pay_lands' = any(v_ok)));
    end if;
  end if;
  return out;
end;
$function$;

CREATE OR REPLACE FUNCTION app_private.paper_link_items(p_paper text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case p_paper
    when 'papers_history' then array['papers_history', 'cf_bank', 'wallet']
    when 'papers_payslips' then array['papers_payslips', 'cf_payslips', 'work']
    when 'papers_bill' then array['papers_bill', 'cf_bills']
    when 'papers_electric' then array['papers_electric', 'cf_bills']
    when 'papers_gscore' then array['papers_gscore', 'cf_gscore']
    when 'papers_pay_lands' then array['papers_pay_lands'] end;
$function$;

CREATE OR REPLACE FUNCTION app_private.paper_of_item(i jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
           when i->>'id' in ('papers_history', 'cf_bank', 'wallet') then 'papers_history'
           when i->>'id' in ('papers_payslips', 'cf_payslips') then 'papers_payslips'
           when i->>'id' = 'papers_bill' and (i->>'paper_kind' = 'medical' or i->>'kind' = 'medical'
                                              or i->>'label' = 'The prescription or hospital bill') then 'papers_bill_medical'
           when i->>'id' in ('papers_bill', 'cf_bills') then 'papers_bill'
           when i->>'id' = 'papers_electric' then 'papers_electric'
           when i->>'id' in ('papers_gscore', 'cf_gscore') then 'papers_gscore'
           when i->>'id' = 'papers_pay_lands' then 'papers_pay_lands' end;
$function$;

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
  out jsonb := '[]'::jsonb;
begin
  for x in select * from jsonb_array_elements(app_private.papers_check(p_user, p_reason)) loop
    v_medical := x->>'kind' is not distinct from 'medical';
    v_state := 'missing'; v_code := null; v_days := null; v_doc := null; v_link := null; v_sent := null; v_cash := null; v_file := null; v_none := null;
    v_again := app_private.paper_asked_again(p_user, x);
    if (x->>'done')::boolean then
      v_state := 'done';
    elsif x->>'id' = 'papers_pay_lands' and exists (select 1 from public.paid_in_cash_says c
                                                   where c.user_id = p_user and c.said_at > now() - interval '90 days') then
      -- They said they are paid in cash (say_paid_in_cash): a person checks it with the employer. Only this paper.
      v_state := 'waiting_team'; v_cash := 'said';
    elsif x->>'id' = 'papers_electric' and exists (select 1 from public.no_electric_bill_says n
                                                   where n.user_id = p_user and n.said_at > now() - interval '90 days' and n.said_at > v_again) then
      -- They have no electric bill and wrote how they pay for it (say_no_electric_bill): a person decides. Only this paper.
      v_state := 'waiting_team'; v_none := 'said';
    elsif x->>'id' in ('papers_history', 'papers_payslips', 'papers_pay_lands') then
      select i.id, i.status, i.doc_type, i.verdict, i.resend_reason, i.decision, i.extracted, i.metrics, i.questions, i.answers, i.created_at,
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
                and not exists (select 1 from app_private.paper_periods(d.extracted) p
                                where app_private.pay_history_covers(p.day_from, p.day_to, (x->>'from')::date, (d.created_at at time zone 'Asia/Manila')::date)) then
            -- (3b) it does not reach from that payday to the day it was sent: the fix line says the dates
            v_state := 'not_enough'; v_code := 'old_history';
          else
            v_state := 'not_enough'; v_code := 'wrong_paper';
          end if;
        elsif d.doc_type = 'payslip' and d.metrics->'pay_month'->>'status' = 'part' then
          v_state := 'not_enough'; v_code := 'half_month';
        elsif x->>'label' = 'Proof of what you earn' and d.doc_type = 'other' and d.verdict = 'needs_review' then
          v_state := 'waiting_team';   -- their own sales record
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
    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', x->>'id', 'label', x->>'label', 'kind', x->>'kind',
      -- The form has no "I don't have this" (that is the /proof link's button): its own words for this one.
      'hint', case when x->>'id' = 'papers_pay_lands' and x->>'account' is not null then x->>'hint'
                   when x->>'id' = 'papers_pay_lands' and x->>'from' is not null
                   then 'The history of the account your pay goes into, from ' || to_char((x->>'from')::date, 'FMDD Mon') || ' to today'
                   when x->>'id' = 'papers_pay_lands' then 'The history of the account your pay goes into, showing your last payday'
                   else x->>'hint' end,
      -- what the same paper says on a proof link, where there is an "I don't have this" button (papers_items)
      'link_hint', case when x->>'id' = 'papers_pay_lands' then x->>'hint' end,
      'done', v_state = 'done',
      'state', v_state, 'code', v_code, 'days', v_days, 'doc', v_doc,
      'file', case when v_state = 'waiting_team' and v_link is null then v_file end,
      -- (3b) the payday asked from: the form's fix line says "Send it from 30 Nov to today"
      'from', x->>'from',
      'cash', case when x->>'id' = 'papers_pay_lands' and v_state in ('missing', 'not_enough') then 'offer' else v_cash end,
      -- "I don't have one" on the electric bill row (say_no_electric_bill)
      'none', case when x->>'id' = 'papers_electric' and v_state in ('missing', 'not_enough') then 'offer' else v_none end)));
  end loop;
  return out;
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_paper_note(p_paper text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  -- one line of plain text: no control characters, no long gaps
  v_note text := left(btrim(regexp_replace(coalesce(p_note, ''), '[[:space:][:cntrl:]]+', ' ', 'g')), 300);
  v_id uuid;
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_paper is null or p_paper not in ('papers_history', 'papers_payslips', 'papers_bill', 'papers_electric', 'papers_gscore', 'papers_pay_lands') then
    return jsonb_build_object('ok', false);
  end if;
  -- two taps at once: one row, not two
  perform pg_advisory_xact_lock(hashtextextended('paper_note:' || v_uid::text || p_paper, 0));
  select n.id into v_id from public.paper_notes n
  where n.user_id = v_uid and n.paper = p_paper and n.created_at > now() - interval '1 day'
  order by n.created_at desc limit 1;
  if v_note = '' then
    delete from public.paper_notes n where n.id = v_id;
  elsif v_id is not null then
    update public.paper_notes n set note = v_note, updated_at = now() where n.id = v_id and n.note is distinct from v_note;
  else
    insert into public.paper_notes (user_id, paper, note) values (v_uid, p_paper, v_note);
  end if;
  return jsonb_build_object('ok', true, 'note', v_note);
end;
$function$;

CREATE OR REPLACE FUNCTION private.screening_papers_for_team(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_parts jsonb;
  v_landing jsonb;
  v_apps jsonb;
  v_cash text;
  v_no_bill text;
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
                                                   WHEN 'papers_bill' THEN 'bill' WHEN 'papers_electric' THEN 'electric' END, x->>'state'), '{}'::jsonb)
      INTO v_states
    FROM jsonb_array_elements(v_rows) x WHERE x->>'id' IN ('papers_history', 'papers_payslips', 'papers_bill', 'papers_electric');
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
  -- The day they said they have no electric bill (their words are the note on that paper, admin_paper_notes).
  SELECT to_char(n.said_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD') INTO v_no_bill
    FROM public.no_electric_bill_says n WHERE n.user_id = p_user AND n.said_at > now() - interval '90 days';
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
    'no_electric_bill', v_no_bill,
    -- the medical loan's paper (prescription or hospital bill); never their utility bill, and the other way round
    'medical_paper', CASE WHEN v_states ? 'medical' THEN v_states->>'medical' = 'done'
                          ELSE EXISTS (SELECT 1 FROM public.borrower_evidence e WHERE e.user_id = p_user AND e.key = 'need:loan_paper'
                                         AND e.value->'readable' = 'true'::jsonb AND e.updated_at >= now() - interval '90 days') END,
    'papers_states', v_states);
END;
$function$;

-- 4) The borrower's own "I don't have one": how they pay for electricity, in their words. Only for themselves, only while
-- that paper is asked. Nothing else is loosened: the request still waits for a person.
create or replace function public.say_no_electric_bill(p_how text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_how text := left(btrim(regexp_replace(coalesce(p_how, ''), '[[:space:][:cntrl:]]+', ' ', 'g')), 300);
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'reason', 'signed_out'); end if;
  if not app_private.papers_rule_on() or not app_private.electric_bill_asked(v_uid) then
    return jsonb_build_object('ok', false, 'reason', 'not_needed');
  end if;
  if char_length(v_how) < 3 then return jsonb_build_object('ok', false, 'reason', 'say_how'); end if;
  if (public.save_paper_note('papers_electric', v_how)->>'ok')::boolean is not true then
    return jsonb_build_object('ok', false, 'reason', 'failed');
  end if;
  insert into public.no_electric_bill_says (user_id, said_at) values (v_uid, now())
  on conflict (user_id) do update set said_at = excluded.said_at;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function app_private.electric_bill_since(), app_private.electric_bill_asked(uuid), app_private.is_electric_company(text),
  app_private.reason_takes_electric_bill(text), app_private.papers_check(uuid, text), app_private.paper_link_items(text),
  app_private.paper_of_item(jsonb), app_private.paper_states(uuid, text), private.screening_papers_for_team(uuid) from public, anon, authenticated;
revoke all on function public.say_no_electric_bill(text), public.save_paper_note(text, text) from public, anon;
grant execute on function public.say_no_electric_bill(text), public.save_paper_note(text, text) to authenticated, service_role;
