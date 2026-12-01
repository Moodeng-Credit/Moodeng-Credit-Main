-- AI borrower read: "past due" now uses the app's own deadline (app_private.loan_past_due_at: the end of
-- the due day, 23:00 Bangkok), not the raw due_date. Before this, a loan due TODAY counted as past due from
-- midnight, and the AI marked a borrower "hold" for a loan that was not late yet (2026-12-01).
-- Also adds open_due_within_24h so the AI can see a loan that is due soon but not late.
--
-- Done as an exact text swap in the live body of app_private.borrower_review_input (20261202040000), checked:
-- exactly one match each, or nothing changes.

do $$
declare
  v_def text := pg_get_functiondef('app_private.borrower_review_input(uuid)'::regprocedure);
  v_old constant text := $q$'open_past_due', count(*) filter (where (l.repayment_status is null or l.repayment_status::text <> 'Paid') and l.due_date < now()),$q$;
  v_new constant text := $q$'open_past_due', count(*) filter (where (l.repayment_status is null or l.repayment_status::text <> 'Paid') and now() >= app_private.loan_past_due_at(l)),
      'open_due_within_24h', count(*) filter (where (l.repayment_status is null or l.repayment_status::text <> 'Paid') and now() < app_private.loan_past_due_at(l) and app_private.loan_past_due_at(l) <= now() + interval '24 hours'),$q$;
begin
  if position(v_new in v_def) > 0 then
    raise notice 'borrower_review_input already uses loan_past_due_at';
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'borrower_review_input: expected exactly one past-due line to swap';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$$;
