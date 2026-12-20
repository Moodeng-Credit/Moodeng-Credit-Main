// Server-side port of the credit-progression + funding-points math that used to run client-side
// in src/store/slices/loanSlice.ts. Kept in sync with:
//   - src/lib/creditLeveling.ts        (evaluateCreditProgression, getEffectiveCreditLimit)
//   - src/config/creditTiers.ts        (CREDIT_TIERS, getNextCreditTier)
//   - src/shared/points.ts             (computeYearOneIouPointsDelta, getYearOneIouBorrowerBonusPoints)
//   - src/utils/decimalHelpers.ts      (toNumber)
//   - src/utils/dateFormatters.ts      (parseDateSafely)
// If any of those change, change this too. These are pure functions — no Supabase/Deno deps — so
// they can be unit-tested in isolation.
import { DEFAULT_TIMEZONE, isUsableTimezone, pastDueAt, zonedMidnightUtc } from './loanDeadline.ts';

// --- small utils (ported) ---------------------------------------------------------------------

export const toNumber = (value: number | string | null | undefined): number => {
   if (value === null || value === undefined) return 0;
   if (typeof value === 'number') return value;
   const parsed = Number(value);
   return Number.isNaN(parsed) ? 0 : parsed;
};

export const parseDateSafely = (dateValue: string | Date): Date => {
   if (dateValue instanceof Date) return dateValue;
   const date = new Date(dateValue);
   return Number.isNaN(date.getTime()) ? new Date() : date;
};

// Kept in sync with src/lib/creditLeveling.ts isRepaidOnTime: on time = paid before the end of the
// due day on the borrower's clock (the loan's saved zone, else Manila). Same as pastDueAt.
export const isRepaidOnTime = (paidAt: string | Date, dueDate: string | Date, dueTimezone?: string | null): boolean =>
   parseDateSafely(paidAt).getTime() <
   pastDueAt(parseDateSafely(dueDate), isUsableTimezone(dueTimezone) ? dueTimezone : DEFAULT_TIMEZONE).getTime();

/**
 * Late within 48 hours = half step (owner, 2026-12-01; spec 6w). The hours after the end of the due day in
 * which a LATE repayment still earns half of the on-time step (tier rule, gate open). Same number as
 * app_private.late_grace_hours() (migration 20261201180000) and src/lib/creditLeveling.ts.
 */
export const LATE_GRACE_HOURS = 48;

/**
 * Late, but less than LATE_GRACE_HOURS after the end of the due day (the same clock as isRepaidOnTime).
 * False when on time. (One due date only; the database also reads two-payment schedules.)
 */
export const isRepaidWithinGrace = (paidAt: string | Date, dueDate: string | Date, dueTimezone?: string | null): boolean => {
   const paid = parseDateSafely(paidAt).getTime();
   const end = pastDueAt(parseDateSafely(dueDate), isUsableTimezone(dueTimezone) ? dueTimezone : DEFAULT_TIMEZONE).getTime();
   return paid >= end && paid < end + LATE_GRACE_HOURS * 3_600_000;
};

/**
 * The half step, in half dollars (same arithmetic as app_private.apply_loan_progression_core_at): what an
 * on-time repayment would get now (whole dollars) plus the borrower's saved half (0 or 1); whole dollars
 * are paid, a half left over is saved. `would` <= 0: nothing paid, the saved half stays as it is.
 */
export const graceHalfStep = (would: number, halvesBefore: number): { paid: number; halvesAfter: number } => {
   const saved = halvesBefore >= 1 ? 1 : 0;
   const step = Number.isFinite(would) ? Math.max(0, Math.floor(would)) : 0;
   if (step <= 0) return { paid: 0, halvesAfter: saved };
   const total = step + saved;
   return { paid: Math.floor(total / 2), halvesAfter: total % 2 };
};

// --- credit tiers (ported from src/config/creditTiers.ts) --------------------------------------

// $15, $25, $35, $45 … (+$10 a level), top $135 (never named to borrowers).
// STARTING_CREDIT_LIMIT is what a borrower with no limit saved has ($15). MIN_CREDIT_LIMIT is the lowest limit
// anyone can hold ($10, the start of the lowest ladder group): no rule reads a limit as less than that.
export const STARTING_CREDIT_LIMIT = 15;
export const MIN_CREDIT_LIMIT = 10;
export const CREDIT_STEP = 10;
export const MAX_CREDIT_LIMIT = 135;
export const CREDIT_TIERS: readonly number[] = Array.from(
   { length: (MAX_CREDIT_LIMIT - STARTING_CREDIT_LIMIT) / CREDIT_STEP + 1 },
   (_, i) => STARTING_CREDIT_LIMIT + i * CREDIT_STEP
);

