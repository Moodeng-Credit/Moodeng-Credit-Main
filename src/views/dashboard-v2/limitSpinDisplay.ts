// Limit Spin: everything the screens SHOW, worked out in one place so the card, the wheel, "Your next loan"
// and the repay page can never disagree (review 2026-11-28). Pure: no React, no network. The server draws
// and applies the spin; nothing here changes a limit.
import { EARLY_MIN_DAYS, type GrowthRule, growthRuleFor, LADDER5_FROM, MIN_CREDIT_LIMIT } from '@/config/creditTiers';
import { isRaiseAmountHidden } from '@/lib/raiseAmountHidden';

/**
 * The borrower's own growth rule as the app knows it (useLimitCeiling LadderView; kept structural: no hook
 * import here). mode 'budget' = their rule since the switch (creditTiers LADDER5_FROM): a loan held into its
 * 2nd half and paid on time adds up to `step`; paid earlier, `earlyDays` or more after funding, one spin for
 * one of `prizes`; sooner, nothing; never more than `budget` in 30 days.
 */
export type LadderRuleView = {
   mode: 'budget' | 'step';
   prior: 'spin' | 'step';
   budget?: number | null;
   budgetLeft?: number | null;
   step?: number | null;
   prizes?: readonly number[] | null;
   earlyDays?: number | null;
};

/**
 * The growth rule for ONE loan (or, with no funding time, for a loan taken now): 'budget' (their rule since
 * the switch, see LadderRuleView), the first spin ladder, or the +$10 step. Unknown ladder = the +$10 step
 * (callers also hold back rule-specific words until the ceiling has loaded).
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
   /** False = nothing to show (bad row, or an old spin closed with no raise): don't render a wheel. */
   show: boolean;
   fromLimit: number;
   toLimit: number;
   /** What the wheel lands on. 0 when `lost`. */
   amount: number;
   /** Shark Chomp's bonus on top (already inside toLimit). */
   bonus: number;
   /** The spin was drawn and landed on nothing ("Try again next time"): the wheel still turns. */
   lost: boolean;
};

export const getSpinView = (
   row: { from_limit?: unknown; to_limit?: unknown; bonus?: unknown; kind?: unknown; drawn?: unknown } | null | undefined
): SpinView => {
   const none: SpinView = { show: false, fromLimit: 0, toLimit: 0, amount: 0, bonus: 0, lost: false };
   if (!row || row.from_limit == null || row.to_limit == null) return none;
   const fromLimit = Number(row.from_limit);
   const toLimit = Number(row.to_limit);
   if (!Number.isFinite(fromLimit) || !Number.isFinite(toLimit)) return none;
   const raise = toLimit - fromLimit;
   // A lost spin is its own row: an early-repayment spin the server drew as exactly 0, with nothing added.
   // (A spin that drew something and was later closed with no raise is not a loss to show: nothing, as before.)
   if (raise === 0 && row.kind === 'early' && row.drawn != null && row.drawn !== '' && Number(row.drawn) === 0) {
      return { show: true, fromLimit, toLimit, amount: 0, bonus: 0, lost: true };
   }
   if (!(raise > 0)) return none;
   const rawBonus = Number(row.bonus ?? 0);
   const bonus = Math.min(Number.isFinite(rawBonus) && rawBonus > 0 ? rawBonus : 0, raise);
   return { show: true, fromLimit, toLimit, amount: raise - bonus, bonus, lost: false };
};

/**
 * Which slices the wheel may stop on for this amount. When no slice has that number (a +$1 just under the
 * ceiling), it stops on a +$2 slice (else the first number slice) and that slice is relabelled, so the wheel
 * and the "+$1" always agree. A lost spin (amount 0) stops on a "try again" slice, never on a number.
 */
export const pickLandingSlices = (
   sliceValues: ReadonlyArray<number | 'again'>,
   amount: number
): { indexes: number[]; relabel: number | null } => {
   if (!(amount > 0)) {
      return { indexes: sliceValues.flatMap((value, index) => (value === 'again' ? [index] : [])), relabel: null };
   }
   const exact = sliceValues.flatMap((value, index) => (value === amount ? [index] : []));
   if (exact.length) return { indexes: exact, relabel: null };
   const twos = sliceValues.flatMap((value, index) => (value === SPIN_MIN ? [index] : []));
   const firstNumber = sliceValues.findIndex((value) => value !== 'again');
   return { indexes: twos.length ? twos : [Math.max(firstNumber, 0)], relabel: amount };
};

