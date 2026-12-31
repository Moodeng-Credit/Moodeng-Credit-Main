-- Checks for 20261231190000_wrong_paper_four_more_kinds. Made-up reasons, worded as our two readers word them.
create function pg_temp.kinds(p_want text, variadic p text[]) returns setof text language plpgsql as $$ declare r text; begin
  foreach r in array p loop
    if app_private.read_kind(r) is distinct from p_want then raise exception 'FAILED: "%" is %, not %', r, coalesce(app_private.read_kind(r), 'null'), coalesce(p_want, 'null'); end if;
    return next 'ok - ' || coalesce(p_want, 'null') || ': ' || r;
  end loop; end $$;
select pg_temp.kinds('id_card', 'ID card, not proof of income', 'Company employee ID card (Sample Foods, Juana Sample, Cashier), no pay or money received shown', 'A company ID, no pay on it', 'Philippine national ID card', 'School identification card');
select pg_temp.kinds('credit_card', 'Credit card statement with purchases/bill, not proof of income', 'Credit card statement (Sample Bank, Nov 1 to Nov 30, 2026): a bill listing only purchases', 'Sample Bank credit card bill');
select pg_temp.kinds('loan_schedule', 'Loan app or lending screen (Sample Lending loan amount and payment schedule, not proof of income)', 'Loan repayment schedule of a lending app', 'A loan amortization table');
select pg_temp.kinds('chat', 'Chat screenshot asking about salary and payslip, not an official proof of income', 'Screenshot of a Messenger chat', 'A Messenger conversation with the employer about pay');
select pg_temp.kinds('home_screen', 'GCash home screen, ₱0 balance, no history', 'GCash home screen showing only available balance and quick actions, no transaction history', 'A Maya homescreen');
select pg_temp.kinds('receipt', 'A receipt or bill for something they paid or bought (GCash payment receipt of PHP 450.00 to Sample Market, not proof of income)', 'GCash receipt for a payment');
select pg_temp.kinds(null, 'Not an ID card', 'home screen or receipt', 'ID card and payslip', 'A payslip and a company ID card', 'Loan app or lending screen (offer of PHP 5,000), not proof of income', 'A phone home screen', 'Moodeng home screen', 'Several receipts from a store',
  'A receipt or bill for something they paid or bought (electric bill)', 'A receipt or bill for something they paid or bought (two receipts)', 'A selfie, with a receipt on the table', 'Not a credit card statement', 'A person holding a company ID card', 'Avatar or user profile illustration, not a financial document', 'Chatham Store price list', '');
select case when app_private.read_kind(null) is null then 'ok - nothing said' else 'FAILED' end;
-- what had a kind before keeps it
do $$ declare r text; begin
  foreach r in array array['GCash home screen, ₱0 balance', 'GCash receipt', 'A sales receipt from a shop', 'Maya home screen: only a balance', 'BPI app home screen'] loop
    if app_private.read_kind(r) is distinct from app_private.read_kind_before(r) or app_private.read_kind(r) is null then raise exception 'FAILED: % was %, is %', r, app_private.read_kind_before(r), app_private.read_kind(r); end if;
  end loop; end $$;
select 'ok - what had a kind before keeps it';
