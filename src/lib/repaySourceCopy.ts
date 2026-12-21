// "Where did the money come from?" (data first, spec 6m, 2026-11-30): one required single-tap card on the
// paid screen after a loan is fully repaid BEFORE its 2nd half. Words and the pure rules here (no
// Supabase), so tests and src/i18n/screenTranslations.ts can import it.
//
// The payment is already confirmed when the card shows. A tap saves the answer in the background
// (save_repay_source) and the paid screen follows at once, whatever the save does. Switch
// repay_source_card (default off): off, loading or any error = no card, the paid screen exactly as before.
import { getRewardFromAt } from '@/lib/loanDeadline';
import type { RepaySource } from '@/lib/quickQuestions';
import { rewardDueDate } from '@/lib/rewardDueDate';

export const REPAY_SOURCE_TITLE = 'Where did the money come from?';
export const REPAY_SOURCE_SUBTITLE = 'It helps us say yes faster.';

export const REPAY_SOURCE_OPTIONS: ReadonlyArray<{ value: RepaySource; label: string }> = [
   { value: 'salary', label: 'Salary came in' },
   { value: 'sold_something', label: 'Sold something' },
   { value: 'business', label: 'Business income' },
   { value: 'family', label: 'Family helped' },
   { value: 'borrowed_elsewhere', label: 'Borrowed elsewhere' },
   { value: 'other', label: 'Something else' }
];

// Filipino — NEEDS A NATIVE SPEAKER CHECK before repay_source_card is switched on (written 2026-11-30).
export const REPAY_SOURCE_FIL: Record<string, string> = {
   [REPAY_SOURCE_TITLE]: 'Saan galing ang pambayad mo?',
   [REPAY_SOURCE_SUBTITLE]: 'Makakatulong ito para mas mabilis kaming maka-oo.',
   'Salary came in': 'Dumating ang sahod ko',
   'Sold something': 'May ibinenta ako',
   'Business income': 'Kita sa negosyo',
   'Family helped': 'Tumulong ang pamilya',
   'Borrowed elsewhere': 'Nangutang ako sa iba',
   'Something else': 'Iba pa'
};

/**
 * Fully repaid before the loan's 2nd half: paid before 00:00 (loan's zone) on its halfway day, never
 * counting the first 48h as 2nd half (getRewardFromAt = app_private.loan_reward_from_at, the definition
 * save_repay_source checks again). The halfway day is the one before the borrower's own moves
 * (rewardDueDate, dueMovedDays). No funding time or due date = not early. Pure.
 */
export const isRepaidBeforeSecondHalf = (loan: {
   fundedAt?: string | null;
   dueDate?: string | Date | null;
   dueMovedDays?: number | null;
   dueTimezone?: string | null;
   paidAt: string | number | Date;
}): boolean => {
   if (!loan.fundedAt || !loan.dueDate) return false;
   const from = getRewardFromAt(loan.fundedAt, rewardDueDate(loan.dueDate, loan.dueMovedDays, loan.dueTimezone), loan.dueTimezone);
   const paid = new Date(loan.paidAt).getTime();
   return from !== null && Number.isFinite(paid) && paid < from.getTime();
};

/** Show the card? Only with the switch on (true, not undefined), a full repayment, early, not Indonesia. Pure. */
export const shouldAskRepaySource = (a: { switchOn: boolean | undefined; fullyRepaid: boolean; early: boolean; indonesia: boolean }) =>
   a.switchOn === true && a.fullyRepaid && a.early && !a.indonesia;
