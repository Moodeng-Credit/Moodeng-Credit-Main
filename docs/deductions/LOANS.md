# Deductions: loans and advances

Back to [the deductions readme](README.md).

## What it is

A lender is paid straight from the pay, before the borrower sees it. This lender is always paid before us.

| Label on a payslip                      | What it is                                 |
| --------------------------------------- | ------------------------------------------ |
| Pag-IBIG Loan, MPL                      | Government housing-fund loan               |
| SSS Loan, GSIS Loan, Calamity Loan      | Government salary or calamity loan         |
| Coop Loan                               | Loan from the workplace co-op              |
| Safe Loan, Loan, Loans, Loan Deductions | Company loan, or a block of several        |
| TendoPay loan amortization              | Buy-now-pay-later app paid through payroll |
| Cash advance, C/A, Vale                 | Pay taken early                            |

## What the data shows

4 of the 11 people whose deduction kinds we can read repay a loan from their pay:

| Who                      | Loan deductions as a share of gross | Left after all deductions |
| ------------------------ | ----------------------------------- | ------------------------- |
| Call centre, 3 months in | 5% (buy-now-pay-later app)          | 89% of gross              |
| Call centre, 4 months in | 2% (company loan)                   | 91%                       |
| Factory worker           | 17% (co-op loan and Pag-IBIG loan)  | 71%                       |
| Agency worker            | 29% (one loans block)               | 65%, about ₱4,600         |

And one we can't read: a public school teacher with 85% of gross taken and ₱5,600 left. No lines were read,
but deductions that size on a teacher's payslip are almost always salary loans.

The factory worker has repaid us on time once. The other three have not borrowed from us yet. Nobody in this
group has paid late, so the data does not yet say at what share loans become a problem.

## What it tells us

- **It is the only kind that shows other debt.** Wallet histories rarely do: of 63 money histories, 4 show a
  lender being repaid (GLoan and Atome only).
- **Two things to read, not one:** how many lenders, and what share of gross they take.
- **It cuts both ways.** A payroll loan means someone else lent to them and is being repaid on time, every
  payday. A small one is a good sign. A large one, or several, means little is left for us.
- **A cash advance or vale is different.** It is not a lender. It means this month's pay was already spent.
- **New in the job with a loan already** (3 months in, already paying an app loan) is worth a question.

## What the system does today

- Sorted as `loan_advance` (`deductionKind`, `_shared/scanFacts.ts`). Checked first, so "SSS Loan" is a loan.
- The interview can ask "₱1,800 goes to [SSS loan] each payday. Still paying it?" from these lines.
- When all deductions take 50% or more of gross, the team's note says "likely salary loans" and that the
  leftover is what repays us (`_shared/incomeDocs.ts`). It guesses; it does not read the lines.
- The loan lines are not scored, counted or shown on the scorecard.

## Proposed, not built

- Show on the scorecard: number of payroll lenders, and loan deductions as a share of gross.
- Ask every borrower with a loan line: how many months are left on it.
- Treat cash advances apart from loans.

## Open questions for George

- At what share of gross do loan deductions stop a loan from us? The data can't say yet.
- Does one small payroll loan count for the borrower (someone else trusts them) or against?
