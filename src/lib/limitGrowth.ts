// +$1 per on-time repayment: what public.my_limit_growth(p_loan default null) answers, and what
// confirm-loan-payment adds as `growth` (migration 20261206190000_repay_plus_one.sql).
//
// The parsers are tolerant: a missing or malformed field becomes null (never a guessed number), so a screen can
// fall back to "no card". Only `on: true` turns the new screens on.

export type LimitGrowthPhase = 'early' | 'full' | 'grace' | 'late';
export type LimitGrowthNoneReason = 'month_used' | 'at_top' | 'not_full_limit';

/** The open loan: what paying it in full earns, by when. Every amount is whole dollars, already capped. */
export type LimitGrowthOpenLoan = {
   loanId: string | null;
   /** Server clock: early (before fullFrom), full (to the end of the due day), grace (48 hours after), late. */
   phase: LimitGrowthPhase | null;
   /** Paying in full now, before fullFrom, on time: the +$1 (0 when it cannot be given). */
   earlyAmount: number | null;
   /** Paying now also earns the early spin. */
   earlySpin: boolean | null;
   /** Paying from fullFrom, on time. */
   fullAmount: number | null;
   fullFrom: string | null;
   /** Paid from fullFrom, the raise lands by itself: nothing to claim (the last four days). Absent = claimed as usual. */
   fullAuto?: true;
   /** Paying in grace (until graceUntil). */
   graceAmount: number | null;
   graceUntil: string | null;
   /** Only when early, full and grace are all 0. */
   noneReason: LimitGrowthNoneReason | null;
   dueDate: string | null;
   /** IANA zone the loan's dates print in. */
   zone: string | null;
};

export type LimitGrowth = {
   /** The +$1 rule's switch. false (or the answer missing) = show nothing new. */
   on: boolean;
   /** null: no tier budget (tier 1, legacy joiners, Indonesia). */
   tier: number | null;
   budget: number | null;
   /** The last 30 days, raises earned and not claimed yet included. */
   used: number | null;
   left: number | null;
   /** The first moment `left` goes up (null when nothing is used). */
   resetsAt: string | null;
   /** The stored limit + raises waiting to be claimed. */
   limit: number | null;
   /** What they can borrow now (the pace engine), never above `limit`. */
   usableLimit: number | null;
   ceiling: number | null;
   /** The early spin's 8 wheel slices, in order (dollars; a lost slice is the +$1 floor when on). */
   spinSlices: number[] | null;
   /** The every-3rd on-time extra. Not part of early/full/grace amounts. */
   streak: { count: number | null; every: number | null; amount: number | null } | null;
   openLoan: LimitGrowthOpenLoan | null;
};

/** confirm-loan-payment's `growth`: what this repayment added (0 allowed) and, when 0, why. */
export type RepayGrowthNoneReason = 'month_used' | 'at_top' | 'late' | 'not_full_limit';
export type RepayGrowth = {
   amount: number;
   noneReason: RepayGrowthNoneReason | null;
   /** The raise already landed (the last four days): the limit they now have. Absent = it is claimed as usual. */
   landedTo?: number;
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const numOrNull = (v: unknown): number | null => {
   if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
   const n = typeof v === 'number' ? v : Number(v);
   return Number.isFinite(n) ? n : null;
};

const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

const boolOrNull = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);

const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T | null =>
   typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null;

const PHASES = ['early', 'full', 'grace', 'late'] as const;
const OPEN_NONE = ['month_used', 'at_top', 'not_full_limit'] as const;
const PAID_NONE = ['month_used', 'at_top', 'late', 'not_full_limit'] as const;

const parseOpenLoan = (v: unknown): LimitGrowthOpenLoan | null => {
   if (!isObject(v)) return null;
   return {
      loanId: strOrNull(v.loan_id),
      phase: oneOf(v.phase, PHASES),
      earlyAmount: numOrNull(v.early_amount),
      earlySpin: boolOrNull(v.early_spin),
      fullAmount: numOrNull(v.full_amount),
      fullFrom: strOrNull(v.full_from),
      ...(v.full_auto === true ? { fullAuto: true as const } : {}),
      graceAmount: numOrNull(v.grace_amount),
      graceUntil: strOrNull(v.grace_until),
      noneReason: oneOf(v.none_reason, OPEN_NONE),
      dueDate: strOrNull(v.due_date),
      zone: strOrNull(v.zone)
   };
};

const parseSlices = (v: unknown): number[] | null => {
   if (!Array.isArray(v) || v.length === 0) return null;
   const slices = v.map(numOrNull);
   return slices.every((n): n is number => n !== null) ? slices : null;
};

/** public.my_limit_growth()'s answer. Anything unreadable = { on: false } with every field null. */
export const parseLimitGrowth = (raw: unknown): LimitGrowth => {
   const v = isObject(raw) ? raw : {};
   const streak = isObject(v.streak)
      ? { count: numOrNull(v.streak.count), every: numOrNull(v.streak.every), amount: numOrNull(v.streak.amount) }
      : null;
   return {
      on: v.on === true,
      tier: numOrNull(v.tier),
      budget: numOrNull(v.budget),
      used: numOrNull(v.used),
      left: numOrNull(v.left),
      resetsAt: strOrNull(v.resets_at),
      limit: numOrNull(v.limit),
      usableLimit: numOrNull(v.usable_limit),
      ceiling: numOrNull(v.ceiling),
      spinSlices: parseSlices(v.spin_slices),
      streak,
      openLoan: parseOpenLoan(v.open_loan)
   };
};

/** confirm-loan-payment's `growth` (absent while the rule is off → null). */
export const parseRepayGrowth = (raw: unknown): RepayGrowth | null => {
   if (!isObject(raw)) return null;
   const amount = numOrNull(raw.amount);
   if (amount === null) return null;
   const to = raw.auto === true ? numOrNull(raw.to) : null;
   return { amount, noneReason: oneOf(raw.none_reason, PAID_NONE), ...(amount > 0 && to !== null && to > 0 ? { landedTo: to } : {}) };
};

/**
 * Paced below the stored limit, or not known (spec design-plus-one §0 "Paced borrowers"): no "→ $N", "Limit $N"
 * or next-loan number may be shown, only the +$ amount.
 */
export const growthPaced = (growth: Pick<LimitGrowth, 'limit' | 'usableLimit'>): boolean =>
   growth.usableLimit === null || growth.limit === null || growth.usableLimit < growth.limit;

/**
 * A raise waits for its "Claim" tap: the growth answer without the numbers that would
 * give it away. `used` and `limit` already count what waits, so the month bar ("$2 of $3 used") and every total
 * ("→ $17") are left out, as for a paced borrower. What the open loan can still earn stays. Nothing waiting = unchanged.
 */
export const hideWaitingRaise = (growth: LimitGrowth, waiting: boolean): LimitGrowth =>
   waiting ? { ...growth, budget: null, used: null, usableLimit: null } : growth;
