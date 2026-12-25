-- loans.vault_address: only the server writes it.
--
-- A repayment sent straight into BitRepo's vault is proven by an event from the address in this column. A signed-in
-- borrower could put any address there when making a request, so a contract of their own could "prove" a repayment
-- that never happened. confirm-loan-payment now accepts only our real vault as well (_shared/repaySender.ts); this is
-- the second lock. The app never sends the column. Same shape as app_private.keep_due_moved_days.
--
-- The two real writers (admin-fund-loan, _shared/idVaultBridge.ts) use the service role and are not affected.
-- Safe to run twice. No existing row changes.
--
-- ROLLBACK:
--   drop trigger if exists trg_keep_loan_vault_address on public.loans;
--   drop function if exists app_private.keep_loan_vault_address();

set local lock_timeout = '3s';

create or replace function app_private.keep_loan_vault_address()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.vault_address := null;
    else
      new.vault_address := old.vault_address;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_keep_loan_vault_address on public.loans;
create trigger trg_keep_loan_vault_address
  before insert or update on public.loans
  for each row execute function app_private.keep_loan_vault_address();
