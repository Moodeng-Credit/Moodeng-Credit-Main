# Payslip deductions

What comes off a borrower's pay before it reaches them, what each kind tells us, and what we learned from
every payslip we hold. Written 2026-12-14 from the live data. Numbers are rounded and no borrower is named.

Why it matters: the money that repays us is what is left **after** deductions. Two people on the same gross
pay can have very different money left. The kind of deduction says why.

## The rule: every payslip, every line (George, 2027-01-02)

"Make these clear deductions so we take net income vs deductions better", for everybody, by itself.

- The reader copies **every deduction line of every payslip** in a send, not only of the newest (`SCAN_NOTE` in `incomeDocs.ts`).
  They are kept in `document_scans.facts.payslips`, one entry a payslip, and the lines of one payslip should come to its total.
- A month is the payslips of that month **added up**, each with its own deductions. Never one half times two: tax and loans
  are often taken from one half only.
- A 13th month or a bonus is not part of a normal month (`oneTimePay.ts`).
- Where only a total was read, the page says so. It never says that the payslip does not show it.
- The take-home pay of each payslip is looked for in the bank history payday by payday, never as a month's sum.

## The four kinds

| Kind                             | Readme                                           | In one line                                             |
| -------------------------------- | ------------------------------------------------ | ------------------------------------------------------- |
| Government contributions and tax | [GOVERNMENT.md](GOVERNMENT.md)                   | Normal. Proves a real, registered job.                  |
| Loans and advances               | [LOANS.md](LOANS.md)                             | Other lenders are paid before us. The one that matters. |
| Attendance                       | [ATTENDANCE.md](ATTENDANCE.md)                   | Late, absent, unpaid leave. Pay that moves.             |
| Company and savings              | [COMPANY_AND_SAVINGS.md](COMPANY_AND_SAVINGS.md) | Meals, co-op share, provident fund. Mostly harmless.    |

And one that is not a kind but a gap: [UNEXPLAINED.md](UNEXPLAINED.md), money taken out that no line accounts for.

## What the data shows (2026-12-14)

We hold a payslip read for **31 people**.

**How much comes off**

| Deductions as a share of gross | People | Note                                                   |
| ------------------------------ | ------ | ------------------------------------------------------ |
| Under 15%                      | 16     | Government contributions only, or nothing              |
| 15% to under 25%               | 5      |                                                        |
| 25% or more                    | 7      | Highest: 85% (a public school teacher, ₱5,600 left)    |
| No usable figure               | 3      | Two show no deductions total, one read does not add up |

**How much we know about what comes off**

| What we hold                              | People |
| ----------------------------------------- | ------ |
| Every deduction line                      | 7      |
| Blocks by kind (government, loans, other) | 4      |
| One total only, or nothing                | 20     |

So for 20 of 31 people we know how much is taken and not why.

**The heavy ones are the ones we can't see into.** Of the 7 people at 25% or more:

- 2 have the kinds read: both are loans (17% and 29% of gross).
- 1 has lines that cover only ₱900 of ₱6,100 taken. The rest is unexplained.
- 4 have a total only. This includes the 85% one.

**Loans show up.** Of the 11 people whose kinds we can see, 4 repay a loan from their pay: a buy-now-pay-later
app, a company loan, a co-op loan with a Pag-IBIG loan, and one loans block.

**Government contributions are steady.** Where they are itemised they take 4% to 13% of gross, about 8% in the middle.

**Repayment so far.** Of 79 people we have funded, 3 have paid late and 9 are overdue now. 16 of the 79 sent a
payslip: none of them has paid late and none is overdue. All 9 overdue people sent no payslip.

**What we can't learn yet.** Which kind of deduction predicts a late payment. Nobody with a payslip has paid
late, most of them have had one or two loans, and only 7 have line detail. This readme should be redone when
there are late payers with payslips to compare.

## Why we know so little, and how to fix it

1. **Lines are read but not kept where the score looks.** Since 2026-12-07 the reader lists every deduction
   line (`SCAN_NOTE` in `_shared/incomeDocs.ts`). They are saved only in `document_scans`. The income record
   (`income_documents.extracted.payslip`) keeps block totals at most, and the score uses one number:
   deductions as a share of gross.
2. **Older payslips were read before lines existed.** They will not be read again automatically: a re-grade
   runs the whole pipeline and can approve and message people.
3. **No ask when the lines are missing.** A payslip with 25% or more taken and no lines should get one question:
   "What are the deductions on your payslip for?"

## How a line is sorted today

`deductionKind` in `supabase/functions/_shared/scanFacts.ts` sorts a label into three kinds, checked in this order:

1. `loan_advance`: loan, salary loan, calamity, cash advance, advance, C/A, vale, amortization, MPL, utang
2. savings words (MP2, savings, share capital) go to `other`
3. `tax_contribution`: SSS, PhilHealth, PHIC, Pag-IBIG, HDMF, withholding, tax, BIR, contribution, premium,
   government, statutory, mandatory, EC
4. everything else: `other`

Loans are checked first so "SSS Loan" and "Pag-IBIG Loan" count as loans, not contributions.

Known gaps, found in this study (not fixed yet):

- A printed "Total Deductions" row is sometimes read as a line and counted again as `other`.
- When only one block called "Deductions" is read, the whole amount is `other`.
- Late, undertime, absences and unpaid leave have no kind of their own. They land in `other`.
- "De minimis" and "Allowance" were once read as deduction blocks. They are pay, not deductions.

## Reader mistakes seen on payslips

Worth knowing before trusting one number:

- The same payslip read twice gave two different employer names (3 people).
- One read has net pay higher than gross pay.
- Commission sheets were read as payslips with no deductions (1 person).
- The pay period is often wrong when the payslip is read with other files.

## Where the numbers came from

`income_documents.extracted -> 'payslip'` and `document_scans.extracted -> 'payslip'`, joined to `loans`
(not test, funded) for late and overdue. One person can have several reads; each person is counted once.