// The ladder before 2026-11-14 10:00 Bangkok. Since 2026-11-29 (spec section 1b) only LEGACY borrowers (joined
// before 2026-09-01 Bangkok, isLegacyJoiner) still step on it; everyone else, September 2026 joiners included,
// steps by plain +$10 on CREDIT_TIERS (an old $20 goes to $25). The track (A = joined before October 2026) still
// says which borrowers the first spin ladder covered. Same as src/config/creditTiers.ts.
export const OLD_CREDIT_TIERS: readonly number[] = [15, 20, 40, 60, 80, 100, 120, 140];
export const LADDER_SWITCH_AT = Date.parse('2026-11-14T10:00:00+07:00');
export type CreditTrack = 'A' | 'B';
export const TRACK_A_JOINED_BEFORE = Date.parse('2026-10-01T00:00:00+07:00');

export const getCreditTrack = (joinedAt?: string | number | Date | null): CreditTrack => {
   const joined = joinedAt == null ? Number.NaN : new Date(joinedAt).getTime();
   return Number.isFinite(joined) && joined < TRACK_A_JOINED_BEFORE ? 'A' : 'B';
};

/** Joined before 2026-09-01 (Bangkok): left exactly as they were, old ladder steps included. Unknown → no. */
export const isLegacyJoiner = (joinedAt?: string | number | Date | null): boolean => {
   const joined = joinedAt == null ? Number.NaN : new Date(joinedAt).getTime();
   return Number.isFinite(joined) && joined < Date.parse('2026-09-01T00:00:00+07:00');
};

// Only legacy borrowers ever take a step above +$10. The old "$20 → $40 once" promise for a loan
// funded before the Nov 14 switch no longer applies to anyone else (spec section 1b); the database refuses a
// bigger step for them too (apply_loan_progression). `fundedAt` stays in the signature; it changes nothing.
export const getNextCreditTier = (
   currentAmount: number,
   joinedAt?: string | number | Date | null,
   fundedAt?: string | number | Date | null
): number => {
   void fundedAt;
   const ladder = isLegacyJoiner(joinedAt) ? OLD_CREDIT_TIERS : CREDIT_TIERS;
   const next = ladder.find((tier) => tier > currentAmount);
   return Math.min(next ?? MAX_CREDIT_LIMIT, MAX_CREDIT_LIMIT);
};

/**
 * THE FIVE TIERS (George, 2026-11-30; docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md section 1d and its
 * addenda). By PROVEN monthly income in pesos (the lower of what they said and what was shown; with no
 * proof nobody is above tier 2). The names are for the team only: a borrower never sees a tier and is never
 * told that tiers differ. The ids g1..g5 are kept from the first build (g1 = tier 1 ... g5 = tier 5).
 * This table is the one place the numbers live in TypeScript; the database has the same table
 * (app_private.ladder_groups, migration 20261129100000) and decides which tier a borrower is in
 * (app_private.limit_ceiling -> `group`). src/test/creditLeveling.test.ts checks all three copies.
 *
 *   tier 1  NO LOAN   under P10,000             no loans; an existing borrower keeps the limit they have
 *   tier 2  STARTER   P10,000 to P14,000        cap $25, starts $10, at most $3 in any 30 days, step +$1
 *   tier 3  CORE      over P14,000 to P20,000   cap $35, starts $15, at most $5 in any 30 days, step up to +$5
 *   tier 4  GROWTH    over P20,000 to P25,000   cap $60, starts $15, at most $10 in any 30 days, step up to +$10
 *   tier 5  PRIME     over P25,000              cap $80, starts $15, at most $10 in any 30 days, step up to +$10
 *
 * One growth rule for tiers 2 to 5 (the DATABASE decides which case a repayment is, never the caller:
 * public.apply_loan_progression):
 *   - a full-limit loan held into its 2nd half (secondHalfStartAt) and paid on time: the tier's step;
 *   - the same loan paid earlier, but EARLY_MIN_DAYS or more after funding: ONE spin, drawn by the database
 *     from its settings row (prizes up to `earlyMax`; most spins lose: "Try again next time");
 *   - paid sooner than EARLY_MIN_DAYS after funding: nothing;
 *   - whatever happens, raises in any rolling 30 days never pass `budget` and never pass `top`.
 * Since spec 6p a raise is EARNED and then claimed by the borrower; the caps are charged when it is earned.
 */
