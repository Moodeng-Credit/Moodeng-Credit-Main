-- The Users page kept the old gambling result after history photos were checked late (statementPhotoRecheck.ts): the
-- list of scorecards that need new numbers did not look at borrower_statements.photo_check_at. Now it does. Same
-- function as 20261213220000 with that one time added.
create or replace function public.admin_scorecards_due()
returns table (user_id uuid, why text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
   -- Same rows the admin RLS policies already let an admin read.
   if not app_private.is_moodeng_admin() then
      raise exception 'forbidden' using errcode = '42501';
   end if;

   return query
   with stored as (
      select b.user_id, b.computed_at
        from public.borrower_scorecards b
   ),
   -- The latest time anything that feeds a person's numbers was written: each table read once, boiled down to
   -- (person, latest time). greatest() and max() skip empty times, so a column that is not filled in never counts.
   touched as (
      select t.person, max(t.at) as at
        from (
           select l.borrower_user_id as person, max(greatest(l.created_at, l.updated_at)) as at
             from public.loans l group by l.borrower_user_id
           union all
           select c.user_id, max(greatest(c.created_at, c.updated_at))
             from public.call_screenings c group by c.user_id
           union all
           select p.user_id, max(greatest(p.created_at, p.sent_at, p.graded_at, p.team_decided_at, p.team_rejected_at,
                                          p.interview_at, p.intake_at, p.coe_read_at, p.ai_retried_at))
             from public.pre_screenings p group by p.user_id
           union all
           select d.user_id, max(greatest(d.created_at, d.analyzed_at, d.decided_at, d.answers_reviewed_at))
             from public.income_documents d group by d.user_id
           union all
           select st.user_id, max(greatest(st.created_at, st.started_at, st.submitted_at,
                                          -- Late betting check: the photos' marks are saved up to 3 minutes after it starts.
                                          st.photo_check_at + interval '3 minutes'))
             from public.borrower_statements st group by st.user_id
           union all
           select ds.user_id, max(ds.created_at)
             from public.document_scans ds group by ds.user_id
           union all
           select e.user_id, max(greatest(e.created_at, e.updated_at))
             from public.borrower_evidence e group by e.user_id
           union all
           select pr.user_id, max(greatest(pr.created_at, pr.submitted_at, pr.reviewed_at))
             from public.proof_requests pr group by pr.user_id
           union all
           select rv.user_id, max(rv.created_at)
             from public.risk_verdicts rv group by rv.user_id
           union all
           select la.user_id, max(greatest(la.alerted_at, la.auto_rejected_at, la.team_cleared_at, la.hold_at, la.hold_released_at))
             from public.linked_account_alerts la group by la.user_id
           union all
           select m.person, max(m.created_at)
             from public.kyc_identity_matches mm
             cross join lateral (values (mm.user_a, mm.created_at), (mm.user_b, mm.created_at)) as m(person, created_at)
            group by m.person
           union all
           select k.user_id, max(k.fetched_at)
             from public.kyc_identities k group by k.user_id
           union all
           select n.user_id, max(n.recorded_at)
             from public.video_call_no_shows n group by n.user_id
        ) t
       group by t.person
   ),
   -- Fraud alerts name the person as text (subject_key = the user id as text).
   fraud as (
      select f.subject_key, max(greatest(f.created_at, f.reviewed_at)) as at
        from public.fraud_signal_alerts f
       group by f.subject_key
   ),
   -- Funded, unpaid loans and the moment each one is overdue: the end of the due day on the borrower's clock
   -- (loans.due_timezone when it is a real place, else Manila), exactly like app_private.loan_past_due_at and
   -- src/utils/loanOverdue.ts getLoanPastDueAt, written out here so nothing is called once per loan.
   open_loans as (
      select l.borrower_user_id as person,
             ((l.due_date at time zone 'UTC')::date + 1)::timestamp at time zone
                (case when z.name is not null
                        and l.due_timezone !~* '^(utc|gmt|etc/|zulu|universal|uct|posix|right/|factory|localtime|systemv/)'
                        and l.due_timezone ~ '^[A-Za-z]+/[A-Za-z0-9_+\-/]+$'
                      then l.due_timezone
                      else 'Asia/Manila' end) as due_at
        from public.loans l
        left join pg_catalog.pg_timezone_names z on z.name = l.due_timezone
       where l.loan_status is distinct from 'Requested'
         and l.refunded_at is null
         and l.repaid_at is null
         and l.repayment_status is distinct from 'Paid'
         and l.due_date is not null
         and l.due_date <= now() + interval '1 day'
   ),
   -- Overdue since the numbers were worked out. One hour of slack, in case the admin's clock was a little behind.
   loan_due as (
      select o.person
        from open_loans o
        join stored s on s.user_id = o.person
       where o.due_at <= now()
         and o.due_at > s.computed_at - interval '1 hour'
       group by o.person
   )
   select s.user_id,
          case when greatest(u.updated_at, t.at, f.at) > s.computed_at then 'changed'
               when ld.person is not null then 'loan_due'
               else 'call_time' end
     from stored s
     left join public.users u on u.id = s.user_id
     left join touched t on t.person = s.user_id
     left join fraud f on f.subject_key = s.user_id::text
     left join loan_due ld on ld.person = s.user_id
    where greatest(u.updated_at, t.at, f.at) > s.computed_at
       or ld.person is not null
       or (u.video_call_starts_at > s.computed_at and u.video_call_starts_at <= now());
end;
$$;
