// Limit Spin: everything the screens SHOW, worked out in one place so the card, the wheel, "Your next loan"
// and the repay page can never disagree (review 2026-11-28). Pure: no React, no network. The server draws
// and applies the spin; nothing here changes a limit.
import { budgetGroupFor, type GrowthRule, growthRuleFor, MIN_CREDIT_LIMIT } from '@/config/creditTiers';

/** The borrower's own growth rule as the app knows it (useLimitCeiling LadderView; kept structural: no hook import here). */
export type LadderRuleView = { mode: 'budget' | 'step'; prior: 'spin' | 'step'; budget?: number | null; budgetLeft?: number | null };

/**
 * The growth rule for ONE loan (or, with no funding time, for a loan taken now): the monthly budget, the
 * first spin ladder, or the +$10 step. Unknown ladder = the +$10 step (callers also hold back rule-specific
 * words until the ceiling has loaded).
 */
export const ruleForLoan = (
   ladder: LadderRuleView | null | undefined,
   fundedAt?: string | number | Date | null,
   now: number = Date.now()
): GrowthRule => {
   if (!ladder) return 'step';
   const funded = parseServerTime(fundedAt);
   return growthRuleFor({ mode: ladder.mode, oldRule: ladder.prior }, Number.isFinite(funded) ? funded : null, now);
};

/** The server opens spins on Manila time (app_private.unlock_limit_spins), so every spin date shows in it. */
export const SPIN_ZONE = 'Asia/Manila';
/** Spins open from 8:00 AM to 9:00 PM Manila, every 10 minutes. */
const WINDOW_START_MIN = 8 * 60;
const WINDOW_END_MIN = 21 * 60;
/** The first spin ladder's draw (loans funded before the switch): at least +$2, at most +$5 (creditTiers LIMIT_SPIN_ODDS). */
const SPIN_MIN = 2;
const SPIN_MAX = 5;
/** Used only when the borrower's own ceiling isn't known. */
const FALLBACK_TOP = 35;

type Locale = 'en' | 'fil';
const lang = (locale?: string): Locale => (locale === 'fil' ? 'fil' : 'en');

// ── The saved spin row → what the wheel shows ──

export type SpinView = {
   /** False = nothing to show (bad row, or no raise): don't render a wheel. */
   show: boolean;
   fromLimit: number;
   toLimit: number;
   /** What the wheel lands on. */
   amount: number;
   /** Shark Chomp's bonus on top (already inside toLimit). */
   bonus: number;
};

export const getSpinView = (
   row: { from_limit?: unknown; to_limit?: unknown; bonus?: unknown; kind?: unknown } | null | undefined
): SpinView => {
   const none: SpinView = { show: false, fromLimit: 0, toLimit: 0, amount: 0, bonus: 0 };
   if (!row || row.from_limit == null || row.to_limit == null) return none;
   const fromLimit = Number(row.from_limit);
   const toLimit = Number(row.to_limit);
   if (!Number.isFinite(fromLimit) || !Number.isFinite(toLimit)) return none;
   const raise = toLimit - fromLimit;
   if (!(raise > 0)) return none;
   const rawBonus = Number(row.bonus ?? 0);
   const bonus = Math.min(Number.isFinite(rawBonus) && rawBonus > 0 ? rawBonus : 0, raise);
   return { show: true, fromLimit, toLimit, amount: raise - bonus, bonus };
};

/**
 * Which slices the wheel may stop on for this amount. When no slice has that number (a +$1 just under the
 * ceiling), it stops on a +$2 slice and that slice is relabelled, so the wheel and the "+$1" always agree.
 * `top`: a 2nd-half repayment won the whole month: the wheel stops on its top (last) slice, relabelled when
 * what was left of the month is less than the slice says.
 */
export const pickLandingSlices = (
   sliceValues: ReadonlyArray<number | 'again'>,
   amount: number,
   opts: { top?: boolean } = {}
): { indexes: number[]; relabel: number | null } => {
   if (opts.top) {
      const top = sliceValues.length - 1;
      if (top >= 0 && sliceValues[top] !== 'again') return { indexes: [top], relabel: sliceValues[top] === amount ? null : amount };
   }
   const exact = sliceValues.flatMap((value, index) => (value === amount ? [index] : []));
   if (exact.length) return { indexes: exact, relabel: null };
   const twos = sliceValues.flatMap((value, index) => (value === SPIN_MIN ? [index] : []));
   const firstNumber = sliceValues.findIndex((value) => value !== 'again');
   return { indexes: twos.length ? twos : [Math.max(firstNumber, 0)], relabel: amount };
};