export type LadderGroupId = 'g1' | 'g2' | 'g3' | 'g4' | 'g5';
export type LadderGroup = {
   id: LadderGroupId;
   /** 1 to 5. */
   tier: number;
   /** The admin-only name. Never shown to a borrower. */
   name: 'NO LOAN' | 'STARTER' | 'CORE' | 'GROWTH' | 'PRIME';
   /** The lower edge in pesos as the owner wrote it (tier 2 starts AT it, tiers 3 to 5 just OVER it). */
   minPhp: number;
   /** A new borrower's first limit (null: tier 1 has none). */
   start: number | null;
   /** The limit stops growing here (null: tier 1 keeps the limit they have). */
   top: number | null;
   /** 'budget' = the tier rule above; 'none' = no growth at all (tier 1). */
   mode: 'budget' | 'none';
   /** Most the limit may grow in any 30 days. */
   budget: number | null;
   /** Most ONE held, on-time repayment adds. */
   step: number | null;
   /** The largest spin prize. */
   earlyMax: number | null;
};
export const LADDER_GROUPS: Readonly<Record<LadderGroupId, LadderGroup>> = {
   g1: { id: 'g1', tier: 1, name: 'NO LOAN', minPhp: 0, start: null, top: null, mode: 'none', budget: null, step: null, earlyMax: null },
   g2: { id: 'g2', tier: 2, name: 'STARTER', minPhp: 10_000, start: 10, top: 25, mode: 'budget', budget: 3, step: 1, earlyMax: 1 },
   g3: { id: 'g3', tier: 3, name: 'CORE', minPhp: 14_000, start: 15, top: 35, mode: 'budget', budget: 5, step: 5, earlyMax: 2 },
   g4: { id: 'g4', tier: 4, name: 'GROWTH', minPhp: 20_000, start: 15, top: 60, mode: 'budget', budget: 10, step: 10, earlyMax: 5 },
   g5: { id: 'g5', tier: 5, name: 'PRIME', minPhp: 25_000, start: 15, top: 80, mode: 'budget', budget: 10, step: 10, earlyMax: 5 }
};
export const LADDER_GROUP_IDS: readonly LadderGroupId[] = ['g1', 'g2', 'g3', 'g4', 'g5'];
/** The rolling window of the monthly cap. */
export const BUDGET_WINDOW_DAYS = 30;
/** A loan repaid sooner than this after funding earns nothing (the database's copy: ladder_rules early_min_days). */
export const EARLY_MIN_DAYS = 7;

/** The tier for an id from the database; null for anything else (legacy joiners and Indonesia have none). */
export const ladderGroup = (id: unknown): LadderGroup | null =>
   typeof id === 'string' && Object.prototype.hasOwnProperty.call(LADDER_GROUPS, id) ? LADDER_GROUPS[id as LadderGroupId] : null;

/**
 * The tier a PROVEN monthly peso income belongs to (same as app_private.ladder_group_for_php). The upper
 * edges are inclusive: exactly P14,000 is tier 2, exactly P20,000 tier 3, exactly P25,000 tier 4.
 */
export const ladderGroupForMonthlyPhp = (php: number | null | undefined): LadderGroup => {
   const amount = Number.isFinite(php) ? Number(php) : Number.NaN;
   if (!(amount >= 10_000)) return LADDER_GROUPS.g1;
   if (amount <= 14_000) return LADDER_GROUPS.g2;
   if (amount <= 20_000) return LADDER_GROUPS.g3;
   if (amount <= 25_000) return LADDER_GROUPS.g4;
   return LADDER_GROUPS.g5;
};

/**
 * The tier the ladder gives for what someone SAID and what a proof SHOWED, in monthly pesos
 * (app_private.limit_ceiling, migration 20261129100000; the income questions lower the said figure to the
 * proof's before the ladder reads it): the LOWER of said and shown, so unproven income never lifts a tier;
 * with no readable proof never above tier 2; an AI-read proof (anything but a team-approved document) at
 * most tier 4, and `review5` says the figure points at tier 5, which only a person gives. Null when there is
 * nothing to go on. Same edges as ladderGroupForMonthlyPhp (upper edges inclusive). The income interview's
 * team decision calls this (interviewDecide.ts / intakeInterviewDecide.ts).
 */
export const ladderGroupForEvidence = (
   saidPhp: number | null | undefined,
   shownPhp: number | null | undefined,
   opts: { teamApproved?: boolean } = {}
): { group: LadderGroup; basis: 'proven' | 'said_capped'; review5: boolean } | null => {
   const said = Number.isFinite(saidPhp) && Number(saidPhp) > 0 ? Number(saidPhp) : null;
   const shown = Number.isFinite(shownPhp) && Number(shownPhp) > 0 ? Number(shownPhp) : null;
   if (shown != null) {
      const group = ladderGroupForMonthlyPhp(said != null ? Math.min(said, shown) : shown);
      const review5 = group.id === 'g5' && !opts.teamApproved;
      return { group: review5 ? LADDER_GROUPS.g4 : group, basis: 'proven', review5 };
   }
   if (said == null) return null;
   const group = ladderGroupForMonthlyPhp(said);
   return { group: group.tier > 2 ? LADDER_GROUPS.g2 : group, basis: 'said_capped', review5: false };
};

/**
 * The switch (one place to change it; the database's copy is app_private.ladder5_from). A loan funded
 * before it is judged entirely by the rules it was funded under: the first spin ladder (LIMIT_SPIN_ODDS) for
 * loans funded from INCOME_LADDER_FROM by borrowers that ladder covered, the +$10 steps otherwise. A loan
 * funded from it goes by the borrower's tier.
 */
