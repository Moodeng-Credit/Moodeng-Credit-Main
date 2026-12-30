# The family answer on the day of each loan

"About you" keeps only the latest answer (`users.about_*`). Since `20261230210000_loan_family_answers.sql` it is also copied to
`public.loan_family_answers`, one row per loan, when the request is created: kids, other people they support, gender, age, and when each was answered.

- **Why:** to study later, fairly, whether household size goes with paying late. **Nothing reads it yet**, and it decides nothing.
- **No row** = not answered at that time, or a loan from before this. Never fill those in from `users`: that is today's answer, not that day's.
- **Private:** no access for borrowers, lenders or partners. The copy can never stop a request; an error only means no row.

```sql
select l.id, l.funded_at, l.due_date, l.repaid_at, l.repayment_status, f.kids, f.others, f.gender, f.age
from public.loans l join public.loan_family_answers f on f.loan_id = l.id
where l.funded_at is not null and l.refunded_at is null and not l.is_test;
```
