-- A rejected borrower can't post a loan request, and a request never un-rejects anyone.
--
-- 2026-12-02: a borrower rejected at 01:44 posted a new request at 12:15 and was 'approved' in the same
-- instant. loan_flow is 'open', where enforce_loan_access_approved let everyone through and
-- approve_borrower_on_open_flow_loan approved whoever posted a request that wasn't on hold.
--
-- Only 'rejected' is checked: ghosted and blocked-for-good accounts are 'rejected' too, /reopen and the
-- "for now" job (loan_access_retry_at) put people back to 'none', and 'none' / 'pending' still work as before
-- in the open flow. Repaying is not affected (INSERT only).

-- Not SECURITY DEFINER: current_user must stay the caller's role (the borrower can read their own row).
create or replace function public.enforce_loan_access_approved()
returns trigger
language plpgsql
set search_path to 'public'
as $$
DECLARE
  v_status public.loan_access_status;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') OR new.borrower_user_id IS NULL THEN
    RETURN new;
  END IF;

  SELECT loan_access_status INTO v_status FROM public.users WHERE id = new.borrower_user_id;

  -- In every flow, the open one too.
  IF v_status = 'rejected' THEN
    RAISE EXCEPTION 'loan_access_rejected: this account can''t post loan requests'
      USING ERRCODE = 'P0001';
  END IF;

  IF public.get_loan_flow() = 'open' THEN
    RETURN new;
  END IF;

  IF v_status IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'loan_access_not_approved: connect with the Moodeng team and get approved before requesting a loan'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN new;
END;
$$;

create or replace function private.approve_borrower_on_open_flow_loan()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
BEGIN
  IF new.borrower_user_id IS NULL OR public.get_loan_flow() <> 'open' THEN
    RETURN new;
  END IF;
  -- A request created on hold (awaiting their first call, or a current no-show) doesn't approve
  -- them: switching to the 'call' flow must not let in people who never attended.
  IF new.on_hold_since IS NOT NULL THEN
    RETURN new;
  END IF;
  -- Rejected stays rejected, also for requests the server inserts (those skip the check above).
  IF EXISTS (SELECT 1 FROM public.users WHERE id = new.borrower_user_id AND loan_access_status = 'rejected') THEN
    RETURN new;
  END IF;

  UPDATE public.users
  SET loan_access_status = 'approved',
      loan_access_approved_at = now(),
      loan_access_seen_at = COALESCE(loan_access_seen_at, now())
  WHERE id = new.borrower_user_id
    AND loan_access_status NOT IN ('approved', 'rejected');

  UPDATE public.loan_access_requests
  SET status = 'approved', decided_at = now(), decided_by = 'open-flow-loan'
  WHERE user_id = new.borrower_user_id
    AND status = 'pending';

  RETURN new;
END;
$$;
