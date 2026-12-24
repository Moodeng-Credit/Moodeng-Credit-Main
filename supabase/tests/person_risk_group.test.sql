-- Behaviour tests for 20261225214000_person_risk_group.sql, on a throwaway database:
--   1. this file (its stand-ins, the \else block)   2. the migration (twice)
--   3. this file with -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.
-- Part A: the rule and the words (risk_group_from_facts), with facts typed by hand: no table is read.
-- Part B: reading the facts (person_risk_facts) from stand-in tables: the loan traps (a loan our team closed is not
--         "repaid", a cancelled loan and a "separate" loan are left out, late = the due day is over where they live).
-- The paper helpers (has_income_proof, betting_finds, …) are small stand-ins here; the real ones were run read-only
-- on live in a rolled-back block (see docs/RISK_GROUPS.md, "How it was checked").

\if :{?run_tests}
\set ON_ERROR_STOP 1
begin;
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.g(p jsonb) returns jsonb language sql as $$ select app_private.risk_group_from_facts(p) $$;
create or replace function pg_temp.has(p jsonb, p_key text, p_line text) returns boolean language sql as $$
  select coalesce(p -> p_key @> to_jsonb(array[p_line]), false) $$;

-- ---- Part A: the rule and the words -----------------------------------------------------------------------------
do $$
declare
   r jsonb;
   none constant jsonb := '{"on_time":0,"late":[],"late_now":[],"open":[],"closed_unpaid":[],"marked":[]}';
begin
   -- Person A1: three loans on time and one a day late
   r := pg_temp.g(jsonb_build_object('loans', none || '{"on_time":3,"late":[{"days":1,"day":"2026-12-09"}]}', 'pay', '{"said":"₱23k–41k","proven":false,"history":false}'::jsonb, 'approved', true));
   perform pg_temp.check('A1 two or more repaid = Repaid 2 or more loans', r->>'group' = 'repaid_2plus' and r->>'label' = 'Repaid 2 or more loans', r::text);
   perform pg_temp.check('A1 the record is said in plain words', pg_temp.has(r, 'evidence', '3 loans repaid on time') and pg_temp.has(r, 'evidence', '1 loan repaid 1 day late (Dec 9)'), r::text);

   -- Person A2: a loan 12 days late, and betting found. Late comes first; betting stays as a line.
   r := pg_temp.g(jsonb_build_object('loans', none || '{"on_time":1,"late_now":[{"left":34.56,"due":"2026-12-05","days":12}]}',
        'finds', '{"betting":[{"src":"statement","at":"2026-12-06","php":56789,"names":["BetSite"]}]}'::jsonb, 'interview_sent', true));
   perform pg_temp.check('A2 a late loan wins over every other group', r->>'group' = 'owes_late' and r->'evidence'->>0 = 'Loan $34.56 due Dec 5: 12 days late', r::text);
   perform pg_temp.check('A2 the betting find is still shown', pg_temp.has(r, 'evidence', 'Betting found (statement, Dec 6): ₱56,789, BetSite'), r::text);

   -- Person A3: new, the payslip's pay seen landing
   r := pg_temp.g(jsonb_build_object('loans', none, 'pay', '{"said":"₱10k–14k","proven":true,"landing":"landed","landed":{"net":12345.00,"in":"GCash","on":"2026-12-09","currency":"PHP"},"history":true,"bill":"2026-12-07","bill_kind":"electric"}'::jsonb,
        'interview_sent', true, 'approved', true));
   perform pg_temp.check('A3 pay seen landing = Pay proven on papers', r->>'group' = 'pay_proven', r::text);
   perform pg_temp.check('A3 the proof is the evidence', pg_temp.has(r, 'evidence', 'Payslip pay ₱12,345 landed in GCash on Dec 9') and pg_temp.has(r, 'evidence', 'No loan yet') and pg_temp.has(r, 'evidence', 'Electric bill sent Dec 7'), r::text);
   perform pg_temp.check('A3 nothing missing', jsonb_array_length(r->'missing') = 0, r::text);

   -- Person A4: told us an income, sent the interview, no papers
   r := pg_temp.g(jsonb_build_object('loans', none, 'pay', '{"said":"₱23k–41k","proven":false,"history":false}'::jsonb, 'interview_sent', true));
   perform pg_temp.check('A4 said, nothing proven = Pay not proven yet', r->>'group' = 'pay_unproven' and pg_temp.has(r, 'evidence', 'Says they earn ₱23k–41k a month'), r::text);
   perform pg_temp.check('A4 names what is missing', pg_temp.has(r, 'missing', 'No payslip read') and pg_temp.has(r, 'missing', 'No bank or e-wallet history'), r::text);

   -- Person A5: four loans on time, then betting and another lender found: a person should look first
   r := pg_temp.g(jsonb_build_object('loans', none || '{"on_time":4,"open":[{"left":56.78,"due":"2027-01-03"}]}',
        'pay', '{"proven":true,"proof":{"php":23456,"dated":"2026-12-02","from":"payslip","employer":"Made-up Foods Inc"},"history":true}'::jsonb,
        'finds', '{"betting":[{"src":"paper","at":"2026-12-08","php":67891,"names":[]}],"lenders":["Made-up Loans"]}'::jsonb, 'approved', true));
   perform pg_temp.check('A5 a find comes before a good record', r->>'group' = 'look_first' and r->'evidence'->>0 = 'Betting found (paper, Dec 8): ₱67,891', r::text);
   perform pg_temp.check('A5 the record and the pay are still shown', pg_temp.has(r, 'evidence', 'Other lenders in their history: Made-up Loans') and pg_temp.has(r, 'evidence', '4 loans repaid on time')
        and pg_temp.has(r, 'evidence', 'Loan $56.78 open, due Jan 3') and pg_temp.has(r, 'evidence', 'Payslip from Made-up Foods Inc: ₱23,456 a month (Dec 2)'), r::text);

   -- Someone who only made an account
   r := pg_temp.g(jsonb_build_object('loans', none, 'pay', '{"proven":false,"history":false}'::jsonb));
   perform pg_temp.check('A6 nothing known = Not enough to say', r->>'group' = 'not_enough' and pg_temp.has(r, 'missing', 'Interview not sent'), r::text);

   -- Person A7: the old loan was closed by our team under the old-loan plan. They paid nothing: never "repaid".
   r := pg_temp.g(jsonb_build_object('loans', none || '{"open":[{"left":67.89,"due":"2027-01-04"}],"closed_unpaid":[{"amount":45.67,"closed":"2026-12-04","plan":true}]}',
        'pay', '{"said":"₱12k–23k","proven":false,"history":false}'::jsonb, 'interview_sent', true, 'approved', true));
   perform pg_temp.check('A7 a loan our team closed is not repaid', r->>'group' = 'owes_late'
        and r->'evidence'->>0 = 'Loan $45.67 closed by our team on Dec 4, not paid by them (old-loan plan)', r::text);
   perform pg_temp.check('A7 and never counted as a repaid loan', not (r->'evidence')::text like '%repaid on time%', r::text);

   -- Person A8: one loan on time, a payslip read but not confirmed, one paper unread
   r := pg_temp.g(jsonb_build_object('loans', none || '{"on_time":1}',
        'pay', '{"said":"₱41k+","proven":false,"history":true,"payslip":{"php":34567,"to":"2026-12-03","sent":"2026-12-05","approved":false}}'::jsonb,
        'papers', '{"any":true,"unread":1,"declined":0,"asked":0}'::jsonb, 'interview_sent', true, 'approved', true));
   perform pg_temp.check('A8 one repaid loan is not "Repaid 2 or more"', r->>'group' = 'pay_unproven' and pg_temp.has(r, 'evidence', '1 loan repaid on time'), r::text);
   perform pg_temp.check('A8 a payslip that is read is shown as not confirmed', pg_temp.has(r, 'evidence', 'Payslip read (to Dec 3): ₱34,567 a month, not confirmed yet'), r::text);
   perform pg_temp.check('A8 missing lines', pg_temp.has(r, 'missing', 'Pay not yet seen arriving in their history') and pg_temp.has(r, 'missing', '1 paper could not be read') and pg_temp.has(r, 'missing', 'No electric bill'), r::text);

   -- A loan repaid 12 days late is a "look first" line; one repaid 2 days late is not
   r := pg_temp.g(jsonb_build_object('loans', none || '{"on_time":1,"late":[{"days":12,"day":"2026-11-29"}]}', 'interview_sent', true));
   perform pg_temp.check('A9 repaid over a week late = Look first', r->>'group' = 'look_first' and r->'evidence'->>0 = 'A loan repaid 12 days late (Nov 29)', r::text);
   r := pg_temp.g(jsonb_build_object('loans', none || '{"on_time":1,"late":[{"days":2,"day":"2026-11-29"}]}', 'interview_sent', true));
   perform pg_temp.check('A9 a slip of 2 days is not', r->>'group' = 'repaid_2plus', r::text);

   -- A loan marked scam or written down by the team
   r := pg_temp.g(jsonb_build_object('loans', none || '{"marked":[{"kind":"scam","left":23.45,"due":"2026-11-08"}]}'));
   perform pg_temp.check('A10 a loan marked scam', r->>'group' = 'owes_late' and r->'evidence'->>0 = 'Loan $23.45 due Nov 8: marked a scam by our team', r::text);

   -- A paper in another name
   r := pg_temp.g(jsonb_build_object('loans', none, 'finds', '{"other_name":[{"type":"payslip","at":"2026-12-06"}]}'::jsonb, 'interview_sent', true));
   perform pg_temp.check('A11 a paper in another name = Look first', r->>'group' = 'look_first' and r->'evidence'->>0 = 'A payslip sent Dec 6 is in another name', r::text);

   perform pg_temp.check('A12 no facts = no answer', pg_temp.g(null) is null);

   -- A read that failed is said, and a person whose loans could not be read never gets a good-looking group
   r := pg_temp.g(jsonb_build_object('loans', '{}'::jsonb, 'pay', '{"proven":true}'::jsonb, 'errors', '["loans"]'::jsonb));
   perform pg_temp.check('A13 loans not read = no group, and it says so', r->>'group' = 'not_enough' and r->'evidence' = '[]'::jsonb
        and pg_temp.has(r, 'missing', 'Their loans could not be checked just now'), r::text);
   r := pg_temp.g(jsonb_build_object('loans', none, 'pay', '{"proven":true}'::jsonb, 'errors', '["finds"]'::jsonb));
   perform pg_temp.check('A13 finds not read is said first', r->'missing'->>0 = 'Betting, other lenders and names could not be checked just now', r::text);

   -- Our own band is never "Says they earn"; a short history is said; approved people are not told the interview is missing
   r := pg_temp.g(jsonb_build_object('loans', none, 'pay', '{"band":"₱10k–14k","proven":true,"proof":{"php":45678,"dated":"2026-12-04","from":"interview papers","weak":"short"}}'::jsonb,
        'approved', true, 'joined', '2026-12-03'));
   perform pg_temp.check('A14 our band is said as ours', pg_temp.has(r, 'evidence', 'Our income band for them: ₱10k–14k a month') and not (r->'evidence')::text like '%Says%', r::text);
   perform pg_temp.check('A14 a short history is said', pg_temp.has(r, 'evidence', 'Interview papers: ₱45,678 a month (Dec 4, short history)'), r::text);
   perform pg_temp.check('A14 when they joined', pg_temp.has(r, 'evidence', 'Joined Dec 3, 2026'), r::text);
   perform pg_temp.check('A14 approved: the interview is not "missing"', not pg_temp.has(r, 'missing', 'Interview not sent'), r::text);
   perform pg_temp.check('A12 only the four keys, never a number', (select array_agg(k order by k) from jsonb_object_keys(r) k) = array['evidence', 'group', 'label', 'missing'], r::text);
