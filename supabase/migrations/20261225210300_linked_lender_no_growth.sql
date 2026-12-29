-- A loan funded by the borrower's own other account earns nothing (review 2026-12-25).
--
-- The guaranteed +$1 already has this rule (app_private.loan_growth_shape, 20261206190000): the lender must not be the
-- borrower, nor an account linked to them (same phone, home internet, WhatsApp, Facebook, wallet, payout address or ID).
-- The main limit step and the on-time points did not have it. Two small edits of the live functions, nothing else:
--   1. app_private.apply_loan_progression_core_at: such a loan answers skip / lender_linked. Nothing is written by it;
--      _shared/creditProgression.ts records the hold and tells the team. If the links cannot be read, the step is held
--      too, and a later re-run works.
--   2. private.award_repayment_pandesal: such a loan gives no on-time points, and it is not counted in the row of
--      on-time loans behind the 15 / 25 / 50 bonus of a later loan. It runs inside the payment, so if the links cannot
--      be read the points are given, as before.
-- The milestones that count loans are in 20261225210310.
-- Counted on live on 2026-12-25: 0 of 92 borrower and lender pairs are linked. Test loans are left as they were.
--
-- To let a checked loan through: public.admin_allow_loan_growth, then Re-run growth in admin. Allowed once is enough: the
-- hold row keeps only the last reason (paused, not approved, failed), so the admin log of that call counts too. It lets
-- the limit step through only; the on-time points of that loan are not given back.
-- Each edit stops if the live function is not the one we know; running the file again changes nothing.
--
-- NOTE: 20261215100000_last_four_days_auto_raise.sql is not applied on live and replaces the first function whole. If it
-- is ever applied after this file, run this file again, or the rule is gone.

set lock_timeout = '3s';

do $patch$
declare
  f regprocedure := 'app_private.apply_loan_progression_core_at(uuid,text,numeric,numeric,numeric,timestamptz,numeric)'::regprocedure;
  d text := pg_get_functiondef(f);
  a text := $q$  -- The pace engine (20261129150000): a loan asked for at a paced limit below the stored limit does
$q$;
  b text := $q$  -- Linked lender (2026-12-25): a loan funded by the borrower's own other account earns no step, as the +$1
  -- (app_private.loan_growth_shape). Asked only when this loan would grow. Nothing is written: the caller records
  -- a hold and tells the team. public.admin_allow_loan_growth lets a checked loan through (its hold row can be
  -- overwritten by a later hold, its admin log cannot).
  -- Test loans are left as they were.
  if not coalesce(l.is_test, false)
     and (l.lender_user_id is not distinct from v_user
          or (l.lender_user_id is not null
              and coalesce(l.lender_user_id = any(app_private.linked_user_ids(v_user)), true)))
     and not exists (select 1 from public.loan_growth_holds h where h.loan_id = p_loan and h.reason = 'team_checked')
     and not exists (select 1 from public.admin_audit_logs a where a.target_user_id = v_user
                       and a.action = 'loan_growth_allowed' and a.metadata->>'loan_id' = p_loan::text) then
    return jsonb_build_object('status', 'skip', 'reason', 'lender_linked');
  end if;

$q$;
begin
  if position(b in d) > 0 then return; end if;
  if length(d) - length(replace(d, a, '')) <> length(a) then
    raise exception '% is not the one we know', f;
  end if;
  execute replace(d, a, b || a);
end;
$patch$;

do $patch$
declare
  f regprocedure := 'private.award_repayment_pandesal(uuid)'::regprocedure;
  d text := pg_get_functiondef(f);
  -- Three edits: a variable, the check before the points, the loans counted in a row.
  a text[] := array[
$q$  prior public.loans;
begin
$q$,
$q$  perform private.award_trust_points(
    v_loan.borrower_user_id, 'loan_repayment', v_loan.id, 'on_time_repayment', 10000000,
$q$,
$q$      and coalesce(l.repaid_at, l.updated_at) <= v_paid_at
$q$];
  b text[] := array[
$q$  prior public.loans;
  v_linked uuid[];
begin
$q$,
$q$  -- Linked lender (2026-12-25): no points for a loan funded by the borrower's own other account, unless it has them
  -- already. This runs inside the payment: if the links cannot be read (NULL) the points are given, as before.
  v_linked := app_private.linked_user_ids(v_loan.borrower_user_id);
  if (v_loan.lender_user_id is not distinct from v_loan.borrower_user_id or coalesce(v_loan.lender_user_id = any(v_linked), false))
     and not exists (select 1 from public.trust_point_events e
                     where e.user_id = v_loan.borrower_user_id and e.source_type = 'loan_repayment'
                       and e.source_id = v_loan.id and e.event_type = 'on_time_repayment') then
    return;
  end if;

  perform private.award_trust_points(
    v_loan.borrower_user_id, 'loan_repayment', v_loan.id, 'on_time_repayment', 10000000,
$q$,
$q$      and coalesce(l.repaid_at, l.updated_at) <= v_paid_at
      -- A linked lender's on-time loan that got no points is not one of the loans in a row either. One that got
      -- them before the link was seen still counts, so no later loan moves to a place whose bonus was given.
      and not (app_private.is_loan_repaid_on_time(l)
               and (l.lender_user_id is not distinct from v_loan.borrower_user_id or coalesce(l.lender_user_id = any(v_linked), false))
               and not exists (select 1 from public.trust_point_events e
                               where e.user_id = v_loan.borrower_user_id and e.source_type = 'loan_repayment'
                                 and e.source_id = l.id and e.event_type = 'on_time_repayment'))
$q$];
begin
  if position(b[2] in d) > 0 and position(b[3] in d) > 0 then return; end if;
  for i in 1..3 loop
    if length(d) - length(replace(d, a[i], '')) <> length(a[i]) then
      raise exception '% is not the one we know', f;
    end if;
    d := replace(d, a[i], b[i]);
  end loop;
  execute d;
end;
$patch$;

reset lock_timeout;
