-- Risk groups (asked for on 2026-12-25).
--
-- app_private.person_risk_group(user) = one plain group for a person, with the evidence behind it:
--   { "group": "pay_proven", "label": "Pay proven on papers",
--     "evidence": ["Payslip pay ₱12,345 landed in GCash on Dec 9", "1 loan repaid on time"],
--     "missing":  ["No electric bill"] }
--
-- IT DECIDES NOTHING. It is a label for the team to read. It must NEVER feed an automatic yes, no, hold, limit,
-- due date, reminder or message. No trigger, cron job, edge function or borrower screen may branch on it. A number or
-- a colour must never be made from it (George, 2026-12-16: no scores on people; show what is proven, with the evidence).
--
-- It is not a new check. Every line comes from what the existing checks already hold:
--   loans        app_private.is_loan_fully_repaid / is_loan_repaid_on_time / loan_past_due_at (late = the due day is over
--                where they live), public.loan_not_counted, public.old_loan_plans
--   pay          app_private.has_income_proof (the limit ladder's own test), limit_ai_evidence, limit_intake_evidence,
--                public.pay_landings (did the payslip's pay arrive in a history they sent), public.income_documents
--   finds        app_private.betting_finds, app_private.lending_apps_seen, the name_mismatch flag of the paper read,
--                borrower_statements.holder_match
--
-- The six groups, first match wins (docs/RISK_GROUPS.md says what our past loans can and cannot tell about them):
--   owes_late     Late or not repaid       a loan past its due day, or one our team closed / wrote down / marked scam
--                                          that they did not pay (not one they settled another way, not one replaced
--                                          by a new loan)
--   look_first    Look first               betting found, other lenders found, a paper in another name, or a loan
--                                          repaid more than 7 days late. Each with the proof line.
--   repaid_2plus  Repaid 2 or more loans   two or more loans fully repaid by them, nothing above
--   pay_proven    Pay proven on papers     has_income_proof and not only a weak money history (short, or no regular pay in
--                                          it), or the payslip's pay seen landing in a history in the last 90 days
--   pay_unproven  Pay not proven yet       they told us an income, sent the interview or a paper, or have one loan with us,
--                                          and nothing proves the pay
--   not_enough    Not enough to say        none of that yet
-- A closed or blocked account keeps its group and gets the line "Account closed".
--
-- Three functions so the rule can be tested without touching a real person:
--   person_risk_facts(user)      reads the tables (stable)
--   risk_group_from_facts(json)  the rule and the words (no table)
--   person_risk_group(user)      the two together: what callers use
-- When the loans, the pay or the finds cannot be read, the answer says so, and without the loans there is no group. One
-- read can fail without a word: lending_apps_seen answers "none" when it breaks (other code uses it that way).
-- Days are Manila days; a loan's days are those of the place they live.
-- Service-side only: no grant to anon or authenticated. Safe to run twice.
-- Undo: drop function app_private.person_risk_group(uuid), app_private.person_risk_facts(uuid),
--       app_private.risk_group_from_facts(jsonb), app_private.risk_day(date), app_private.risk_usd(numeric), app_private.risk_place(text);

-- "Dec 9" and "$23.45" / "$31". Only for the evidence lines below.
create or replace function app_private.risk_day(p_day date)
returns text
language sql
stable
set search_path = ''
as $$ select to_char(p_day, 'Mon FMDD') $$;

create or replace function app_private.risk_usd(p_amount numeric)
returns text
language sql
stable
set search_path = ''
as $$ select '$' || case when p_amount = trunc(p_amount) then to_char(p_amount, 'FM999990') else to_char(p_amount, 'FM999990.00') end $$;

-- Where money landed, only as the name of a bank or wallet we know; null for anything else. The name on a history is
-- copied from the paper as the AI read it and can hold an account number. What stands before "(" or "/" must be a name and
-- nothing more. Names as in BANK_ALIASES (_shared/payLanding.ts), with the smaller ones people here use.
create or replace function app_private.risk_place(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
   select k.name
     from (values
        ('BPI', array['bpi', 'bankofthephilippineislands', 'bpifamily', 'bpidirect']),
        ('BDO', array['bdo', 'bancodeoro', 'bdounibank', 'bdonetworkbank']),
        ('Metrobank', array['metrobank', 'metropolitanbank', 'metropolitanbankandtrust', 'mbtc']),
        ('PNB', array['pnb', 'philippinenationalbank']),
        ('RCBC', array['rcbc', 'rizalcommercialbanking', 'diskartech']),
        ('Landbank', array['landbank', 'lbp', 'landbankofthephilippines']),
        ('UnionBank', array['unionbank', 'unionbankofthephilippines', 'ubp']),
        ('Security Bank', array['securitybank', 'secbank']),
        ('EastWest', array['eastwest', 'eastwestbank', 'ewb', 'komo']),
        ('Chinabank', array['chinabank', 'chinabankingcorporation', 'cbc']),
        ('GCash', array['gcash', 'gxi', 'gxchange', 'gsave']),
        ('Maya', array['maya', 'paymaya', 'mayabank', 'mayawallet', 'mayasavings']),
        ('MariBank', array['maribank', 'seabank']),
        ('GoTyme', array['gotyme', 'gotymebank']),
        ('CIMB', array['cimb', 'cimbbank'])) as k(name, aliases)
    where regexp_replace(regexp_replace(lower(split_part(split_part(p_name, '(', 1), '/', 1)), '\m(online|banking app|inc|corp|corporation)\M', '', 'g'),
                         '[^a-z0-9]', '', 'g') = any (k.aliases)
    limit 1;
$$;

create or replace function app_private.person_risk_facts(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
   u public.users;
   v_now timestamptz := now();
   v_today date := (now() at time zone 'Asia/Manila')::date;
   v_loans jsonb := '{}'::jsonb;
   v_pay jsonb := '{}'::jsonb;
   v_finds jsonb := '{}'::jsonb;
   v_papers jsonb := '{}'::jsonb;
   v_said text;
   v_band text;
   v_errors text[] := '{}';
   v_proven boolean := false;
   v_proof jsonb;
   v_graded_at timestamptz;
   v_period_end date;
   v_landed boolean := false;
   v_slip_where text;
   v_history_else boolean := false;
   v_slip_refused boolean := false;
   v_bill_day date;
   v_bill_kind text;
   v_landing public.pay_landings;
   v_interview boolean := false;
begin
   select * into u from public.users where id = p_user_id;
   if not found then
      return null;
   end if;

   -- Loans. A loan counts when it was funded and is not a test. Left out on purpose: a loan we cancelled (refunded
   -- within 3 days of funding), a closed loan replaced by a new one of the same person (funded the moment it was closed:
   -- the debt moved to that loan) and a loan marked "separate" (money kept apart, not normal lending).
   begin
      with mine as (
         select l, n.kind as mark,
                case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end as zone,
                app_private.loan_past_due_at(l) as deadline,
                coalesce(app_private.is_loan_fully_repaid(l), false) as repaid,
                coalesce(app_private.is_loan_repaid_on_time(l), false) as on_time,
                -- An old loan our team closed under the old-loan plan is paid off when the extra on their repaid new
                -- loans has reached what was owed.
                coalesce((select s.paid >= p.owed
                            from public.old_loan_plans p
                           cross join lateral app_private.old_loan_plan_sums(p.id) s
                           where p.old_loan_id = l.id and p.status = 'active' and p.owed is not null
                           limit 1), false) as plan_paid_off,
                exists (select 1 from public.old_loan_plans p where p.old_loan_id = l.id and p.status = 'active') as on_plan,
                -- Closing a loan under a plan also sets offplatform_settled_at, so only without a plan does it mean that
                -- they settled the closed loan another way.
                l.offplatform_settled_at is not null
                  and not exists (select 1 from public.old_loan_plans p where p.old_loan_id = l.id) as settled,
                -- Paid in parts with more than one part still to pay: the day belongs to the next part, not to all that is left.
                (select count(*) > 1
                   from (select sum(coalesce(app_private.safe_num(q.part->>'amount'), 0)) over (order by q.pos) as up_to
                           from jsonb_array_elements(case when jsonb_typeof(l.repayment_schedule) = 'array' then l.repayment_schedule
                                                          else '[]'::jsonb end) with ordinality q(part, pos)) c
                  where coalesce(l.repaid_amount, 0) + 0.005 < c.up_to) as in_parts
           from public.loans l
           left join public.loan_not_counted n on n.loan_id = l.id
          where l.borrower_user_id = p_user_id
            and l.funded_at is not null
            and not coalesce(l.is_test, false)
            and not (l.refunded_at is not null and l.refunded_at < l.funded_at + interval '3 days')
            and not (l.refunded_at is not null and l.repaid_at is null
                     and exists (select 1 from public.loans x
                                  where x.borrower_user_id = l.borrower_user_id and x.id <> l.id
                                    and x.funded_at = l.refunded_at and not coalesce(x.is_test, false)))
      ), sorted as (
         select m.*,
                ((m.deadline - interval '1 second') at time zone m.zone)::date as due_day,
                (coalesce((m.l).repaid_at, (m.l).updated_at) at time zone m.zone)::date as paid_day,
                (v_now at time zone m.zone)::date as today,
                case
                   when m.mark = 'separate' then 'separate'
                   when (m.l).refunded_at is not null and (m.l).repaid_at is null then
                      case when m.settled then 'settled' when m.plan_paid_off then 'plan_paid' else 'closed_unpaid' end
                   when (m.l).refunded_at is not null then 'left_out'
                   when m.mark in ('written_down', 'scam') and not m.repaid then 'marked'
                   when m.repaid and m.on_time then 'on_time'
                   when m.repaid then 'late'
                   when m.deadline <= v_now then 'late_now'
                   else 'open'
                end as kind
           from mine m
      )
      select jsonb_build_object(
         'on_time', count(*) filter (where s.kind = 'on_time'),
         'plan_paid', count(*) filter (where s.kind = 'plan_paid'),
         'separate', count(*) filter (where s.kind = 'separate'),
         'late', coalesce(jsonb_agg(
                                    -- Paid in parts and finished in time, with a late part on the way: no number of days.
                                    case when (s.l).repayment_schedule_late_at is not null and s.paid_day <= s.due_day
                                         then jsonb_build_object('part', true, 'day', s.paid_day)
                                         else jsonb_build_object('days', greatest(1, s.paid_day - s.due_day), 'day', s.paid_day) end
                                    order by s.paid_day) filter (where s.kind = 'late'), '[]'::jsonb),
         'late_now', coalesce(jsonb_agg(jsonb_build_object(
                                    'left', greatest(coalesce((s.l).total_repayment_amount, 0) - coalesce((s.l).repaid_amount, 0), 0),
                                    'due', s.due_day, 'days', greatest(1, s.today - s.due_day), 'parts', s.in_parts)
                                    order by s.due_day) filter (where s.kind = 'late_now'), '[]'::jsonb),
         'open', coalesce(jsonb_agg(jsonb_build_object(
                                    'left', greatest(coalesce((s.l).total_repayment_amount, 0) - coalesce((s.l).repaid_amount, 0), 0),
                                    'due', s.due_day, 'parts', s.in_parts)
                                    order by s.due_day) filter (where s.kind = 'open'), '[]'::jsonb),
         'closed_unpaid', coalesce(jsonb_agg(jsonb_build_object(
                                    'amount', (s.l).total_repayment_amount, 'closed', ((s.l).refunded_at at time zone s.zone)::date,
                                    'plan', s.on_plan)
                                    order by (s.l).refunded_at) filter (where s.kind = 'closed_unpaid'), '[]'::jsonb),
         'settled', coalesce(jsonb_agg(jsonb_build_object(
                                    'amount', (s.l).total_repayment_amount, 'closed', ((s.l).refunded_at at time zone s.zone)::date,
                                    'settled', ((s.l).offplatform_settled_at at time zone s.zone)::date)
                                    order by (s.l).refunded_at) filter (where s.kind = 'settled'), '[]'::jsonb),
         'marked', coalesce(jsonb_agg(jsonb_build_object(
                                    'kind', s.mark,
                                    'left', greatest(coalesce((s.l).total_repayment_amount, 0) - coalesce((s.l).repaid_amount, 0), 0),
                                    'due', s.due_day, 'parts', s.in_parts)
                                    order by s.due_day) filter (where s.kind = 'marked'), '[]'::jsonb))
        into v_loans
        from sorted s;
   exception when others then
      raise warning 'person_risk_facts(%) loans: %', p_user_id, sqlerrm;
      v_loans := '{}'::jsonb;
      v_errors := v_errors || 'loans'::text;
   end;

   -- What they said they earn (the same split as _shared/saidPay.ts): their sign-up answer, else what they tapped on
   -- their profile. The other bands in users.monthly_income were placed there by us, so they are never "says".
   select case (select p.intake->>'band' from public.pre_screenings p
                 where p.user_id = p_user_id and p.intake ? 'band' order by p.created_at desc limit 1)
             when 'u10' then 'under ₱10k'
             when 'b10' then '₱10k–14k'
             when 'b14' then '₱14k–20k'
             when 'b20' then '₱20k–25k'
             when 'b25' then '₱25k+'
          end
     into v_said;
   v_said := coalesce(v_said, case u.monthly_income
                                 when 'under_200' then 'under ₱12k'
                                 when '200_400' then '₱12k–23k'
                                 when '400_700' then '₱23k–41k'
                                 when '700_plus' then '₱41k+'
                              end);
   v_band := case u.monthly_income
                when 'under_10k' then 'under ₱10k'
                when '10_14k' then '₱10k–14k'
                when '14_20k' then '₱14k–20k'
                when '20_25k' then '₱20k–25k'
                when '25k_plus' then '₱25k+'
             end;

   select exists (select 1 from public.pre_screenings p where p.user_id = p_user_id and p.sent_at is not null)
     into v_interview;

   -- Pay proven: the limit ladder's own test, or the payslip's pay seen arriving in a history they sent, in the last 90
   -- days (a landing is only worked out again when new papers come, so an old one stays in the table).
   begin
      v_proven := coalesce(app_private.has_income_proof(p_user_id), false);
      if v_proven then
         -- The figure the limit ladder picks (app_private.limit_ceiling), with where it came from: an approved paper, the newest
         -- by its own date; without one, the lower of the two readers' figures. With one difference: a weak money history
         -- (short, or no regular pay in it: money passing through) is only taken when there is nothing better.
         select jsonb_build_object('php', x.php, 'dated', x.shown, 'from', x.src, 'employer', x.employer, 'approved', x.approved, 'weak', x.weak)
           into v_proof
           from (
              select 0 as pos, d.created_at,
                     app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type) as php,
                     least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date) as dated,
                     least(coalesce(app_private.safe_date(d.extracted->>'period_end'), (d.created_at at time zone 'Asia/Manila')::date),
                           (d.created_at at time zone 'Asia/Manila')::date) as shown,
                     case when d.doc_type = 'payslip' then 'payslip' else 'paper' end as src,
                     nullif(btrim(d.extracted->'payslip'->>'employer'), '') as employer, true as approved,
                     case when app_private.income_doc_weak_history(d.doc_type, d.metrics, d.decided_by)
                          then case when coalesce(app_private.safe_num(d.metrics->>'months_covered'), 0) < 0.5 then 'short' else 'no_pay' end end as weak
                from public.income_documents d
               where d.user_id = p_user_id and d.decision = 'approved'
              union all
              select 1, null, app_private.safe_num(e->>'monthly_php'), app_private.safe_date(e->>'dated'), app_private.safe_date(e->>'dated'),
                     case e->>'evidence' when 'pre_screening' then 'interview payslip' when 'document' then 'payslip' else 'paper' end,
                     null, null, case when e->>'weak' = 'true' then 'short' end
                from app_private.limit_ai_evidence(p_user_id) e
              union all
              select 2, null, app_private.safe_num(e->>'monthly_php'), app_private.safe_date(e->>'dated'), app_private.safe_date(e->>'dated'),
                     'interview papers', null, null, case when e->>'weak' = 'true' then 'short' end
                from app_private.limit_intake_evidence(p_user_id) e
           ) x
          where x.php > 0 and x.dated >= current_date - 90
          order by x.weak is not null, x.pos > 0, case when x.pos = 0 then x.dated end desc, x.created_at desc, x.php, x.pos
          limit 1;
         v_proof := jsonb_strip_nulls(v_proof);
         -- The two ladder reads date a paper without a period end by the UTC day of the read: show the Manila day.
         if v_proof->>'from' in ('interview payslip', 'paper') and not v_proof ? 'approved' then
            select p.graded_at, app_private.safe_date(p.grade->'income'->'read'->>'period_end') into v_graded_at, v_period_end
              from public.pre_screenings p
             where p.user_id = p_user_id and p.graded_at is not null and p.grade is not null
             order by p.graded_at desc limit 1;
         elsif v_proof->>'from' = 'interview papers' then
            select case when p.intake_result->>'at' ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d' then (p.intake_result->>'at')::timestamptz else p.created_at end, null
              into v_graded_at, v_period_end
              from public.pre_screenings p
             where p.user_id = p_user_id and p.intake_flow and p.intake_result is not null
             order by p.created_at desc limit 1;
         elsif v_proof->>'from' = 'payslip' and not v_proof ? 'approved' then
            select d.created_at, app_private.safe_date(d.extracted->>'period_end') into v_graded_at, v_period_end
              from public.income_documents d
             where d.user_id = p_user_id and d.doc_type = 'payslip' and d.decision is null
               and (d.created_at at time zone 'UTC')::date = (v_proof->>'dated')::date
             order by d.created_at desc limit 1;
         end if;
         if (v_graded_at at time zone 'UTC')::date = (v_proof->>'dated')::date and v_period_end is distinct from (v_proof->>'dated')::date then
            v_proof := v_proof || jsonb_build_object('dated', (v_graded_at at time zone 'Asia/Manila')::date);
         end if;
         -- Nothing but a weak history: the ladder counts it a little, but it does not prove pay.
         v_proven := v_proof->>'weak' is null;
      end if;
   exception when others then
      raise warning 'person_risk_facts(%) pay: %', p_user_id, sqlerrm;
      v_errors := v_errors || 'pay'::text;
   end;
   -- A landing older than 90 days proves nothing now; any other answer that old is not used at all.
   select * into v_landing from public.pay_landings p
    where p.user_id = p_user_id and (p.status = 'landed' or p.checked_at >= v_now - interval '90 days');
   v_landed := coalesce(v_landing.status = 'landed' and v_landing.landed_on >= v_today - 90, false);

   -- A payslip or a money history read somewhere else than on the Documents page: at sign-up, on a proof link, or with a
   -- money history. Not a paper our team turned down or asked for again: the same file on the Documents page, or a proof
   -- link that was turned down or asked again.
   select (array_agg(case x.origin when 'proof_request' then 'on a proof link' when 'statement' then 'with their money history' else 'at sign-up' end
                     order by x.created_at desc) filter (where x.doc_type = 'payslip'))[1],
          coalesce(bool_or(x.doc_type <> 'payslip'), false)
     into v_slip_where, v_history_else
     from (
        select s.origin, s.created_at, s.doc_type
          from public.document_scans s
         where s.user_id = p_user_id and s.readable and s.origin <> 'income_doc'
           and s.created_at >= v_now - interval '90 days'
           and not exists (select 1 from public.income_documents d
                            where d.user_id = p_user_id and d.file_hashes && s.file_hashes
                              and (d.decision = 'declined' or (d.verdict = 'resend' and d.decision is distinct from 'approved')))
           and not (s.origin = 'proof_request'
                    and exists (select 1 from public.proof_requests q
                                 where q.user_id = p_user_id and q.id::text = s.slot and (q.declined_at is not null or q.review = 'ask_again')))
        union all
        select 'sign-up', p.created_at, p.grade->'income'->'read'->>'doc_type'
          from public.pre_screenings p
         where p.user_id = p_user_id and p.created_at >= v_now - interval '90 days'
           and p.grade->'income'->'read' @> '{"readable": true}'::jsonb
        union all
        select 'sign-up', p.created_at, c.value->>'doc_type'
          from public.pre_screenings p
         cross join lateral jsonb_each(case when jsonb_typeof(p.intake_reads) = 'object' then p.intake_reads else '{}'::jsonb end) c
         where p.user_id = p_user_id and p.created_at >= v_now - interval '90 days'
           and c.value @> '{"readable": true}'::jsonb
     ) x
    where x.doc_type in ('payslip', 'gcash_history', 'maya_history', 'bank_statement');

   -- The landing is worked out when papers are read, not when our team turns one down, so it can rest on a payslip that
   -- was turned down or asked for again. Then it is not used: when such a payslip has the landing's own net pay and no
   -- payslip that stands has it, or when no other payslip was read at all.
   select coalesce(bool_or(x.refused), false)
          and ((coalesce(bool_or(x.refused and x.same_net), false) and not coalesce(bool_or(not x.refused and x.same_net), false))
               or (bool_and(x.refused) and v_slip_where is null))
     into v_slip_refused
     from (
        select (d.decision = 'declined' or (d.verdict = 'resend' and d.decision is distinct from 'approved')) is true as refused,
               coalesce(round(app_private.safe_num(d.extracted->'payslip'->>'net_pay')) = round(v_landing.payslip_net), false)
                 or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.extracted->'slips') = 'array' then d.extracted->'slips' else '[]'::jsonb end) i
                             where round(app_private.safe_num(i->>'net_pay')) = round(v_landing.payslip_net)) as same_net
          from public.income_documents d
         where d.user_id = p_user_id and d.status = 'done' and d.doc_type = 'payslip' and d.created_at >= v_now - interval '90 days'
     ) x;
   if v_slip_refused then
      v_landing := null;
      v_landed := false;
   end if;

   -- Their electric bill, by the papers rule's own test (papers_check, "Your electric bill"): readable, and sent on the
   -- electric row or from an electric company. The bill card at sign-up takes any bill, so there the company on the scan
   -- decides. Any other readable bill is only "a bill".
   select b.kind, b.day into v_bill_kind, v_bill_day
     from (
        select case when coalesce(e.value->>'path', '') ~ '/evidence/bill-elec-' or app_private.is_electric_company(e.value->>'biller')
                    then 'electric' else 'other' end as kind,
               (e.updated_at at time zone 'Asia/Manila')::date as day
          from public.borrower_evidence e
         where e.user_id = p_user_id and e.key in ('bills:bill', 'bills:loan_bill') and e.value->'readable' = 'true'::jsonb
           and e.updated_at >= v_now - interval '90 days'
        union all
        select case when exists (select 1 from public.document_scans d
                                  where d.user_id = p_user_id and d.pre_screening_id = s.id and d.slot = 'bill'
                                    and app_private.is_electric_company(d.extracted->>'institution'))
                    then 'electric_sign_up' else 'other' end,
               (coalesce(s.sent_at, s.created_at) at time zone 'Asia/Manila')::date
          from public.pre_screenings s
         where s.user_id = p_user_id and s.created_at >= v_now - interval '90 days'
           and app_private.evidence_intake_read(coalesce(s.intake, s.draft_intake), s.intake_reads, 'bill') is not null
     ) b
    order by array_position(array['electric', 'electric_sign_up', 'other'], b.kind), b.day desc limit 1;

   v_pay := jsonb_strip_nulls(jsonb_build_object(
      'said', v_said,
      'band', case when v_said is null then v_band end,
      'proven', v_proven or v_landed,
      'proof', v_proof,
      'landing', v_landing.status,
      -- Why it is not clear, from the landing's own words (_shared/payLanding.ts). The words themselves can repeat what is
      -- typed on a payslip (an account), so only the reason is passed on.
      'landing_why', case when v_landing.status = 'unclear' then
                        case when v_landing.detail like 'No history they sent covers%' then 'no_payday'
                             when v_landing.detail like 'A history covers payday%' then 'not_in_yet'
                             when v_landing.detail like 'The payslip says it is paid to%' then 'other_account'
                             else 'other' end end,
      'landed_old', case when v_landing.status = 'landed' and not v_landed then v_landing.landed_on end,
      'landed', case when v_landed then jsonb_build_object(
                   'net', v_landing.payslip_net, 'in', app_private.risk_place(v_landing.landed_in), 'on', v_landing.landed_on,
                   'currency', coalesce(v_landing.currency, 'PHP')) end,
      -- The newest payslip that was read and not turned down, proven or not.
      'payslip', (select jsonb_build_object(
                           'php', app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type),
                           'to', app_private.safe_date(d.extracted->>'period_end'),
                           'sent', (d.created_at at time zone 'Asia/Manila')::date,
                           'employer', nullif(btrim(d.extracted->'payslip'->>'employer'), ''),
                           'approved', d.decision = 'approved',
                           -- This is the payslip whose pay was seen landing.
                           'landed', nullif(v_landed and (coalesce(round(app_private.safe_num(d.extracted->'payslip'->>'net_pay')) = round(v_landing.payslip_net), false)
                                        or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.extracted->'slips') = 'array' then d.extracted->'slips' else '[]'::jsonb end) i
                                                    where round(app_private.safe_num(i->>'net_pay')) = round(v_landing.payslip_net))), false),
                           -- The worst red flag of the paper read, by its code. The flag's own text is not passed on. Not one
                           -- our team approved with the flag in front of them; another name is said on its own line.
                           'wrong', case when d.decision is distinct from 'approved' then
                                    (select f->>'code'
                                       from jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f
                                      where f->>'severity' = 'red' and f->>'code' <> 'name_mismatch'
                                      order by coalesce(array_position(array['same_file_other_account', 'same_rows_other_account', 'same_id_other_account', 'ai_generator',
                                                                             'ai_label', 'payslip_math', 'payslip_sent_before_period_end'], f->>'code'), 99)
                                      limit 1) end)
                    from public.income_documents d
                   where d.user_id = p_user_id and d.status = 'done' and d.doc_type = 'payslip'
                     and (d.decision = 'approved' or (coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'))
                     and d.created_at >= v_now - interval '90 days'
                   order by d.created_at desc limit 1),
      'payslip_read', case when v_slip_where is not null then v_slip_where
                           when v_landing.payslips > 0 then 'elsewhere' end,
      -- One that was read, but turned down by our team, or asked for again.
      'payslip_refused', (select case when bool_or(d.decision = 'declined') then 'declined' else 'asked' end
                            from public.income_documents d
                           where d.user_id = p_user_id and d.status = 'done' and d.doc_type = 'payslip'
                             and (d.decision = 'declined' or (d.verdict = 'resend' and d.decision is distinct from 'approved'))
                             and d.created_at >= v_now - interval '90 days'
                          having count(*) > 0),
      'history', v_history_else or exists (select 1 from public.income_documents d
                          where d.user_id = p_user_id and d.status = 'done'
                            and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
                            and (d.decision = 'approved' or (coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'))
                            and d.created_at >= v_now - interval '90 days')
                 or exists (select 1 from public.borrower_statements s
                             where s.user_id = p_user_id and s.status in ('complete', 'partial')
                               and coalesce(s.submitted_at, s.created_at) >= v_now - interval '90 days'),
      'bill', v_bill_day,
      'bill_kind', v_bill_kind));

   -- Finds, each with what shows it. The helpers already leave out what a person looked at and passed.
   begin
      v_finds := jsonb_strip_nulls(jsonb_build_object(
         'betting', (select jsonb_agg(jsonb_build_object('src', b.src, 'at', (b.at at time zone 'Asia/Manila')::date, 'php', b.php, 'names', to_jsonb(b.names))
                                      order by b.at desc)
                       from app_private.betting_finds(p_user_id, v_now - interval '90 days') b),
         'lenders', (select to_jsonb(x.apps) from (select app_private.lending_apps_seen(p_user_id) as apps) x
                      where cardinality(x.apps) > 0),
         'other_name', (
            select jsonb_agg(jsonb_build_object('type', o.what, 'at', o.at) order by o.at desc)
              from (
                 select coalesce(replace(d.doc_type, '_', ' '), 'paper') as what, (d.created_at at time zone 'Asia/Manila')::date as at
                   from public.income_documents d
                  where d.user_id = p_user_id and d.status = 'done' and d.created_at >= v_now - interval '90 days'
                    and coalesce(d.flags, '[]'::jsonb) @> '[{"code": "name_mismatch"}]'::jsonb
                    -- not one a person approved with the paper in front of them
                    and not (d.decision = 'approved' and coalesce(d.decided_by, 'auto') not like 'auto%' and d.decided_by not like 'AI%')
                 union all
                 select 'money history', (coalesce(s.submitted_at, s.created_at) at time zone 'Asia/Manila')::date
                   from public.borrower_statements s
                  where s.user_id = p_user_id and s.holder_match = false and coalesce(s.holder_said_mine, false) = false
                    and s.status in ('complete', 'partial')
                    and coalesce(s.submitted_at, s.created_at) >= v_now - interval '90 days'
              ) o)));
   exception when others then
      raise warning 'person_risk_facts(%) finds: %', p_user_id, sqlerrm;
      v_finds := '{}'::jsonb;
      v_errors := v_errors || 'finds'::text;
   end;

   -- Papers that did not get us anywhere in the last 30 days, each in one count only: could not be read (a failed read also
   -- asks for the paper again by itself), turned down by our team, or read and asked for again.
   select jsonb_build_object(
             'any', count(*) > 0,
             'unread', count(*) filter (where x.recent and x.how = 'unread'),
             'declined', count(*) filter (where x.recent and x.how = 'declined'),
             'asked', count(*) filter (where x.recent and x.how = 'asked'),
             'declined_slips', count(*) filter (where x.recent and x.how = 'declined' and x.slip),
             'asked_slips', count(*) filter (where x.recent and x.how = 'asked' and x.slip))
     into v_papers
     from (
        select d.created_at >= v_now - interval '30 days' as recent, coalesce(d.doc_type = 'payslip' and d.status = 'done', false) as slip,
               case when d.status = 'failed' then 'unread'
                    when d.decision = 'declined' then 'declined'
                    when d.status = 'done' and d.verdict = 'resend' and d.decision is distinct from 'approved' then 'asked' end as how
          from public.income_documents d
         where d.user_id = p_user_id and d.created_at >= v_now - interval '90 days'
     ) x;

   return jsonb_build_object(
      'loans', v_loans,
      'pay', v_pay,
      'finds', coalesce(v_finds, '{}'::jsonb),
      'papers', v_papers,
      'interview_sent', v_interview,
      'approved', coalesce(u.loan_access_status = 'approved', false),
      -- Closed, blocked, or blocked for good: the same test the messages use to leave someone out.
      'closed', coalesce(u.account_status::text in ('blocked', 'banned'), false) or u.blocked_for_good_at is not null,
      'joined', (u.created_at at time zone 'Asia/Manila')::date,
      'errors', to_jsonb(v_errors));
end;
$$;

-- The rule and the words. No table is read: the same facts always give the same answer, so it can be tested with
-- made-up people. Dates print as "Dec 9", pesos as "₱12,345", dollars as "$23.45".
create or replace function app_private.risk_group_from_facts(p jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
   v_loans jsonb := coalesce(p->'loans', '{}'::jsonb);
   v_pay jsonb := coalesce(p->'pay', '{}'::jsonb);
   v_finds jsonb := coalesce(p->'finds', '{}'::jsonb);
   v_papers jsonb := coalesce(p->'papers', '{}'::jsonb);
   v_errors jsonb := coalesce(p->'errors', '[]'::jsonb);
   v_group text;
   v_label text;
   v_first text[] := '{}';   -- the lines that put them in the group
   v_ev text[] := '{}';      -- the rest of what is known
   v_missing text[] := '{}';
   v_on_time int := coalesce((v_loans->>'on_time')::int, 0);
   v_late jsonb := coalesce(v_loans->'late', '[]'::jsonb);
   v_repaid int;
   v_had_loan boolean;
   v_slip boolean := v_pay->'payslip' is not null or (v_pay->>'payslip_read') is not null;
   v_proven boolean := coalesce((v_pay->>'proven')::boolean, false);
   v_closed text[] := case when coalesce((p->>'closed')::boolean, false) then array['Account closed'] else '{}'::text[] end;
   v_n int;
   x jsonb;
   v_line text;
begin
   if p is null then
      return null;
   end if;
   -- Without the loans nothing honest can be said: a person who is late must never read as "Pay proven".
   if v_errors ? 'loans' then
      return jsonb_build_object('group', 'not_enough', 'label', 'Not enough to say', 'evidence', to_jsonb(v_closed),
                                'missing', jsonb_build_array('Their loans could not be checked just now'));
   end if;
   v_repaid := v_on_time + jsonb_array_length(v_late) + coalesce((v_loans->>'plan_paid')::int, 0);
   v_had_loan := v_repaid > 0 or jsonb_array_length(coalesce(v_loans->'open', '[]'::jsonb)) > 0
                 or jsonb_array_length(coalesce(v_loans->'settled', '[]'::jsonb)) > 0 or coalesce((v_loans->>'separate')::int, 0) > 0;

   -- 1. Late or not repaid
   for x in select * from jsonb_array_elements(coalesce(v_loans->'late_now', '[]'::jsonb)) loop
      v_first := v_first || format(case when coalesce((x->>'parts')::boolean, false) then 'Loan %s left, a part due %s: %s late' else 'Loan %s due %s: %s late' end,
                                   app_private.risk_usd((x->>'left')::numeric),
                                   app_private.risk_day((x->>'due')::date),
                                   case when (x->>'days')::int = 1 then '1 day' else (x->>'days') || ' days' end);
   end loop;
   for x in select * from jsonb_array_elements(coalesce(v_loans->'closed_unpaid', '[]'::jsonb)) loop
      v_first := v_first || format('Loan %s closed by our team on %s, not paid by them%s',
                                   app_private.risk_usd((x->>'amount')::numeric), app_private.risk_day((x->>'closed')::date),
                                   case when coalesce((x->>'plan')::boolean, false) then ' (old-loan plan)' else '' end);
   end loop;
   for x in select * from jsonb_array_elements(coalesce(v_loans->'marked', '[]'::jsonb)) loop
      v_first := v_first || format(case when coalesce((x->>'parts')::boolean, false) then 'Loan %s left, a part due %s: marked %s by our team'
                                        else 'Loan %s due %s: marked %s by our team' end,
                                   app_private.risk_usd((x->>'left')::numeric),
                                   app_private.risk_day((x->>'due')::date),
                                   case x->>'kind' when 'scam' then 'a scam' else 'written down' end);
   end loop;
   if cardinality(v_first) > 0 then
      v_group := 'owes_late';
      v_label := 'Late or not repaid';
   end if;

   -- 2. Look first: every find with its proof line (they are kept as evidence in every group)
   for x in select * from jsonb_array_elements(coalesce(v_finds->'betting', '[]'::jsonb)) limit 2 loop
      v_line := format('Betting found (%s, %s)%s%s', x->>'src', app_private.risk_day((x->>'at')::date),
                       case when (x->>'php') is not null then ': ' || app_private.money_text((x->>'php')::numeric, 'PHP') else '' end,
                       case when jsonb_typeof(x->'names') = 'array' and jsonb_array_length(x->'names') > 0
                            then ', ' || (select string_agg(n, ', ') from (select jsonb_array_elements_text(x->'names') as n limit 3) q)
                            else '' end);
      if v_group is null then v_first := v_first || v_line; else v_ev := v_ev || v_line; end if;
   end loop;
   if jsonb_typeof(v_finds->'lenders') = 'array' and jsonb_array_length(v_finds->'lenders') > 0 then
      v_line := 'Other lenders in their history: '
                || (select string_agg(n, ', ') from (select jsonb_array_elements_text(v_finds->'lenders') as n limit 4) q);
      if v_group is null then v_first := v_first || v_line; else v_ev := v_ev || v_line; end if;
   end if;
   for x in select * from jsonb_array_elements(coalesce(v_finds->'other_name', '[]'::jsonb)) limit 2 loop
      v_line := format('A %s sent %s is in another name', x->>'type', app_private.risk_day((x->>'at')::date));
      if v_group is null then v_first := v_first || v_line; else v_ev := v_ev || v_line; end if;
   end loop;
   for x in select * from jsonb_array_elements(v_late) loop
      if (x->>'days')::int > 7 then
         v_line := format('A loan repaid %s days late (%s)', x->>'days', app_private.risk_day((x->>'day')::date));
         if v_group is null then v_first := v_first || v_line; else v_ev := v_ev || v_line; end if;
      end if;
   end loop;
   if v_group is null and cardinality(v_first) > 0 then
      v_group := 'look_first';
      v_label := 'Look first';
   end if;

   -- The loan record, said in every group.
   if v_on_time > 0 then
      v_ev := v_ev || (case when v_on_time = 1 then '1 loan repaid on time' else v_on_time || ' loans repaid on time' end);
   end if;
   for x in select * from jsonb_array_elements(v_late) loop
      if coalesce((x->>'part')::boolean, false) then
         v_ev := v_ev || format('1 loan repaid (%s), one part was late', app_private.risk_day((x->>'day')::date));
      elsif (x->>'days')::int <= 7 then
         v_ev := v_ev || format('1 loan repaid %s late (%s)',
                                case when (x->>'days')::int = 1 then '1 day' else (x->>'days') || ' days' end,
                                app_private.risk_day((x->>'day')::date));
      end if;
   end loop;
   for x in select * from jsonb_array_elements(coalesce(v_loans->'settled', '[]'::jsonb)) loop
      v_ev := v_ev || format('Loan %s closed by our team on %s; they settled it outside the app on %s',
                             app_private.risk_usd((x->>'amount')::numeric), app_private.risk_day((x->>'closed')::date),
                             app_private.risk_day((x->>'settled')::date));
   end loop;
   if coalesce((v_loans->>'plan_paid')::int, 0) > 0 then
      v_ev := v_ev || 'Old loan paid off through the old-loan plan'::text;
   end if;
   for x in select * from jsonb_array_elements(coalesce(v_loans->'open', '[]'::jsonb)) limit 2 loop
      v_ev := v_ev || format(case when coalesce((x->>'parts')::boolean, false) then 'Loan %s left, a part due %s' else 'Loan %s open, due %s' end,
                             app_private.risk_usd((x->>'left')::numeric), app_private.risk_day((x->>'due')::date));
   end loop;
   if coalesce((v_loans->>'separate')::int, 0) > 0 then
      v_ev := v_ev || 'A loan kept separate by our team is not counted here'::text;
   end if;
   if not v_had_loan and v_group is distinct from 'owes_late' then
      v_ev := v_ev || 'No loan yet'::text;
   end if;
   if (p->>'joined') is not null then
      v_ev := v_ev || ('Joined ' || to_char((p->>'joined')::date, 'Mon FMDD, YYYY'));
   end if;

   -- Pay: what is proven, then what was only said.
   if v_pay->'landed' is not null then
      v_ev := v_ev || format('Payslip pay %s landed in %s on %s',
                             app_private.money_text((v_pay->'landed'->>'net')::numeric, coalesce(v_pay->'landed'->>'currency', 'PHP')),
                             coalesce(v_pay->'landed'->>'in', 'their account'), app_private.risk_day((v_pay->'landed'->>'on')::date));
   end if;
   if v_pay->'proof' is not null then
      v_ev := v_ev || format('%s%s: %s a month (%s%s)', initcap(left(v_pay->'proof'->>'from', 1)) || substr(v_pay->'proof'->>'from', 2),
                             case when (v_pay->'proof'->>'employer') is not null then ' from ' || left(v_pay->'proof'->>'employer', 40) else '' end,
                             app_private.money_text((v_pay->'proof'->>'php')::numeric, 'PHP'),
                             app_private.risk_day((v_pay->'proof'->>'dated')::date),
                             case v_pay->'proof'->>'weak' when 'short' then ', short history' when 'no_pay' then ', no regular pay in it' else '' end);
   end if;
   -- A payslip is not hidden behind a weak history: it is shown with what is wrong with it.
   if v_pay->'proof' is not null and (v_pay->'proof'->>'weak') is null then
      null;
   elsif v_pay->'payslip' is not null and (v_pay->'payslip'->>'php') is not null then
      v_ev := v_ev || format('Payslip%s read%s: %s a month%s',
                             case when (v_pay->'payslip'->>'employer') is not null then ' from ' || left(v_pay->'payslip'->>'employer', 40) else '' end,
                             case when (v_pay->'payslip'->>'to') is not null then ' (to ' || app_private.risk_day((v_pay->'payslip'->>'to')::date) || ')' else '' end,
                             app_private.money_text((v_pay->'payslip'->>'php')::numeric, 'PHP'),
                             case v_pay->'payslip'->>'wrong'
                                when 'same_file_other_account' then ', but another account sent the same file'
                                when 'same_rows_other_account' then ', but another account sent the same rows'
                                when 'same_id_other_account' then ', but an ID number on it is on another account''s paper'
                                when 'ai_generator' then ', but the file has the tag of an AI image tool'
                                when 'ai_label' then ', but the file has an AI stamp'
                                when 'payslip_math' then ', but its numbers do not add up'
                                when 'payslip_sent_before_period_end' then ', but it was sent before its pay period ended'
                                else case when (v_pay->'payslip'->>'wrong') is not null then ', but it has a red flag'
                                          when coalesce((v_pay->'payslip'->>'landed')::boolean, false) then ''
                                          when v_pay->'landed' is not null then ', this one not confirmed yet'
                                          else ', not confirmed yet' end end);
   elsif not v_proven and v_pay->'payslip' is null and (v_pay->>'payslip_read') is not null then
      v_ev := v_ev || (case when v_pay->>'payslip_read' = 'elsewhere' then 'Payslip read, pay not confirmed yet'
                            else format('Payslip read %s, pay not confirmed yet', v_pay->>'payslip_read') end);
   end if;
   if (v_pay->>'bill') is not null then
      v_ev := v_ev || format(case v_pay->>'bill_kind' when 'electric' then 'Electric bill sent %s'
                                                      when 'electric_sign_up' then 'Electric bill sent at sign-up (%s)'
                                                      else 'A bill sent %s' end, app_private.risk_day((v_pay->>'bill')::date));
   end if;
   if (v_pay->>'said') is not null then
      v_ev := v_ev || format('Says they earn %s a month', v_pay->>'said');
   elsif (v_pay->>'band') is not null then
      v_ev := v_ev || format('Our income band for them: %s a month', v_pay->>'band');
   end if;

   -- What is missing: what would move them to a group with more behind it.
   if v_errors ? 'finds' then
      v_missing := v_missing || 'Betting, other lenders and names could not be checked just now'::text;
   end if;
   if v_errors ? 'pay' then
      v_missing := v_missing || 'Proof of pay could not be checked just now'::text;
   end if;
   if not v_proven then
      if not v_slip and v_pay->>'payslip_refused' = 'declined' then
         v_missing := v_missing || 'Their payslip was turned down'::text;
      elsif not v_slip and v_pay->>'payslip_refused' = 'asked' then
         v_missing := v_missing || 'We asked for their payslip again'::text;
      elsif not v_slip then
         v_missing := v_missing || 'No payslip read'::text;
      end if;
      if v_pay->>'landing' = 'not_landed' then
         v_missing := v_missing || 'The payslip''s pay is not in the history they sent'::text;
      elsif v_pay->>'landing' = 'unclear' then
         v_missing := v_missing || (case v_pay->>'landing_why'
            when 'no_payday' then 'No history covers a payday on their payslip'
            when 'not_in_yet' then 'Their history reaches the payday, but the pay is not in it yet'
            when 'other_account' then 'Their history is from another account than the payslip is paid to'
            else 'Not clear yet if the payslip''s pay arrived' end);
      elsif (v_pay->>'landed_old') is not null then
         v_missing := v_missing || ('Pay last seen arriving on ' || to_char((v_pay->>'landed_old')::date, 'Mon FMDD, YYYY') || ', over 90 days ago');
      elsif not coalesce((v_pay->>'history')::boolean, false) then
         v_missing := v_missing || 'No bank or e-wallet history'::text;
      elsif v_slip then
         v_missing := v_missing || 'Pay not yet seen arriving in their history'::text;
      end if;
   end if;
   if coalesce((v_papers->>'unread')::int, 0) > 0 then
      v_missing := v_missing || (case when (v_papers->>'unread')::int = 1 then '1 paper could not be read'
                                      else (v_papers->>'unread') || ' papers could not be read' end);
   end if;
   -- A payslip that has its own line above is not counted again.
   v_n := coalesce((v_papers->>'declined')::int, 0)
          - case when not v_proven and not v_slip and v_pay->>'payslip_refused' = 'declined' then coalesce((v_papers->>'declined_slips')::int, 0) else 0 end;
   if v_n > 0 then
      v_missing := v_missing || (case when v_n = 1 then '1 paper was turned down' else v_n || ' papers were turned down' end);
   end if;
   v_n := coalesce((v_papers->>'asked')::int, 0)
          - case when not v_proven and not v_slip and v_pay->>'payslip_refused' = 'asked' then coalesce((v_papers->>'asked_slips')::int, 0) else 0 end;
   if v_n > 0 then
      v_missing := v_missing || (case when v_n = 1 then '1 paper was asked for again' else v_n || ' papers were asked for again' end);
   end if;
   if not coalesce((p->>'interview_sent')::boolean, false) and not coalesce((p->>'approved')::boolean, false)
      and not v_had_loan and v_group is distinct from 'owes_late' then
      v_missing := v_missing || 'Interview not sent'::text;
   end if;
   -- The papers rule asks for one again after sign-up, so the sign-up bill is said as that.
   if coalesce((p->>'approved')::boolean, false) and coalesce(v_pay->>'bill_kind', '') <> 'electric' then
      v_missing := v_missing || (case when v_pay->>'bill_kind' = 'electric_sign_up' then 'Electric bill only from sign-up' else 'No electric bill' end);
   end if;

   -- 3 to 6
   if v_group is null then
      if v_repaid >= 2 then
         v_group := 'repaid_2plus';
         v_label := 'Repaid 2 or more loans';
      elsif v_proven then
         v_group := 'pay_proven';
         v_label := 'Pay proven on papers';
      elsif (v_pay->>'said') is not null or (v_pay->>'band') is not null or coalesce((p->>'interview_sent')::boolean, false)
            or coalesce((v_papers->>'any')::boolean, false) or v_pay->'proof' is not null or v_had_loan then
         v_group := 'pay_unproven';
         v_label := 'Pay not proven yet';
      else
         v_group := 'not_enough';
         v_label := 'Not enough to say';
      end if;
   end if;

   return jsonb_build_object(
      'group', v_group,
      'label', v_label,
      'evidence', to_jsonb((v_first[1:1] || v_closed || v_first[2:] || v_ev)[1:8]),
      'missing', to_jsonb(v_missing[1:5]));
end;
$$;

create or replace function app_private.person_risk_group(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
   select app_private.risk_group_from_facts(app_private.person_risk_facts(p_user_id));
$$;

comment on function app_private.person_risk_group(uuid) is
   'A label with its evidence, for the team to read. It must never feed an automatic yes, no, hold, limit or due date. See docs/RISK_GROUPS.md.';

revoke all on function app_private.person_risk_facts(uuid) from public, anon, authenticated;
revoke all on function app_private.risk_group_from_facts(jsonb) from public, anon, authenticated;
revoke all on function app_private.risk_day(date) from public, anon, authenticated;
revoke all on function app_private.risk_usd(numeric) from public, anon, authenticated;
revoke all on function app_private.risk_place(text) from public, anon, authenticated;
revoke all on function app_private.person_risk_group(uuid) from public, anon, authenticated;
grant execute on function app_private.person_risk_facts(uuid) to service_role;
grant execute on function app_private.risk_group_from_facts(jsonb) to service_role;
grant execute on function app_private.risk_day(date) to service_role;
grant execute on function app_private.risk_usd(numeric) to service_role;
grant execute on function app_private.risk_place(text) to service_role;
grant execute on function app_private.person_risk_group(uuid) to service_role;
