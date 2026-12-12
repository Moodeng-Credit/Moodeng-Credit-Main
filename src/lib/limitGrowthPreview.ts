// Sample answers for the "+$1 per on-time repayment" screens (preview hosts only, no backend): raw server JSON
// (snake_case, as public.my_limit_growth and confirm-loan-payment send it) run through the real parsers, so a
// preview shows exactly what the parsers would give the screens. Fixed dates: screenshots stay the same.
//   Repay:      /repay-preview?grow=early|spin|same|full|used|top|grace|late|notfull
//   Paid:       /repay-preview?paid=1&grow=one|full|auto|grace|spin|used|top|late  (auto = the last four days)
//   Dashboard:  ?month=0|1|3 (used of a $3 month)
// Not a real borrower: sample numbers only.
import { type LimitGrowth, parseLimitGrowth, parseRepayGrowth, type RepayGrowth } from '@/lib/limitGrowth';

export const REPAY_GROW_PREVIEWS = ['early', 'spin', 'same', 'full', 'used', 'top', 'grace', 'late', 'notfull'] as const;
export const PAID_GROW_PREVIEWS = ['one', 'full', 'auto', 'grace', 'spin', 'used', 'top', 'late'] as const;
export type RepayGrowPreview = (typeof REPAY_GROW_PREVIEWS)[number];
export type PaidGrowPreview = (typeof PAID_GROW_PREVIEWS)[number];

const FULL_FROM = '2026-12-21T00:00:00+08:00';
const DUE_DATE = '2026-12-21T15:59:59+00:00';
const GRACE_UNTIL = '2026-12-23T23:59:59+08:00';
const RESETS_AT = '2027-01-05T10:00:00+08:00';

const base = (overrides: Record<string, unknown> = {}) => ({
   on: true,
   tier: 2,
   budget: 3,
   used: 0,
   left: 3,
   resets_at: null,
   limit: 15,
   usable_limit: 15,
   ceiling: 25,
   // Tier 2: two +$2 slices and six +$1 (the +$1 floor) = the real 25%.
   spin_slices: [2, 1, 1, 1, 2, 1, 1, 1],
   streak: { count: 2, every: 3, amount: 1 },
   open_loan: null,
   ...overrides
});

const openLoan = (loanId: string, overrides: Record<string, unknown> = {}) => ({
   loan_id: loanId,
   phase: 'early',
   early_amount: 1,
   early_spin: false,
   full_amount: 2,
   full_from: FULL_FROM,
   grace_amount: 1,
   grace_until: GRACE_UNTIL,
   none_reason: null,
   due_date: DUE_DATE,
   zone: 'Asia/Manila',
   ...overrides
});

const isOneOf = <T extends string>(value: string | null, list: readonly T[]): value is T =>
   value !== null && (list as readonly string[]).includes(value);

/** Repay before paying: the picked loan's answer. Unknown param = null (the screen as today). */
export const previewRepayGrowth = (param: string | null, loanId: string): LimitGrowth | null => {
   if (!isOneOf(param, REPAY_GROW_PREVIEWS)) return null;
   const zero = { early_amount: 0, full_amount: 0, grace_amount: 0, early_spin: false };
   const raw = {
      early: base({ open_loan: openLoan(loanId) }),
      spin: base({ open_loan: openLoan(loanId, { early_spin: true }) }),
      same: base({ used: 2, left: 1, resets_at: RESETS_AT, open_loan: openLoan(loanId, { full_amount: 1 }) }),
      full: base({ open_loan: openLoan(loanId, { phase: 'full' }) }),
      used: base({ used: 3, left: 0, resets_at: RESETS_AT, open_loan: openLoan(loanId, { ...zero, none_reason: 'month_used' }) }),
      top: base({ limit: 25, usable_limit: 25, open_loan: openLoan(loanId, { ...zero, none_reason: 'at_top' }) }),
      grace: base({ open_loan: openLoan(loanId, { phase: 'grace' }) }),
      // Late: the server still reports the on-time amounts; the screen goes by `phase` (rule 1h).
      late: base({ open_loan: openLoan(loanId, { phase: 'late' }) }),
      notfull: base({ open_loan: openLoan(loanId, { ...zero, none_reason: 'not_full_limit' }) })
   }[param];
   return parseLimitGrowth(raw);
};

