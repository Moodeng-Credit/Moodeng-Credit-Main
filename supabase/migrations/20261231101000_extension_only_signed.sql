-- No extension from the app without a signature (20261231100000_extension_contract.sql): the unsigned way in is closed.
-- Run it AFTER the app that signs is live; an older open page then says "Couldn't send. Try again." and moves nothing.
-- sign_my_extension still calls it (as its owner). ROLLBACK: grant execute … to authenticated.
revoke all on function public.extend_my_loan_paid(uuid, text, date, numeric, text) from public, anon, authenticated;
