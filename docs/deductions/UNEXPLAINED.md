# Deductions: unexplained

Back to [the deductions readme](README.md).

## What it is

Money taken out that no line we hold accounts for. Not a kind of deduction: a gap in what we read. It is the
biggest finding of the 2026-12-14 study.

Three ways it happens:

1. **Total only.** The payslip was read as "Deductions: ₱2,560" and nothing else. 20 of 31 people.
2. **Lines that don't reach the total.** One person's lines add to ₱900 and the printed total is ₱6,100.
   ₱5,200, 41% of gross, is taken by something we did not read.
3. **A block the payslip itself does not explain.** "Other Deductions".

## Why it matters

The people with the most taken are the ones we know least about. Of the 7 people with 25% or more of gross
taken, 5 are unexplained in whole or in part, including the highest at 85%.

A large unexplained deduction is most often a loan. Until it is read, treat it as one.

## What to do with one

| Case                                          | Do                                                      |
| --------------------------------------------- | ------------------------------------------------------- |
| Under 15% of gross, total only                | Nothing. It is almost surely government contributions.  |
| 15% to under 25%, total only                  | Note it. Ask if anything else is unclear.               |
| 25% or more, total only                       | Ask: "What are the deductions on your payslip for?"     |
| Lines miss the total by more than a few pesos | Ask for a clearer photo of the deductions part          |
| The same payslip is sent again                | It is read fresh, with lines. Old reads are not redone. |

These are proposed. Nothing asks these questions today.

## What the system does today

- Gross minus deductions must equal net pay, within ₱1, or the read is flagged and tried again
  (`_shared/incomeDocs.ts`). That checks the total, not the lines.
- Nothing checks that the lines add up to the total.
- At 50% or more of gross the team's note says "likely salary loans". Below that, nothing is said.

## Proposed, not built

- Check: lines add up to the total. The gap becomes its own line, "unexplained".
- Keep the lines in the income record, not only in `document_scans`, so the score and the scorecard can use them.
- The one question above, sent on Messenger, when 25% or more is taken and no lines were read.

## Open questions for George

- Is 25% the right point to ask at? It is where the 7 heavy cases start.
- Until the borrower answers, should the unexplained part count as a loan when working out what is left?
