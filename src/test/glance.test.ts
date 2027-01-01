// The four figures on top of the call sheet: each one is the figure of its row on the evidence card, never a second sum.
// Every person and amount is invented.
import { describe, expect, it } from 'vitest';

import { buildEvidenceCard, type EvidenceKey } from '@/app/admin/scorecard/evidenceRows';
import { type GlanceTile, glanceTiles, needsAttention } from '@/app/admin/scorecard/glance';
import { buildHouseholdBudget } from '@/app/admin/scorecard/householdBudget';
import { buildIncomePicture, type IncomePicture } from '@/app/admin/scorecard/incomePicture';
import type { Scorecard } from '@/app/admin/scorecard/scorecardModel';
import type { DossierUser } from '@/app/admin/user/userDossierModel';

const slip = (from: string, to: string, net = 11000, gross = 12000, currency = 'PHP') => ({
   created_at: `${to}T05:00:00Z`,
   doc_type: 'payslip',
   status: 'done',
   verdict: 'looks_good',
   extracted: {
      currency,
      period_start: from,
      period_end: to,
      payslip: { employer: 'Sample Trading Inc.', gross_pay: gross, net_pay: net, total_deductions: gross - net, deduction_lines: [] }
   }
});
const HALF_2 = slip('2026-11-16', '2026-11-30');
const HALF_1 = slip('2026-11-01', '2026-11-15');
const WEEKS = [
   ['2026-11-02', '2026-11-08'],
   ['2026-11-09', '2026-11-15'],
   ['2026-11-16', '2026-11-22'],
   ['2026-11-23', '2026-11-29']
].map(([a, b]) => slip(a, b, 5000, 5500));
const pictureOf = (docs: unknown[]) => buildIncomePicture({ docs } as unknown as Parameters<typeof buildIncomePicture>[0]);

const costs = (rent: number | null, bills: number | null, debts: number | 'no' | null) => ({
   answers: {
      ...(rent == null ? {} : { rent: rent ? { mode: 'pay', amount: rent } : { mode: 'none' } }),
      ...(bills == null ? {} : { bills: bills ? { none: false, amount: bills } : { none: true } }),
      ...(debts == null ? {} : { debts: debts === 'no' ? { has: 'no' } : { has: 'yes', monthly: debts } })
   }
});
const SAID = { gross: 16000, net: 15000, loans: [], loan_month: 0, months_left: null, advance: 0, remit: 0, paluwagan: 0, payday: '15_30' };

type Setup = {
   docs?: unknown[];
   user?: Record<string, unknown>;
   bet?: { score: number | null; fact: string };
   betPhp?: number;
   history?: boolean;
};
function see({ docs = [], user = {}, bet, betPhp, history }: Setup) {
   const read = pictureOf(docs);
   const income = history
      ? ({
           payslips: [],
           payslip: null,
           missing: [],
           currency: 'PHP',
           ...read,
           history: { days: 35, paper: 'GCash history' }
        } as unknown as IncomePicture)
      : read;
   const card = {
      cells: [{ key: 'gambling', label: '', group: 'musts', score: bet?.score ?? null, fact: bet?.fact ?? 'No money history read yet' }],
      weakMusts: [],
      verdict: null,
      income,
      goes: betPhp ? { currency: 'PHP', paper: 'GCash history', kinds: [{ kind: 'betting', php: betPhp }] } : null,
      household: buildHouseholdBudget({ user, income, goes: null }),
      whoseBetting: null,
      billPhotos: []
   } as unknown as Scorecard;
   const { rows } = buildEvidenceCard(card, null, user as unknown as DossierUser);
   const tiles = glanceTiles(card, rows);
   return {
      card,
      rows,
      tile: (k: GlanceTile['key']) => tiles.find((t) => t.key === k) as GlanceTile,
      row: (k: EvidenceKey) => rows.find((r) => r.key === k) as (typeof rows)[number]
   };
}

