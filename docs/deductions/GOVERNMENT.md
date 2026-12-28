# Deductions: government contributions and tax

Back to [the deductions readme](README.md).

## What it is

Money every registered employer must take out and send to the government.

| Label on a payslip                                               | What it is                              |
| ---------------------------------------------------------------- | --------------------------------------- |
| SSS, SSS Premium, SSS Employee Mandatory, Social Security System | Social security (private jobs)          |
| SSS MPF, SSS WISP                                                | The savings part of SSS. Also mandatory |
| GSIS                                                             | Social security (government jobs)       |
| PhilHealth, PHIC EE Contribution, PhilHealth Premium             | Health insurance                        |
| HDMF, Pag-IBIG, Pagibig Contribution, HDMF Premium               | Housing fund                            |
| Withholding Tax, Tax Withheld, BIR Withholding Tax, Tax          | Income tax                              |

Careful: "SSS Loan", "GSIS Loan" and "Pag-IBIG Loan" are **loans**, not contributions. See [LOANS.md](LOANS.md).

## What is normal

From the payslips where these are itemised (10 people):

- Together they take **4% to 13% of gross**, about 8% in the middle.
- Low earners often show ₱0 tax. That is normal, not a mistake.
- Many employers take the whole month's contributions on one of the two payslips, so one half-month payslip
  can show ₱0 and the other the full amount. One person's two payslips showed exactly this.

## By the official rates

What the rates take from one month of pay, the employee's part (`expectedGov`, `src/app/admin/scorecard/govDeductions.ts`,
rates as of 2026-12-28):

| What            | Rate                                                                             | Least | Most   |
| --------------- | -------------------------------------------------------------------------------- | ----- | ------ |
| SSS             | 5% of the pay, placed in ₱500 steps from ₱5,000 to ₱35,000                       | ₱250  | ₱1,750 |
| GSIS            | 9% of the pay, instead of SSS, for government employees                          |       |        |
| PhilHealth      | 2.5% of the pay, counted from ₱10,000 to ₱100,000                                | ₱250  | ₱2,500 |
| Pag-IBIG        | 2% of the pay up to ₱10,000 (1% for pay of ₱1,500 or less)                       |       | ₱200   |
| Withholding tax | The monthly table since 1 Jan 2023, after the three above. Nothing up to ₱20,833 | ₱0    |        |

| Pay a month | Together | Share of the pay |
| ----------- | -------- | ---------------- |
| ₱12,000     | ₱1,100   | 9%               |
| ₱18,000     | ₱1,550   | 9%               |
| ₱25,000     | ₱2,389   | 10%              |
| ₱40,000     | ₱5,568   | 14%              |
| ₱120,000    | ₱25,213  | 21%              |

- **Children change nothing.** The tax exemptions for dependents were repealed by the TRAIN law (RA 10963).
- **An estimate, for the team only.** It takes the whole gross. The real rules use the basic salary and leave out
  allowances that are not taxed, so it tends to run a little high.
- **Compare a whole month**, not one half-month payslip (see above).
- The tax table is from the law. The other rates are as two payroll guides print them, because the agencies publish
  their tables as pictures. Check them again when a rate changes.

## What it tells us

- **Good sign.** These lines mean the job is real and registered. A payslip with no government lines at all is
  a contractor, a very small employer, or a made-up payslip.
- **Not a money worry.** It is the same every month and the borrower already lives on what is left.
- **A way to check the gross.** SSS and PhilHealth follow fixed tables, so they should fit the gross pay
  printed. A gross of ₱30,000 with SSS of ₱200 does not fit.

## What the system does today

- Sorted as `tax_contribution` (`deductionKind`, `_shared/scanFacts.ts`).
- A government employer or GSIS on the payslip marks the job as a government job (`jobStability`,
  `_shared/incomeDocs.ts`).
- Not scored on its own.
- The call sheet's hidden-loan question counts the amount by the official rates as normal, before it asks what the rest is.

## Open questions for George

- Should a payslip with no government lines lose points, or only get a question ("Are you a regular employee?")?
- Should SSS and PhilHealth be checked against the gross pay? It would catch an edited gross.
