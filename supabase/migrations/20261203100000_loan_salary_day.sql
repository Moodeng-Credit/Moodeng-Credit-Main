-- Salary day on the request (George, 2026-12-03): the request form asks "When does your salary come in?" and sets
-- the due date 3 days after it (SALARY_BUFFER_DAYS, src/lib/loanPricing.ts), so a salary that lands a day or two
-- late is still in before the due date. The answer is kept on the loan so the team can see it and hold them to it.
-- NULL = not asked (older requests, Indonesia) or "My pay day changes".
-- The borrower writes it on their own insert (existing insert policy); nothing else reads it yet.
-- ROLLBACK: alter table public.loans drop column salary_day;
alter table public.loans add column if not exists salary_day date;
comment on column public.loans.salary_day is 'Day the borrower said their salary comes in (request form, 2026-12-03); due date is set 3 days after.';
