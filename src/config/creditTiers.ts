/**
 * The credit ladder: $15, $25, $35, $45 … — every level adds $10.
 * Kept in sync with supabase/functions/_shared/creditAndPoints.ts and _shared/trustPointRewards.ts
 * (src/test/creditLeveling.test.ts checks they match).
 *
 * The top limit is real but never named to borrowers: copy says "each full-limit loan adds $10", never
 * "up to $X". Raise MAX_CREDIT_LIMIT and the copies to grow it. Above $140 the database clamp in
 * enforce_borrower_credit_limits / record_loan_payment / bot_request_id_loan / apply_idr_peg_on_repayment
 * has to move too. The floor ($10) and the default ($15) are in the same four functions and in
 * app_private.effective_limit (migration 20261129100000).
 */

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

/**
 * The ladder before 2026-11-14 10:00 Bangkok: $15, $20, $40, $60 … Track A borrowers stay on it.
 */
export const OLD_CREDIT_TIERS: readonly number[] = [15, 20, 40, 60, 80, 100, 120, 140];
export const LADDER_SWITCH_AT = Date.parse('2026-11-14T10:00:00+07:00');

/**
 * Two tracks (George, 2026-11-22): borrowers who joined before October 2026 (Bangkok) are Track A, everyone
 * else is Track B. The track still names the LEVEL a limit is shown as, and which borrowers the first spin
 * ladder covered. It no longer picks the growth STEP: since 2026-11-29 (spec section 1b) only legacy
 * borrowers (joined before 2026-09-01, isLegacyJoiner) keep the old ladder's steps ($20 → $40 → $60 …);
 * September 2026 joiners step by plain +$10 like everyone else ($20 → $25, $40 → $45). Kept in sync with
 * supabase/functions/_shared/creditAndPoints.ts.
 */
export type CreditTrack = 'A' | 'B';
export const TRACK_A_JOINED_BEFORE = Date.parse('2026-10-01T00:00:00+07:00');

/** The borrower's track from when they joined (users.created_at). Unknown → Track B. */
export function getCreditTrack(joinedAt?: string | number | Date | null): CreditTrack {
   const joined = joinedAt == null ? Number.NaN : new Date(joinedAt).getTime();
   return Number.isFinite(joined) && joined < TRACK_A_JOINED_BEFORE ? 'A' : 'B';
}

export const creditLadderFor = (track: CreditTrack): readonly number[] => (track === 'A' ? OLD_CREDIT_TIERS : CREDIT_TIERS);

/** Joined before 2026-09-01 (Bangkok): left exactly as they were, old ladder steps included. Unknown → no. */
export const isLegacyJoiner = (joinedAt?: string | number | Date | null): boolean => {
   const joined = joinedAt == null ? Number.NaN : new Date(joinedAt).getTime();
   return Number.isFinite(joined) && joined < Date.parse('2026-09-01T00:00:00+07:00');
};

/**
 * The next limit after `currentAmount` (pass users.created_at): $20 → $25; a legacy borrower $20 → $40.
 * Only legacy borrowers (joined before 2026-09-01) ever take a step above +$10: the old "$20 → $40 once" promise for a loan
 * funded before the Nov 14 switch no longer applies to anyone else (spec section 1b; the database refuses it
 * too). `fundedAt` is kept in the signature for callers; it no longer changes the answer.
 */
export function getNextCreditTier(
   currentAmount: number,
   joinedAt?: string | number | Date | null,
   fundedAt?: string | number | Date | null
): number {
   void fundedAt;
   const ladder = isLegacyJoiner(joinedAt) ? OLD_CREDIT_TIERS : CREDIT_TIERS;
   const next = ladder.find((tier) => tier > currentAmount);
   return Math.min(next ?? MAX_CREDIT_LIMIT, MAX_CREDIT_LIMIT);
}