/** The saved spin row's kind: 'early' (or 'full', never written any more) = a spin of their rule since the switch; anything else = the first spin ladder. */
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

/** Repay page chip: "Next loan: $17 or more" / "Next loan: $35". raise_amount_hidden: the spin, not the number. */
export const spinNextLoanLine = (offer: SpinOffer, locale?: string, hideAmount: boolean = isRaiseAmountHidden()): string => {
   if (hideAmount) {
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-17)
      return lang(locale) === 'fil' ? 'May spin ka kapag nagbayad ka ngayon 🎡' : 'Paying now earns a spin 🎡';
   }
   return lang(locale) === 'fil'
      ? `Susunod na loan: $${offer.nextLimit}${offer.more ? ' o higit pa' : ''}`
      : `Next loan: $${offer.nextLimit}${offer.more ? ' or more' : ''}`;
};

/** raise_amount_hidden, Repay page chip when paying NOW grows the limit: that it grows, not the number. */
export const growsNowLine = (locale?: string): string =>
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
   lang(locale) === 'fil' ? 'Lalaki ang limit mo kapag nagbayad ka ngayon' : 'Paying now grows your limit';

// ── Badges: the top is the borrower's OWN ceiling ──

type Badge = { at: number; icon: string; en: string; fil: string };
const CLUBS: readonly Badge[] = [
   { at: 30, icon: '🥇', en: '$30 club', fil: '$30 club' },
   { at: 25, icon: '🥈', en: '$25 club', fil: '$25 club' },
   { at: 20, icon: '🥉', en: '$20 club', fil: '$20 club' }
];
/** raise_amount_hidden: a club just reached, without its amount (the club names are dollar limits). */
// NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
const HIDDEN_CLUB = { en: 'New milestone', fil: 'Bagong milestone' };
const ON_TIME: Badge = { at: 0, icon: '✅', en: 'On-time payer', fil: 'On-time magbayad' };

