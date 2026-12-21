# Deductions: company and savings

Back to [the deductions readme](README.md).

## What it is

Things the employer takes for itself or holds for the worker. Not a debt, not the government.

| Label on a payslip               | What it is                                 |
| -------------------------------- | ------------------------------------------ |
| Meals, Canteen                   | Food at work                               |
| Uniform, ID, Tools               | Work items, often only in the first months |
| Cooperative Share, Share Capital | Savings in the workplace co-op             |
| Provident Fund                   | Company savings plan                       |
| MP2, Savings                     | Voluntary Pag-IBIG savings                 |
| HMO, Insurance, Union dues       | Health plan, insurance, union              |
| Other Deductions                 | A block the payslip does not explain       |

## What the data shows

4 of 31 people have a line of this kind read:

- meals and a co-op share, together 3% of gross
- a provident fund, 3% of gross
- "Other Deductions" of ₱200, 2% of gross
- ₱30 on a month's pay

All small.

## What it tells us

- **Savings lines are a good sign.** A co-op share, a provident fund or MP2 is money the borrower is putting
  away. It fits the third borrower must, ambition.
- **A co-op share often sits beside a co-op loan.** The one person with a co-op share also repays a co-op
  loan. Seeing one, look for the other.
- **Meals and uniform are costs they already live with.** No worry.
- **"Other Deductions" that is large is not this kind.** Treat it as [unexplained](UNEXPLAINED.md) and ask.

## What the system does today

- Sorted as `other` (`deductionKind`, `_shared/scanFacts.ts`). Savings words are sent to `other` on purpose so
  "MP2" is not taken for a government contribution.
- Savings are not told apart from meals or from an unexplained block.
- Not scored, not shown.

## Proposed, not built

- Split `other` into `savings` and `company`.
- Show a savings line on the scorecard as a small plus beside ambition.

## Open questions for George

- Should payroll savings add points, or only be shown?