/**
 * THE LADDER (George, 2026-11-29; docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md). Five groups by monthly
 * income in pesos. This table is the one place the numbers live; every rule reads it. The database has the
 * same table (app_private.ladder_groups, migration 20261129100000) and decides which group a borrower is in
 * (app_private.limit_ceiling → `group`). The group is a value of its own: nothing works out "is on the spin"
 * from a ceiling number any more.
 *
 *   g1  under ₱10,000      starts $10, top $25, grows by at most $2 in any 30 days, pay any time
 *   g2  ₱10,000–14,999     starts $15, top $35, grows by at most $5 in any 30 days, pay any time
 *   g3  ₱15,000–19,999     starts $15, top $45, +$10 for each counted loan, pay in the 2nd half
 *   g4  ₱20,000–24,999     starts $15, top $60, +$10 for each counted loan, pay in the 2nd half
 *   g5  ₱25,000 and up     starts $15, top $80, +$10 for each counted loan, pay in the 2nd half
 *
 * The monthly budget (g1, g2): the real growth is the budget; the spin only softens an early repayment.
 *   - a full-limit loan paid back in its 2nd half (secondHalfStartAt) wins everything still unused in the
 *     last 30 days ('full');
 *   - the same loan paid back earlier wins a small draw (`earlyOdds`: g2 +$1 three times in four, else +$2;
 *     g1 +$1) ('early');
 *   - whatever happens, raises in any rolling 30 days never pass the budget, Shark Chomp's +$1 included, and
 *     never pass the borrower's ceiling. The database enforces this (public.apply_loan_progression).
 * Borrowers only ever see their own rule. Kept in sync between src/config/creditTiers.ts and
 * supabase/functions/_shared/creditAndPoints.ts (src/test/creditLeveling.test.ts checks all three copies).
 */
export type LadderGroupId = 'g1' | 'g2' | 'g3' | 'g4' | 'g5';
export type LadderGroup = {
   id: LadderGroupId;
   /** Monthly income in pesos from which this group applies. */
   minPhp: number;
   /** A new borrower's first limit. */
   start: number;
   /** The limit stops growing here. */
   top: number;
   /** 'budget' = pay any time, a monthly growth budget; 'step' = +$10 for a loan paid in its 2nd half. */
   mode: 'budget' | 'step';
   /** Most the limit may grow in any 30 days (budget mode). */
   budget: number | null;
   /** What an early repayment's spin can draw (budget mode). */
   earlyOdds: ReadonlyArray<{ amount: number; weight: number }> | null;
};
export const LADDER_GROUPS: Readonly<Record<LadderGroupId, LadderGroup>> = {
   g1: { id: 'g1', minPhp: 0, start: 10, top: 25, mode: 'budget', budget: 2, earlyOdds: [{ amount: 1, weight: 1 }] },
   g2: {
      id: 'g2',
      minPhp: 10_000,
      start: 15,
      top: 35,
      mode: 'budget',
      budget: 5,
      earlyOdds: [
         { amount: 1, weight: 3 },
         { amount: 2, weight: 1 }
      ]
   },
   g3: { id: 'g3', minPhp: 15_000, start: 15, top: 45, mode: 'step', budget: null, earlyOdds: null },
   g4: { id: 'g4', minPhp: 20_000, start: 15, top: 60, mode: 'step', budget: null, earlyOdds: null },
   g5: { id: 'g5', minPhp: 25_000, start: 15, top: 80, mode: 'step', budget: null, earlyOdds: null }
};
export const LADDER_GROUP_IDS: readonly LadderGroupId[] = ['g1', 'g2', 'g3', 'g4', 'g5'];
/** The rolling window of the monthly budget. */
export const BUDGET_WINDOW_DAYS = 30;

/** The group for an id from the database; null for anything else (legacy joiners have no group). */
export const ladderGroup = (id: unknown): LadderGroup | null =>
   typeof id === 'string' && Object.prototype.hasOwnProperty.call(LADDER_GROUPS, id) ? LADDER_GROUPS[id as LadderGroupId] : null;

/** The group a monthly peso income belongs to (same as app_private.ladder_group_for_php). */
export const ladderGroupForMonthlyPhp = (php: number | null | undefined): LadderGroup => {
   const amount = Number.isFinite(php) ? Math.max(Number(php), 0) : 0;
   return (
      [...LADDER_GROUP_IDS]
         .reverse()
         .map((id) => LADDER_GROUPS[id])
         .find((group) => group.minPhp <= amount) ?? LADDER_GROUPS.g1
   );
};

/**
 * The switch (one place to change it; the database's copy is app_private.ladder5_from). A loan funded
 * before it is judged entirely by the rules it was funded under: the first spin ladder (LIMIT_SPIN_ODDS) for
 * loans funded from INCOME_LADDER_FROM by borrowers that ladder covered, the +$10 steps otherwise. A loan
 * funded from it goes by the borrower's group.
 */