const topOf = (ceiling: number | null | undefined) => (ceiling && Number.isFinite(ceiling) && ceiling > 0 ? ceiling : FALLBACK_TOP);
/** Highest first: their top, then the clubs below it. */
const milestonesFor = (ceiling: number | null | undefined): Badge[] => {
   const top = topOf(ceiling);
   return [{ at: top, icon: '🏆', en: 'Top of the ladder', fil: 'Pinakatuktok' }, ...CLUBS.filter((club) => club.at < top)];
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

/** A date is not a text the page translator can look up, so these languages get theirs written in the language itself. */
const DAY_LOCALE: Record<string, string> = { id: 'id-ID', th: 'th-TH', vi: 'vi-VN' };
/** How a date inside a sentence is written: Bahasa, Thai and Vietnamese in their own words, everyone else "Dec 25". */
export const sentenceDateLocale = (locale?: string): string => DAY_LOCALE[locale ?? ''] ?? 'en-US';
/** "Thu, Dec 4", always on Manila's calendar, for the day the spin really opens. '' when the date can't be read. */
export const spinUnlockLabel = (at: string | number | Date, locale?: string): string => {
   const opens = spinOpensAt(parseServerTime(at));
   if (!Number.isFinite(opens)) return '';
   return new Date(opens).toLocaleDateString(sentenceDateLocale(locale), {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: SPIN_ZONE
   });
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
 * `hideAmount` (raise_amount_hidden): no bar to the next amount and no dollar club name; everything else the same.
 */
export const getSpinResultView = ({
   fromLimit,
   toLimit,
   ceiling,
   ceilingKnown,
   sharkOffer = true,
   hideAmount = isRaiseAmountHidden()
}: {
   fromLimit: number;
   toLimit: number;
   ceiling: number | null | undefined;
   ceilingKnown: boolean;
   /** False on their rule since the switch: no "win +$1 for your next spin" (that bonus is gone there). */
   sharkOffer?: boolean;
   hideAmount?: boolean;
}): { badge: Badge; upNext: (Badge & { progress: number }) | null; showTop: boolean; offerPlay: boolean } => {
   const named = (badge: Badge): Badge => (hideAmount && CLUBS.includes(badge) ? { ...badge, ...HIDDEN_CLUB } : badge);
   if (!ceilingKnown) {
      const badge = named(CLUBS.find((m) => fromLimit < m.at && toLimit >= m.at) ?? ON_TIME);
      return { badge, upNext: null, showTop: false, offerPlay: false };
   }
   const upNext = nextBadge(toLimit, ceiling);
   return {
      badge: named(spinBadge(fromLimit, toLimit, ceiling)),
      upNext: hideAmount ? null : upNext,
      showTop: !upNext,
      offerPlay: Boolean(upNext) && sharkOffer
   };
};

export const SPIN_WAIT_COPY = {
   en: {
      unlocks: 'Your spin unlocks',
      unlocksSoon: 'Your spin unlocks soon',
      almost: 'Your spin is almost ready',
      opens8: 'Your spin opens at 8 AM',
      chomp: 'Beat level 3 of Shark Chomp: +$1 on your spin 🦈',
      hChomp: 'Beat level 3 of Shark Chomp: a bonus on your spin 🦈',
      chompPlain: 'Waiting? Play Shark Chomp 🦈'
   },
   fil: {
      unlocks: 'Magbubukas ang spin mo sa',
      unlocksSoon: 'Malapit nang magbukas ang spin mo',
      almost: 'Malapit nang maging ready ang spin mo',
      opens8: 'Magbubukas ang spin mo sa 8 AM',
      chomp: 'Talunin ang level 3 ng Shark Chomp: +$1 sa spin mo 🦈',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-22)
      hChomp: 'Talunin ang level 3 ng Shark Chomp: may bonus sa spin mo 🦈',
      chompPlain: 'Naghihintay? Laruin ang Shark Chomp 🦈'
   }
} as const;

// ── Their rule since the switch (LadderRuleView mode 'budget') ──
// What the screens may say to a borrower on it. Their own rule only: every amount comes from THEIR step, the
// room under THEIR ceiling and what is left of THEIR month. When any of those isn't known, no number is
// promised. Never a prize amount in a sentence: the wheel shows its own slices and nothing else does.

/**
 * Where paying NOW falls for one loan:
 *   too_early  sooner than `earlyDays` after funding: nothing is earned
 *   early      later than that, but before the days that grow the limit: one spin
 *   full       in its 2nd half (and past the first `earlyDays`), on time: the limit grows
 *   late       past the due day: nothing
 */
export type TierPhase = 'too_early' | 'early' | 'full' | 'late';

/** When a loan funded at `fundedAt` starts to earn anything (a spin): `earlyDays` after funding. NaN when unreadable. */
export const tierEarnsFrom = (fundedAt: string | number | Date | null | undefined, earlyDays?: number | null): number => {
   const days = earlyDays && Number.isFinite(earlyDays) && earlyDays > EARLY_MIN_DAYS ? earlyDays : EARLY_MIN_DAYS;
   return parseServerTime(fundedAt) + days * DAY_MS;
};

export const tierPhaseAt = ({
   now,
   earnsFrom,
   growsFrom,
   deadline
}: {
   now: number;
   /** tierEarnsFrom. */
   earnsFrom: number;
   /** The start of the loan's 2nd half, never before `earnsFrom`. */
   growsFrom: number;
   /** The end of the due day. */
   deadline: number;
}): TierPhase => {
   // A date that can't be read promises nothing.
   if (![now, earnsFrom, growsFrom, deadline].every(Number.isFinite) || now >= deadline) return 'late';
   if (now < earnsFrom) return 'too_early';
   return now >= growsFrom ? 'full' : 'early';
};

export type TierOffer = {
   /** False = a loan can't raise the limit right now (at their top, or the month's growth is used up). */
   canGrow: boolean;
   /** 'used' = the month's growth is used up (not the top). */
   why: 'ok' | 'top' | 'used';
   phase: TierPhase;
   /** We know their step and what is left of the month: `full` is real. */
   known: boolean;
   /** What a held, on-time repayment adds: their step, cut to the month and to their ceiling. 0 when not known. */
   full: number;
};

export const getTierOffer = ({
   limit,
   ceiling,
   budget,
   budgetLeft,
   step,
   phase
}: {
   limit: number;
   ceiling: number | null | undefined;
   /** Their monthly cap (useLimitCeiling). */
   budget: number | null | undefined;
   /** What is left of it; null = not known. */
   budgetLeft: number | null | undefined;
   /** The most one held, on-time repayment adds; null = not known. */
   step: number | null | undefined;
   phase: TierPhase;
}): TierOffer => {
   const none = (why: TierOffer['why']): TierOffer => ({ canGrow: false, why, phase, known: true, full: 0 });
   const room = ceiling && Number.isFinite(ceiling) && ceiling > 0 ? Math.floor(ceiling) - limit : Number.POSITIVE_INFINITY;
   if (!(room > 0)) return none('top');
   const known =
      [budget, budgetLeft, step].every((value) => value != null && Number.isFinite(value)) && (budget ?? 0) > 0 && (step ?? 0) > 0;
   if (!known) {
      // Not known: it can grow (there is room), but by how much is the server's to say.
      return { canGrow: true, why: 'ok', phase, known: false, full: 0 };
   }
   const cap = Math.floor(Math.min(budgetLeft as number, room));
   if (!(cap > 0)) return none('used');
   return { canGrow: true, why: 'ok', phase, known: true, full: Math.min(Math.floor(step as number), cap) };
};

/**
 * A loan funded BEFORE the switch keeps the rule it was funded under (the +$10 step, or the first spin
 * ladder). But when its raise is written after the switch to a borrower who is on the rule since the switch,
 * the server cuts it to what is left of their month and to one step of theirs (apply_loan_progression).
 * The most such a raise adds; null = no cut applies. `writtenAt`: when the repayment would count (now for a
 * loan that pays any time; the start of its 2nd half for a +$10 loan still in its first half; with no loan
 * out, LADDER5_FROM: a loan taken in the last days before the switch is repaid after it, so its promise is
 * cut already).
 * Not known (their step or what is left of the month): 0, so no number is promised.
 */
export const oldRuleRaiseCap = (ladder: LadderRuleView | null | undefined, writtenAt: number): number | null => {
   if (!ladder || ladder.mode !== 'budget' || !(writtenAt >= LADDER5_FROM)) return null;
   const { budgetLeft, step } = ladder;
   if (budgetLeft == null || step == null || !Number.isFinite(budgetLeft) || !Number.isFinite(step)) return 0;
   return Math.max(0, Math.min(Math.floor(budgetLeft), Math.floor(step)));
};

/** A next limit under an older rule, cut by oldRuleRaiseCap (never below the limit they have). */
export const capOldRuleNext = (limit: number, next: number, cap: number | null): number =>
   cap === null ? next : Math.max(limit, Math.min(next, limit + cap));

/** A first-spin-ladder offer, cut by oldRuleRaiseCap: nothing left = no spin to promise. */
export const capSpinOffer = (offer: SpinOffer, limit: number, cap: number | null): SpinOffer => {
   if (cap === null || !offer.canSpin) return offer;
   if (!(cap > 0)) return { canSpin: false, min: 0, max: 0, nextLimit: limit, more: false };
   const min = Math.min(offer.min, cap);
   const max = Math.min(offer.max, cap);
   return { canSpin: true, min, max, nextLimit: limit + min, more: max > min };
};

/** The limit a held, on-time repayment leads to. Null when it can't grow or the amount isn't known. */
export const tierNextLimit = (limit: number, offer: TierOffer): number | null =>
   offer.known && offer.canGrow && offer.full > 0 ? limit + offer.full : null;

const TIER_ADVICE_COPY = {
   id: {
      full: 'Bayar sekarang: ini hari-hari terbaikmu.',
      early: (from: string) => `Bayar mulai ${from} supaya limitmu naik. Bayar sekarang: satu putaran, limit belum tentu naik.`,
      tooEarly: (from: string, earns: string) => `Bayar mulai ${from} supaya limitmu naik. Sebelum ${earns}, pembayaran tidak menambah limit.`
   },
   th: {
      full: 'ชำระตอนนี้เลย นี่คือช่วงวันที่ดีที่สุดของคุณ',
      early: (from: string) => `ชำระตั้งแต่ ${from} เพื่อให้วงเงินเพิ่มขึ้น หากชำระตอนนี้ ได้หมุน 1 ครั้ง แต่วงเงินอาจไม่เพิ่ม`,
      tooEarly: (from: string, earns: string) => `ชำระตั้งแต่ ${from} เพื่อให้วงเงินเพิ่มขึ้น หากชำระก่อน ${earns} วงเงินจะไม่เพิ่ม`
   },
   vi: {
      full: 'Trả ngay: đây là những ngày tốt nhất của bạn.',
      early: (from: string) => `Trả từ ${from} để hạn mức tăng. Trả bây giờ: một lượt quay, chưa chắc tăng hạn mức.`,
      tooEarly: (from: string, earns: string) => `Trả từ ${from} để hạn mức tăng. Trả trước ${earns} thì hạn mức không tăng.`
   }
};

/**
 * The one line under the dates. `growsFrom` / `earnsFrom` are short dates ("Dec 25"). Null when late (the
 * screen has its own late line). No amounts: the number is the big one on the card.
 */
export const tierAdviceLine = (phase: TierPhase, dates: { growsFrom: string; earnsFrom: string }, locale?: string): string | null => {
   if (phase === 'late') return null;
   // The dates sit inside the sentence, so the page translator can't match it: these languages have their own words.
   const own = locale === 'id' || locale === 'th' || locale === 'vi' ? TIER_ADVICE_COPY[locale] : null;
   if (own) return phase === 'full' ? own.full : phase === 'early' ? own.early(dates.growsFrom) : own.tooEarly(dates.growsFrom, dates.earnsFrom);
   const fil = lang(locale) === 'fil';
   if (phase === 'full') return fil ? 'Magbayad na: ito ang pinakamagandang araw mo.' : 'Pay now: these are your best days.';
   if (phase === 'early') {
      return fil
         ? `Magbayad mula ${dates.growsFrom} para tumaas ang limit mo. Kung ngayon: isang spin, walang siguradong dagdag.`
         : `Pay from ${dates.growsFrom} to grow your limit. Pay now: one spin, no sure raise.`;
   }
   return fil
      ? `Magbayad mula ${dates.growsFrom} para tumaas ang limit mo. Bago ang ${dates.earnsFrom}, walang dagdag.`
      : `Pay from ${dates.growsFrom} to grow your limit. Before ${dates.earnsFrom}, paying adds nothing.`;
};

/**
 * Repay page chip, only when paying NOW grows the limit and by how much is known: "Next loan: $16".
 * Null otherwise: the page then makes no promise about the next limit.
 */
export const tierNextLoanLine = (
   limit: number,
   offer: TierOffer,
   locale?: string,
   hideAmount: boolean = isRaiseAmountHidden()
): string | null => {
   const next = offer.phase === 'full' ? tierNextLimit(limit, offer) : null;
   if (next === null) return null;
   if (hideAmount) return growsNowLine(locale);
   return lang(locale) === 'fil' ? `Susunod na loan: $${next}` : `Next loan: $${next}`;
};

/**
 * The wheel's eight slices, in the order they sit on the wheel: the prizes the server lists for THIS
 * borrower, and "try again" on every other slice (most spins add nothing, and the picture says so). It is
 * only a picture: the server drew the result. With no list (the answer hasn't loaded) a spin that won shows
 * its own amount; a lost one has no wheel to show (null).
 */
export const tierWheelSlices = (prizes: readonly number[] | null | undefined, amount = 0): Array<number | 'again'> | null => {
   const listed = [...new Set((prizes ?? []).filter((prize) => Number.isFinite(prize) && prize >= 1).map((prize) => Math.floor(prize)))]
      .sort((a, b) => a - b)
      .slice(0, 4);
   const numbers = listed.length ? listed : amount > 0 ? [amount] : [];
   if (!numbers.length) return null;
   return Array.from({ length: 4 }, (_, index) => numbers[index] ?? numbers[0]).flatMap((value) => [value, 'again' as const]);
};

/**
 * A lost spin's words: kind and short. The bar to a sure +$1 is gone (2026-12-06): `bar` is always null, and
 * the server's notches / notches_for / sure_needs_repay are no longer read.
 */
export const getLostSpinView = ({ locale }: { locale?: string }): { title: string; body: string; bar: null } => {
   const fil = lang(locale) === 'fil';
   const title = fil ? 'Subukan ulit sa susunod' : 'Try again next time';
   const body = fil ? 'Walang dagdag ngayon. Salamat sa pagbabayad.' : 'No raise this time. Thank you for paying.';
   return { title, body, bar: null };
};

// ── Earned raises are claimed (public.my_limit_claims / claim_limit_increase) ──
// One sentence and ONE button. Never how much (George, 2026-12-17): they see it when they tap, as their new limit.
export const LIMIT_CLAIM_COPY = {
   en: {
      earned: 'You earned a limit increase',
      claim: 'Claim',
      claiming: 'One moment…',
      newLimit: (limit: number) => `New limit: $${limit}`,
      failed: 'That did not work. Tap again.',
      // The server said "not now" (public.claim_limit_increase "waiting"). Nothing is lost, and it is not an error.
      waitOverdue: 'Your raise waits until your loan is repaid.',
      // No reason is ever given for a hold.
      waitNeutral: 'It is waiting for you.',
      waitRest: 'The rest is waiting for you.',
      // No income proof on file (public.my_limit_claims "proof"): one line and ONE button to /documents.
      proofSend: 'Send your income proof to get it.',
      proofButton: 'Send income proof',
      proofChecking: 'We are reading your income proof. Your raise is waiting.',
      // Three proofs (raise_proof_need three, migration 20261214140000): one line, three buttons, a tick for each one read.
      proofThree: (done: number) => `Send 3 things to get it. ${done} of 3 done.`,
      proofReading: (done: number) => `We are reading what you sent. ${done} of 3 done.`,
      proofDone: 'Done',
      proofItems: {
         payslip: { todo: 'Send payslip', done: 'Payslip' },
         earnings: { todo: 'Send earnings screen', done: 'Earnings screen' },
         history: { todo: 'Send 1 month of GCash history', done: '1 month of GCash history' },
         bill: { todo: 'Photo of electric bill', done: 'Electric bill' }
      },
      // The history they sent is shorter than a month: why there is no tick (under its button).
      historyShort: (days: number) => `You sent ${days} ${days === 1 ? 'day' : 'days'}. We need 1 month.`,
      historyNoDates: 'We could not see a full month. Send 1 month.',
      billTitle: 'Take a photo of your **electric bill**',
      billButton: 'Take photo'
   },
   fil: {
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-17)
      earned: 'May dagdag ka sa credit limit',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-17)
      claim: 'Kunin',
      claiming: 'Sandali lang…',
      newLimit: (limit: number) => `Bagong limit: $${limit}`,
      failed: 'Hindi gumana. I-tap ulit.',
      // NEEDS A NATIVE SPEAKER CHECK (2026-11-30)
      waitOverdue: 'Maghihintay ang dagdag mo hanggang mabayaran ang loan mo.',
      // NEEDS A NATIVE SPEAKER CHECK (2026-11-30)
      waitNeutral: 'Naghihintay ito para sa iyo.',
      // NEEDS A NATIVE SPEAKER CHECK (2026-11-30)
      waitRest: 'Naghihintay pa para sa iyo ang natitira.',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      proofSend: 'I-send ang proof of income mo para makuha ito.',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      proofButton: 'I-send ang proof of income',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      proofChecking: 'Binabasa namin ang proof of income mo. Naghihintay ang dagdag mo.',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      proofThree: (done: number) => `Magpadala ng 3 bagay para makuha ito. ${done} sa 3 ang tapos.`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      proofReading: (done: number) => `Binabasa namin ang ipinadala mo. ${done} sa 3 ang tapos.`,
      proofDone: 'Tapos',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      proofItems: {
         payslip: { todo: 'I-send ang payslip', done: 'Payslip' },
         earnings: { todo: 'I-send ang earnings screen', done: 'Earnings screen' },
         history: { todo: 'I-send ang 1 buwan ng GCash history', done: '1 buwan ng GCash history' },
         bill: { todo: 'Photo ng electric bill', done: 'Electric bill' }
      },
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      historyShort: (days: number) => `${days} araw ang ipinadala mo. Kailangan namin ng 1 buwan.`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      historyNoDates: 'Hindi namin nakita ang buong buwan. Magpadala ng 1 buwan.',
      billTitle: 'Kunan ng photo ang **electric bill** mo',
      billButton: 'Kumuha ng photo'
   }
} as const;

