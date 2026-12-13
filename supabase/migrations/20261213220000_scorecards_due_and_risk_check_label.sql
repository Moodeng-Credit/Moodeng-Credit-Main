-- Borrower scorecard: "Update numbers" only offers the people whose numbers can have changed, and the risk score
-- written by a risk check gets its own label.
--
-- Why: on 2026-12-13 the first full "Update numbers" run on Admin → Users worked out all 542 borrowers, one after
-- another, for 70 minutes. Every person needs a risk check, and that steady load on our small database made the
-- risk checks fail and then stalled the database for about half an hour (it had to be restarted). A stored row
-- counted as out of date after 24 hours, so the button would have offered all 542 again the next day.
--
-- 1. public.admin_scorecards_due(): the people who have stored numbers (public.borrower_scorecards) but need
--    working out again, with the reason:
--      'changed'   something that feeds their numbers was written after the numbers were worked out (their user
--                  row, loans, call sheet, pre-screening, proof of income, statements, scans, evidence, proof
--                  requests, risk verdicts, linked-account alerts, ID matches, ID reads, no-shows, fraud alerts);
--      'loan_due'  a funded, unpaid loan became overdue since then ("overdue now" may have just become true);
--      'call_time' their booked call time has passed since then.
--    One row per person, first reason wins. Admins only. One statement: each table is read once and boiled down
--    to (person, latest time), so it stays cheap. The browser (src/app/admin/scorecard/scorecardStore.ts) still
--    queues people with no stored row, rows made by older rules, and rows older than 30 days on its own.
--
-- 2. The risk score row that a risk check refreshes (public.risk_check_input_for, migration
--    20261213170000_risk_score_refresh_on_check) was labelled trigger = 'loan_request' even when no loan was
--    requested (the Users tab, the call sheet). It is now labelled 'risk_check', a new allowed label, and the rows
--    it already wrote are relabelled. Nothing else about the risk check changes.

-- ── 2a. Allow the 'risk_check' label ─────────────────────────────────────────────────────────────────────────
-- The check was written inline in CREATE TABLE (20260506003000_consensus_risk_score), so its name is whatever
-- Postgres chose. Drop every check on risk_scores that lists these labels, then add it back with a fixed name.
do $$
declare
   c record;
begin
   for c in
      select con.conname
        from pg_catalog.pg_constraint con
       where con.conrelid = 'public.risk_scores'::regclass
         and con.contype = 'c'
         and pg_catalog.pg_get_constraintdef(con.oid) like '%daily_batch%'
   loop
      execute format('alter table public.risk_scores drop constraint %I', c.conname);
   end loop;
end
$$;

alter table public.risk_scores
   add constraint risk_scores_trigger_check
   check (trigger in ('daily_batch', 'loan_request', 'repayment', 'point_event', 'manual', 'signup', 'risk_check'));

-- ── 2b. The risk check labels its refreshed score 'risk_check' ───────────────────────────────────────────────
-- Same function as 20261213170000_risk_score_refresh_on_check (same signature, attributes, grants and body);
-- only the label it writes changed. The one door every risk check goes through (loan request card, Fund pop-up,
-- call check, the borrower scorecard; service role only): it recomputes the risk score when the newest one is older
-- than 6 hours or missing, then collects the facts as before. compute_risk_score is plain SQL: it writes
-- risk_scores, users.current_risk_* and admin_risk_profiles and sends nothing. If it fails, the check still runs
-- on the old score.
create or replace function public.risk_check_input_for(p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.risk_scores r
                  where r.user_id = p_user and r.computed_at > now() - interval '6 hours') then
    begin
      select (public.compute_risk_score(p_user)).id into v_id;
      update public.risk_scores set trigger = 'risk_check' where id = v_id;
    exception when others then
      raise warning 'risk_check_input_for: score refresh failed for %: %', p_user, sqlerrm;
    end;
  end if;
  return app_private.risk_check_input(p_user);
end;
$function$;

revoke all on function public.risk_check_input_for(uuid) from public, anon, authenticated;
grant execute on function public.risk_check_input_for(uuid) to service_role;

-- Checked on the live database 2026-12-13: every row with this label (528) was written by risk_check_input_for
-- that day, and none belongs to a loan request.
update public.risk_scores set trigger = 'risk_check' where trigger = 'loan_request';

-- ── 1. Who needs their scorecard numbers worked out again ────────────────────────────────────────────────────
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
           select st.user_id, max(greatest(st.created_at, st.started_at, st.submitted_at))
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

comment on function public.admin_scorecards_due() is
   'Team only. People with stored scorecard numbers who need them worked out again: changed (something that feeds them was written after computed_at), loan_due (a funded unpaid loan became overdue since), call_time (a booked call time passed since). Admins only.';

revoke all on function public.admin_scorecards_due() from public, anon;
grant execute on function public.admin_scorecards_due() to authenticated;