/** The saved spin row's kind: 'early' / 'full' = a monthly-budget spin; anything else = the first spin ladder. */
export const spinRowKind = (row: { kind?: unknown } | null | undefined): 'early' | 'full' | 'spin' =>
   row?.kind === 'early' || row?.kind === 'full' ? row.kind : 'spin';

// ── What a spin can add, given the room left under the borrower's ceiling ──

export type SpinOffer = {
   /** False = a spin can't raise this limit (at or above the ceiling). */
   canSpin: boolean;
   min: number;
   max: number;
   /** The sure next limit (limit + min). */
   nextLimit: number;
   /** More than the sure amount is possible: show "$17+" / "$17 or more". */
   more: boolean;
};

export const getSpinOffer = (limit: number, ceiling: number | null | undefined): SpinOffer => {
   const room = ceiling && Number.isFinite(ceiling) && ceiling > 0 ? ceiling - limit : SPIN_MAX;
   if (!(room > 0)) return { canSpin: false, min: 0, max: 0, nextLimit: limit, more: false };
   const min = Math.min(SPIN_MIN, room);
   const max = Math.min(SPIN_MAX, room);
   return { canSpin: true, min, max, nextLimit: limit + min, more: max > min };
};

/** "+$2 to +$5", "+$2 to +$4", "+$2", "+$1": only what can really happen. */
export const spinRangeLabel = (offer: SpinOffer, locale?: string): string =>
   offer.max > offer.min ? `+$${offer.min} ${lang(locale) === 'fil' ? 'hanggang' : 'to'} +$${offer.max}` : `+$${offer.min}`;

/** The next limit as a number people can trust: "$17+" while more is possible, "$35" when capped. */
export const spinNextLabel = (offer: SpinOffer): string => `$${offer.nextLimit}${offer.more ? '+' : ''}`;

/** Repay page chip: "Next loan: $17 or more" / "Next loan: $35". */
export const spinNextLoanLine = (offer: SpinOffer, locale?: string): string =>
   lang(locale) === 'fil'
      ? `Susunod na loan: $${offer.nextLimit}${offer.more ? ' o higit pa' : ''}`
      : `Next loan: $${offer.nextLimit}${offer.more ? ' or more' : ''}`;

// ── Badges: the top is the borrower's OWN ceiling ──

type Badge = { at: number; icon: string; en: string; fil: string };
const CLUBS: readonly Badge[] = [
   { at: 30, icon: '🥇', en: '$30 club', fil: '$30 club' },
   { at: 25, icon: '🥈', en: '$25 club', fil: '$25 club' },
   { at: 20, icon: '🥉', en: '$20 club', fil: '$20 club' }
];
const ON_TIME: Badge = { at: 0, icon: '✅', en: 'On-time payer', fil: 'On-time na nagbayad' };

const topOf = (ceiling: number | null | undefined) => (ceiling && Number.isFinite(ceiling) && ceiling > 0 ? ceiling : FALLBACK_TOP);
/** Highest first: their top, then the clubs below it. */
const milestonesFor = (ceiling: number | null | undefined): Badge[] => {
   const top = topOf(ceiling);
   return [{ at: top, icon: '🏆', en: 'Top of the ladder', fil: 'Tuktok ng hagdan' }, ...CLUBS.filter((club) => club.at < top)];
};

/** The badge this spin earned: a line they just crossed, else "On-time payer". */
export const spinBadge = (fromLimit: number, toLimit: number, ceiling?: number | null): Badge =>
   milestonesFor(ceiling).find((m) => fromLimit < m.at && toLimit >= m.at) ?? ON_TIME;

/** The next badge to aim for and how far along they are. Null at their top: nothing left to win. */
export const nextBadge = (toLimit: number, ceiling?: number | null): (Badge & { progress: number }) | null => {
   const milestones = milestonesFor(ceiling);
   const next = [...milestones].reverse().find((m) => m.at > toLimit);
   if (!next) return null;
   // The bar starts at the lowest limit anyone can hold ($10): a $10 → $11 spin must not read as "below zero".
   const base = milestones.find((m) => m.at <= toLimit)?.at ?? Math.min(MIN_CREDIT_LIMIT, toLimit);
   return { ...next, progress: Math.max(0.04, Math.min(1, (toLimit - base) / (next.at - base))) };
};

