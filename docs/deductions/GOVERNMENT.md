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

## Open questions for George

- Should a payslip with no government lines lose points, or only get a question ("Are you a regular employee?")?
- Should SSS and PhilHealth be checked against the gross pay? It would catch an edited gross.