export type PaidGrowthPreview = {
   /** my_limit_growth right after the payment (the loan is paid: no open loan). */
   growth: LimitGrowth;
   /** confirm-loan-payment's `growth`. */
   repayGrowth: RepayGrowth;
   levelUp: { plusOne?: boolean; grace?: boolean; spin?: boolean };
   /** What the claim card would find waiting (useLimitClaims total). */
   claimTotal: number;
};

/** The paid screen. Unknown param = null (the screen as today). */
export const previewPaidGrowth = (param: string | null): PaidGrowthPreview | null => {
   if (!isOneOf(param, PAID_GROW_PREVIEWS)) return null;
   const after = (used: number, overrides: Record<string, unknown> = {}) =>
      parseLimitGrowth(
         base({ used, left: 3 - used, resets_at: used > 0 ? RESETS_AT : null, limit: 15 + used, usable_limit: 15 + used, ...overrides })
      );
   const paid = (amount: number, noneReason: string | null) => parseRepayGrowth({ amount, none_reason: noneReason }) as RepayGrowth;
   switch (param) {
      case 'one':
         return { growth: after(1), repayGrowth: paid(1, null), levelUp: { plusOne: true }, claimTotal: 1 };
      case 'full':
         return { growth: after(2, { streak: { count: 3, every: 3, amount: 1 } }), repayGrowth: paid(2, null), levelUp: {}, claimTotal: 2 };
      case 'auto':
         // The last four days: the step is already on the limit, nothing waits.
         return {
            growth: after(2, { streak: { count: 3, every: 3, amount: 1 } }),
            repayGrowth: parseRepayGrowth({ amount: 2, none_reason: null, auto: true, to: 17 }) as RepayGrowth,
            levelUp: {},
            claimTotal: 0
         };
      case 'grace':
         return { growth: after(1), repayGrowth: paid(1, null), levelUp: { grace: true }, claimTotal: 1 };
      case 'spin':
         return { growth: after(1), repayGrowth: paid(1, null), levelUp: { spin: true, plusOne: true }, claimTotal: 0 };
      case 'used':
         return { growth: after(3), repayGrowth: paid(0, 'month_used'), levelUp: {}, claimTotal: 0 };
      case 'top':
         return {
            growth: parseLimitGrowth(base({ limit: 25, usable_limit: 25 })),
            repayGrowth: paid(0, 'at_top'),
            levelUp: {},
            claimTotal: 0
         };
      case 'late':
         return {
            growth: after(0, { streak: { count: 0, every: 3, amount: 1 } }),
            repayGrowth: paid(0, 'late'),
            levelUp: {},
            claimTotal: 0
         };
   }
};

/**
 * The dashboard's month bar: ?month=0|1|3 ($ used of a $3 month), with a loan out in its early days. `dates`: the
 * sample loan's own best-days start and due day, so the card's dates agree with its pay window.
 */
export const previewMonthGrowth = (
   param: string | null,
   loanId: string | null = null,
   dates: { fullFrom?: string | null; dueDate?: string | null } = {}
): LimitGrowth | null => {
   if (param !== '0' && param !== '1' && param !== '3') return null;
   const used = Number(param);
   return parseLimitGrowth(
      base({
         used,
         left: 3 - used,
         resets_at: used > 0 ? RESETS_AT : null,
         limit: 15 + used,
         usable_limit: 15 + used,
         open_loan: loanId
            ? openLoan(loanId, {
                 ...(dates.fullFrom ? { full_from: dates.fullFrom } : {}),
                 ...(dates.dueDate ? { due_date: dates.dueDate } : {}),
                 ...(used >= 3 ? { early_amount: 0, full_amount: 0, grace_amount: 0, none_reason: 'month_used' } : {})
              })
            : null
      })
   );
};