export const LADDER5_FROM = Date.parse('2026-12-08T00:00:00+07:00');
/**
 * Borrowers who joined before this are left exactly as they were (George, 2026-11-28): the database gives
 * them the old ceiling and `group: null`, and every rule here then takes the path it took before the tiers.
 */
export const LEGACY_JOINED_BEFORE = Date.parse('2026-09-01T00:00:00+07:00');

/**
 * The first spin ladder (2026-11-28 to LADDER5_FROM). Still used for loans funded in that window.
 * Pay anytime; a counted repayment earned a spin of +$2 to +$5 that opens LIMIT_SPIN_UNLOCK_DAYS after the
 * loan was funded and never less than 3 days after the borrower's last spin (app_private.next_spin_open_at,
 * the only definition of that spacing; it applies to a won tier spin too).
 */
export const INCOME_LADDER_FROM = Date.parse('2026-11-28T00:00:00+07:00');
export const LIMIT_SPIN_UNLOCK_DAYS = 3;
export const limitSpinUnlockAt = (fundedAt: string | number | Date | null | undefined): Date | null => {
   const funded = fundedAt == null ? Number.NaN : new Date(fundedAt).getTime();
   return Number.isFinite(funded) ? new Date(funded + LIMIT_SPIN_UNLOCK_DAYS * 86_400_000) : null;
};
export const LOW_INCOME_MIN_STEP = 2;
export const LIMIT_SPIN_ODDS: ReadonlyArray<{ amount: number; weight: number }> = [
   // George 2026-11-28: most spins win +$1 on top of the $2 (+$3); +$5 stays a small chance.
   { amount: 2, weight: 25 },
   { amount: 3, weight: 60 },
   { amount: 4, weight: 10 },
   { amount: 5, weight: 5 }
];
const drawFrom = (odds: ReadonlyArray<{ amount: number; weight: number }>, rng: () => number): number => {
   const total = odds.reduce((sum, odd) => sum + odd.weight, 0);
   let roll = rng() * total;
   for (const odd of odds) {
      if (roll < odd.weight) return odd.amount;
      roll -= odd.weight;
   }
   return odds[0].amount;
};
/** A draw on the first spin ladder (loans funded before LADDER5_FROM). The tier spin is drawn by the database. */
export const drawLimitSpin = (rng: () => number = Math.random): number => drawFrom(LIMIT_SPIN_ODDS, rng);

/**
 * What app_private.limit_ceiling says about a borrower, as far as the growth rule needs it.
 * `group` null = a legacy joiner, Indonesia, or not known. `oldRule` is what the rules before LADDER5_FROM
 * made of them: 'spin' = the first spin ladder, 'step' = +$10 steps. The mode comes from the tier, or
 * directly as `mode` where the tier is not known (the borrower's app).
 */
export type LadderInfo = {
   /** From the database (edge functions). The app never sees it. */
   group?: LadderGroupId | null;
   /** The same fact as the app gets it (public.my_limit_ceiling `mode`). */
   mode?: 'budget' | 'step' | 'none' | null;
   oldRule: 'spin' | 'step';
};
/**
 * 'budget' = the tier rule (tiers 2 to 5, a loan funded from LADDER5_FROM); 'old_spin' = first spin ladder;
 * 'step' = +$10 for a 2nd-half repayment (loans funded before the switch on that rule, legacy joiners,
 * Indonesia) and tier 1 (where the database then gives nothing).
 */
export type GrowthRule = 'budget' | 'old_spin' | 'step';

/**
 * The growth rule for ONE loan: chosen by when the loan was funded. With no funding time (a loan not out
 * yet), `now` stands in: "the rule their next loan would get if it were funded today".
 */
export const growthRuleFor = (
   info: LadderInfo | null | undefined,
   fundedAt?: string | number | Date | null,
   now: number = Date.now()
): GrowthRule => {
   const funded = fundedAt == null ? Number.NaN : new Date(fundedAt).getTime();
   const at = Number.isFinite(funded) ? funded : now;
   if (at < LADDER5_FROM) return info?.oldRule === 'spin' && at >= INCOME_LADDER_FROM ? 'old_spin' : 'step';
   return (info?.mode ?? ladderGroup(info?.group)?.mode) === 'budget' ? 'budget' : 'step';
};

/**
 * The SURE next limit after a full-limit loan, never past the ceiling: the track's next step ('step'), or
 * the least a raise gives ('old_spin' +$2, 'budget' +$1; the real amount is decided by the server).
 */
export const getIncomeNextLimit = (
   currentAmount: number,
   ceiling: number | null | undefined,
   joinedAt?: string | number | Date | null,
   fundedAt?: string | number | Date | null,
   rule: GrowthRule = 'step'
): number => {
   // A step is +$10 from the limit they HAVE ($16 → $26, so a game win's +$1 is not swallowed by the next
   // step); the database accepts exactly that. Only legacy borrowers still walk the old ladder's levels.
   const trackNext = isLegacyJoiner(joinedAt)
      ? getNextCreditTier(currentAmount, joinedAt, fundedAt)
      : Math.min(currentAmount + CREDIT_STEP, MAX_CREDIT_LIMIT);
   if (!ceiling || !Number.isFinite(ceiling) || ceiling <= 0) return trackNext;
   const next = rule === 'old_spin' ? currentAmount + LOW_INCOME_MIN_STEP : rule === 'budget' ? currentAmount + 1 : trackNext;
   return Math.max(currentAmount, Math.min(next, Math.floor(ceiling), MAX_CREDIT_LIMIT));
};