end $$;

-- ---- Part B: reading the facts ----------------------------------------------------------------------------------
create or replace function pg_temp.person(n int, p_income text default null) returns void language sql as $$
  insert into public.users (id, monthly_income, loan_access_status) values (pg_temp.u(n), p_income, 'approved') $$;
-- The due day is counted from today in Manila, so the tests give the same answer at any hour.
create or replace function pg_temp.loan(n int, p_amount numeric, p_funded interval, p_due interval, p_status text, p_repaid interval default null,
                                         p_refunded interval default null, p_test boolean default false) returns uuid language sql as $$
  insert into public.loans (borrower_user_id, loan_amount, total_repayment_amount, repaid_amount, loan_status, repayment_status, funded_at, due_date, repaid_at, refunded_at, is_test, due_timezone)
  values (pg_temp.u(n), p_amount, p_amount * 1.1, case when p_status = 'Paid' then p_amount * 1.1 else 0 end, 'Lent', p_status,
          now() - p_funded, ((now() at time zone 'Asia/Manila')::date - p_funded + p_due + interval '12 hours') at time zone 'UTC', now() - p_repaid, now() - p_refunded, p_test, 'Asia/Manila')
  returning id $$;
create or replace function pg_temp.f(n int) returns jsonb language sql as $$ select app_private.person_risk_facts(pg_temp.u(n)) $$;
create or replace function pg_temp.pg(n int) returns jsonb language sql as $$ select app_private.person_risk_group(pg_temp.u(n)) $$;

do $$
declare
   v_loan uuid;
   v_plan uuid;
   f jsonb;
   r jsonb;
