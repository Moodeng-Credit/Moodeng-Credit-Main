import { getNextCreditTier, isLegacyJoiner, MAX_CREDIT_LIMIT, OLD_CREDIT_TIERS } from '@/config/creditTiers';

/**
 * Which growth rule a borrower's wording follows (spec 2026-11-29, sections 0 and 1b). The cut-off is the
 * same one the step function uses (creditTiers isLegacyJoiner, joined before 2026-09-01 Bangkok): legacy
 * joiners keep the old ladder's steps ($20 → $40 → $60 …); everyone else, September joiners included, is on
 * the ladder and never steps more than +$10. The October "Track A/B" date no longer picks any wording.
 */
export type LadderKind = 'legacy' | 'ladder';

export const ladderKind = (joinedAt?: string | number | Date | null): LadderKind => (isLegacyJoiner(joinedAt) ? 'legacy' : 'ladder');

/** Team-only, plain: "legacy" or "ladder", with the reason for legacy. */
export const ADMIN_LADDER_LABEL: Record<LadderKind, { badge: string; title: string }> = {
   legacy: { badge: 'Legacy', title: 'legacy: joined before Sept 2026, old ladder steps ($20 → $40 → $60 …)' },
   ladder: { badge: 'Ladder', title: 'ladder: steps of at most +$10, growth by their income group' }
};

export const adminLadderLabel = (joinedAt?: string | number | Date | null) => ADMIN_LADDER_LABEL[ladderKind(joinedAt)];

// ── the borrower's "your next limits" card (CreditTrackCard) ──────────────────────────────────────────────
// Borrowers only ever see their own rule and are never told others differ (spec section 0), so the copy
// says nothing about joining early or about other borrowers. Never "level", "wallet", "limited".
export type LadderCardLanguage = 'en' | 'fil';

const CARD_COPY: Record<LadderCardLanguage, { title: string; body: string; button: string }> = {
   en: { title: 'Your next limits', body: 'Pay back a full loan on time and your limit grows.', button: 'Got it' },
   fil: { title: 'Mga susunod mong limit', body: 'Bayaran on time ang buong loan at lalaki ang limit mo.', button: 'Sige' }
};

export type LadderCardView = { title: string; body: string; button: string; steps: number[] };

/**
 * What the card shows, or null for no card. Only legacy joiners get it: their steps are the old ladder's
 * and known here. Anyone on the ladder grows by a rule this card can't see (a monthly budget or +$10, by
 * income group), so a row of fixed steps would be wrong for some of them: they see their next limit on the
 * Dashboard instead. Also no card at or above the top.
 */
export function ladderCardView(joinedAt: string | number | Date | null | undefined, limit: number, language: LadderCardLanguage): LadderCardView | null {
   if (ladderKind(joinedAt) !== 'legacy') return null;
   if (!(limit > 0) || limit >= MAX_CREDIT_LIMIT || limit >= OLD_CREDIT_TIERS[OLD_CREDIT_TIERS.length - 1]) return null;
   const first = getNextCreditTier(limit, joinedAt);
   const second = getNextCreditTier(first, joinedAt);
   const steps = [...new Set([limit, first, second])].filter((amount) => amount <= MAX_CREDIT_LIMIT);
   const copy = CARD_COPY[language] ?? CARD_COPY.en;
   return { ...copy, steps };
}
