-- A loan funded by the borrower's own other account earns nothing (review 2026-12-25).
--
-- The guaranteed +$1 already has this rule (app_private.loan_growth_shape, 20261206190000): the lender must not be the
-- borrower, nor an account linked to them (same phone, home internet, WhatsApp, Facebook, wallet, payout address or ID).
-- The main limit step and the on-time points did not have it. Two small edits of the live functions, nothing else:
--   1. app_private.apply_loan_progression_core_at: such a loan answers skip / lender_linked. Nothing is written by it;
--      _shared/creditProgression.ts records the hold and tells the team. If the links cannot be read, the step is held
--      too, and a later re-run works.
--   2. private.award_repayment_pandesal: such a loan gives no on-time points. It runs inside the payment, so if the
--      links cannot be read the points are given, as before.
-- Counted on live on 2026-12-25: 0 of 92 borrower and lender pairs are linked. Test loans are left as they were.
--
-- To let a checked loan through: public.admin_allow_loan_growth (reason team_checked), then Re-run growth in admin.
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
  -- a hold and tells the team. public.admin_allow_loan_growth (reason team_checked) lets a checked loan through.
  -- Test loans are left as they were.
  if not coalesce(l.is_test, false)
     and (l.lender_user_id is not distinct from v_user
          or (l.lender_user_id is not null
              and coalesce(l.lender_user_id = any(app_private.linked_user_ids(v_user)), true)))
     and not exists (select 1 from public.loan_growth_holds h where h.loan_id = p_loan and h.reason = 'team_checked') then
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
  a text := $q$  perform private.award_trust_points(
    v_loan.borrower_user_id, 'loan_repayment', v_loan.id, 'on_time_repayment', 10000000,
$q$;
  b text := $q$  -- Linked lender (2026-12-25): no points for a loan funded by the borrower's own other account. This runs inside
  -- the payment: if the links cannot be read (NULL) the points are given, as before. Looked up once per loan.
  if not coalesce(v_loan.is_test, false)
     and (v_loan.lender_user_id is not distinct from v_loan.borrower_user_id
          or (v_loan.lender_user_id is not null
              and not exists (select 1 from public.trust_point_events e
                              where e.user_id = v_loan.borrower_user_id and e.source_type = 'loan_repayment'
                                and e.source_id = v_loan.id and e.event_type = 'on_time_repayment')
              and coalesce(v_loan.lender_user_id = any(app_private.linked_user_ids(v_loan.borrower_user_id)), false))) then
    return;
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

reset lock_timeout;