/**
 * public.my_limit_claims → what the card needs. Anything unreadable = nothing waiting (the card stays hidden).
 * `banked`: the borrower's own saved +$1s (a whole number 0–20, for the at-the-top card's Boosts bar);
 * unreadable or missing = 0 (the bar stays hidden). It does not depend on anything waiting to be claimed.
 */
/**
 * `proof` (raise_needs_proof, migration 20261214130000): 'send' = no income proof on file, the raise waits
 * until they send it; 'checking' = a document they sent is being read. Missing = nothing to say (proof is
 * there, the rule is off, or the server does not send it yet).
 */
export type ClaimProofState = 'send' | 'checking';
export const parseClaimProof = (raw: unknown): ClaimProofState | null => (raw === 'send' || raw === 'checking' ? raw : null);
/**
 * The three proofs a raise needs (raise_proof_need three, migration 20261214140000): which ones are on file.
 * `incomeKind` only words the income button. Missing = the server does not ask for three (one button, as before).
 */
export type ClaimProofParts = {
   income: boolean;
   history: boolean;
   bill: boolean;
   incomeKind: 'payslip' | 'earnings';
   /** A history is on file but it is not a month: `days` it covers, or null when no dates could be read. */
   historyShort?: { days: number | null };
};
export const parseClaimProofParts = (raw: unknown): ClaimProofParts | null => {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
   const v = raw as { income?: unknown; history?: unknown; bill?: unknown; income_kind?: unknown; history_sent?: unknown; history_days?: unknown };
   const days = typeof v.history_days === 'number' && Number.isFinite(v.history_days) && v.history_days >= 1 ? Math.round(v.history_days) : null;
   if (typeof v.income !== 'boolean' || typeof v.history !== 'boolean' || typeof v.bill !== 'boolean') return null;
   return {
      income: v.income,
      history: v.history,
      bill: v.bill,
      incomeKind: v.income_kind === 'earnings' ? 'earnings' : 'payslip',
      ...(!v.history && v.history_sent === true ? { historyShort: { days } } : {})
   };
};
export type LimitClaims = { total: number; sureWaiting: boolean; banked?: number; proof?: ClaimProofState; parts?: ClaimProofParts };
export const parseLimitClaims = (raw: unknown): LimitClaims => {
   if (!raw || typeof raw !== 'object') return { total: 0, sureWaiting: false };
   const value = raw as { total?: unknown; items?: unknown; banked?: unknown; proof?: unknown; proof_parts?: unknown };
   const parts = parseClaimProof(value.proof) ? parseClaimProofParts(value.proof_parts) : null;
   const savedRaw = typeof value.banked === 'number' ? value.banked : Number.NaN;
   const banked = Number.isInteger(savedRaw) && savedRaw > 0 ? Math.min(savedRaw, 20) : 0;
   const withBanked = banked > 0 ? { banked } : {};
   const total = typeof value.total === 'boolean' || value.total == null || value.total === '' ? Number.NaN : Number(value.total);
   if (!Number.isFinite(total) || !(total > 0)) return { total: 0, sureWaiting: false, ...withBanked };
   const items = Array.isArray(value.items) ? value.items : [];
   return {
      total,
      sureWaiting: items.some((item) => Boolean(item) && typeof item === 'object' && (item as { what?: unknown }).what === 'bonus'),
      ...withBanked,
      ...(parseClaimProof(value.proof) ? { proof: parseClaimProof(value.proof) as ClaimProofState } : {}),
      ...(parts ? { parts } : {})
   };
};