// Admin "one level up / down" (Directory card): the next step on the borrower's track above or below the
// current limit ($10–$135; none saved = $15). An off-ladder limit snaps to the nearest step in that direction.
// Returns the current limit when already at the end of the ladder. The lowest LEVEL is $15: a limit between
// $10 and $15 (the lowest group's start) steps up to $15 and has nothing below it.
export const shiftCreditLevel = (cs: number | null | undefined, direction: 'up' | 'down', joinedAt?: string | null): number => {
   const current = getEffectiveCreditLimit(cs, true);
   const ladder = (isLegacyJoiner(joinedAt) ? OLD_CREDIT_TIERS : CREDIT_TIERS).filter((tier) => tier <= MAX_CREDIT_LIMIT);
   if (direction === 'up') return ladder.find((tier) => tier > current) ?? (current < MAX_CREDIT_LIMIT ? MAX_CREDIT_LIMIT : current);
   return [...ladder].reverse().find((tier) => tier < current) ?? current;
};

// The admin +1 level button never lifts a borrower past their income ceiling (app_private.limit_ceiling):
// the step stops at the ceiling, and at (or above) it nothing changes: raise the ceiling first. Returns the
// limit to save; equal to `shown` means "blocked". −1 isn't capped (pass the result of shiftCreditLevel as is).
export const capLevelUpAtCeiling = (shown: number, next: number, ceiling: number | null | undefined): number => {
   if (next <= shown) return next;
   if (!ceiling || !Number.isFinite(ceiling) || ceiling <= 0) return shown;
   // Whole dollars only: a team ceiling of 35.9 caps at 35 (the same floor() as the database).
   return Math.max(shown, Math.min(next, Math.floor(ceiling)));
};

// --- credit progression (ported from src/lib/creditLeveling.ts) --------------------------------

// A limit as every rule reads it: none saved (or zero) = $15, never under $10, never over $135. The database
// reads it the same way (app_private.effective_limit).
export function getEffectiveCreditLimit(cs: number | null | undefined, isVerified: boolean): number {
   if (!isVerified) return 0;
   const saved = toNumber(cs ?? 0);
   if (!(saved > 0)) return STARTING_CREDIT_LIMIT;
   return Math.min(Math.max(saved, MIN_CREDIT_LIMIT), MAX_CREDIT_LIMIT);
}

type CreditProgressionInput = {
   currentLimit: number | null | undefined;
   isVerified: boolean;
   repaidAmount: number | null | undefined;
   totalRepaymentAmount: number | null | undefined;
   /** Principal the borrower requested on the loan just repaid (not the repayment total). */
   loanAmount: number | null | undefined;
   dueDate: string;
   /** The loan's saved zone (`loans.due_timezone`); Manila when missing. */
   dueTimezone?: string | null;
   paidAt: string;
   /** When the loan was funded: the 48-hour rule, and a pre-Nov-14 loan's promised old step. */
   fundedAt?: string | null;
   /**
    * When the borrower joined (users.created_at): before October 2026 = Track A, the old ladder; before
    * 2026-09-01 = a legacy borrower: a LATE repayment still levels them up (Indonesia too, see `market`).
    */
   joinedAt?: string | null;
   /**
    * The borrower's market (users.market). 'ID' = Indonesia: exempt from the on-time requirement, a late
    * repayment still levels them up, whenever they joined. Not known (left out or null) = the join date
    * alone decides.
    */
   market?: string | null;
   /** growthRuleFor is 'budget' (the tier rule: counts from 7 days after funding, the database decides what it earns) or 'old_spin' (the first spin ladder: counts whenever they pay). */
   lowIncome?: boolean;
   /**
    * The limit they had when they asked for THIS loan (loans.limit_when_requested), when it differs from
    * `currentLimit` (a Limit Spin opened or another raise after they asked). "Full-limit loan" is judged against it; the new limit still builds on `currentLimit`.
    */
   fullLimitAgainst?: number | null;
   /**
    * "Move my due date": the due date before the borrower's own moves (rewardDueDate). The halfway day of the
    * too-early rule counts from it, so a move of their own never changes what a payment earns. Left out = dueDate
    * (team extensions keep today's behaviour). On time is still judged by `dueDate`.
    */
   rewardDueDate?: string | null;
   /**
    * False = judge the timing by the rule from BEFORE EARLY_RULE_ALL_FROM and leave the early rule for all to the
    * database (its own switch, telegram_bot_settings early_rule_all_from: clearing it rolls growth back without a
    * deploy). The growth step (_shared/creditProgression.ts) passes false; every screen uses the default (true).
    */
   earlyRuleForAll?: boolean;
};