begin
   -- 1: two loans repaid before the due day, one open
   perform pg_temp.person(1, '400_700');
   perform pg_temp.loan(1, 31, interval '70 days', interval '30 days', 'Paid', interval '45 days');
   perform pg_temp.loan(1, 36, interval '40 days', interval '30 days', 'Paid', interval '12 days');
   perform pg_temp.loan(1, 28, interval '5 days', interval '30 days', 'Unpaid');
   f := pg_temp.f(1); r := pg_temp.pg(1);
   perform pg_temp.check('B1 two on time, one open', (f->'loans'->>'on_time')::int = 2 and jsonb_array_length(f->'loans'->'open') = 1 and jsonb_array_length(f->'loans'->'late_now') = 0, f::text);
   perform pg_temp.check('B1 group', r->>'group' = 'repaid_2plus' and pg_temp.has(r, 'evidence', '2 loans repaid on time') and pg_temp.has(r, 'evidence', 'Says they earn ₱23k–41k a month'), r::text);

   -- 2: a loan whose due day ended 3 days ago
   perform pg_temp.person(2, '200_400');
   perform pg_temp.loan(2, 31, interval '33 days', interval '30 days', 'Unpaid');
   f := pg_temp.f(2); r := pg_temp.pg(2);
   perform pg_temp.check('B2 past the due day = late now', jsonb_array_length(f->'loans'->'late_now') = 1 and (f->'loans'->'late_now'->0->>'left')::numeric = 34.1, f::text);
   perform pg_temp.check('B2 group', r->>'group' = 'owes_late' and r->'evidence'->>0 like 'Loan $34.10 due % late', r::text);

   -- 3: due today: the day is not over where they live, so not late
   perform pg_temp.person(3);
   perform pg_temp.loan(3, 31, interval '30 days', interval '30 days', 'Unpaid');
   f := pg_temp.f(3);
   perform pg_temp.check('B3 due today is not late', jsonb_array_length(f->'loans'->'late_now') = 0 and jsonb_array_length(f->'loans'->'open') = 1, f::text);

   -- 4: the old loan closed by our team under an old-loan plan (Paid + refunded_at, repaid_at empty, repaid_amount filled)
   perform pg_temp.person(4);
   v_loan := pg_temp.loan(4, 31, interval '40 days', interval '30 days', 'Paid', null, interval '1 day');
   update public.loans set repaid_amount = total_repayment_amount where id = v_loan;
   insert into public.old_loan_plans (user_id, old_loan_id, status, owed) values (pg_temp.u(4), v_loan, 'active', 34.1) returning id into v_plan;
   f := pg_temp.f(4); r := pg_temp.pg(4);
   perform pg_temp.check('B4 closed by us is not repaid', (f->'loans'->>'on_time')::int = 0 and jsonb_array_length(f->'loans'->'closed_unpaid') = 1
        and (f->'loans'->'closed_unpaid'->0->>'plan')::boolean, f::text);
   perform pg_temp.check('B4 group', r->>'group' = 'owes_late' and r->'evidence'->>0 like 'Loan $34.10 closed by our team on %, not paid by them (old-loan plan)', r::text);
   -- … until the plan has paid it off
   insert into public.test_plan_paid values (v_plan, 34.1);
   f := pg_temp.f(4); r := pg_temp.pg(4);
   perform pg_temp.check('B4 paid off through the plan', jsonb_array_length(f->'loans'->'closed_unpaid') = 0 and (f->'loans'->>'plan_paid')::int = 1
        and r->>'group' <> 'owes_late' and pg_temp.has(r, 'evidence', 'Old loan paid off through the old-loan plan'), r::text);

   -- 5: a loan we cancelled the day after funding, a test loan and a loan marked "separate": all left out
   perform pg_temp.person(5);
   perform pg_temp.loan(5, 31, interval '50 days', interval '30 days', 'Paid', null, interval '49 days');
   perform pg_temp.loan(5, 31, interval '50 days', interval '30 days', 'Unpaid', null, null, true);
   v_loan := pg_temp.loan(5, 89, interval '50 days', interval '30 days', 'Unpaid');
   insert into public.loan_not_counted (loan_id, kind) values (v_loan, 'separate');
   f := pg_temp.f(5); r := pg_temp.pg(5);
   perform pg_temp.check('B5 cancelled, test and separate loans are left out', (f->'loans'->>'separate')::int = 1 and jsonb_array_length(f->'loans'->'late_now') = 0
        and jsonb_array_length(f->'loans'->'closed_unpaid') = 0 and r->>'group' <> 'owes_late', f::text);
   perform pg_temp.check('B5 and it says so', pg_temp.has(r, 'evidence', 'A loan kept separate by our team is not counted here'), r::text);

   -- 6: marked scam
   perform pg_temp.person(6);
   v_loan := pg_temp.loan(6, 31, interval '40 days', interval '30 days', 'Unpaid');
   insert into public.loan_not_counted (loan_id, kind) values (v_loan, 'scam');
   r := pg_temp.pg(6);
   perform pg_temp.check('B6 marked scam', r->>'group' = 'owes_late' and r->'evidence'->>0 like 'Loan $34.10 due %: marked a scam by our team', r::text);

   -- 7: repaid two days after the due day
   perform pg_temp.person(7);
   perform pg_temp.loan(7, 31, interval '40 days', interval '30 days', 'Paid', interval '8 days');
   f := pg_temp.f(7);
   perform pg_temp.check('B7 repaid 2 days late', jsonb_array_length(f->'loans'->'late') = 1 and (f->'loans'->'late'->0->>'days')::int = 2 and (f->'loans'->>'on_time')::int = 0, f::text);

   -- 8: the payslip's pay seen landing = proven, with no loan
   perform pg_temp.person(8, 'under_200');
   insert into public.pay_landings (user_id, status, payslip_net, landed_on, landed_in, currency) values (pg_temp.u(8), 'landed', 12345, current_date - 10, 'GCash', 'PHP');
   r := pg_temp.pg(8);
   perform pg_temp.check('B8 pay seen landing', r->>'group' = 'pay_proven' and pg_temp.has(r, 'evidence', 'Payslip pay ₱12,345 landed in GCash on ' || app_private.risk_day(current_date - 10))
        and pg_temp.has(r, 'evidence', 'Says they earn under ₱12k a month'), r::text);

   -- 9: only an account
   perform pg_temp.person(9);
   r := pg_temp.pg(9);
   perform pg_temp.check('B9 only an account', r->>'group' = 'not_enough' and pg_temp.has(r, 'evidence', 'No loan yet'), r::text);

   -- 10: their sign-up answer wins over the profile, and a band we placed them in is ours
   perform pg_temp.person(10, '700_plus');
   insert into public.pre_screenings (user_id, sent_at, intake) values (pg_temp.u(10), now(), '{"band":"b14"}');
   perform pg_temp.check('B12 the sign-up answer is what they said', pg_temp.f(10)->'pay'->>'said' = '₱14k–20k', pg_temp.f(10)::text);
   perform pg_temp.person(11, '10_14k');
   perform pg_temp.check('B12 a placed band is not what they said', not (pg_temp.f(11)->'pay' ? 'said') and pg_temp.f(11)->'pay'->>'band' = '₱10k–14k', pg_temp.f(11)::text);

   -- 12: a loans read that breaks (here a time zone the stand-in lets through) is reported, not hidden
   perform pg_temp.person(12);
   insert into public.loans (borrower_user_id, funded_at, due_timezone, due_date, repayment_status, total_repayment_amount)
   values (pg_temp.u(12), now() - interval '40 days', 'No/Such_Zone', now() - interval '10 days', 'Unpaid', 13.13);
   r := pg_temp.pg(12);
   perform pg_temp.check('B13 loans that cannot be read: no group, said so', r->>'group' = 'not_enough' and pg_temp.has(r, 'missing', 'Their loans could not be checked just now'), r::text);

   -- ---- the review of 2026-12-25, one case each ----
   -- 21: a loan our team closed, settled by them outside the app later: not "not paid", not "on time"
   perform pg_temp.person(21, '200_400');
   v_loan := pg_temp.loan(21, 31, interval '40 days', interval '30 days', 'Paid', null, interval '10 days');
   update public.loans set offplatform_settled_at = now() - interval '4 days' where id = v_loan;
   f := pg_temp.f(21); r := pg_temp.pg(21);
   perform pg_temp.check('R1 settled another way has its own line', r->>'group' = 'pay_unproven' and (r->'evidence')::text like '%Loan $34.10 closed by our team on %; they settled it outside the app on %'
        and not (r->'evidence')::text like '%No loan yet%', r::text);
   perform pg_temp.check('R1 and is not a loan repaid on time', (f->'loans'->>'on_time')::int = 0 and jsonb_array_length(f->'loans'->'closed_unpaid') = 0 and jsonb_array_length(f->'loans'->'settled') = 1, f::text);
   -- the same two dates under an old-loan plan are the plan's own: still not paid
   insert into public.old_loan_plans (user_id, old_loan_id, status, owed) values (pg_temp.u(21), v_loan, 'active', 34.1);
   perform pg_temp.check('R1 closed under a plan is still not repaid', pg_temp.pg(21)->>'group' = 'owes_late', pg_temp.pg(21)::text);

   -- 22: a closed loan replaced by a new one the moment it was closed; the new one is kept separate
   perform pg_temp.person(22, '200_400');
   v_loan := pg_temp.loan(22, 87, interval '40 days', interval '30 days', 'Paid', null, interval '30 days');
   perform pg_temp.check('R2 before the new loan it is a closed, unpaid loan', pg_temp.pg(22)->>'group' = 'owes_late', pg_temp.pg(22)::text);
   v_plan := pg_temp.loan(22, 87, interval '30 days', interval '150 days', 'Unpaid');
   insert into public.loan_not_counted (loan_id, kind) values (v_plan, 'separate');
   f := pg_temp.f(22); r := pg_temp.pg(22);
   perform pg_temp.check('R2 a replaced loan is left out', r->>'group' <> 'owes_late' and jsonb_array_length(f->'loans'->'closed_unpaid') = 0
        and pg_temp.has(r, 'evidence', 'A loan kept separate by our team is not counted here') and not pg_temp.has(r, 'evidence', 'No loan yet'), r::text);

   -- 23: bills. A water bill is "a bill"; an electric company's, or the electric row, is the electric bill
   perform pg_temp.person(23);
   insert into public.borrower_evidence (user_id, key, value) values (pg_temp.u(23), 'bills:bill', '{"readable": true, "biller": "Made-up Water", "path": "x/evidence/bill-1.jpg"}');
   r := pg_temp.pg(23);
   perform pg_temp.check('R3 another bill is not the electric bill', (r->'evidence')::text like '%A bill sent %' and not (r->'evidence')::text like '%Electric bill%' and pg_temp.has(r, 'missing', 'No electric bill'), r::text);
   insert into public.borrower_evidence (user_id, key, value) values (pg_temp.u(23), 'bills:loan_bill', '{"readable": true, "biller": "Made-up Electric Coop", "path": "x/evidence/bill-2.jpg"}');
   r := pg_temp.pg(23);
   perform pg_temp.check('R3 an electric company on the other bill row counts', (r->'evidence')::text like '%Electric bill sent %' and not pg_temp.has(r, 'missing', 'No electric bill'), r::text);
   update public.borrower_evidence set value = value || '{"readable": false}' where user_id = pg_temp.u(23) and key = 'bills:loan_bill';
   perform pg_temp.check('R3 one that cannot be read does not', pg_temp.has(pg_temp.pg(23), 'missing', 'No electric bill'), pg_temp.pg(23)::text);
   delete from public.borrower_evidence where user_id = pg_temp.u(23);
   insert into public.pre_screenings (user_id, sent_at, intake, intake_reads) values (pg_temp.u(23), now(), '{}', '{"bill": {"readable": true}}') returning id into v_plan;
   insert into public.document_scans (user_id, pre_screening_id, origin, slot, doc_type, readable, extracted) values (pg_temp.u(23), v_plan, 'intake_card', 'bill', 'other', true, '{"institution": "Made-up Internet"}');
   r := pg_temp.pg(23);
   perform pg_temp.check('R3 sign-up: an internet bill is a bill', (r->'evidence')::text like '%A bill sent %' and pg_temp.has(r, 'missing', 'No electric bill'), r::text);
   update public.document_scans set extracted = '{"institution": "Meralco"}' where user_id = pg_temp.u(23);
   r := pg_temp.pg(23);
   perform pg_temp.check('R3 sign-up: an electric bill is said as from sign-up', (r->'evidence')::text like '%Electric bill sent at sign-up (%' and pg_temp.has(r, 'missing', 'Electric bill only from sign-up'), r::text);

   -- 24 to 26: a payslip read at sign-up (the grade), on a proof link, or only known from the landing
   perform pg_temp.person(24, '200_400');
   insert into public.pre_screenings (user_id, sent_at, grade) values (pg_temp.u(24), now(), '{"income": {"read": {"doc_type": "payslip", "readable": true}}}');
   insert into public.pay_landings (user_id, status, payslips) values (pg_temp.u(24), 'not_landed', 1);
   r := pg_temp.pg(24);
   perform pg_temp.check('R4 a payslip read at sign-up is not "No payslip read"', not pg_temp.has(r, 'missing', 'No payslip read') and pg_temp.has(r, 'evidence', 'Payslip read at sign-up, pay not confirmed yet')
        and pg_temp.has(r, 'missing', 'The payslip''s pay is not in the history they sent'), r::text);
   perform pg_temp.person(25, '200_400');
   insert into public.document_scans (user_id, origin, slot, doc_type, readable) values (pg_temp.u(25), 'proof_request', 'x', 'payslip', true);
   perform pg_temp.check('R4 nor one read on a proof link', not pg_temp.has(pg_temp.pg(25), 'missing', 'No payslip read') and pg_temp.has(pg_temp.pg(25), 'evidence', 'Payslip read on a proof link, pay not confirmed yet'), pg_temp.pg(25)::text);
   perform pg_temp.person(26, '200_400');
   insert into public.document_scans (user_id, origin, slot, doc_type, readable) values (pg_temp.u(26), 'proof_request', 'x', 'payslip', false);
   perform pg_temp.check('R4 one nobody could read is still "No payslip read"', pg_temp.has(pg_temp.pg(26), 'missing', 'No payslip read'), pg_temp.pg(26)::text);

   update public.document_scans set user_id = null where user_id = pg_temp.u(26);
   insert into public.income_documents (user_id, status, doc_type, decision, created_at) values (pg_temp.u(26), 'done', 'payslip', 'declined', now() - interval '40 days');
   perform pg_temp.check('R4 one that was turned down is said as that', pg_temp.has(pg_temp.pg(26), 'missing', 'Their payslip was turned down') and not pg_temp.has(pg_temp.pg(26), 'missing', 'No payslip read'), pg_temp.pg(26)::text);

   -- 27: pay seen landing over 90 days ago
   perform pg_temp.person(27, '200_400');
   insert into public.pay_landings (user_id, status, payslip_net, landed_on, landed_in, currency, payslips, checked_at) values (pg_temp.u(27), 'landed', 12345, current_date - 120, 'GCash', 'PHP', 1, now() - interval '118 days');
   r := pg_temp.pg(27);
   perform pg_temp.check('R5 an old landing is not proven pay', r->>'group' = 'pay_unproven' and (r->'missing')::text like '%Pay last seen arriving on %, over 90 days ago%' and not (r->'evidence')::text like '%landed in%', r::text);
   update public.pay_landings set landed_on = current_date - 80 where user_id = pg_temp.u(27);
   perform pg_temp.check('R5 one inside 90 days is', pg_temp.pg(27)->>'group' = 'pay_proven', pg_temp.pg(27)::text);

   -- 28: why it is not clear, without repeating what is typed on the payslip
   perform pg_temp.person(28, '200_400');
   insert into public.pay_landings (user_id, status, payslips, detail) values (pg_temp.u(28), 'unclear', 1, 'A history covers payday 2026-12-03 as far as it goes; the pay is not in it yet.');
   perform pg_temp.check('R6 the pay is not in the history yet', pg_temp.has(pg_temp.pg(28), 'missing', 'Their history reaches the payday, but the pay is not in it yet'), pg_temp.pg(28)::text);
   update public.pay_landings set detail = 'No history they sent covers a payday on their payslips.' where user_id = pg_temp.u(28);
   perform pg_temp.check('R6 no history covers the payday', pg_temp.has(pg_temp.pg(28), 'missing', 'No history covers a payday on their payslip'), pg_temp.pg(28)::text);
   update public.pay_landings set detail = 'The payslip says it is paid to BPI 0000000000; the history around payday is GCash.' where user_id = pg_temp.u(28);
   r := pg_temp.pg(28);
   perform pg_temp.check('R6 another account, and no account number', pg_temp.has(r, 'missing', 'Their history is from another account than the payslip is paid to') and not r::text like '%0000000000%', r::text);
   update public.pay_landings set detail = 'Something new' where user_id = pg_temp.u(28);
   perform pg_temp.check('R6 anything else: neutral words', pg_temp.has(pg_temp.pg(28), 'missing', 'Not clear yet if the payslip''s pay arrived'), pg_temp.pg(28)::text);

   -- 29: sent at 06:00 in Manila is that day, not the day before (22:00 UTC)
   perform pg_temp.person(29);
   insert into public.test_bets values (pg_temp.u(29), 'paper', ((current_date - 9)::timestamp + interval '22 hours') at time zone 'UTC', 67891);
   insert into public.income_documents (user_id, status, doc_type, flags, created_at)
   values (pg_temp.u(29), 'done', 'payslip', '[{"code": "name_mismatch"}]', ((current_date - 9)::timestamp + interval '22 hours') at time zone 'UTC');
   insert into public.borrower_evidence (user_id, key, value, updated_at) values (pg_temp.u(29), 'bills:bill', '{"readable": true, "biller": "Meralco"}', ((current_date - 9)::timestamp + interval '22 hours') at time zone 'UTC');
   r := pg_temp.pg(29);
   perform pg_temp.check('R7 days are Manila days', pg_temp.has(r, 'evidence', 'Betting found (paper, ' || app_private.risk_day(current_date - 8) || '): ₱67,891')
        and pg_temp.has(r, 'evidence', 'A payslip sent ' || app_private.risk_day(current_date - 8) || ' is in another name')
        and pg_temp.has(r, 'evidence', 'Electric bill sent ' || app_private.risk_day(current_date - 8)), r::text);

   -- 30: paid in parts, one part late, finished before the last due day: no made-up number of days
   perform pg_temp.person(30, '200_400');
   v_loan := pg_temp.loan(30, 31, interval '40 days', interval '30 days', 'Paid', interval '12 days');
   update public.loans set repayment_schedule_late_at = now() - interval '14 days' where id = v_loan;
   f := pg_temp.f(30); r := pg_temp.pg(30);
   perform pg_temp.check('R9 one part late is said as that', (r->'evidence')::text like '%1 loan repaid (%), one part was late%' and not (r->'evidence')::text like '%day late%'
        and not (f->'loans'->'late'->0 ? 'days'), r::text);

   -- ---- the second review, one block each ----
   -- 31 to 33: a money history read at sign-up or on a proof link is a history
   perform pg_temp.person(31, '200_400');
   insert into public.pre_screenings (user_id, sent_at, grade) values (pg_temp.u(31), now(), '{"income": {"read": {"doc_type": "bank_statement", "readable": true}}}');
   perform pg_temp.check('S1 a history read in the interview counts', not pg_temp.has(pg_temp.pg(31), 'missing', 'No bank or e-wallet history') and pg_temp.has(pg_temp.pg(31), 'missing', 'No payslip read'), pg_temp.pg(31)::text);
   perform pg_temp.person(32, '200_400');
   insert into public.pre_screenings (user_id, sent_at, intake_reads) values (pg_temp.u(32), now(), '{"gcash": {"doc_type": "gcash_history", "readable": true}}');
   perform pg_temp.check('S1 so does one on a sign-up card', not pg_temp.has(pg_temp.pg(32), 'missing', 'No bank or e-wallet history'), pg_temp.pg(32)::text);
   perform pg_temp.person(33, '200_400');
   insert into public.document_scans (user_id, origin, slot, doc_type, readable) values (pg_temp.u(33), 'proof_request', 'x', 'maya_history', false);
   perform pg_temp.check('S1 one nobody could read does not', pg_temp.has(pg_temp.pg(33), 'missing', 'No bank or e-wallet history'), pg_temp.pg(33)::text);
   update public.document_scans set readable = true where user_id = pg_temp.u(33);
   perform pg_temp.check('S1 one read on a proof link does', not pg_temp.has(pg_temp.pg(33), 'missing', 'No bank or e-wallet history'), pg_temp.pg(33)::text);

   -- 34, 35: the pay figure is the limit ladder's: a weak history last, then the newest paper by its own date
   perform pg_temp.person(34, '200_400');
   insert into public.income_documents (user_id, status, doc_type, decision, metrics, extracted, created_at) values
      (pg_temp.u(34), 'done', 'payslip', 'approved', '{"net_pay": 23456}', jsonb_build_object('period_end', current_date - 20), now() - interval '3 days'),
      (pg_temp.u(34), 'done', 'payslip', 'approved', '{"net_pay": 34567}', jsonb_build_object('period_end', current_date - 50), now() - interval '2 days'),
      (pg_temp.u(34), 'done', 'bank_statement', 'approved', '{"net_pay": 56789, "weak": true, "months_covered": 0.2}', '{}', now() - interval '1 day');
   r := pg_temp.pg(34);
   perform pg_temp.check('S2 not the paper sent last', pg_temp.has(r, 'evidence', 'Payslip: ₱23,456 a month (' || app_private.risk_day(current_date - 20) || ')') and not (r->'evidence')::text like '%56,789%', r::text);
   delete from public.income_documents where user_id = pg_temp.u(34) and doc_type = 'payslip';
   perform pg_temp.check('S2 only a weak one: said', (pg_temp.pg(34)->'evidence')::text like '%Paper: ₱56,789 a month (%, short history)%', pg_temp.pg(34)::text);
   update public.income_documents set metrics = '{"net_pay": 56789, "weak": true, "months_covered": 2}' where user_id = pg_temp.u(34);
   perform pg_temp.check('S2 weak for having no regular pay: said', (pg_temp.pg(34)->'evidence')::text like '%Paper: ₱56,789 a month (%, no regular pay in it)%', pg_temp.pg(34)::text);
   perform pg_temp.person(35, '200_400');
   insert into public.test_ladder values (pg_temp.u(35), jsonb_build_object('monthly_php', 34567, 'evidence', 'document', 'dated', current_date - 9), jsonb_build_object('monthly_php', 23456, 'dated', current_date - 9));
   perform pg_temp.check('S2 no approved paper: the lower of the two reads', (pg_temp.pg(35)->'evidence')::text like '%Interview papers: ₱23,456 a month (%' and not (pg_temp.pg(35)->'evidence')::text like '%34,567%', pg_temp.pg(35)::text);
   update public.test_ladder set intake = jsonb_build_object('monthly_php', 45678, 'dated', current_date - 9) where user_id = pg_temp.u(35);
   perform pg_temp.check('S2 the other way round', (pg_temp.pg(35)->'evidence')::text like '%Payslip: ₱34,567 a month (%', pg_temp.pg(35)::text);

   -- 36: where the money landed is a name we know, or "their account"
   perform pg_temp.check('S3 names we know', app_private.risk_place('BDO Unibank, Inc.') = 'BDO' and app_private.risk_place('SECURITY BANK') = 'Security Bank' and app_private.risk_place('UnionBank Online (InstaPay)') = 'UnionBank'
        and app_private.risk_place('GCash / InstaPay') = 'GCash' and app_private.risk_place('Bank of the Philippine Islands (BPI)') = 'BPI');
   perform pg_temp.check('S3 anything else is not repeated', app_private.risk_place('GCash 0000000000') is null and app_private.risk_place('Bank app (account 0000000000)') is null
        and app_private.risk_place('Bank (GCash-linked)') is null and app_private.risk_place('Maya Made-up') is null and app_private.risk_place('') is null and app_private.risk_place(null) is null);
   perform pg_temp.person(36, '200_400');
   insert into public.pay_landings (user_id, status, payslip_net, landed_on, landed_in, currency, payslips) values (pg_temp.u(36), 'landed', 12345, current_date - 10, 'SOME SYSTEM (0000000000)', 'PHP', 1);
   r := pg_temp.pg(36);
   perform pg_temp.check('S3 said as their account', (r->'evidence')::text like '%landed in their account on %' and not r::text like '%0000000000%', r::text);

   -- 37 to 39: a payslip that was turned down, or asked for again, proves nothing and is not "read"
   perform pg_temp.person(37, '200_400');
   insert into public.income_documents (user_id, status, doc_type, extracted, file_hashes) values (pg_temp.u(37), 'done', 'payslip', '{"payslip": {"net_pay": 12345}}', '{h1}') returning id into v_loan;
   insert into public.document_scans (user_id, origin, slot, doc_type, readable, file_hashes) values (pg_temp.u(37), 'proof_request', 'x', 'payslip', true, '{h1}');
   insert into public.pay_landings (user_id, status, payslip_net, landed_on, landed_in, currency, payslips) values (pg_temp.u(37), 'landed', 12345, current_date - 10, 'GCash', 'PHP', 1);
   perform pg_temp.check('S4 before: proven', pg_temp.pg(37)->>'group' = 'pay_proven', pg_temp.pg(37)::text);
   update public.income_documents set decision = 'declined' where id = v_loan;
   r := pg_temp.pg(37);
   perform pg_temp.check('S4 turned down: not proven, not read, and said', r->>'group' = 'pay_unproven' and pg_temp.has(r, 'missing', 'Their payslip was turned down') and not (r->'missing')::text like '%1 paper%'
        and not (r->'evidence')::text like '%landed in%' and not (r->'evidence')::text like '%Payslip read%', r::text);
   update public.income_documents set decision = null, verdict = 'resend' where id = v_loan;
   perform pg_temp.check('S4 asked for again: the same', pg_temp.pg(37)->>'group' = 'pay_unproven' and pg_temp.has(pg_temp.pg(37), 'missing', 'We asked for their payslip again') and not (pg_temp.pg(37)->'missing')::text like '%1 paper%', pg_temp.pg(37)::text);
   update public.income_documents set decision = 'approved' where id = v_loan;
   perform pg_temp.check('S4 a person approved it after all', pg_temp.pg(37)->>'group' = 'pay_proven', pg_temp.pg(37)::text);
   -- another payslip stands: the landing goes with the one that has its net pay
   update public.income_documents set decision = 'declined' where id = v_loan;
   insert into public.income_documents (user_id, status, doc_type, extracted) values (pg_temp.u(37), 'done', 'payslip', '{"payslip": {"net_pay": 23456}}') returning id into v_plan;
   perform pg_temp.check('S4 the landing was of the one turned down', pg_temp.pg(37)->>'group' = 'pay_unproven' and not (pg_temp.pg(37)->'evidence')::text like '%landed in%', pg_temp.pg(37)::text);
   update public.income_documents set extracted = '{"payslip": {"net_pay": 1}, "slips": [{"net_pay": 1}, {"net_pay": 12345}]}' where id = v_plan;
   perform pg_temp.check('S4 the landing was of one that stands', pg_temp.pg(37)->>'group' = 'pay_proven', pg_temp.pg(37)::text);
   -- a proof link our team asked again
   perform pg_temp.person(38, '200_400');
   insert into public.proof_requests (user_id) values (pg_temp.u(38)) returning id into v_plan;
   insert into public.document_scans (user_id, origin, slot, doc_type, readable) values (pg_temp.u(38), 'proof_request', v_plan::text, 'payslip', true);
   perform pg_temp.check('S4 proof link: read', pg_temp.has(pg_temp.pg(38), 'evidence', 'Payslip read on a proof link, pay not confirmed yet'), pg_temp.pg(38)::text);
   update public.proof_requests set review = 'ask_again' where id = v_plan;
   perform pg_temp.check('S4 proof link asked again: not read', pg_temp.has(pg_temp.pg(38), 'missing', 'No payslip read'), pg_temp.pg(38)::text);

   -- ---- the third review, one block each ----
   -- 41: each paper is in one line only, and only one our team declined is "turned down"
   perform pg_temp.person(41, '200_400');
   insert into public.income_documents (user_id, status, doc_type, verdict, decision) values
      (pg_temp.u(41), 'failed', 'gcash_history', 'resend', null), (pg_temp.u(41), 'done', 'other', 'resend', null), (pg_temp.u(41), 'done', 'bank_statement', 'needs_review', 'declined');
   r := pg_temp.pg(41);
   perform pg_temp.check('T1 one of each', pg_temp.has(r, 'missing', '1 paper could not be read') and pg_temp.has(r, 'missing', '1 paper was turned down') and pg_temp.has(r, 'missing', '1 paper was asked for again'), r::text);
   update public.income_documents set decision = null, verdict = 'resend', status = 'failed' where user_id = pg_temp.u(41);
   r := pg_temp.pg(41);
   perform pg_temp.check('T1 photos that failed are only "could not be read"', pg_temp.has(r, 'missing', '3 papers could not be read') and not (r->'missing')::text like '%turned down%' and not (r->'missing')::text like '%asked for again%', r::text);
   update public.income_documents set status = 'done' where user_id = pg_temp.u(41);
   r := pg_temp.pg(41);
   perform pg_temp.check('T1 asked for again is not turned down', pg_temp.has(r, 'missing', '3 papers were asked for again') and not (r->'missing')::text like '%turned down%' and not (r->'missing')::text like '%could not be read%', r::text);
   update public.income_documents set decision = 'approved' where user_id = pg_temp.u(41);
   perform pg_temp.check('T1 approved after all: no line', not (pg_temp.pg(41)->'missing')::text like '%asked for again%', pg_temp.pg(41)::text);

   -- 42: a weak history alone is not proof of pay; the line and its note stay
   perform pg_temp.person(42, '200_400');
   insert into public.test_ladder values (pg_temp.u(42), null, jsonb_build_object('monthly_php', 23456, 'dated', current_date - 9, 'weak', true));
   r := pg_temp.pg(42);
   perform pg_temp.check('T2 weak alone = Pay not proven yet, still shown', r->>'group' = 'pay_unproven' and (r->'evidence')::text like '%Interview papers: ₱23,456 a month (%, short history)%', r::text);
   insert into public.income_documents (user_id, status, doc_type, metrics, extracted, flags) values
      (pg_temp.u(42), 'done', 'payslip', '{"net_pay": 34567}', '{"payslip": {"net_pay": 34567}}', '[{"code": "short_history", "severity": "info", "detail": "SECRET"}]');
   r := pg_temp.pg(42);
   perform pg_temp.check('T2 a payslip is not hidden behind it', r->>'group' = 'pay_unproven' and pg_temp.has(r, 'evidence', 'Payslip read: ₱34,567 a month, not confirmed yet') and (r->'evidence')::text like '%short history%', r::text);
   update public.income_documents set flags = '[{"code": "payslip_sent_before_period_end", "severity": "red", "detail": "SECRET"}, {"code": "payslip_math", "severity": "red", "detail": "SECRET"}]' where user_id = pg_temp.u(42);
   r := pg_temp.pg(42);
   perform pg_temp.check('T2 its worst red flag, in our words', pg_temp.has(r, 'evidence', 'Payslip read: ₱34,567 a month, but its numbers do not add up') and not r::text like '%SECRET%', r::text);
   update public.income_documents set flags = '[{"code": "something_new", "severity": "red", "detail": "SECRET"}]' where user_id = pg_temp.u(42);
   perform pg_temp.check('T2 a red flag we have no words for', pg_temp.has(pg_temp.pg(42), 'evidence', 'Payslip read: ₱34,567 a month, but it has a red flag') and not pg_temp.pg(42)::text like '%SECRET%', pg_temp.pg(42)::text);
   update public.test_ladder set ai = jsonb_build_object('monthly_php', 45678, 'evidence', 'pre_screening', 'dated', current_date - 9) where user_id = pg_temp.u(42);
   r := pg_temp.pg(42);
   perform pg_temp.check('T2 a read that is not weak: proven, and that one is shown', r->>'group' = 'pay_proven' and (r->'evidence')::text like '%Interview payslip: ₱45,678 a month (%' and not (r->'evidence')::text like '%23,456%', r::text);
   -- the same behind a weak paper our checks approved
   perform pg_temp.person(43, '200_400');
   insert into public.income_documents (user_id, status, doc_type, decision, metrics, extracted) values (pg_temp.u(43), 'done', 'gcash_history', 'approved', '{"net_pay": 34567, "weak": true, "months_covered": 0.9}', '{}');
   perform pg_temp.check('T2 a weak approved paper alone', pg_temp.pg(43)->>'group' = 'pay_unproven' and (pg_temp.pg(43)->'evidence')::text like '%Paper: ₱34,567 a month (%, no regular pay in it)%', pg_temp.pg(43)::text);
   insert into public.test_ladder values (pg_temp.u(43), null, jsonb_build_object('monthly_php', 23456, 'dated', current_date - 9));
   perform pg_temp.check('T2 with a better read behind it', pg_temp.pg(43)->>'group' = 'pay_proven' and (pg_temp.pg(43)->'evidence')::text like '%Interview papers: ₱23,456 a month (%', pg_temp.pg(43)::text);
   delete from public.test_ladder where user_id = pg_temp.u(43);
   insert into public.pay_landings (user_id, status, payslip_net, landed_on, landed_in, currency, payslips) values (pg_temp.u(43), 'landed', 12345, current_date - 10, 'GCash', 'PHP', 1);
   perform pg_temp.check('T2 weak, but the pay was seen landing', pg_temp.pg(43)->>'group' = 'pay_proven', pg_temp.pg(43)::text);

   -- 44: the payslip whose pay landed is not "not confirmed yet"; another one is
   perform pg_temp.person(44, '200_400');
   insert into public.income_documents (user_id, status, doc_type, metrics, extracted) values (pg_temp.u(44), 'done', 'payslip', '{"net_pay": 23456}', '{"payslip": {"net_pay": 12345}}');
   insert into public.pay_landings (user_id, status, payslip_net, landed_on, landed_in, currency, payslips) values (pg_temp.u(44), 'landed', 12345, current_date - 10, 'GCash', 'PHP', 1);
   r := pg_temp.pg(44);
   perform pg_temp.check('T3 landed: no "not confirmed yet"', r->>'group' = 'pay_proven' and pg_temp.has(r, 'evidence', 'Payslip read: ₱23,456 a month') and not (r->'evidence')::text like '%not confirmed%', r::text);
   update public.income_documents set extracted = '{"payslip": {"net_pay": 34567}}' where user_id = pg_temp.u(44);
   perform pg_temp.check('T3 another payslip than the one that landed', pg_temp.has(pg_temp.pg(44), 'evidence', 'Payslip read: ₱23,456 a month, this one not confirmed yet'), pg_temp.pg(44)::text);

   -- 45: a loan in two parts: the day is the next part's, the amount is all that is left
   perform pg_temp.person(45, '200_400');
   v_loan := pg_temp.loan(45, 31, interval '20 days', interval '60 days', 'Unpaid');
   update public.loans set repayment_schedule = jsonb_build_array(jsonb_build_object('due', (now() at time zone 'Asia/Manila')::date + 5, 'amount', 17.05), jsonb_build_object('due', (now() at time zone 'Asia/Manila')::date + 40, 'amount', 17.05)) where id = v_loan;
   r := pg_temp.pg(45);
   perform pg_temp.check('T4 open, two parts to pay', pg_temp.has(r, 'evidence', 'Loan $34.10 left, a part due ' || app_private.risk_day((now() at time zone 'Asia/Manila')::date + 5)), r::text);
   update public.loans set repayment_schedule = jsonb_set(repayment_schedule, '{0,due}', to_jsonb((now() at time zone 'Asia/Manila')::date - 4)) where id = v_loan;
   r := pg_temp.pg(45);
   perform pg_temp.check('T4 a part missed', r->>'group' = 'owes_late' and r->'evidence'->>0 = 'Loan $34.10 left, a part due ' || app_private.risk_day((now() at time zone 'Asia/Manila')::date - 4) || ': 4 days late', r::text);
   update public.loans set repaid_amount = 17.05, repayment_status = 'Partial' where id = v_loan;
   r := pg_temp.pg(45);
   perform pg_temp.check('T4 only the last part to pay', pg_temp.has(r, 'evidence', 'Loan $17.05 open, due ' || app_private.risk_day((now() at time zone 'Asia/Manila')::date + 40)), r::text);
   update public.loans set repayment_schedule = '[{"due": "x", "amount": "y"}]', repaid_amount = 0 where id = v_loan;
   perform pg_temp.check('T4 a schedule nobody can read stays one loan, or is reported', pg_temp.pg(45)->>'group' in ('pay_unproven', 'not_enough'), pg_temp.pg(45)::text);

   -- 46: a closed account says so, second at the latest, and the group stays
   perform pg_temp.person(46, '200_400');
   perform pg_temp.loan(46, 31, interval '33 days', interval '30 days', 'Unpaid');
   update public.users set account_status = 'banned' where id = pg_temp.u(46);
   r := pg_temp.pg(46);
   perform pg_temp.check('T5 late and closed', r->>'group' = 'owes_late' and r->'evidence'->>0 like 'Loan %late' and r->'evidence'->>1 = 'Account closed', r::text);
   update public.users set account_status = 'blocked' where id = pg_temp.u(44);
   perform pg_temp.check('T5 proven and blocked', pg_temp.pg(44)->>'group' = 'pay_proven' and pg_temp.pg(44)->'evidence'->>0 = 'Account closed', pg_temp.pg(44)::text);
   update public.users set account_status = 'active', blocked_for_good_at = now() where id = pg_temp.u(44);
   perform pg_temp.check('T5 blocked for good', pg_temp.pg(44)->'evidence'->>0 = 'Account closed', pg_temp.pg(44)::text);
   update public.users set blocked_for_good_at = null where id = pg_temp.u(44);
   perform pg_temp.check('T5 an open account: no such line', not pg_temp.has(pg_temp.pg(44), 'evidence', 'Account closed'), pg_temp.pg(44)::text);

   perform pg_temp.check('B10 an unknown person gives nothing', app_private.person_risk_group(pg_temp.u(999)) is null);
   perform pg_temp.check('B11 not for the app: no grant to anon or authenticated',
        not has_function_privilege('anon', 'app_private.person_risk_group(uuid)', 'execute')
        and not has_function_privilege('authenticated', 'app_private.person_risk_group(uuid)', 'execute')
        and has_function_privilege('service_role', 'app_private.person_risk_group(uuid)', 'execute'));
