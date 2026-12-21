// TEAM ONLY. The five income tiers: their names, the tier table and its peso edges (review 2026-11-30, S9).
//
// Nothing in here may reach a borrower's browser. Only the /admin pages import this file, and App.tsx loads
// those pages with lazy(), so the build puts all of this in the team chunks. Two guards:
//   - src/test/bundleNoTiers.test.ts: no file outside src/app/admin imports this module (or anything that
//     re-exports it), and App.tsx imports the admin pages lazily only;
//   - scripts/check-bundle-no-tiers.mjs (pnpm run check:bundle): the BUILT files a borrower can load hold no
//     tier name, no tier table and no peso edges next to tier data.
// Borrower code gets its own rule from public.my_limit_ceiling and nothing else (src/config/creditTiers.ts).
import { type GrowthRule, growthRuleFor, type LadderGroupId, type LadderInfo } from '@/config/creditTiers';

// Everything the borrower module has, so a team page (and the tests that compare the three copies of the
// table) can read the whole ladder from one place.
export * from '@/config/creditTiers';

/**
 * THE FIVE TIERS (George, 2026-11-30; docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md section 1d and its
 * addenda). By PROVEN monthly income in pesos (the lower of what they said and what was shown; with no
 * proof nobody is above tier 2). The names are for the team only: a borrower never sees a tier and is never
 * told that tiers differ. The ids g1..g5 are kept from the first build (g1 = tier 1 ... g5 = tier 5).
 * This table is the one place the numbers live in the WEBSITE's TypeScript (the edge functions have their
 * own copy, supabase/functions/_shared/creditAndPoints.ts); the database has the same table
 * (app_private.ladder_groups, migration 20261129100000) and decides which tier a borrower is in
 * (app_private.limit_ceiling -> `group`). src/test/creditLeveling.test.ts checks all three copies.
 * Tier 2's step and spin are 2 since the +$1 rule went live (app_private.repay_plus_one_from, 2026-12-06): the
 * database raises its own 1 to 2 (migration 20261206190000). The edge functions' copy still says 1; it is used
 * there only for the "up to" amount in team alerts (creditProgression.ts), never for the raise itself.
 *
 *   tier 1  NO LOAN   under P10,000             no loans; an existing borrower keeps the limit they have
 *   tier 2  STARTER   P10,000 to P14,000        cap $25, starts $10, at most $3 in any 30 days, step up to +$2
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
   g2: { id: 'g2', tier: 2, name: 'STARTER', minPhp: 10_000, start: 10, top: 25, mode: 'budget', budget: 3, step: 2, earlyMax: 2 },
   g3: { id: 'g3', tier: 3, name: 'CORE', minPhp: 14_000, start: 15, top: 35, mode: 'budget', budget: 5, step: 5, earlyMax: 2 },
   g4: { id: 'g4', tier: 4, name: 'GROWTH', minPhp: 20_000, start: 15, top: 60, mode: 'budget', budget: 10, step: 10, earlyMax: 5 },
   g5: { id: 'g5', tier: 5, name: 'PRIME', minPhp: 25_000, start: 15, top: 80, mode: 'budget', budget: 10, step: 10, earlyMax: 5 }
};
export const LADDER_GROUP_IDS: readonly LadderGroupId[] = ['g1', 'g2', 'g3', 'g4', 'g5'];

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
 * What app_private.limit_ceiling says about a borrower, as the team pages and the edge functions hold it:
 * with the tier id. `group` null = a legacy joiner, Indonesia, or not known.
 */
export type TierLadderInfo = LadderInfo & { group?: LadderGroupId | null };

/**
 * The growth rule for ONE loan, from the tier id when the mode is not given (the same answer as the edge
 * functions' growthRuleFor, supabase/functions/_shared/creditAndPoints.ts).
 */
export const growthRuleForTier = (
   info: TierLadderInfo | null | undefined,
   fundedAt?: string | number | Date | null,
   now: number = Date.now()
): GrowthRule => growthRuleFor(info ? { mode: info.mode ?? ladderGroup(info.group)?.mode, oldRule: info.oldRule } : info, fundedAt, now);
