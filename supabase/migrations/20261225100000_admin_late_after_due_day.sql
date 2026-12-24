-- Admin: a loan is late only when its due day is over where the borrower lives (Manila when no time zone is saved).
-- These five read due_date (midnight UTC = 8 am in Manila on the due day) against the clock, so a loan due today was
-- counted late from 8 am, and somebody who paid on the due day was marked "repaid late". app_private.loan_day_end is
-- the moment reminders and rewards already go by. Labels and counts in the admin only: no limit, score, message or due
-- date changes. Each patch stops if the live function is not the one we know, and running it again changes nothing.

create or replace function pg_temp.patch(p_fn regprocedure, p_was text, p_now text) returns void language plpgsql as $patch$
declare
  d text := pg_get_functiondef(p_fn);
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) <> length(p_was) then
    raise exception '% is not the one we know', p_fn;
  end if;
  execute replace(d, p_was, p_now);
end;
$patch$;

-- Home: "loans overdue".
select pg_temp.patch('public.admin_overview_counts()',
  $q$repayment_status in ('Unpaid', 'Partial') and due_date < now())$q$,
  $q$repayment_status in ('Unpaid', 'Partial') and now() >= app_private.loan_day_end((due_date at time zone 'UTC')::date, due_timezone))$q$);

-- Home: the daily check's "overdue loan with no recovery case".
select pg_temp.patch('app_private.run_admin_integrity_check()',
  $q$and l.due_date < now()$q$,
  $q$and now() >= app_private.loan_day_end((l.due_date at time zone 'UTC')::date, l.due_timezone)$q$);

-- Audience: "Ever late".
select pg_temp.patch('public.admin_audience_summary()',
  $q$l.repaid_at > l.due_date)$q$,
  $q$l.repaid_at >= app_private.loan_day_end((l.due_date at time zone 'UTC')::date, l.due_timezone))$q$);
select pg_temp.patch('public.admin_audience_summary()',
  $q$l.repayment_status <> 'Paid' and l.due_date < now() and$q$,
  $q$l.repayment_status <> 'Paid' and now() >= app_private.loan_day_end((l.due_date at time zone 'UTC')::date, l.due_timezone) and$q$);

-- WhatsApp and people search: "Repaid 3 loans (1 late)", and the open loan's time zone for "2 days late".
select pg_temp.patch('private.admin_person_card(uuid)',
  $q$l.repaid_at > l.due_date)$q$,
  $q$l.repaid_at >= app_private.loan_day_end((l.due_date at time zone 'UTC')::date, l.due_timezone))$q$);
select pg_temp.patch('private.admin_person_card(uuid)',
  $q$'dueDate', x.due_date,$q$,
  $q$'dueDate', x.due_date, 'dueTimezone', x.due_timezone,$q$);

-- Users: the list works out "late" itself and needs the time zone.
select pg_temp.patch('public.admin_directory_bundle(text)',
  $q$total_repayment_amount, repaid_amount, due_date,$q$,
  $q$total_repayment_amount, repaid_amount, due_date, due_timezone,$q$);

drop function pg_temp.patch(regprocedure, text, text);
