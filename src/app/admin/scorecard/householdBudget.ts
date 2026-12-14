import type { IncomePicture } from '@/app/admin/scorecard/incomePicture';
import type { MoneyGoes } from '@/app/admin/scorecard/moneyGoes';
import { type PayAnswers, payAnswersFrom } from '@/lib/payAnswers';

// The scorecard's household line (Jimmy 2026-12-14): how many people live on this person's money, what their basics
// cost, and what the pay leaves after that. Deductions only read right next to family size: nothing left at the end
// of the month is ordinary with a family to feed, and a question when nobody else lives on the money.
//
// That question is a flag for a person on the team to ask about. It is NOT a gambling finding: the money can also be
// rent, a debt they did not tell us about, people they support and did not count, or pay we read wrong. Gambling is
// still only what the papers show (scorecardModel.ts gamblingCell).
//
// Team only, display only: no stored number, rule, limit or decision reads it. Pure: no I/O, no clock.

/**
 * One person's basics for a month (food, transport, load), in pesos. A starting figure, not a measured one: change
 * it here when the team has a better number. Rent and bills are not in it.
 */
export const NEEDS_PER_PERSON_PHP = 3000;
/** Money out within this share of the pay counts as "all of it goes out". */
export const ALL_OUT_SHARE = 0.95;
/** The flag needs at least this much pay beyond one person's basics: below it, nothing left is no surprise. */
export const FLAG_MIN_SPARE_PHP = 2000;
/** A money history shorter than this cannot stand for a month. */
export const MONTH_MIN_DAYS = 25;

/**
 * Government contributions and tax take 4% to 13% of gross where we can see them (docs/deductions/README.md). Up to
 * this share of gross is counted as normal before anything is called unexplained.
 */
export const GOV_NORMAL_SHARE = 0.15;
/** The pay-gap flag needs at least this much unexplained, and at least this share of gross. */
export const GAP_MIN_PHP = 1000;
export const GAP_MIN_SHARE = 0.05;

export type HouseholdUser = { about_kids?: string | number | null; about_others?: string | number | null; pay_answers?: unknown };

/** What the "Your pay" card says leaves their pay that nothing they told us accounts for. */
export type PayGap = {
   /** gross − what lands. */
   takenPhp: number;
   /** Loans from pay and a cash advance, as they named them. */
   namedPhp: number;
   /** takenPhp − normal government deductions − namedPhp; only when it is big enough to ask about. */
   gapPhp: number;
   text: string;
};

/**
 * The hidden-loan check on their own numbers: take-home well below gross minus normal government deductions and the
 * loans they named. null = no answer, or nothing big enough to ask about. A question for the team, never a finding. Pure.
 */
export function payGapOf(pay: PayAnswers | null): PayGap | null {
   if (!pay) return null;
   const takenPhp = pay.gross - pay.net;
   const namedPhp = pay.loan_month + pay.advance;
   const gapPhp = Math.round(takenPhp - pay.gross * GOV_NORMAL_SHARE - namedPhp);
   if (gapPhp < Math.max(GAP_MIN_PHP, pay.gross * GAP_MIN_SHARE)) return null;
   const named = namedPhp > 0 ? ` and the ${peso(namedPhp)} in loans and advances they named` : '';
   return {
      takenPhp,
      namedPhp,
      gapPhp,
      text: `About ${peso(gapPhp)} a month leaves their pay that government deductions${named} do not explain (${peso(pay.gross)} pay, ${peso(pay.net)} received). Most often this is a loan they did not mention. Ask what it is.`
   };
}

export type HouseholdFlag = {
   /** Pay beyond one person's basics that went out and nothing accounts for. */
   sparePhp: number;
   text: string;
   /** What the same history already names (lenders, betting), so the team does not ask about it twice. */
   known: string | null;
};

export type HouseholdBudget = {
   /** As they said; null = never asked or not answered. A card's "5+" is 5: read it as "5 or more". */
   kids: number | null;
   others: number | null;
   /** Them plus kids plus others; null until both are answered. */
   people: number | null;
   /** Pay after deductions for a month: from the payslip (a half-month payslip counts twice), else what they said they receive; null = neither. */
   payMonth: number | null;
   /** Where payMonth comes from. */
   payFrom: 'payslip' | 'said' | null;
   /** The "Your pay" card, as they answered it; null = not answered. */
   pay: PayAnswers | null;
   /** Money sent to family plus paluwagan, a month, as they said; 0 when none or not answered. */
   sendsPhp: number;
   /** The hidden-loan question on their own numbers; null = nothing to ask. */
   payGap: PayGap | null;
   /** people × NEEDS_PER_PERSON_PHP. */
   needsPhp: number | null;
   /** payMonth − needsPhp − sendsPhp; can be below zero. */
   leftAfterNeeds: number | null;
   /** Money out in the history, scaled to 30 days, without what went to their own accounts; null = no month of history. */
   outMonth: number | null;
   flag: HouseholdFlag | null;
};

