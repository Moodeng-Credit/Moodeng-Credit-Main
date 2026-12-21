-- Only people with a Philippine or Indonesian ID can request a loan (George 2026-12-03). A borrower in Spain
-- passed the ID check with a Spanish ID card on 2026-11-02, got $15 the same day and won't pay. Nothing used the
-- ID's country. Filipino workers abroad are fine: they show a Philippine ID.
--
-- Rule: their ID check (public.kyc_identities, filled by kyc-cross-check from Didit) shows an ID from another
-- country and never one from the Philippines or Indonesia → the loan request is refused. No ID check yet, or
-- no country read → no block here (the ID check itself is still required elsewhere). Test accounts are exempt.
-- Named trg_enforce_aa_… so it runs before the other request checks and its message is the one they see.
-- SECURITY DEFINER: borrowers can't read kyc_identities (RLS, no policies). Dry run 2026-12-03 (rolled back):
-- the Spain borrower is refused with this message; a Philippine borrower passes on to the credit-limit check.
-- Applied live.

create or replace function app_private.block_loans_outside_market()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  -- Inside SECURITY DEFINER current_user is the owner, so read the caller's role from the session.
  if coalesce(current_setting('role', true), '') not in ('authenticated', 'anon') then
    return new;
  end if;
  if exists (select 1 from public.users u where u.id = new.borrower_user_id and coalesce(u.is_test, false)) then
    return new;
  end if;
  if exists (
       select 1 from public.kyc_identities k
       where k.user_id = new.borrower_user_id
         and nullif(trim(k.issuing_state), '') is not null
         and upper(trim(k.issuing_state)) not in ('PHL', 'IDN'))
     and not exists (
       select 1 from public.kyc_identities k
       where k.user_id = new.borrower_user_id
         and upper(trim(coalesce(k.issuing_state, ''))) in ('PHL', 'IDN')) then
    raise exception 'loans: Moodeng is only for people with a Philippine or Indonesian ID for now, sorry';
  end if;
  return new;
end;
$function$;

revoke all on function app_private.block_loans_outside_market() from public, anon, authenticated;

drop trigger if exists trg_enforce_aa_market_id on public.loans;
create trigger trg_enforce_aa_market_id
  before insert on public.loans
  for each row execute function app_private.block_loans_outside_market();