end $$;

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as result from results;
rollback;

\else
-- Stand-ins: just enough of the live database for the migration to be made and for Part B.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema if not exists app_private;
create table if not exists public.users (id uuid primary key, monthly_income text, loan_access_status text, account_status text default 'active', blocked_for_good_at timestamptz, created_at timestamptz default now());
create table if not exists public.loans (
  id uuid primary key default gen_random_uuid(), borrower_user_id uuid, loan_amount numeric, total_repayment_amount numeric, repaid_amount numeric,
  loan_status text, repayment_status text, funded_at timestamptz, due_date timestamptz, repaid_at timestamptz, updated_at timestamptz default now(),
  refunded_at timestamptz, offplatform_settled_at timestamptz, is_test boolean, due_timezone text, repayment_schedule jsonb, repayment_schedule_late_at timestamptz);
create table if not exists public.loan_not_counted (loan_id uuid primary key, kind text);
create table if not exists public.old_loan_plans (id uuid primary key default gen_random_uuid(), user_id uuid, old_loan_id uuid, status text, owed numeric);
create table if not exists public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, sent_at timestamptz, created_at timestamptz default now(), intake jsonb, draft_intake jsonb, intake_reads jsonb, grade jsonb, graded_at timestamptz, intake_flow boolean, intake_result jsonb);
create table if not exists public.income_documents (
  id uuid primary key default gen_random_uuid(), user_id uuid, status text, doc_type text, decision text, decided_by text, verdict text,
  metrics jsonb, extracted jsonb, flags jsonb, file_hashes text[], created_at timestamptz default now());