/**
 * Does the raise a wheel shows still WAIT for the "Claim" tap? Then the wheel must not say "New limit" (the
 * limit has not moved): the claim card that follows has the one button. Any kind of spin can wait: a
 * first-spin-ladder spin of a borrower who is on the rule since the switch is claimed too.
 *   - a lost spin has no raise: nothing waits;
 *   - with a fresh answer about what is waiting (read after this spin showed up): it waits when something is;
 *   - without one (not read yet, or the read failed): assume it waits for a borrower on the rule since the
 *     switch (never claim a limit moved on a guess), and that it does not for anyone else (their raises are
 *     applied at once, as before).
 */
export const spinRaiseWaits = ({
   lost,
   fresh,
   claimsKnown,
   claimsTotal,
   onOwnRule
}: {
   lost: boolean;
   /** The claims answer was read again after this spin showed up. */
   fresh: boolean;
   claimsKnown: boolean;
   claimsTotal: number;
   /** The spin is of the rule since the switch, or the borrower is on it. */
   onOwnRule: boolean;
}): boolean => {
   if (lost) return false;
   if (fresh && claimsKnown) return claimsTotal > 0;
   return onOwnRule;
};

/**
 * public.claim_limit_increase's answer. The server may say "not now" for all or part of what waits
 * ("waiting": true with a reason); that is an answer, never an error, and nothing is lost:
 *   overdue  a loan of theirs is past its due day: the raise waits until it is repaid
 *   hold     anything else on their account: no reason is ever shown to the borrower
 *   ceiling  only part fits today: `claimed` went onto the limit, the rest keeps waiting
 * `remaining` is what still waits (dollars). `newLimit` is only set when something was really claimed.
 * Null = the answer can't be read at all.
 */
