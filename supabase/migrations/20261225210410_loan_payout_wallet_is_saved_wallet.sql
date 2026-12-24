-- A new request is paid to the borrower's saved wallet, whatever address the browser sent.
--
-- The request form always means the saved wallet: on live, 135 of 135 requests in 120 days used exactly the wallet saved
-- at that moment. But the database took any address, and the person paying sees only a shortened one.
-- The address is corrected, not refused: a second tab with an old wallet still gets its request through, and the page
-- reads the row back. Server-made requests are not touched.
-- Nothing saved = refused. Otherwise somebody could clear the saved wallet, send a request with any address and put the
-- old wallet back. The page never gets there (it saves the wallet before it sends), and on live 0 of 136 requests in
-- 120 days belong to an account with no saved wallet.
-- The users row is locked while reading (the credit-limit and pace checks on the same insert lock it anyway), so a
-- wallet change sent at the same moment either lands first and is used, or waits and is refused by the wallet lock.
-- Safe to run again. No existing row changes.
--
-- ROLLBACK:
--   drop trigger if exists trg_bind_loan_payout_wallet on public.loans;
--   drop function if exists private.bind_loan_payout_wallet();
set local lock_timeout = '3s';

create or replace function private.bind_loan_payout_wallet()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_saved text;
begin
  -- Not SECURITY DEFINER on purpose: current_user must be the role that is saving.
  if current_user not in ('authenticated', 'anon') or new.borrower_user_id is null then
    return new;
  end if;
  select nullif(btrim(u.wallet_address), '') into v_saved
    from public.users u where u.id = new.borrower_user_id for update;
  if v_saved is null then
    raise exception 'loans: save your wallet first' using errcode = 'P0001';
  end if;
  if lower(btrim(coalesce(new.borrower_wallet, ''))) <> lower(v_saved) then
    raise log 'bind_loan_payout_wallet: request % sent another address, saved wallet used', new.tracking_id;
    new.borrower_wallet := v_saved;
  end if;
  return new;
end;
$$;

create or replace trigger trg_bind_loan_payout_wallet
  before insert on public.loans
  for each row execute function private.bind_loan_payout_wallet();