create table if not exists public.borrower_statements (id uuid primary key default gen_random_uuid(), user_id uuid, status text, holder_match boolean, holder_said_mine boolean, submitted_at timestamptz, created_at timestamptz default now());
create table if not exists public.borrower_evidence (id uuid primary key default gen_random_uuid(), user_id uuid, key text, value jsonb, created_at timestamptz default now(), updated_at timestamptz default now());
create table if not exists public.document_scans (id uuid primary key default gen_random_uuid(), user_id uuid, pre_screening_id uuid, origin text, slot text, doc_type text, readable boolean, extracted jsonb, file_hashes text[], created_at timestamptz default now());
create table if not exists public.proof_requests (id uuid primary key default gen_random_uuid(), user_id uuid, review text, declined_at timestamptz);
create table if not exists public.test_ladder (user_id uuid primary key, ai jsonb, intake jsonb);
create table if not exists public.test_bets (user_id uuid, src text, at timestamptz, php numeric);
create table if not exists public.pay_landings (user_id uuid primary key, status text, payslip_net numeric, payday date, landed_on date, landed_in text, currency text, payslips integer, detail text, checked_at timestamptz default now());
-- what the old-loan plan has paid so far (the real one adds up the extra on repaid new loans)
create table if not exists public.test_plan_paid (plan_id uuid, paid numeric);
create or replace function app_private.old_loan_plan_sums(p_plan uuid, p_except_loan uuid default null) returns table (attached numeric, paid numeric) language sql stable as $$
  select 0::numeric, coalesce((select sum(x.paid) from public.test_plan_paid x where x.plan_id = p_plan), 0) $$;