// ── Server times ──

/**
 * A server timestamp → ms, NaN when it can't be read. Postgres sends microseconds
 * ("2026-12-01T03:04:05.123456+00:00"), which old WebKit (cheap phones, the Facebook in-app browser) can't
 * parse: trim to milliseconds first. Also accepts "2026-12-01 03:04:05+00" (space, short offset).
 */
export const parseServerTime = (value: string | number | Date | null | undefined): number => {
   if (value == null || value === '') return Number.NaN;
   if (value instanceof Date) return value.getTime();
   if (typeof value === 'number') return Number.isFinite(value) ? value : Number.NaN;
   const text = value
      .trim()
      .replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, '$1T$2')
      .replace(/(\.\d{3})\d+/, '$1')
      // A short "+00" offset after a time (never the day of a date-only "2026-12-01").
      .replace(/(T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?[+-]\d{2})$/, '$1:00');
   const at = Date.parse(text);
   return Number.isFinite(at) ? at : Number.NaN;
};

// ── A spin that is waiting to open ──

const MINUTE = 60_000;
const DAY_MS = 24 * 60 * MINUTE;
/** Manila is UTC+8 all year (no daylight saving): fixed-offset arithmetic, no locale parsing. */
const MANILA_OFFSET_MS = 8 * 60 * MINUTE;

/** Ms since Manila midnight. */
const msIntoManilaDay = (at: number): number => (((at + MANILA_OFFSET_MS) % DAY_MS) + DAY_MS) % DAY_MS;
/** Minutes since Manila midnight (0…1439). */
const manilaMinutes = (at: number): number => Math.floor(msIntoManilaDay(at) / MINUTE);

/** Spins open 8:00 AM to 9:00 PM Manila (the 21:00 run counts: 21:00:00–21:00:59). */
export const isSpinWindowOpen = (now: number): boolean => {
   const minutes = manilaMinutes(now);
   return minutes >= WINDOW_START_MIN && minutes <= WINDOW_END_MIN;
};

/**
 * When a spin really opens: the server job runs 08:00–21:00 Manila, so an unlock time after 21:00:59 (or
 * before 08:00) opens at 08:00 on the next open morning. NaN stays NaN.
 */
export const spinOpensAt = (unlocksAt: number): number => {
   if (!Number.isFinite(unlocksAt)) return Number.NaN;
   const minutes = manilaMinutes(unlocksAt);
   if (minutes >= WINDOW_START_MIN && minutes <= WINDOW_END_MIN) return unlocksAt;
   // Manila midnight of that day, as a real instant; then 08:00 that day (early morning) or the next (late night).
   const midnight = unlocksAt - msIntoManilaDay(unlocksAt);
   return midnight + (minutes < WINDOW_START_MIN ? 0 : DAY_MS) + WINDOW_START_MIN * MINUTE;
};

export type SpinWaitState = 'countdown' | 'opens8' | 'almost';

/** Before its day: a date. Past it at night: "opens at 8 AM". Past it in the day: "almost ready". */
export const getSpinWaitState = (unlocksAt: number, now: number): SpinWaitState =>
   !Number.isFinite(unlocksAt) || unlocksAt > now ? 'countdown' : isSpinWindowOpen(now) ? 'almost' : 'opens8';

/** At most this many server checks per card mount; then it waits for a remount (review 2026-11-29). */
export const MAX_SPIN_POLLS = 30;

/**
 * Check the server again (every minute) only when ALL hold: the spin is due within 10 minutes or already due,
 * the server's window is open, the page is visible, the wheel isn't already showing, and the card hasn't used
 * up its checks. Never all night, never forever.
 */
export const shouldPollSpin = ({
   unlocksAt,
   now,
   visible,
   wheelShown,
   polls
}: {
   unlocksAt: number;
   now: number;
   visible: boolean;
   wheelShown: boolean;
   /** Checks already made since the card mounted. */
   polls: number;
}): boolean =>
   Number.isFinite(unlocksAt) &&
   unlocksAt - now <= 10 * MINUTE &&
   isSpinWindowOpen(now) &&
   visible &&
   !wheelShown &&
   polls < MAX_SPIN_POLLS;

