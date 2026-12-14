-- Borrower scorecards: the income numbers, for the Users tab's Compare view (Admin → Users → Compare).
--
-- One jsonb column beside the 11 numbers: gross and net pay on the payslip we read best, each kind of deduction as a
-- whole percent of gross (government, loans, attendance, company, unexplained), how many loan lines it names, the
-- pay seen landing, the days of money history held, and the keys of what is missing. Numbers only: no names,
-- employers or labels. Worked out in the admin's browser by src/app/admin/scorecard/incomePicture.ts
-- (incomeNumbers), the one place the rules live, and saved with the row as before.
--
-- Team only, never shown to a borrower, and nothing (no rule, limit or decision) reads it. The table's RLS (admins
-- only) and stamp trigger already cover the new column. null = the row was made before this column, or nothing about
-- income could be loaded. Safe to run twice.

ALTER TABLE public.borrower_scorecards ADD COLUMN IF NOT EXISTS income jsonb;

ALTER TABLE public.borrower_scorecards DROP CONSTRAINT IF EXISTS borrower_scorecards_income_object;
ALTER TABLE public.borrower_scorecards ADD CONSTRAINT borrower_scorecards_income_object
   CHECK (income IS NULL OR pg_catalog.jsonb_typeof(income) = 'object');

COMMENT ON COLUMN public.borrower_scorecards.income IS
   'Team only. Income numbers for the Compare view, from incomePicture.ts incomeNumbers: gross, net, shares of gross per kind of deduction, lenders, landing, history_days, missing keys. Numbers only. null = not worked out.';
