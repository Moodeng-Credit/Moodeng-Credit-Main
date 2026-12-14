# Deductions: attendance

Back to [the deductions readme](README.md).

## What it is

Pay lost for time not worked.

| Label on a payslip                         | What it is         |
| ------------------------------------------ | ------------------ |
| Late, Tardiness, Undertime, Late/Undertime | Minutes not worked |
| Absences, Absent, AWOL                     | Days not worked    |
| LOP, LWOP, Leave without pay               | Unpaid leave       |

Some payslips print these under Earnings with no minus sign. The reader is told to subtract them anyway.

## What the data shows

Thin. 2 of 31 people have an attendance line read:

- one with ₱2 of late time (nothing)
- one with ₱755 for a holiday not paid (the line reads "LOP"), 4% of that payslip's gross

Most payslips were read as one total, so attendance is hidden inside it for the other people.

## What it tells us

- **This payslip is lower than a normal one.** The real monthly pay is higher than it looks. One payslip with
  a big absence should not set the income.
- **Often, across payslips, it means unsteady pay.** The amount that lands moves month to month, and so does
  the money for the repayment.
- **Many absences in a new job** can mean the job will not last. "Job held 4+ months" is one of the three
  borrower musts.

One payslip can't tell a bad month from a habit. Two or three can.

## What the system does today

- No kind of its own. These lines are sorted as `other` (`deductionKind`, `_shared/scanFacts.ts`).
- The reader's arithmetic rule knows them, so totals still add up (`_shared/incomeDocs.ts`).
- Not scored, not shown.

## Proposed, not built

- Add an `attendance` kind.
- When attendance takes more than about 5% of gross, ask for one more payslip before setting the income.

## Open questions for George

- Is a month with many absences a reason to wait, or only a reason to ask?