/** "Thu, Dec 4", always on Manila's calendar, for the day the spin really opens. '' when the date can't be read. */
export const spinUnlockLabel = (at: string | number | Date): string => {
   const opens = spinOpensAt(parseServerTime(at));
   if (!Number.isFinite(opens)) return '';
   return new Date(opens).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: SPIN_ZONE });
};

/**
 * Repay page "🎡 Paying earns a spin. It unlocks …": the date the server gave (public.my_spin_opens_if_paid,
 * which spaces spins 3 days apart), moved to when the spin really opens, only while that is still ahead.
 * Loading, a failed read (the function may not exist yet), null or a bad value: no date. Already open: no date.
 */
export const repaySpinUnlockDate = (opensAt: string | null | undefined, failed: boolean, now: number): Date | null => {
   if (failed || !opensAt) return null;
   const at = spinOpensAt(parseServerTime(opensAt));
   return Number.isFinite(at) && at > now ? new Date(at) : null;
};

/**
 * Repay page: show "Paying earns a spin" only when we know their rule (ceiling loaded), this payment levels
 * them up on a spin loan, AND a spin can still raise their limit (room under the ceiling), like the reward chip.
 */
export const showRepaySpinNote = ({
   ceilingKnown,
   clearsLoan,
   shouldLevelUp,
   earnsSpin,
   funded,
   limit,
   ceiling
}: {
   ceilingKnown: boolean;
   clearsLoan: boolean;
   shouldLevelUp: boolean;
   earnsSpin: boolean;
   funded: boolean;
   limit: number;
   ceiling: number | null | undefined;
}): boolean => ceilingKnown && clearsLoan && shouldLevelUp && earnsSpin && funded && getSpinOffer(limit, ceiling).canSpin;

// ── The card: what to render ──

export type SpinPromptState = 'loading' | 'wheel' | 'countdown' | 'fallback';

/**
 * LimitSpinPrompt's state. Still loading: nothing (no flicker). A spin to watch: the wheel. A spin waiting:
 * the countdown. Finished with nothing to show, or a read failed with nothing cached: the fallback (the paid
 * screen's "New limit" row), so that screen never ends up showing neither. The fallback needs FRESH answers
 * (read since this card mounted): a "nothing" cached by the dashboard minutes ago must not flash "New limit"
 * on the paid screen before the just-drawn spin arrives.
 */
export const getSpinPromptState = ({
   spin,
   spinFailed,
   spinFresh = true,
   spinShows,
   next,
   nextFailed,
   nextFresh = true
}: {
   /** The unseen-spin read: undefined = not answered yet. */
   spin: unknown;
   spinFailed: boolean;
   /** Answered (or failed) since the card mounted (react-query isFetchedAfterMount). */
   spinFresh?: boolean;
   /** A spin to watch (getSpinView().show, and not hidden for this session). */
   spinShows: boolean;
   /** The next-spin read: undefined = not answered yet. */
   next: unknown;
   nextFailed: boolean;
   nextFresh?: boolean;
}): SpinPromptState => {
   const fallback = (fresh: boolean): SpinPromptState => (fresh ? 'fallback' : 'loading');
   if (spin === undefined) return spinFailed ? fallback(spinFresh) : 'loading';
   if (spinShows) return 'wheel';
   if (next === undefined) return nextFailed ? fallback(spinFresh && nextFresh) : 'loading';
   return next ? 'countdown' : fallback(spinFresh && nextFresh);
};

/**
 * After a tap on a result button, and the result could (not) be saved. First failure: say so and let them tap
 * again. Second failure in a row: stop trying, hide the card for this session and carry on.
 */
export const afterSpinSave = (
   saved: boolean,
   failuresBefore: number
): { failures: number; proceed: boolean; showError: boolean; hide: boolean } => {
   if (saved) return { failures: 0, proceed: true, showError: false, hide: false };
   const failures = failuresBefore + 1;
   return failures >= 2
      ? { failures, proceed: true, showError: false, hide: true }
      : { failures, proceed: false, showError: true, hide: false };
};

/**
 * The result screen's badge, bar and button. Until their own ceiling is known, the neutral result only: the
 * on-time badge or a club line just crossed, no "Top of the ladder", no bar, no "win +$1" (it may not be theirs).
 */