type CreditProgressionResult = {
   shouldLevelUp: boolean;
   nextLimit: number;
   isLate: boolean;
   isFullyRepaid: boolean;
};

// A loan repaid within 48 hours of getting it doesn't count (George, 2026-11-18): no level-up, no
// affiliate $5, no food voucher. People were borrowing for 30 days and repaying on day 1–2 to climb fast.
export const FAST_REPAY_HOURS = 48;
export const isFastRepay = (fundedAt: string | null | undefined, paidAt: string | null | undefined) => {
   const funded = fundedAt ? Date.parse(fundedAt) : NaN;
   const paid = paidAt ? Date.parse(paidAt) : NaN;
   return Number.isFinite(funded) && Number.isFinite(paid) && paid - funded < FAST_REPAY_HOURS * 3_600_000;
};

// One rule since 2026-11-27 (George): a repayment grows the limit only in the loan's SECOND HALF — from
// 00:00 (loan's zone) on its halfway day, never sooner than 48h after funding. Same window as food
// vouchers (app_private.loan_reward_from_at), and it always holds a 15th or 30th payday. Loans funded
// before the switch keep the 48-hour rule they were shown. Kept in sync with src/lib/creditLeveling.ts.
export const SECOND_HALF_RULE_FROM = Date.parse('2026-11-27T00:00:00+07:00');

// Early repay = play to grow, for EVERY loan repaid from here on (owner, 2026-12-01; migration
// 20261202080000_early_rule_all.sql): the REPAYMENT time decides, not the funding date. A loan repaid from
// this moment never counts before 7 days after funding (the first spin ladder: its spin from day 7; everyone
// else: the later of the 2nd half and day 7). The database's own cutover is telegram_bot_settings
// 'early_rule_all_from' (it decides; this mirror only keeps the app and the bot honest). Rollback: clear that
// setting AND set this to Infinity. Kept in sync with src/lib/creditLeveling.ts.
export const EARLY_RULE_ALL_FROM = Date.parse('2026-12-01T12:00:00+07:00');

/**
 * The cutover in force (EARLY_RULE_ALL_FROM). Tests that pin the rules from BEFORE the cutover set `at` to Infinity
 * (the same as clearing the server's setting); nothing in the app changes it.
 */
export const earlyRuleCutover: { at: number } = { at: EARLY_RULE_ALL_FROM };

/** A payment at `at` (default now) is under the early rule for every loan (whatever its funding date). */
export const isEarlyRuleForAll = (at: number = Date.now()) => Number.isFinite(at) && at >= earlyRuleCutover.at;

/** The 2nd-half wording applies: funded since SECOND_HALF_RULE_FROM, or paid (default: now) from EARLY_RULE_ALL_FROM. */
export const onSecondHalfRule = (fundedAt: string | null | undefined, at: number = Date.now()) => {
   const funded = fundedAt ? Date.parse(fundedAt) : NaN;
   return Number.isFinite(funded) && (funded >= SECOND_HALF_RULE_FROM || isEarlyRuleForAll(at));
};

/**
 * When paying this loan starts to grow the limit. Null when the loan has no funding time.
 * `at` = when they pay (or paid); default now. Paid from EARLY_RULE_ALL_FROM: never before EARLY_MIN_DAYS after
 * funding, whatever the funding date (the first spin ladder: day 7; everyone else: the later of the 2nd half and
 * day 7). Paid before it: loans funded before SECOND_HALF_RULE_FROM 48h; `lowIncome` (growthRuleFor says 'budget'
 * or 'old_spin'): on the tier rule (funded from LADDER5_FROM) EARLY_MIN_DAYS after funding, the first moment
 * anything is earned (a spin; the step needs the 2nd half); on the first spin ladder right away. Everyone else:
 * the 2nd half.
 */
export const countsFromAt = (
   fundedAt: string | null | undefined,
   dueDate?: string | Date | null,
   dueTimezone?: string | null,
   opts: { lowIncome?: boolean; at?: number } = {}
): Date | null => {
   const funded = fundedAt ? Date.parse(fundedAt) : NaN;
   if (!Number.isFinite(funded)) return null;
   const fast = funded + FAST_REPAY_HOURS * 3_600_000;
   const day7 = funded + EARLY_MIN_DAYS * 86_400_000;
   const forAll = isEarlyRuleForAll(opts.at ?? Date.now());
   if (funded < SECOND_HALF_RULE_FROM && !forAll) return new Date(fast);
   // The tier rule (a loan funded from the switch): the earliest a repayment earns anything is 7 days after
   // funding (a spin; the step still needs the 2nd half, which the database decides).
   if (opts.lowIncome && funded >= LADDER5_FROM) return new Date(day7);
   // The first spin ladder paid any time: counts whenever they pay (from the early rule for all: from day 7).
   if (opts.lowIncome && funded >= INCOME_LADDER_FROM) return new Date(forAll ? day7 : funded);
   const half = (secondHalfStartAt(fundedAt, dueDate, dueTimezone) ?? new Date(fast)).getTime();
   return new Date(forAll ? Math.max(half, day7) : half);
};

