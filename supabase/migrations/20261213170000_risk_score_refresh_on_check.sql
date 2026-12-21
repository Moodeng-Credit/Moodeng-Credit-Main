-- Risk check: refresh the borrower's risk score first, so it can no longer be weeks old.
--
-- Before: the daily job (risk-score-recompute) only recomputes accounts under 14 days old, on purpose (a
-- Critical score re-sent its alert every day). So every score froze at about day 14. A repeat borrower whose
-- last score was taken on the morning of a due date ("overdue now", paid that same day) stayed at 100
-- Critical for good, and the risk check said STOP on every later request for that reason alone.
-- (George 2026-12-13: "Yes, fix it".)
--
-- Now: public.risk_check_input_for, the one door every risk check goes through (loan request card, Fund
-- pop-up, call check; service role only), recomputes the score when the newest one is older than 6 hours or
-- missing, then collects the facts as before. compute_risk_score is plain SQL: it writes risk_scores,
-- users.current_risk_* and admin_risk_profiles and sends nothing. If it fails, the check still runs on the
-- old score. The row is marked trigger = 'loan_request'.
-- The function had to become VOLATILE (it writes), so PostgREST no longer runs it read-only.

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
      update public.risk_scores set trigger = 'loan_request' where id = v_id;
    exception when others then
      raise warning 'risk_check_input_for: score refresh failed for %: %', p_user, sqlerrm;
    end;
  end if;
  return app_private.risk_check_input(p_user);
end;
$function$;

revoke all on function public.risk_check_input_for(uuid) from public, anon, authenticated;
grant execute on function public.risk_check_input_for(uuid) to service_role;
