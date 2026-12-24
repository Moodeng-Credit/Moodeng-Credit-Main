-- Admin: a loan paid back in parts is late the day after a part is missed, not only after its last due day
-- (George 2026-12-24). app_private.loan_past_due_at already knows this: the end of the next unpaid part's day where the
-- borrower lives, or of the loan's own due day when it is one payment. Labels and counts in the admin only: no limit,
-- score, message or due date changes. Each patch stops if the live function is not the one we know, and running it
-- again changes nothing.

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
  $q$now() >= app_private.loan_day_end((due_date at time zone 'UTC')::date, due_timezone))$q$,
  $q$now() >= app_private.loan_past_due_at(loans))$q$);

-- Home: the daily check's "overdue loan with no recovery case".
select pg_temp.patch('app_private.run_admin_integrity_check()',
  $q$and now() >= app_private.loan_day_end((l.due_date at time zone 'UTC')::date, l.due_timezone)$q$,
  $q$and now() >= app_private.loan_past_due_at(l)$q$);

-- Audience: "Ever late", also when a part came in late (repayment_schedule_late_at) and the loan is fine again.
select pg_temp.patch('public.admin_audience_summary()',
  $q$l.repayment_status <> 'Paid' and now() >= app_private.loan_day_end((l.due_date at time zone 'UTC')::date, l.due_timezone) and l.offplatform_settled_at is null)$q$,
  $q$l.repayment_status <> 'Paid' and now() >= app_private.loan_past_due_at(l) and l.offplatform_settled_at is null)
            or l.repayment_schedule_late_at is not null$q$);

-- WhatsApp and people search: the open loan's parts, for "2 days late".
select pg_temp.patch('private.admin_person_card(uuid)',
  $q$'dueTimezone', x.due_timezone,$q$,
  $q$'dueTimezone', x.due_timezone, 'repaidAmount', x.repaid_amount, 'schedule', x.repayment_schedule,$q$);

-- Users: the list works out "late" itself and needs the parts.
select pg_temp.patch('public.admin_directory_bundle(text)',
  $q$repaid_amount, due_date, due_timezone,$q$,
  $q$repaid_amount, due_date, due_timezone, repayment_schedule,$q$);

drop function pg_temp.patch(regprocedure, text, text);