export type ClaimWaitReason = 'overdue' | 'hold' | 'ceiling' | 'proof';
/** `proof`: only with waiting 'proof' (what the server said about their income proof). */
export type ClaimResult = {
   claimed: number;
   newLimit: number | null;
   remaining: number;
   waiting: ClaimWaitReason | null;
   proof?: ClaimProofState;
   parts?: ClaimProofParts;
};
export const parseClaimResult = (raw: unknown): ClaimResult | null => {
   if (!raw || typeof raw !== 'object') return null;
   const value = raw as { claimed?: unknown; new_limit?: unknown; remaining?: unknown; waiting?: unknown; reason?: unknown; proof?: unknown; proof_parts?: unknown };
   const amount = (input: unknown): number => (typeof input === 'boolean' || input == null || input === '' ? Number.NaN : Number(input));
   const claimedRaw = amount(value.claimed);
   const remainingRaw = amount(value.remaining);
   if (!Number.isFinite(claimedRaw) && !Number.isFinite(remainingRaw)) return null;
   const newLimit = amount(value.new_limit);
   const hasLimit = Number.isFinite(newLimit) && newLimit > 0;
   // Without the limit it led to, a claim is not celebrated (and not shown as a number).
   const claimed = Number.isFinite(claimedRaw) && claimedRaw > 0 && hasLimit ? claimedRaw : 0;
   const remaining = Number.isFinite(remainingRaw) && remainingRaw > 0 ? remainingRaw : 0;
   // A reason this app does not know reads as a hold: neutral words, never a made-up explanation.
   const waiting: ClaimWaitReason | null =
      value.waiting !== true ? null : value.reason === 'overdue' || value.reason === 'ceiling' || value.reason === 'proof' ? value.reason : 'hold';
   // "proof" with nothing readable about it = they must send it (the stricter reading).
   const parts = waiting === 'proof' ? parseClaimProofParts(value.proof_parts) : null;
   const proof = waiting === 'proof' ? { proof: parseClaimProof(value.proof) ?? ('send' as const), ...(parts ? { parts } : {}) } : {};
   return { claimed, newLimit: claimed > 0 ? newLimit : null, remaining, waiting, ...proof };
};