const count = (v: unknown): number | null => {
   if (v == null || v === '') return null;
   const n = Number(v);
   return Number.isInteger(n) && n >= 0 && n <= 20 ? n : null;
};
const round = (n: number) => Math.round(n);

/** How many payslips like this one make a month; null = the days it covers are not known or make no pay cycle. */
export const slipsPerMonth = (periodDays: number | null): number | null => {
   if (periodDays == null) return null;
   if (periodDays >= 27 && periodDays <= 31) return 1;
   if (periodDays >= 13 && periodDays <= 16) return 2;
   if (periodDays >= 6 && periodDays <= 8) return 52 / 12;
   return null;
};

const peso = (n: number) => `₱${String(round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

/**
 * The household line, or null when there is nothing to say (family never answered and no payslip).
 * Pesos only: the basics figure is in pesos, so a paper in another currency gets the family size and no sums.
 */
export function buildHouseholdBudget(input: {
   user: HouseholdUser | null | undefined;
   income: IncomePicture | null;
   goes: MoneyGoes | null;
}): HouseholdBudget | null {
   const kids = count(input.user?.about_kids);
   const others = count(input.user?.about_others);
   const people = kids != null && others != null ? 1 + kids + others : null;

   const slip = input.income?.payslip ?? null;
   const php = (input.income?.currency ?? 'PHP') === 'PHP';
   const perMonth = slip ? slipsPerMonth(slip.periodDays) : null;
   const slipMonth = slip && php && perMonth != null && slip.net > 0 ? round(slip.net * perMonth) : null;
   const pay = payAnswersFrom(input.user?.pay_answers);
   const payMonth = slipMonth ?? pay?.net ?? null;
   const payFrom = slipMonth != null ? 'payslip' : pay ? 'said' : null;
   if (people == null && payMonth == null && kids == null) return null;

   const sendsPhp = pay ? pay.remit + pay.paluwagan : 0;
   const needsPhp = people != null ? people * NEEDS_PER_PERSON_PHP : null;
   const leftAfterNeeds = payMonth != null && needsPhp != null ? payMonth - needsPhp - sendsPhp : null;

   const g = input.goes && input.goes.currency === 'PHP' && (input.goes.days ?? 0) >= MONTH_MIN_DAYS ? input.goes : null;
   const kindPhp = (kind: string) => g?.kinds.find((k) => k.kind === kind)?.php ?? 0;
   const outMonth = g ? round(((g.outPhp - kindPhp('own')) * 30) / (g.days as number)) : null;

   let flag: HouseholdFlag | null = null;
   if (people === 1 && payMonth != null && outMonth != null && leftAfterNeeds != null) {
      const allOut = outMonth >= payMonth * ALL_OUT_SHARE;
      if (allOut && leftAfterNeeds >= FLAG_MIN_SPARE_PHP) {
         const known = [
            kindPhp('lender') > 0 ? `${peso(kindPhp('lender'))} of it went to lenders` : null,
            kindPhp('betting') > 0 ? `${peso(kindPhp('betting'))} to betting` : null
         ].filter(Boolean);
         flag = {
            sparePhp: leftAfterNeeds,
            text: `Nobody else lives on this money, yet all of it goes out: ${peso(payMonth)} pay after deductions, ${peso(outMonth)} out in a month. About ${peso(leftAfterNeeds)} is more than one person’s basics. Ask where it goes: gambling, a debt we don’t know about, or people they support.`,
            known: known.length ? known.join(', ') : null
         };
      }
   }

   return { kids, others, people, payMonth, payFrom, pay, sendsPhp, payGap: payGapOf(pay), needsPhp, leftAfterNeeds, outMonth, flag };
}

/** "Them + 2 kids + 1 other = 4 people"; "Just them"; null until both are answered. Pure. */
export function householdText(b: Pick<HouseholdBudget, 'kids' | 'others' | 'people'>): string | null {
   if (b.people == null || b.kids == null || b.others == null) return null;
   if (b.people === 1) return 'Just them';
   const more = (n: number) => (n >= 5 ? '5 or more' : String(n));
   const parts = [
      b.kids ? `${more(b.kids)} kid${b.kids === 1 ? '' : 's'}` : null,
      b.others ? `${more(b.others)} other${b.others === 1 ? '' : 's'}` : null
   ].filter(Boolean);
   const atLeast = b.kids >= 5 || b.others >= 5 ? 'at least ' : '';
   return `Them + ${parts.join(' + ')} = ${atLeast}${b.people} people`;
}

export const householdMoney = peso;
