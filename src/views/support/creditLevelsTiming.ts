import { type LadderRuleView, parseServerTime, ruleForLoan } from '@/views/dashboard-v2/limitSpinDisplay';

// "How Credit Levels work": WHEN to pay depends on the borrower's own rule, so the guide only ever states
// theirs (review 2026-11-28). Signed out, or before we know, it stays neutral: pay by the due day, and the
// Dashboard shows the rest. It never describes a rule the reader isn't on.
// The +$10 steps grow the limit only in a loan's 2nd half. The tier rule since the switch (creditTiers
// LADDER5_FROM) grows it surest there too, but an earlier repayment can also win a raise, so "the first half
// won't grow your limit" is false for them: they read the neutral words (2026-12-17). Only a loan funded on the
// first spin ladder, before the switch, pays any time.

export type TimingRule = 'second_half' | 'anytime' | 'neutral';

/** The fields of a loan this needs (src/types/loanTypes Loan). */
export type TimingLoan = {
   loanStatus?: string | null;
   repaymentStatus?: string | null;
   refundedAt?: string | null;
   fundedAt?: string | null;
};

/** Out right now: funded ('Lent'), not paid back, not refunded (as dashboardV2Model findOpenFullLimitLoan). */
const isOpenLoan = (loan: TimingLoan) => loan.loanStatus === 'Lent' && loan.repaymentStatus !== 'Paid' && !loan.refundedAt;

/**
 * Does this loan pay any time? Its own rule, by when it was funded: only the first spin ladder. No readable
 * funding date: we can't tell, so it counts as "not any time".
 */
const paysAnytime = (ladder: LadderRuleView | null | undefined, loan: TimingLoan, now: number) =>
   Number.isFinite(parseServerTime(loan.fundedAt)) && ruleForLoan(ladder, loan.fundedAt, now) === 'old_spin';

/** The reader needs their loans read before the page can say which rule is theirs (see getTimingRule). */
export const timingNeedsLoans = (ladder: LadderRuleView | null | undefined, now: number = Date.now()): boolean =>
   Boolean(ladder) &&
   ruleForLoan(ladder, null, now) !== 'budget' &&
   (ruleForLoan(ladder, null, now) === 'old_spin' || ladder?.prior === 'spin');

export const getTimingRule = ({
   signedIn,
   ceilingKnown,
   ladder,
   loans,
   now = Date.now()
}: {
   signedIn: boolean;
   /** The income ceiling has loaded (useLimitCeilingState). */
   ceilingKnown: boolean;
   /** Their own growth rule (useLimitCeiling). Null = the +$10 steps. Never worked out from a ceiling number. */
   ladder: LadderRuleView | null | undefined;
   /** The reader's own loans; null/undefined = not loaded yet (or the read failed). */
   loans?: readonly TimingLoan[] | null;
   now?: number;
}): TimingRule => {
   if (!signedIn || !ceilingKnown) return 'neutral';
   // The tier rule: best in the 2nd half, but paying earlier can grow the limit too.
   if (ruleForLoan(ladder, null, now) === 'budget') return 'neutral';
   // The rule their next loan gets. The page states it only when every loan they have out follows the same
   // timing (any time, or the 2nd half): a loan funded under another rule would make the advice wrong for it.
   const nextAnytime = ruleForLoan(ladder, null, now) === 'old_spin';
   if (!timingNeedsLoans(ladder, now)) return 'second_half';
   if (!loans) return 'neutral';
   const open = loans.filter(isOpenLoan);
   if (open.some((loan) => paysAnytime(ladder, loan, now) !== nextAnytime)) return 'neutral';
   return nextAnytime ? 'anytime' : 'second_half';
};

export type TimingCopy = {
   /** The "do" tip. */
   tip: string;
   /** Answer to "How do I move to the next level?". */
   faqAnswer: string;
   quiz: { q: string; options: string[]; answer: number; correctLine: string; wrongLine: string };
};

export const TIMING_COPY: Record<TimingRule, TimingCopy> = {
   second_half: {
      tip: 'Pay in the 2nd half of your loan, by the due day. Paying in the first half is okay, but it won’t grow your limit.',
      faqAnswer:
         'Take a Credit-Building Loan at your full current limit and repay it in full and on time, in the 2nd half of the loan. Your limit will probably go up after each one, and your Dashboard always shows your limit.',
      quiz: {
         q: 'When should you pay to grow your limit?',
         options: ['Right after you borrow', 'In the 2nd half of your loan', 'A week after the due date', 'Any time at all'],
         answer: 1,
         correctLine: 'Yes — pay in the 2nd half of your loan, by the due day. Then your limit will probably go up.',
         wrongLine: 'Not quite — only payments in the 2nd half of your loan, by the due day, grow your limit.'
      }
   },
   anytime: {
      // The first spin ladder only (loans funded before the switch). No spin and no amount is promised here:
      // the Dashboard shows what a repayment adds.
      tip: 'Pay any time, by the due day. Pay back a full-limit loan and your limit will probably go up a little.',
      faqAnswer:
         'Take a Credit-Building Loan at your full current limit and repay it in full, any time by the due day. Your limit will probably go up a little, and your Dashboard shows your best days to pay.',
      quiz: {
         q: 'When should you pay to grow your limit?',
         options: ['Only on weekends', 'Any time, by the due day', 'A week after the due date', 'Never'],
         answer: 1,
         correctLine: 'Yes — pay any time by the due day. Your Dashboard shows your best days.',
         wrongLine: 'Not quite — pay any time by the due day. Your Dashboard shows your best days.'
      }
   },
   neutral: {
      tip: 'Always pay by the due day. Your Dashboard shows the best days to pay.',
      faqAnswer:
         'Take a Credit-Building Loan at your full current limit and repay it in full by the due day. Your Dashboard always shows your limit and the best days to pay.',
      quiz: {
         q: 'When should you pay?',
         options: ['A week after the due date', 'By the due day', 'Only on weekends', 'Never'],
         answer: 1,
         correctLine: 'Yes — always pay by the due day. Your Dashboard shows your best days.',
         wrongLine: 'Not quite — always pay by the due day. Your Dashboard shows your best days.'
      }
   }
};