export const getSpinResultView = ({
   fromLimit,
   toLimit,
   ceiling,
   ceilingKnown,
   sharkOffer = true
}: {
   fromLimit: number;
   toLimit: number;
   ceiling: number | null | undefined;
   ceilingKnown: boolean;
   /** False on a monthly budget: Shark Chomp's +$1 counts inside the month, so "win +$1" can't be promised. */
   sharkOffer?: boolean;
}): { badge: Badge; upNext: (Badge & { progress: number }) | null; showTop: boolean; offerPlay: boolean } => {
   if (!ceilingKnown) {
      const badge = CLUBS.find((m) => fromLimit < m.at && toLimit >= m.at) ?? ON_TIME;
      return { badge, upNext: null, showTop: false, offerPlay: false };
   }
   const upNext = nextBadge(toLimit, ceiling);
   return { badge: spinBadge(fromLimit, toLimit, ceiling), upNext, showTop: !upNext, offerPlay: Boolean(upNext) && sharkOffer };
};

export const SPIN_WAIT_COPY = {
   en: {
      unlocks: 'Your spin unlocks',
      unlocksSoon: 'Your spin unlocks soon',
      almost: 'Your spin is almost ready',
      opens8: 'Your spin opens at 8 AM',
      chomp: 'Beat level 3 of Shark Chomp: +$1 on your spin 🦈',
      chompPlain: 'Waiting? Play Shark Chomp 🦈'
   },
   fil: {
      unlocks: 'Magbubukas ang spin mo sa',
      unlocksSoon: 'Malapit nang magbukas ang spin mo',
      almost: 'Malapit nang maging ready ang spin mo',
      opens8: 'Magbubukas ang spin mo ng 8 AM',
      chomp: 'Talunin ang level 3 ng Shark Chomp: +$1 sa spin mo 🦈',
      chompPlain: 'Naghihintay? Laruin ang Shark Chomp 🦈'
   }
} as const;

// ── The monthly budget (creditTiers LADDER_GROUPS, mode 'budget') ──
// What the screens may say to a borrower whose limit grows by a monthly budget. Their own rule only: the
// amounts come from THEIR budget, the room under THEIR ceiling, and what is left of THEIR month. When what is
// left isn't known, no number is promised.

export type BudgetOffer = {
   /** False = this loan can't raise the limit right now (at their top, or the month's growth is used up). */
   canGrow: boolean;
   /** 'used' = the month's growth is used up (not the top). */
   why: 'ok' | 'top' | 'used';
   /** Paid now, is it the loan's 2nd half (the full raise) or earlier (a small spin)? */
   phase: 'early' | 'full';
   /** We know what is left of the month: the numbers below are real. */
   known: boolean;
   /** What paying NOW adds: the least and the most. Equal in the 2nd half. */
   min: number;
   max: number;
   /** What paying from the 2nd half adds (the whole rest of the month). 0 when not known. */
   full: number;
};

export const getBudgetOffer = ({
   limit,
   ceiling,
   budget,
   budgetLeft,
   secondHalf
}: {
   limit: number;
   ceiling: number | null | undefined;
   /** Their monthly budget (useLimitCeiling). */
   budget: number | null | undefined;
   /** What is left of it; null = not known. */
   budgetLeft: number | null | undefined;
   /** Paying now is in the loan's 2nd half. */
   secondHalf: boolean;
}): BudgetOffer => {
   const phase = secondHalf ? 'full' : 'early';
   const none = (why: BudgetOffer['why']): BudgetOffer => ({ canGrow: false, why, phase, known: true, min: 0, max: 0, full: 0 });
   const group = budgetGroupFor(budget);
   const room = ceiling && Number.isFinite(ceiling) && ceiling > 0 ? Math.floor(ceiling) - limit : Number.POSITIVE_INFINITY;
   if (!(room > 0)) return none('top');
   if (!group || budgetLeft == null || !Number.isFinite(budgetLeft)) {
      // Not known: it can grow (there is room), but by how much is the server's to say.
      return { canGrow: true, why: 'ok', phase, known: false, min: 0, max: 0, full: 0 };
   }
   const cap = Math.floor(Math.min(budgetLeft, room));
   if (!(cap > 0)) return none('used');
   if (secondHalf) return { canGrow: true, why: 'ok', phase, known: true, min: cap, max: cap, full: cap };
   const draws = (group.earlyOdds ?? []).map((odd) => Math.min(odd.amount, cap));
   return { canGrow: true, why: 'ok', phase, known: true, min: Math.min(...draws), max: Math.max(...draws), full: cap };
};