describe('pay a month', () => {
   it('two payslips: the same figure as the Payslip row', () => {
      const v = see({ docs: [HALF_2, HALF_1] });
      expect(v.tile('pay')).toMatchObject({ value: '₱22,000', line: '2 payslips', row: 'payslip' });
      expect(v.row('payslip').fact).toContain(`${v.tile('pay').value} received in a month`);
      expect(v.row('left').fact).toContain(v.tile('pay').value);
   });
   it('one of the two payslips: the figure the sums use, and it says so', () => {
      const v = see({ docs: [HALF_2] });
      expect(v.tile('pay')).toMatchObject({ value: 'about ₱22,000', line: '1 of 2 payslips' });
      expect(v.row('left').fact).toContain('about ₱22,000 a month');
   });
   it('a send averaged over more than a month is counted as the sum counts it: one half, doubled', () => {
      const income = pictureOf([HALF_2]) as IncomePicture;
      const averaged = { ...income, payslip: { ...income.payslip, month: { net: 20000, count: 3 } } } as IncomePicture;
      const household = buildHouseholdBudget({ user: { about_kids: 0 }, income: averaged, goes: null });
      expect(household?.paySource).toBe('one half-month payslip, doubled');
      expect(glanceTiles({ household, income: averaged }, [])[0]).toMatchObject({ value: 'about ₱22,000', line: '1 of 2 payslips' });
   });
   it('four weeks are brought up to a month, as in the sums', () => {
      const v = see({ docs: WEEKS });
      expect(v.tile('pay')).toMatchObject({ value: '₱21,667', line: '4 payslips' });
      expect(v.row('left').fact).toContain('₱21,667 a month');
   });
   it('only their word, and nothing at all', () => {
      const said = see({ user: { pay_answers: SAID } });
      expect(said.tile('pay')).toMatchObject({ value: '₱15,000', line: 'they say' });
      expect(said.row('left').fact).toContain('₱15,000 a month (as they say)');
      expect(see({}).tile('pay')).toMatchObject({ value: 'Not known', line: 'no payslip yet' });
      expect(see({ docs: [slip('2026-11-16', '2026-11-30', 900, 1000, 'USD')] }).tile('pay')).toMatchObject({
         value: 'Not known',
         line: 'see the payslip'
      });
   });
});

describe('what is left', () => {
   const docs = [HALF_2, HALF_1];
   it('after basics when we know who lives on it, with what else came off', () => {
      const v = see({ docs, user: { about_kids: 2, about_others: 0, loan_checkin: costs(3000, 1200, 'no') } });
      expect(v.tile('left')).toMatchObject({
         label: 'Left after basics',
         value: '₱8,800 to ₱13,240',
         line: 'and ₱4,200 rent and bills',
         warn: false
      });
      expect(v.row('left').fact.startsWith('₱8,800 to ₱13,240 after basics and school for 3 people. ')).toBe(true);
   });
   it('after bills when we do not: the figure of the row', () => {
      const v = see({ docs, user: { loan_checkin: costs(3000, 0, 'no') } });
      expect(v.tile('left')).toMatchObject({ label: 'Left after bills', value: '₱19,000', line: '₱3,000 rent' });
      expect(v.row('left').fact.startsWith(v.tile('left').value)).toBe(true);
   });
   it('says what is not in it yet', () => {
      expect(see({ docs, user: { about_kids: 1 } }).tile('left').line).toBe('before rent, bills and debts');
      expect(see({ docs }).tile('left')).toMatchObject({ value: 'Not known', line: 'rent, bills and debts not asked' });
      expect(see({}).tile('left')).toMatchObject({ value: 'Not known', line: 'pay not known' });
   });
   it('one of the two payslips: "about" on what is left too', () => {
      const v = see({ docs: [HALF_2], user: { about_kids: 0, about_others: 0, loan_checkin: costs(3000, 1200, 'no') } });
      expect(v.tile('left').value).toBe('about ₱14,800 to ₱15,900');
      expect(v.row('left').fact.startsWith('About ₱14,800 to ₱15,900 after basics for one person. About ₱17,800 of')).toBe(true);
      expect(see({ docs: [HALF_2], user: { loan_checkin: costs(3000, 1200, 'no') } }).tile('left').value).toBe('about ₱17,800');
   });
   it('on both sides of zero: the range, and nothing alarming', () => {
      const v = see({ docs, user: { about_kids: 3, about_others: 1, loan_checkin: costs(9000, 2000, 3000) } });
      expect(v.tile('left')).toMatchObject({ value: '−₱6,100 to ₱780', warn: false });
      expect(v.row('left').state).not.toBe('ask');
      expect(v.row('left').fact.startsWith('−₱6,100 to ₱780 after basics and school for ')).toBe(true);
   });
   it('below zero is amber', () => {
      const v = see({ docs, user: { about_kids: 3, about_others: 1, loan_checkin: costs(12000, 2000, 3000) } });
      expect(v.tile('left')).toMatchObject({ value: '−₱9,100 to −₱2,220', line: 'and ₱17,000 monthly costs', warn: true });
      // The row under it says the same, first and in the same colour, and the bar above marks the part.
      expect(v.row('left')).toMatchObject({ state: 'ask', word: 'Ask about it' });
      expect(v.row('left').fact.startsWith('−₱9,100 to −₱2,220 after basics and school for ')).toBe(true);
      expect(needsAttention([v.row('left')])).toBe(true);
   });
});

