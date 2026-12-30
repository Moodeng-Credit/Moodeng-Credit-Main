import type { EvidenceKey, EvidenceRow } from '@/app/admin/scorecard/evidenceRows';
import { afterBasicsText, fromPay, type HouseholdBudget, signedMoney as money, sendMonthOf } from '@/app/admin/scorecard/householdBudget';
import { type IncomePicture, slipsPerMonth } from '@/app/admin/scorecard/incomePicture';
import type { Scorecard } from '@/app/admin/scorecard/scorecardModel';
import { familyTotals } from '@/lib/familyPeople';

// The four figures on top of the call sheet's left side. Nothing is worked out here: each one is the number its row below
// shows (householdBudget.ts for the pay, what is left and who lives on it; the Gambling row's own words for the betting).
// Pure.

export type GlanceTile = {
   key: 'pay' | 'left' | 'who' | 'betting';
   label: string;
   value: string;
   /** One short line under the figure. */
   line: string;
   /** Amber: something to ask about. */
   warn?: boolean;
   /** The evidence row it is from: a press goes there. */
   row: EvidenceKey;
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** How many payslips the month of pay was made of: the same order as buildHouseholdBudget picks them in. */
function payslipsLine(income: IncomePicture | null): string {
   const slip = income?.payslip;
   const count = sendMonthOf(income)?.count ?? income?.payslipsMonth?.count;
   if (count) return plural(count, 'payslip');
   if (income?.monthShort) return `${income.monthShort.have} of ${income.monthShort.need} payslips`;
   const need = Math.round(slipsPerMonth(slip?.periodDays ?? null) ?? 0);
   return need > 1 ? `1 of ${need} payslips` : need === 1 ? '1 payslip' : 'from payslips';
}

function payTile(h: HouseholdBudget | null, income: IncomePicture | null): GlanceTile {
   const tile = { key: 'pay', label: 'Pay a month', row: 'payslip' } as const;
   if (h?.payMonth == null) return { ...tile, value: 'Not known', line: income?.payslip ? 'see the payslip' : 'no payslip yet' };
   const line = h.payFrom === 'payslip' ? payslipsLine(income) : h.payFrom === 'seen' ? 'seen landing' : 'they say';
   return { ...tile, value: fromPay(h, h.payMonth), line };
}

/** "₱4,200 rent and bills": all that was taken off apart from the basics; null = nothing was. */
function costsLine(h: HouseholdBudget, takenPhp: number): string | null {
   if (takenPhp <= 0) return null;
   const words = [
      h.costs.rentPhp ? 'rent' : null,
      h.billsUsed.php || h.internetPhp ? 'bills' : null,
      h.costs.debtsPhp ? 'debts' : null,
      h.family?.schoolPhp ? 'school' : null,
      h.sendsPhp ? 'family' : null
   ].filter(Boolean);
   return `${money(takenPhp)} ${words.length > 2 ? 'monthly costs' : words.join(' and ')}`;
}

function leftTile(h: HouseholdBudget | null, row: EvidenceRow | undefined): GlanceTile {
   const tile = { key: 'left', label: 'Left each month', row: 'left' } as const;
   if (h?.payMonth == null) return { ...tile, value: 'Not known', line: 'pay not known' };
   const warn = row?.state === 'ask';
   if (h.leftAfterNeeds != null) {
      const costs = costsLine(h, h.payMonth - (h.needsPhp ?? 0) - h.leftAfterNeeds);
      return {
         ...tile,
         label: 'Left after basics',
         value: afterBasicsText(h) ?? money(h.leftAfterNeeds),
         line: h.notAsked ? `before ${h.notAsked}` : costs ? `and ${costs}` : 'no rent or bills to pay',
         warn: warn || h.leftAfterNeeds < 0
      };
   }
   if (h.leftAfterBills != null)
      return {
         ...tile,
         label: 'Left after bills',
         value: fromPay(h, h.leftAfterBills),
         line: costsLine(h, h.payMonth - h.leftAfterBills) ?? 'no rent or bills to pay',
         warn: warn || h.leftAfterBills < 0
      };
   return {
      ...tile,
      value: 'Not known',
      line: h.family?.unsure ? `not sure about ${h.family.unsure}` : `${h.notAsked ?? 'kids'} not asked`
   };
}

function whoTile(h: HouseholdBudget | null): GlanceTile {
   const tile = { key: 'who', label: 'Lives on it', row: 'left' } as const;
   if (h?.family) {
      const { home, awayPeople } = familyTotals(h.family.people);
      return {
         ...tile,
         row: 'family',
         value: home === 1 ? 'Just them' : `${home} at home`,
         line: awayPeople ? `+ ${awayPeople} somewhere else` : 'nobody else'
      };
   }
   const many = (n: number) => (n >= 5 ? '5+' : String(n));
   const kids = h?.kids ? `${many(h.kids)} kid${h.kids === 1 ? '' : 's'}` : null;
   const others = h?.others ? `${many(h.others)} other${h.others === 1 ? '' : 's'}` : null;
   if (h?.kids == null)
      return others
         ? { ...tile, value: `Them + ${others}`, line: 'kids not asked' }
         : { ...tile, value: 'Not asked', line: 'kids, other people' };
   if (h.others == null) return { ...tile, value: kids ? `Them + ${kids}` : 'Them, no kids', line: 'others not asked' };
   if (kids) return { ...tile, value: `Them + ${kids}`, line: others ? `+ ${others}` : 'nobody else' };
   return others ? { ...tile, value: `Them + ${others}`, line: 'no kids' } : { ...tile, value: 'Just them', line: 'nobody else' };
}

/** From the Gambling row's own words, so the two can never say different amounts. */
function bettingTile(row: EvidenceRow | undefined): GlanceTile {
   const tile = { key: 'betting', label: 'Betting', row: 'gambling' } as const;
   if (!row || row.state === 'missing') return { ...tile, value: 'Not checked', line: 'no history yet' };
   const warn = row.state === 'ask' || row.state === 'found';
   const inFact = warn ? /₱[\d,]*\d/.exec(row.fact)?.[0] : undefined;
   const spent = inFact ?? /(₱[\d,]*\d) went to betting/.exec(row.more ?? '')?.[1];
   const times = inFact ? /\b(\d+) (?:times|lines|payments)\b/.exec(row.fact)?.[1] : undefined;
   if (spent)
      return { ...tile, value: times ? `${spent}, ${times} times` : spent, line: warn ? row.word.toLowerCase() : 'in their history', warn };
   if (warn) return { ...tile, value: row.word, line: 'no amount read', warn };
   if (row.state === 'covered') return { ...tile, value: 'None seen', line: 'a month or more read' };
   if (row.word === 'None found yet') return { ...tile, value: 'None seen', line: 'not a full check' };
   const line = /^Nothing flagged/.test(row.fact)
      ? 'nothing flagged so far'
      : /^No money history/.test(row.fact)
        ? 'no history read yet'
        : 'not all could be read';
   return { ...tile, value: row.word, line };
}

/** Pure: the four tiles, in reading order. */
export function glanceTiles(card: Pick<Scorecard, 'household' | 'income'>, rows: readonly EvidenceRow[]): GlanceTile[] {
   const row = (key: EvidenceKey) => rows.find((r) => r.key === key);
   return [
      payTile(card.household, card.income),
      leftTile(card.household, row('left')),
      whoTile(card.household),
      bettingTile(row('gambling'))
   ];
}

/** Something on the card is amber or red. Pure. */
export const needsAttention = (rows: readonly EvidenceRow[]): boolean => rows.some((r) => r.state === 'ask' || r.state === 'found');