/**
 * Preview pages only (?mode=budget&budget=5&left=3&step=5&prizes=1,2, or ?prior=spin for the first
 * spin ladder): a made-up growth rule for the sample dashboard. Null = the +$10 steps. Never used with a real
 * borrower.
 */
export const previewLadder = (params: { get: (key: string) => string | null }): LadderRuleView | null => {
   const prior = params.get('prior') === 'spin' ? 'spin' : 'step';
   if (params.get('mode') === 'budget') {
      const asked = Number(params.get('budget'));
      const budget = Number.isFinite(asked) && asked >= 1 && asked <= 10 ? Math.floor(asked) : 5;
      const left = params.get('left');
      const step = Number(params.get('step'));
      const prizes = (params.get('prizes') ?? '')
         .split(',')
         .map(Number)
         .filter((prize) => Number.isFinite(prize) && prize >= 1);
      return {
         mode: 'budget',
         prior,
         budget,
         budgetLeft: left === null || left === '' ? budget : Math.max(0, Math.min(Number(left) || 0, budget)),
         step: Number.isFinite(step) && step >= 1 ? Math.min(Math.floor(step), budget) : budget,
         prizes: prizes.length ? prizes : [1],
         earlyDays: EARLY_MIN_DAYS
      };
   }
   return prior === 'spin' ? { mode: 'step', prior, budget: null, budgetLeft: null } : null;
};