/** Chip: "Spin: +$1 or +$2" / "Spin: +$1" before the 2nd half; "Pay now: +$5 this month" from it. No number when not known. */
export const budgetChipLabel = (offer: BudgetOffer, locale?: string): string => {
   const fil = lang(locale) === 'fil';
   if (!offer.known) return fil ? 'Mag-spin para tumaas ang limit' : 'Spin to grow your limit';
   if (offer.phase === 'full') return fil ? `Magbayad na: +$${offer.full} ngayong buwan` : `Pay now: +$${offer.full} this month`;
   return offer.max > offer.min ? `Spin: +$${offer.min} ${fil ? 'o' : 'or'} +$${offer.max}` : `Spin: +$${offer.min}`;
};

/** Under the dates: "Pay any time. Pay from Dec 25 for the full +$5." (no number when not known). */
export const budgetAdviceLine = (offer: BudgetOffer, fromLabel: string, locale?: string): string => {
   const fil = lang(locale) === 'fil';
   if (offer.phase === 'full') {
      if (!offer.known) return fil ? 'Magbayad na: ito ang pinakamagandang araw mo.' : 'Pay now: these are your best days.';
      return fil ? `Magbayad na para sa +$${offer.full} ngayong buwan.` : `Pay now for +$${offer.full} this month.`;
   }
   if (!offer.known || !(offer.full > offer.max)) {
      return fil ? `Puwede kang magbayad anumang oras. Pinakamaganda mula ${fromLabel}.` : `Pay any time. Best from ${fromLabel}.`;
   }
   return fil
      ? `Puwede kang magbayad anumang oras. Magbayad mula ${fromLabel} para sa buong +$${offer.full}.`
      : `Pay any time. Pay from ${fromLabel} for the full +$${offer.full}.`;
};

/**
 * Repay page chip: "Next loan: $16 or more" / "Next loan: $20". Null when it can't grow or what is left of the
 * month isn't known: the page then makes no promise about the next limit.
 */
export const budgetNextLoanLine = (limit: number, offer: BudgetOffer, locale?: string): string | null => {
   const fil = lang(locale) === 'fil';
   if (!offer.known || !offer.canGrow) return null;
   const next = limit + offer.min;
   const more = offer.max > offer.min;
   return fil ? `Susunod na loan: $${next}${more ? ' o higit pa' : ''}` : `Next loan: $${next}${more ? ' or more' : ''}`;
};

/** The big number on "Your next loan": "$16+" while more is possible, "$20" when exact; null when not known. */
export const budgetNextLabel = (limit: number, offer: BudgetOffer): string | null =>
   offer.known && offer.canGrow ? `$${limit + offer.min}${offer.max > offer.min ? '+' : ''}` : null;

/**
 * The wheel's eight slices for a monthly budget, in the order they sit on the wheel. It is only a picture:
 * the server decides the amount, and the wheel lands on a slice with that number (a 2nd-half repayment that
 * won the whole month lands on the top slice). Null for a budget we don't know.
 */
export const budgetWheelSlices = (budget: number | null | undefined): Array<number | 'again'> | null => {
   const group = budgetGroupFor(budget);
   if (!group?.budget) return null;
   const top = group.budget;
   // The biggest early draw sits between the +$1s; the top slice is the whole month.
   const second = Math.max(...(group.earlyOdds ?? []).map((odd) => odd.amount), 2);
   return [1, 1, second, 1, 'again', 1, second === top ? 1 : second, top];
};

/**
 * Preview pages only (?mode=budget&budget=5&left=3, or ?prior=spin for the first spin ladder): a made-up
 * growth rule for the sample dashboard. Null = the +$10 steps. Never used with a real borrower.
 */
export const previewLadder = (params: { get: (key: string) => string | null }): LadderRuleView | null => {
   const prior = params.get('prior') === 'spin' ? 'spin' : 'step';
   if (params.get('mode') === 'budget') {
      const budget = budgetGroupFor(Number(params.get('budget')))?.budget ?? 5;
      const left = params.get('left');
      return {
         mode: 'budget',
         prior,
         budget,
         budgetLeft: left === null || left === '' ? budget : Math.max(0, Math.min(Number(left) || 0, budget))
      };
   }
   return prior === 'spin' ? { mode: 'step', prior, budget: null, budgetLeft: null } : null;
};
