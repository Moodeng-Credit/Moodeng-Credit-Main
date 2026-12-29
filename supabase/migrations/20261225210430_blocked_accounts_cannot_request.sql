-- A blocked account could still post a loan request straight to the database: only the page stopped it.
-- The live trigger function with one condition wider: account_status blocked or banned counts like loan_requests_blocked.
-- Same message and code as before. The trigger (trg_enforce_loan_requests_blocked) is already there and stays.
-- Server-made loans are skipped as before, and paying back does not insert a loan. Safe to run again.
--
-- ROLLBACK (the body before this file, md5 of prosrc 247a34676b18d00c5c05e0bd59f2609c): the same function with
--   IF EXISTS (SELECT 1 FROM public.users WHERE id = new.borrower_user_id AND loan_requests_blocked) THEN

create or replace function private.enforce_loan_requests_blocked()
returns trigger
language plpgsql
set search_path to ''
as $function$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') OR new.borrower_user_id IS NULL THEN
    RETURN new;
  END IF;
  IF EXISTS (SELECT 1 FROM public.users
              WHERE id = new.borrower_user_id
                AND (loan_requests_blocked OR account_status::text IN ('blocked', 'banned'))) THEN
    RAISE EXCEPTION 'loan_requests_blocked: this account can''t post loan requests'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN new;
END;
$function$;