create or replace function app_private.money_text(p_amount numeric, p_currency text) returns text language sql immutable as $$
  select case when p_currency = 'PHP' then '₱' else p_currency || ' ' end || to_char(round(p_amount), 'FM999,999,990') $$;
create or replace function app_private.is_usable_timezone(p_zone text) returns boolean language sql stable as $$ select p_zone is not null $$;
create or replace function app_private.loan_day_end(p_day date, p_zone text) returns timestamptz language sql stable as $$
  select (p_day + 1)::timestamp at time zone coalesce(p_zone, 'Asia/Manila') $$;
create or replace function app_private.loan_past_due_at(p_loan public.loans) returns timestamptz language sql stable as $$
  select coalesce(
    (select app_private.loan_day_end(c.due, p_loan.due_timezone)
       from (select (q.part->>'due')::date as due, q.pos, sum((q.part->>'amount')::numeric) over (order by q.pos) as up_to
               from jsonb_array_elements(p_loan.repayment_schedule) with ordinality q(part, pos)) c
      where coalesce(p_loan.repaid_amount, 0) + 0.005 < c.up_to order by c.pos limit 1),
    app_private.loan_day_end((p_loan.due_date at time zone 'UTC')::date, p_loan.due_timezone)) $$;
create or replace function app_private.is_loan_fully_repaid(p_loan public.loans) returns boolean language sql stable as $$
  select p_loan.repayment_status = 'Paid' and p_loan.refunded_at is null and not coalesce(p_loan.is_test, false)
     and coalesce(p_loan.repaid_amount, 0) >= p_loan.total_repayment_amount $$;