it('who lives on it', () => {
   const who = (about_kids: unknown, about_others?: unknown) => {
      const { value, line } = see({ docs: [HALF_2], user: { about_kids, about_others } }).tile('who');
      return `${value} / ${line}`;
   };
   expect(who(0, 0)).toBe('Just them / nobody else');
   expect(who(2, 0)).toBe('Them + 2 kids / nobody else');
   expect(who(1, 2)).toBe('Them + 1 kid / + 2 others');
   expect(who(0, 1)).toBe('Them + 1 other / no kids');
   expect(who(5)).toBe('Them + 5+ kids / others not asked');
   expect(who(0)).toBe('Them, no kids / others not asked');
   expect(who(null, 1)).toBe('Them + 1 other / kids not asked');
   expect(who(null)).toBe('Not asked / kids, other people');
});

describe('with the "Your family" card', () => {
   const docs = [HALF_2, HALF_1];
   const NOBODY = { kids: 0, partner: 0, parents: 0, others: 0 };
   const family = {
      v: 1,
      home: { ...NOBODY, kids: 2, partner: 1 },
      helper: { who: 'partner', share: 'half' },
      away: [{ who: 'parents', n: 2, php: 2000 }],
      school: { php: 1000 }
   };
   const loan_checkin = costs(3000, 1200, 'no');
   it('the tile and the closed row say the same range, with the helper, school and the money sent in it', () => {
      const v = see({ docs, user: { family, loan_checkin } });
      expect(v.tile('left')).toMatchObject({ value: '₱10,150 to ₱11,855', line: 'and ₱7,200 monthly costs', warn: false });
      expect(v.row('left').fact).toBe(
         '₱10,150 to ₱11,855 after basics for 4 people. ₱14,800 of ₱22,000 a month (on the payslip), after rent, bills, debts, school and money to family'
      );
      expect(v.tile('who')).toMatchObject({ value: '4 at home', line: '+ 2 somewhere else', row: 'family' });
   });
   it('one of the two payslips: still "about"', () => {
      expect(see({ docs: [HALF_2], user: { family, loan_checkin } }).tile('left').value).toBe('about ₱10,150 to ₱11,855');
   });
   it('not sure how much: no figure anywhere, and the reason', () => {
      const v = see({ docs, user: { family: { ...family, away: [{ who: 'parents', n: 2, php: null }] }, loan_checkin } });
      expect(v.tile('left')).toMatchObject({ value: 'Not known', line: 'not sure about money to their parents' });
      expect(v.row('left')).toMatchObject({
         state: 'partly',
         fact: 'Pay is ₱22,000 a month (on the payslip). Not known yet: money to their parents'
      });
   });
});

describe('betting: what its row says', () => {
   it('found: the amount and how often, in amber', () => {
      const v = see({ history: true, bet: { score: 0, fact: 'Betting on gcash statement: ₱7,400, 7 times (TestBet)' } });
      expect(v.tile('betting')).toMatchObject({ value: '₱7,400, 7 times', line: 'found', warn: true, row: 'gambling' });
      expect(v.row('gambling').fact).toContain('₱7,400, 7 times');
      expect(needsAttention(v.rows)).toBe(true);
   });
   it('the amount can be in the second line of the row, or not read at all', () => {
      const v = see({ history: true, bet: { score: 50, fact: 'May be betting: Sample Gaming' }, betPhp: 720 });
      expect(v.tile('betting')).toMatchObject({ value: '₱720', line: 'ask about it', warn: true });
      expect(v.row('gambling').more).toContain('₱720 went to betting');
      expect(see({ history: true, bet: { score: 50, fact: 'They play online games' } }).tile('betting')).toMatchObject({
         value: 'Ask about it',
         line: 'no amount read',
         warn: true
      });
   });
   it('none, and not checked, are grey; none is never said without a read', () => {
      const none = see({ history: true, bet: { score: 100, fact: 'None found in a month or more of money history' } });
      expect(none.tile('betting')).toMatchObject({ value: 'None seen', line: 'a month or more read' });
      expect(none.tile('betting').warn).toBeFalsy();
      expect(needsAttention(none.rows)).toBe(false);
      expect(
         see({ history: true, bet: { score: 75, fact: 'None found, but under a month of history read' } }).tile('betting')
      ).toMatchObject({
         value: 'None seen',
         line: 'not a full check'
      });
      expect(
         see({ history: true, bet: { score: null, fact: 'Nothing flagged in the money history they sent' } }).tile('betting')
      ).toMatchObject({
         value: 'Not fully checked',
         line: 'nothing flagged so far'
      });
      expect(see({}).tile('betting')).toMatchObject({ value: 'Not checked', line: 'no history yet' });
   });
});
