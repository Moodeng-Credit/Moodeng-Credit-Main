import { andList, groupText, type HouseholdBudget, householdMoney as peso } from '@/app/admin/scorecard/householdBudget';
import { MONTH_MIN_DAYS } from '@/app/admin/scorecard/householdBudget';
import type { MoneyGoes } from '@/app/admin/scorecard/moneyGoes';
import { FAMILY_WHO, type FamilyPeople, familyTotals, type FamilyWho } from '@/lib/familyPeople';
import type { WhoAnswer } from '@/lib/moneyGoes/whoIsThis';

import { familyWords } from '../../../../supabase/functions/_shared/familyChange';

// What Emma sees of the "Your family" card on the call sheet (Emma and George 2026-12-29: "a card listing family
// obligations"). It is there to understand the budget and to have something kind to ask: nothing here is a finding, a
// grade or a reason for a no. Pure.

export type FamilyQuestion = {
   key: 'payback' | 'half' | 'pay_card' | 'both_ways' | 'who_pays' | 'before' | 'unsure';
   /** What does not fit yet. */
   say: string;
   /** The words to use. */
   ask: string;
};
/** At most this many at once: Emma has one call. */
const MOST = 2;

const objOf = (v: unknown): Record<string, unknown> =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** Kids and everybody else on the card, at home or somewhere else: the same two numbers save_family_people writes. Pure. */
const cardSize = (p: FamilyPeople): { kids: number; others: number } => {
   const away = (who: FamilyWho) => p.away.find((x) => x.who === who)?.n ?? 0;
   const all = (who: FamilyWho) => p.home[who] + away(who);
   return { kids: all('kids'), others: all('partner') + all('parents') + all('others') };
};

/** Pure: what to ask about their family, the most useful first. Empty without the card. */
export function familyQuestions(h: HouseholdBudget | null | undefined, loanCheckin: unknown): FamilyQuestion[] {
   const f = h?.family;
   if (!h || !f) return [];
   const lc = objOf(loanCheckin);
   const [answers, signUp] = [objOf(lc.answers), objOf(lc.sign_up)];
   const said = (k: string) => answers[k] ?? signUp[k];
   const t = familyTotals(f.people);
   // Whoever helps to pay does not live on this money.
   const helps = f.people.helper ? f.people.home[f.people.helper.who] : 0;
   const supported = t.home - 1 - helps + t.awayPeople;
   const month = f.sentPhp + f.schoolPhp;
   const remit = h.pay?.remit ?? 0;
   const side = objOf(said('side')).from;
   const billsBy = objOf(said('billsby')).who;
   const out: Array<FamilyQuestion | false> = [
      said('payback') === 'family' &&
         supported > 0 && {
            key: 'payback',
            say: `They said family will help pay the loan back, and ${supported} ${supported === 1 ? 'person lives' : 'people live'} on their money.`,
            ask: 'Who in the family would help, and do they have their own income?'
         },
      h.payMonth != null &&
         month > h.payMonth / 2 && {
            key: 'half',
            say: `${peso(month)} a month for family is more than half of their pay (${peso(h.payMonth)}).`,
            ask: 'Is it this much every month, or only some months?'
         },
      remit > 0 &&
         !t.awayUnsure.length &&
         Math.abs(remit - t.awayPhp) > Math.max(500, remit / 4) && {
            key: 'pay_card',
            say: `On “Your pay” they typed ${peso(remit)} sent to family. Here it is ${peso(t.awayPhp)}.`,
            ask: 'Which one is right for a usual month?'
         },
      (said('work') === 'family' || (Array.isArray(side) && side.includes('family'))) &&
         t.awayPeople > 0 && {
            key: 'both_ways',
            say: 'They get money from family, and they send money to family.',
            ask: 'Who sends you money, and who do you send it to?'
         },
      (billsBy === 'family' || billsBy === 'partner') &&
         t.home > 1 &&
         !f.people.helper && {
            key: 'who_pays',
            say: `Before, they said ${billsBy === 'partner' ? 'their partner pays' : 'family pays'} the bills. Here nobody else pays for the home.`,
            ask: 'Who pays the rent and the bills now?'
         },
      // Their numbers from "About you" or the interview, kept when this card gave other ones (users.family_before).
      f.before !== undefined && {
         key: 'before',
         say: `Before this card they said: ${familyWords(f.before)}. On the card: ${familyWords(cardSize(f.people))}.`,
         ask: 'Has something changed at home?'
      },
      Boolean(f.unsure) && {
         key: 'unsure',
         say: `They were not sure how much: ${f.unsure}.`,
         ask: 'About how much is it in a usual month?'
      }
   ];
   return out.filter((q): q is FamilyQuestion => q !== false).slice(0, MOST);
}

/** The row's one line: "4 at home, ₱3,000 a month for family". Pure. */
export function familyFact(h: HouseholdBudget): string | null {
   const f = h.family;
   if (!f) return null;
   const { home } = familyTotals(f.people);
   const month = f.sentPhp + f.schoolPhp;
   const cost = f.unsure
      ? `${month ? `${peso(month)} a month and ` : ''}${f.unsure}: not sure how much`
      : month
        ? `${peso(month)} a month for family`
        : 'nothing sent to family';
   return `${home === 1 ? 'Just them at home' : `${home} at home`}, ${cost}`;
}

/** Where they live, as boxes: who, how many. Pure. */
export const atHome = (h: HouseholdBudget): Array<{ who: FamilyWho; n: number }> =>
   h.family ? FAMILY_WHO.flatMap((who) => (h.family?.people.home[who] ? [{ who, n: h.family.people.home[who] }] : [])) : [];

/**
 * Money a month to people the borrower themselves named as family or partner ("Who is this?", moneyAsks.ts). A history
 * never says who a person is, so without their own answer there is nothing to compare: null, and no box. Pure.
 */
export function namedFamilyMonth(goes: MoneyGoes | null | undefined, said: ReadonlyMap<string, WhoAnswer> | undefined): number | null {
   if (!goes || goes.currency !== 'PHP' || (goes.days ?? 0) < MONTH_MIN_DAYS || !said) return null;
   const named = goes.recipients.filter((r) => ['family', 'partner'].includes(said.get(r.key) ?? ''));
   return named.length ? Math.round((named.reduce((n, r) => n + r.php, 0) * 30) / (goes.days as number)) : null;
}

/** "school and 2 parents somewhere else": what the first figure is for. Pure. */
export function monthFor(h: HouseholdBudget): string {
   const f = h.family;
   if (!f) return '';
   const parts = [f.schoolPhp ? 'school' : null, ...f.people.away.filter((x) => x.php !== null).map((x) => groupText(x.who, x.n))].filter(
      (x): x is string => x !== null
   );
   if (f.sentFromPay) return 'the amount from “Your pay”';
   return parts.length ? `${andList(parts)}, they say` : f.unsure ? 'they were not sure' : 'no school costs, nothing sent';
}