/**
 * 00:00 (loan's zone) on the loan's halfway day, never sooner than 48h after funding: the start of its
 * "2nd half", the best days to pay. Mirrors app_private.loan_reward_from_at. Null without both dates.
 */
/**
 * "The last four days" (migration 20261215100000_last_four_days_auto_raise.sql): a TIER 4 or 5 loan FUNDED from
 * this moment earns its tier's full step only when repaid in the last FULL_LAST_DAYS days before the due day (and on it),
 * and that step lands by itself. The database decides (telegram_bot_settings 'last_four_days_from',
 * app_private.loan_full_from_at); this copy keeps the bots' dates honest. Infinity = off. Set it to the same
 * moment as the database's when the rule is switched on. The app itself shows the database's dates.
 */
export const LAST_FOUR_DAYS_FROM: number = Number.POSITIVE_INFINITY;
export const FULL_LAST_DAYS = 4;
/** The tiers on the rule (owner, 2026-12-14: "only tier 4 and 5"). Mirrors app_private.last4_groups. */
export const FULL_LAST_GROUPS: readonly string[] = ['g4', 'g5'];

/**
 * From when repaying a tier-rule loan earns the full step. A loan on the last-four-days rule: the LATER of its
 * 2nd half and 00:00 (loan's zone) FULL_LAST_DAYS days before its due day. Every other loan: its 2nd half.
 * `group` is the borrower's tier (app_private.limit_ceiling 'group'): only FULL_LAST_GROUPS are on the rule, and
 * an unknown tier is not. Mirrors app_private.loan_full_from_at. `from` is for tests.
 */
export const fullRaiseFromAt = (
   fundedAt: string | null | undefined,
   dueDate?: string | Date | null,
   dueTimezone?: string | null,
   group?: string | null,
   from: number = LAST_FOUR_DAYS_FROM
): Date | null => {
   const half = secondHalfStartAt(fundedAt, dueDate, dueTimezone);
   const funded = fundedAt ? Date.parse(fundedAt) : NaN;
   if (!half || !dueDate || !(funded >= from) || !group || !FULL_LAST_GROUPS.includes(group)) return half;
   const zone = isUsableTimezone(dueTimezone) ? dueTimezone : DEFAULT_TIMEZONE;
   const due = new Date(dueDate);
   const lastDays = zonedMidnightUtc(due.getUTCFullYear(), due.getUTCMonth() + 1, due.getUTCDate() - FULL_LAST_DAYS, zone);
   return new Date(Math.max(half.getTime(), lastDays.getTime()));
};

export const secondHalfStartAt = (
   fundedAt: string | null | undefined,
   dueDate?: string | Date | null,
   dueTimezone?: string | null
): Date | null => {
   const funded = fundedAt ? Date.parse(fundedAt) : NaN;
   if (!Number.isFinite(funded) || !dueDate || Number.isNaN(new Date(dueDate).getTime())) return null;
   const zone = isUsableTimezone(dueTimezone) ? dueTimezone : DEFAULT_TIMEZONE;
   const halfway = new Date(funded + (pastDueAt(dueDate, zone).getTime() - funded) / 2);
   const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(
      halfway
   );
   const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
   const dayStart = zonedMidnightUtc(get('year'), get('month'), get('day'), zone).getTime();
   return new Date(Math.max(dayStart, funded + FAST_REPAY_HOURS * 3_600_000));
};

/** True when paying at `paidAt` is too early to grow the limit (before `countsFromAt`). */
export const isTooEarlyRepay = (
   fundedAt: string | null | undefined,
   paidAt: string | null | undefined,
   dueDate?: string | Date | null,
   dueTimezone?: string | null,
   opts: { lowIncome?: boolean; earlyRuleForAll?: boolean } = {}
) => {
   const paid = paidAt ? Date.parse(paidAt) : NaN;
   // earlyRuleForAll false: the rule from before the cutover (a time before it stands in for the payment time).
   const at = opts.earlyRuleForAll === false ? 0 : Number.isFinite(paid) ? paid : undefined;
   const from = countsFromAt(fundedAt, dueDate, dueTimezone, { lowIncome: opts.lowIncome, at });
   return from !== null && Number.isFinite(paid) && paid < from.getTime();
};

/**
 * The due date the reward windows use: `loans.due_date` minus the days the borrower added themselves
 * (`loans.due_moved_days`, "Move my due date"), as app_private.loan_reward_from_at does. Team extensions stay in.
 * Pure.
 */
