-- Papers that came after a loan was funded were never looked at for the next one: asked on Monday, funded without them
-- on Tuesday, sent on Wednesday (we remind them to), and the next request went straight to the board. Now a funded loan
-- only settles an ask if the papers were there when it was funded; later papers hold the next request until the team
-- taps "Looks good". An ask they never answered before a funded loan stays settled, as before.
-- Only app_private.proof_hold_needed changes (20261215170000_proof_guard). Safe to run twice.
create or replace function app_private.proof_hold_needed(p_loan public.loans)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  pr public.proof_requests;
begin
  if p_loan.loan_status is distinct from 'Requested' or p_loan.lender_user_id is not null or p_loan.funded_at is not null
     or p_loan.borrower_user_id is null or coalesce(p_loan.is_test, false) or p_loan.market is not distinct from 'ID'
     or not (select s.is_on from app_private.proof_guard_settings() s) then
    return false;
  end if;
  if exists (select 1 from public.users u where u.id = p_loan.borrower_user_id and (coalesce(u.is_test, false) or u.market is not distinct from 'ID')) then
    return false;
  end if;
  select * into pr from public.proof_requests p
  where p.user_id = p_loan.borrower_user_id
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
  if not found or pr.status = 'reviewed' or (pr.status = 'open' and pr.expires_at <= now())
     or pr.funded_anyway_loan is not distinct from p_loan.id then
    return false;
  end if;
  return not exists (select 1 from public.loans f
                     where f.borrower_user_id = p_loan.borrower_user_id and f.funded_at > case when pr.status = 'submitted' then greatest(pr.submitted_at, pr.sent_at, pr.created_at)
                                                                 else coalesce(pr.sent_at, pr.created_at) end);
end;
$$;