create or replace function app_private.is_loan_repaid_on_time(p_loan public.loans) returns boolean language sql stable as $$
  select app_private.is_loan_fully_repaid(p_loan) and p_loan.repayment_schedule_late_at is null
     and coalesce(p_loan.repaid_at, p_loan.updated_at) < app_private.loan_past_due_at(p_loan) $$;
create or replace function app_private.safe_date(p_text text) returns date language sql immutable as $$ select p_text::date $$;
create or replace function app_private.income_doc_monthly_php(p_metrics jsonb, p_currency text, p_doc_type text) returns numeric language sql immutable as $$
  select (p_metrics->>'net_pay')::numeric $$;
create or replace function app_private.safe_num(p_text text) returns numeric language sql immutable as $$ select p_text::numeric $$;
create or replace function app_private.income_doc_weak_history(p_doc_type text, p_metrics jsonb, p_decided_by text) returns boolean language sql immutable as $$
  select p_doc_type <> 'payslip' and coalesce((p_metrics->>'weak')::boolean, false) $$;
create or replace function app_private.has_income_proof(p_user uuid) returns boolean language sql stable as $$
  select exists (select 1 from public.income_documents d where d.user_id = p_user and d.decision = 'approved' and (d.metrics->>'net_pay')::numeric > 0)
      or exists (select 1 from public.test_ladder t where t.user_id = p_user) $$;
create or replace function app_private.limit_ai_evidence(p_user uuid) returns jsonb language sql stable as $$ select t.ai from public.test_ladder t where t.user_id = p_user $$;
create or replace function app_private.limit_intake_evidence(p_user uuid) returns jsonb language sql stable as $$ select t.intake from public.test_ladder t where t.user_id = p_user $$;
create or replace function app_private.betting_finds(p_user uuid, p_since timestamptz) returns table (src text, at timestamptz, php numeric, open integer, names text[]) language sql stable as $$
  select b.src, b.at, b.php, 0, '{}'::text[] from public.test_bets b where b.user_id = p_user and b.at >= p_since $$;
create or replace function app_private.lending_apps_seen(p_user uuid) returns text[] language sql stable as $$ select '{}'::text[] $$;
create or replace function app_private.evidence_intake_read(p_intake jsonb, p_reads jsonb, p_card text) returns jsonb language sql stable as $$ select p_reads -> p_card $$;
create or replace function app_private.is_electric_company(p_biller text) returns boolean language sql immutable as $$ select coalesce(p_biller ~* 'electric|meralco', false) $$;
\endif
