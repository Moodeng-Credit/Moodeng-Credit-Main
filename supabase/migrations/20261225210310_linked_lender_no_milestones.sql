-- Loans funded by the borrower's own other account do not complete milestones (review 2026-12-25).
--
-- Same rule as 20261225210300, for the milestones that count loans (first funded, on time, full limit, two lenders,
-- $100 repaid, trusted): their points open the same tier vouchers. One small edit of the live function
-- private.is_trust_milestone_complete, nothing else:
--   - it works out today's answer first, so nothing more is asked while the milestone is not reached (it runs on every
--     loan update, once per milestone);
--   - reached and not recorded yet: the loans are counted again without the ones a linked lender (or the borrower) funded.
--   - A milestone somebody already has is kept. If the links cannot be read, it counts as before. Test loans, identity,
--     first request and level three are left as they were.
-- Counted on live on 2026-12-25: 0 of 92 borrower and lender pairs are linked.
-- It stops if the live function is not the one we know; running the file again changes nothing.

set lock_timeout = '3s';

do $patch$
declare
  f regprocedure := 'private.is_trust_milestone_complete(uuid,text)'::regprocedure;
  d text := pg_get_functiondef(f);
  a text := $q$  if milestone_id_input = 'verify-identity' then
$q$;
  b text := $q$  -- Linked lender (2026-12-25): a milestone reached only with loans the borrower's own other account funded is not
  -- complete. Asked only when it is reached and not recorded yet; if the links cannot be read, it counts as before.
  if (case milestone_id_input
       when 'first-funded-loan' then funded_count >= 1
       when 'first-on-time-repayment' then on_time_paid_count >= 1
       when 'two-on-time-streak' then on_time_paid_count >= 2
       when 'full-limit-credit-builder' then on_time_paid_count >= 1
       when 'two-unique-lenders' then unique_lender_count >= 2
       when 'repay-100-total' then total_repaid >= 100
       when 'trusted-borrower-candidate' then on_time_paid_count >= 5 and unique_lender_count >= 3
       else false
     end)
     and not exists (select 1 from public.user_milestone_completions c
                     where c.user_id = user_id_input and c.milestone_id = milestone_id_input) then
    declare
      v_linked uuid[] := app_private.linked_user_ids(user_id_input);
      v_full_limit boolean;
    begin
      select
        count(*) filter (where l.loan_status = 'Lent')::integer,
        count(*) filter (where app_private.is_loan_repaid_on_time(l))::integer,
        count(distinct l.lender_user_id) filter (where l.loan_status = 'Lent')::integer,
        coalesce(sum(coalesce(l.repaid_amount, 0)) filter (where app_private.is_loan_fully_repaid(l)), 0),
        coalesce(bool_or(l.credit_limit_at_repayment is not null and l.loan_amount >= l.credit_limit_at_repayment
                         and app_private.is_loan_repaid_on_time(l)), false)
      into funded_count, on_time_paid_count, unique_lender_count, total_repaid, v_full_limit
      from public.loans as l
      where l.borrower_user_id = user_id_input
        and (coalesce(l.is_test, false)
             or (l.lender_user_id is distinct from user_id_input and not coalesce(l.lender_user_id = any(v_linked), false)));
      if milestone_id_input = 'full-limit-credit-builder' then
        return v_full_limit;
      end if;
    end;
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
