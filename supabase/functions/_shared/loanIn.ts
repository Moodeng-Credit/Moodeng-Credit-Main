// Money in that never is their own pay by its words alone. The one place for these words: income (incomeDocs.notIncomeRows)
// and "did the next pay come in?" (notAddingUp.payStopped), so a loan is never counted as pay in one and not in the other.
// Pure, and light: the admin pages load it.
import { requestIdLoans } from './intakeInterviewSignals.ts';

// Maya Credit and GoTyme's MoreTyme pay a loan out without the word loan on the line (2026-12-27).
export const LOAN_IN =
   /\b(gloan|ggives|gcredit|loan|lending|lender|disbursement|cash advance|salary advance|pdax|from maya credit|moretyme)\b/i;
// Their own savings pocket inside the same app ("Transfer from GoalSave" / "Transfer to GoalSave").
export const OWN_POCKET = /\b(goalsave|my savings|my wallet|savings pocket|piggybank|account sweep)\b/i;

/** The lines that are a loan paid out to them. Give it every row there is: some show only by the payment back to the lender. Pure. */
export const loansIn = <T extends { amount: number; description: string; source_text: string }>(tx: readonly T[]): Set<T> =>
   new Set([...tx.filter((t) => t.amount > 0 && LOAN_IN.test(t.description)), ...requestIdLoans(tx)]);