export const rewardDueDate = (dueDate: string, dueMovedDays: unknown): string => {
   const days = Number(dueMovedDays);
   const due = Date.parse(dueDate);
   if (!Number.isInteger(days) || days <= 0 || !Number.isFinite(due)) return dueDate;
   return new Date(due - days * 86_400_000).toISOString();
};

export const evaluateCreditProgression = ({
   currentLimit,
   isVerified,
   repaidAmount,
   totalRepaymentAmount,
   loanAmount,
   dueDate,
   dueTimezone,
   paidAt,
   fundedAt,
   joinedAt,
   market = null,
   lowIncome = false,
   fullLimitAgainst = null,
   earlyRuleForAll = true,
   rewardDueDate: rewardDue = null
}: CreditProgressionInput): CreditProgressionResult => {
   const normalizedLimit = getEffectiveCreditLimit(currentLimit, isVerified);
   const repaid = toNumber(repaidAmount ?? 0);
   const totalRepayment = toNumber(totalRepaymentAmount ?? 0);
   const principal = toNumber(loanAmount ?? 0);
   const isFullyRepaid = totalRepayment > 0 && repaid >= totalRepayment;
   const isLate = !isRepaidOnTime(paidAt, dueDate, dueTimezone);
   // Only a full-limit loan levels you up: request at least your current limit, then repay it in full.
   // A smaller request is a trust-building loan and never levels up, even when principal + interest
   // reaches the limit or several small loans add up to it.
   // ON TIME IS REQUIRED (owner, 2026-11-30): a loan paid after its due day does not grow the limit, on
   // any rule (the +$10 step, the first spin ladder, the tier rule), also for a loan funded before the
   // five-tier switch. Two groups keep the rule they had (lateness does not block their step): legacy
   // borrowers (joined before 2026-09-01, isLegacyJoiner) and Indonesia (market 'ID', whenever they
   // joined; owner, 2026-11-30). No join date and no market known = on time is required. The database
   // checks the same thing itself (app_private.apply_loan_progression_core_at: 'none', reason 'late').
   const isFullLimitLoan =
      principal >=
      (fullLimitAgainst == null ? normalizedLimit : Math.min(normalizedLimit, getEffectiveCreditLimit(fullLimitAgainst, isVerified)));
   const tooFast = isTooEarlyRepay(fundedAt, paidAt, rewardDue ?? dueDate, dueTimezone, { lowIncome, earlyRuleForAll });
   const lateStillGrows = isLegacyJoiner(joinedAt) || market === 'ID';
   const canLevelUp =
      isVerified && isFullyRepaid && isFullLimitLoan && normalizedLimit < MAX_CREDIT_LIMIT && (lateStillGrows || !isLate) && !tooFast;

   return {
      shouldLevelUp: canLevelUp,
      nextLimit: getNextCreditTier(normalizedLimit, joinedAt, fundedAt),
      isLate,
      isFullyRepaid
   };
};

// --- funding points (ported from src/shared/points.ts) -----------------------------------------

const POINTS_SCALE = 6;
const LOAN_FUNDING_POINTS_MULTIPLIER = 1n;
const DECIMAL_PATTERN = /^\d+(\.\d+)?$/;

const parseAmountToMinorUnits = (amount: string | number): bigint => {
   const normalized = typeof amount === 'number' ? amount.toString() : amount.trim();
   if (normalized.length === 0 || normalized.includes('e') || normalized.includes('E')) {
      throw new Error('Loan amount must be a base-10 number');
   }
   if (!DECIMAL_PATTERN.test(normalized)) {
      throw new Error('Loan amount must be a positive number');
   }
   const [whole, fraction = ''] = normalized.split('.');
   if (fraction.length > POINTS_SCALE) {
      throw new Error(`Loan amount must have at most ${POINTS_SCALE} decimal places`);
   }
   const paddedFraction = fraction.padEnd(POINTS_SCALE, '0');
   const scaleFactor = 10n ** BigInt(POINTS_SCALE);
   return BigInt(whole) * scaleFactor + BigInt(paddedFraction || '0');
};

const pointsMajorToMinor = (points: number): bigint => BigInt(Math.trunc(points)) * 10n ** BigInt(POINTS_SCALE);

export const LOAN_FUNDING_POINTS_PER_USDC = 1;

export const getYearOneIouBorrowerBonusPoints = (borrowerPriorFundedLoanCount: number): number => {
   const priorFundedLoans = Math.max(0, Math.trunc(borrowerPriorFundedLoanCount));
   if (priorFundedLoans === 0) return 25;
   if (priorFundedLoans === 1) return 20;
   if (priorFundedLoans === 2) return 15;
   return 10;
};

export const computeYearOneIouPointsDelta = (loanAmount: string | number, borrowerPriorFundedLoanCount: number): bigint => {
   const base = parseAmountToMinorUnits(loanAmount) * LOAN_FUNDING_POINTS_MULTIPLIER;
   return base + pointsMajorToMinor(getYearOneIouBorrowerBonusPoints(borrowerPriorFundedLoanCount));
};