export const LADDER5_FROM = Date.parse('2026-12-08T00:00:00+07:00');
/**
 * Borrowers who joined before this are left exactly as they were (George, 2026-11-28): the database gives
 * them the old ceiling and `group: null`, and every rule here then takes the path it took before the groups.
 */
export const LEGACY_JOINED_BEFORE = Date.parse('2026-09-01T00:00:00+07:00');

/**
 * The first spin ladder (2026-11-28 to LADDER5_FROM). Still used for loans funded in that window.
 * Pay anytime; a counted repayment earned a spin of +$2 to +$5 that opens LIMIT_SPIN_UNLOCK_DAYS after the
 * loan was funded and never less than 3 days after the borrower's last spin (app_private.next_spin_open_at,
 * the only definition of that spacing; it applies to the monthly-budget spins too).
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
/** A draw on the first spin ladder (loans funded before LADDER5_FROM). */
export const drawLimitSpin = (rng: () => number = Math.random): number => drawFrom(LIMIT_SPIN_ODDS, rng);
/** The small draw for an early repayment on a monthly budget. 0 for a group without one. */
export const drawEarlySpin = (group: LadderGroup | null | undefined, rng: () => number = Math.random): number =>
   group?.earlyOdds ? drawFrom(group.earlyOdds, rng) : 0;

/**
 * What app_private.limit_ceiling says about a borrower, as far as the growth rule needs it.
 * `group` null = a legacy joiner (or not known). `oldRule` is what the rules before LADDER5_FROM made of
 * them: 'spin' = the first spin ladder, 'step' = +$10 steps. The mode (budget or step) comes from the group,
 * or directly as `mode` where the group id is not known (the borrower's app).
 */
export type LadderInfo = {
   /** From the database (edge functions). The app never sees it. */
   group?: LadderGroupId | null;
   /** The same fact as the app gets it (public.my_limit_ceiling `mode`). */
   mode?: 'budget' | 'step' | null;
   oldRule: 'spin' | 'step';
};
/** 'budget' = monthly budget (g1, g2); 'old_spin' = first spin ladder; 'step' = +$10 for a 2nd-half repayment. */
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

/** The monthly-budget group with this budget (the app knows its own budget, never its group). */
export const budgetGroupFor = (budget: number | null | undefined): LadderGroup | null =>
   LADDER_GROUP_IDS.map((id) => LADDER_GROUPS[id]).find((group) => group.mode === 'budget' && group.budget === budget) ?? null;

/**
 * The SURE next limit after a full-limit loan, never past the ceiling: the track's next step ('step'), or
 * the least a spin gives ('old_spin' +$2, 'budget' +$1; the real amount is decided by the server).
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

/** The step a past full-limit loan unlocked, by when it was repaid: before the switch, the old ladder. */
export function getPastNextCreditTier(
   limitBefore: number,
   repaidAt?: string | number | Date | null,
   joinedAt?: string | number | Date | null
): number {
   const repaid = repaidAt == null ? Number.NaN : new Date(repaidAt).getTime();
   const oldIndex = OLD_CREDIT_TIERS.indexOf(limitBefore);
   if (Number.isFinite(repaid) && repaid < LADDER_SWITCH_AT && oldIndex >= 0 && oldIndex < OLD_CREDIT_TIERS.length - 1) {
      return OLD_CREDIT_TIERS[oldIndex + 1];
   }
   return getNextCreditTier(limitBefore, joinedAt);
}

/** Level number for a limit: its place on the ladder, rounded up for a limit between levels ($20 = level 2). */
export function getCreditLevelNumber(creditLimit: number, track: CreditTrack = 'B'): number {
   const ladder = creditLadderFor(track);
   const tierIndex = ladder.findIndex((tier) => tier >= creditLimit);
   return tierIndex >= 0 ? tierIndex + 1 : ladder.length;
}

/** The levels to show a borrower: the ones they have, then the next `ahead`. Never the whole ladder. */
export function visibleCreditTiers(currentLimit: number, ahead = 2, track: CreditTrack = 'B'): number[] {
   const ladder = creditLadderFor(track).filter((tier) => tier <= MAX_CREDIT_LIMIT);
   const next = ladder.filter((tier) => tier > currentLimit).slice(0, ahead);
   return [...ladder.filter((tier) => tier <= currentLimit), ...next];
}
