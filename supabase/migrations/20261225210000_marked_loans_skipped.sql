-- A loan the team marked "not counted" (public.loan_not_counted, 20261225200000: separate, written down, scam) is
-- also left out of the team's overdue counts and call lists (George 2026-12-25: "skip those 3 loans in the overdue
-- count and call lists too"). By the mark, never by a name or an id:
--   * Home, top bar, Overdue page: "loans overdue"            public.admin_overview_counts()
--   * Daily check: "overdue loan with no recovery case"       app_private.run_admin_integrity_check()
--   * Call today: silent and late, a promise that passed,     private.silent_late_borrowers(), private.call_queue_rows(),
--     new borrowers due soon                                  private.call_queue_due_rows()
--   * The follow-up helper's lists (Overdue, Due soon, New)   app_private.followup_open_loans(uuid)
-- A borrower who ASKS for a call still shows on Call today: that is them asking, not us chasing.
-- Nothing about the loan changes: what is owed, its due date, the reminders the borrower gets, the helper's pay.
-- Each patch stops if the live function is not the one we know, and running it again changes nothing.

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

-- Home and the top bar: "loans overdue".
select pg_temp.patch('public.admin_overview_counts()',
  $q$now() >= app_private.loan_past_due_at(loans))$q$,
  $q$now() >= app_private.loan_past_due_at(loans)
      and not exists (select 1 from public.loan_not_counted lnc where lnc.loan_id = loans.id))$q$);

-- The daily check: a marked loan needs no recovery case.
select pg_temp.patch('app_private.run_admin_integrity_check()',
  $q$and now() >= app_private.loan_past_due_at(l)$q$,
  $q$and now() >= app_private.loan_past_due_at(l)
      and not exists (select 1 from public.loan_not_counted lnc where lnc.loan_id = l.id)$q$);

-- Call today: silent and late (also the "over 30 days" number, and the old morning list).
select pg_temp.patch('private.silent_late_borrowers()',
  $q$and (app_private.call_queue_on() or not exists (select 1 from public.call_today_listed c$q$,
  $q$and not exists (select 1 from public.loan_not_counted lnc where lnc.loan_id = l.id)
       and (app_private.call_queue_on() or not exists (select 1 from public.call_today_listed c$q$);

-- Call today: a promise that passed. "Asked for a call" (kind 1) comes first and stays.
select pg_temp.patch('private.call_queue_rows()',
  $q$when tp.promised_on < t.d and ol.due_on < t.d then 2$q$,
  $q$when exists (select 1 from public.loan_not_counted lnc where lnc.loan_id = ol.id) then null
                when tp.promised_on < t.d and ol.due_on < t.d then 2$q$);

-- Call today: new borrowers due in the next days.
select pg_temp.patch('private.call_queue_due_rows()',
  $q$and u.created_at >= timestamptz '2026-11-01 00:00:00+08'$q$,
  $q$and u.created_at >= timestamptz '2026-11-01 00:00:00+08'
       and not exists (select 1 from public.loan_not_counted lnc where lnc.loan_id = l.id)$q$);

-- The follow-up helper: her lists, and what she can log a contact for (the same as someone hidden from her).
select pg_temp.patch('app_private.followup_open_loans(uuid)',
  $q$and not exists (select 1 from app_private.followup_hidden fh where fh.user_id = l.borrower_user_id)$q$,
  $q$and not exists (select 1 from app_private.followup_hidden fh where fh.user_id = l.borrower_user_id)
    and not exists (select 1 from public.loan_not_counted lnc where lnc.loan_id = l.id)$q$);

drop function pg_temp.patch(regprocedure, text, text);

-- The daily "Loans due" post reads the marks with the service key (it already could; said out loud here).
grant select on public.loan_not_counted to service_role;
