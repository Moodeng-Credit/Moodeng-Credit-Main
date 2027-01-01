// The "Your family" card: its answer, the sum of what is left each month, and what the team sees and can ask. All made up.
import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { FamilyBlock } from '@/app/admin/scorecard/FamilyBlock';
import { familyFact, familyQuestions, namedFamilyMonth } from '@/app/admin/scorecard/familyView';
import { basicsAfterHelp, basicsNote, buildHouseholdBudget, familyText, type HouseholdUser } from '@/app/admin/scorecard/householdBudget';
import type { MoneyGoes } from '@/app/admin/scorecard/moneyGoes';
import { MoneyLeftBlock } from '@/app/admin/scorecard/MoneyLeftBlock';
import { payBoxOf } from '@/app/admin/scorecard/payBox';
import { FAMILY_PEOPLE_OFF, type FamilyPeople, familyPeopleFrom, familyPeopleStateFrom, validFamilyPeople } from '@/lib/familyPeople';

const NOBODY = { kids: 0, partner: 0, parents: 0, others: 0 };
const card = (over: Partial<FamilyPeople> = {}): FamilyPeople => ({ v: 1, home: NOBODY, helper: null, away: [], school: null, ...over });
/** Somebody with this pay who pays these costs; `remit` and `paluwagan` as typed on "Your pay". */
const person = (o: {
   pay: number;
   rent?: number | null;
   bills?: number;
   debts?: number;
   remit?: number;
   paluwagan?: number;
   family?: unknown;
   kids?: number;
   others?: number;
   answers?: object;
}): HouseholdUser => ({
   about_kids: o.kids ?? null,
   about_others: o.others ?? null,
   ...('family' in o ? { family: o.family } : {}),
   pay_answers: {
      gross: o.pay,
      net: o.pay,
      loans: [],
      loan_month: 0,
      months_left: null,
      advance: 0,
      paluwagan: o.paluwagan ?? 0,
      remit: o.remit ?? 0
   },
   loan_checkin: {
      answers: {
         ...(o.rent === null ? {} : { rent: o.rent ? { mode: 'pay', amount: o.rent } : { mode: 'none', amount: null } }),
         bills: o.bills ? { none: false, amount: o.bills } : { none: true, amount: null },
         debts: o.debts ? { has: 'yes', who: ['app'], monthly: o.debts, late: 'no' } : { has: 'no', who: [], monthly: null, late: null },
         ...o.answers
      }
   }
});
const sum = (user: HouseholdUser, goes: MoneyGoes | null = null) => {
   const h = buildHouseholdBudget({ user, income: null, goes });
   if (!h) throw new Error('no sum');
   return h;
};
/** After bills, then after basics: the low end and the high end. */
const left = (user: HouseholdUser) => [sum(user).leftAfterBills, sum(user).leftAfterNeedsLow, sum(user).leftAfterNeeds];

describe('the sum of what is left', () => {
   const before = { pay: 18_000, rent: 3000, bills: 1200, remit: 2000, kids: 2, others: 1 };

   it('without the card it is the same as before, whatever else is in its place', () => {
      const asBefore = sum(person(before));
      // After basics: nobody asked who is in school, so school is anything from nothing to 900 for each of the 2 kids.
      expect(left(person(before))).toEqual([11_800, 700, 5910]);
      for (const family of [undefined, null, {}, [], 'x', { ...card(), v: 2 }])
         expect(sum(person({ ...before, family }))).toEqual(asBefore);
      expect('family' in asBefore).toBe(false);
   });

   it('somebody who gets money somewhere else is not fed at home too', () => {
      const family = card({ home: { ...NOBODY, kids: 2 }, away: [{ who: 'parents', n: 1, php: 2000 }], school: { php: 0 } });
      // ₱2,000 is on "Your pay" as well: it comes off once.
      expect(left(person({ ...before, family }))).toEqual([11_800, 4600, 7240]);
      expect(sum(person({ ...before, family })).people).toBe(3);
   });

   it('a partner who pays half, and school', () => {
      const family = card({ home: { ...NOBODY, kids: 2, partner: 1 }, helper: { who: 'partner', share: 'half' }, school: { php: 1000 } });
      expect(left(person({ pay: 20_000, rent: 2500, bills: 1000, debts: 1500, family }))).toEqual([14_000, 9350, 11_055]);
   });

   it('alone, with kids in the province', () => {
      const family = card({ away: [{ who: 'kids', n: 2, php: 5000 }] });
      expect(left(person({ pay: 15_000, rent: 2000, bills: 500, paluwagan: 1000, remit: 5000, kids: 2, others: 0, family }))).toEqual([
         6500, 3500, 4600
      ]);
   });

   it('not sure: the amount from "Your pay" stands in, else the sum says what is missing', () => {
      const family = card({ home: { ...NOBODY, parents: 1 }, away: [{ who: 'others', n: 1, php: null }] });
      const known = sum(person({ pay: 12_000, bills: 800, remit: 1500, family }));
      expect([known.leftAfterBills, known.leftAfterNeedsLow, known.leftAfterNeeds]).toEqual([9700, 4600, 6470]);
      expect([known.family?.sentFromPay, known.family?.unsure]).toEqual([true, null]);
      const open = sum(person({ pay: 12_000, bills: 800, family }));
      expect([open.leftAfterBills, open.leftAfterNeedsLow, open.leftAfterNeeds]).toEqual([null, null, null]);
      expect(open.family?.unsure).toBe('money to other family');
   });

   it('not sure about one, sure about another: the larger of the two sums, never both', () => {
      const away = [
         { who: 'parents' as const, n: 1, php: 500 },
         { who: 'others' as const, n: 1, php: null }
      ];
      expect(sum(person({ pay: 12_000, remit: 1500, family: card({ away }) })).sendsPhp).toBe(1500);
      expect(sum(person({ pay: 12_000, remit: 300, family: card({ away }) })).sendsPhp).toBe(500);
   });

   it('not sure about school: the same', () => {
      const family = card({ home: { ...NOBODY, kids: 1 }, school: { php: null } });
      expect(left(person({ pay: 12_000, bills: 800, family }))).toEqual([null, null, null]);
   });

   it('a helper’s share comes off both ends of the basics', () => {
      const home = { ...NOBODY, kids: 2, partner: 1 };
      expect([null, 'little', 'half', 'most'].map((share) => basicsAfterHelp(4, share as never))).toEqual([
         { low: 5890, high: 9300 },
         { low: 4418, high: 6975 },
         { low: 2945, high: 4650 },
         { low: 1900, high: 3000 }
      ]);
      const h = sum(person({ pay: 20_000, family: card({ home, helper: { who: 'partner', share: 'half' }, school: { php: 0 } }) }));
      expect([h.needsPhp, h.needsHighPhp, basicsNote(h)]).toEqual([
         2945,
         4650,
         'our estimate, each person after the first counts for less; partner pays about half'
      ]);
   });

   it('a helper never brings the basics under one person’s', () => {
      const family = card({ home: { ...NOBODY, partner: 1 }, helper: { who: 'partner', share: 'most' } });
      const h = sum(person({ pay: 10_000, rent: null, bills: 600, family }));
      expect([h.needsPhp, h.needsHighPhp, h.notAsked]).toEqual([1900, 3000, 'rent']);
      expect([h.leftAfterBills, h.leftAfterNeedsLow, h.leftAfterNeeds]).toEqual([null, 6400, 7500]);
   });

   it('"nobody else lives on this money" is not asked of somebody who sends money home', () => {
      const goes: MoneyGoes = {
         currency: 'PHP',
         days: 30,
         outPhp: 20_000,
         kinds: [],
         recipients: [],
         paper: 'history'
      } as unknown as MoneyGoes;
      expect(sum(person({ pay: 20_000, family: card() }), goes).flag).not.toBeNull();
      expect(sum(person({ pay: 20_000, family: card({ away: [{ who: 'parents', n: 1, php: 500 }] }) }), goes).flag).toBeNull();
   });
});

describe('the pay box with the card', () => {
   const family = card({
      home: { ...NOBODY, kids: 2, partner: 1 },
      helper: { who: 'partner', share: 'half' },
      away: [{ who: 'parents', n: 2, php: 2000 }],
      school: { php: 1000 }
   });
   const boxOf = (u: HouseholdUser) => {
      const h = sum(u);
      const box = payBoxOf(h);
      if (!box) throw new Error('no box');
      return { h, box, block: (key: string) => box.out.find((b) => b.key === key) };
   };
   it('their own school figure is in the family block, and what is left is the same as the sum says', () => {
      const { h, box, block } = boxOf(person({ pay: 20_000, rent: 3000, bills: 1200, family }));
      const fam = block('family');
      expect([fam?.php, fam?.high]).toEqual([(h.needsPhp ?? 0) + 1000, (h.needsHighPhp ?? 0) + 1000]);
      expect([box.left.low, box.left.high]).toEqual([h.leftAfterNeedsLow, h.leftAfterNeeds]);
      expect(fam?.small).toBe('With school, ₱1,000 a month, they say');
      const notes = fam?.notes.join(' ') ?? '';
      expect(notes).toContain('School: ₱1,000 a month, their own figure');
      expect(notes).toContain('Partner pays about half of the food and the home');
      expect(notes).not.toContain('starting figure');
   });
   it('each person’s figure is lowered by the helper’s share, and no school is put on a child', () => {
      const { h, box } = boxOf(person({ pay: 20_000, family }));
      const low = box.people.reduce((n, p) => n + p.low, 0);
      expect(Math.abs(low - (h.needsPhp ?? 0))).toBeLessThanOrEqual(box.people.length);
      const [kid, adult] = [box.people.find((p) => p.kind === 'kid'), box.people.find((p) => p.kind === 'adult')];
      expect(kid?.low).toBe(adult?.low);
   });
   it('money sent is the card’s, each group by name', () => {
      const { block } = boxOf(person({ pay: 20_000, remit: 9000, family }));
      expect(block('sends')?.php).toBe(2000);
      expect(block('sends')?.lines).toEqual([{ label: '2 parents', text: '₱2,000' }]);
   });
   it('not sure about school: it is still to come off, and said so', () => {
      const { box } = boxOf(person({ pay: 20_000, family: { ...family, school: { php: null } } }));
      expect(box.left.before).toContain('school costs');
      expect(box.out.find((b) => b.key === 'family')?.open).toEqual(['Not sure: school costs']);
   });
   it('without the card the box is as before: the starting figure for each child', () => {
      const { h, box, block } = boxOf(person({ pay: 20_000, kids: 2, others: 1 }));
      expect(block('family')?.php).toBe(h.needsPhp);
      expect(block('family')?.notes.join(' ')).toContain('starting figure');
      expect(box.people.find((p) => p.kind === 'kid')?.high).toBeGreaterThan(box.people.find((p) => p.kind === 'adult')?.high ?? 0);
   });
});

describe('what is a whole answer', () => {
   const good = card({
      home: { kids: 2, partner: 1, parents: 0, others: 0 },
      helper: { who: 'partner', share: 'half' },
      away: [{ who: 'parents', n: 2, php: 2000 }],
      school: { php: 1000 }
   });
   it('takes a good one, alone, and "not sure"', () => {
      for (const a of [good, card(), { ...good, school: { php: null }, away: [{ who: 'kids', n: 9, php: null }] }])
         expect(validFamilyPeople(a)).toBe(true);
   });
   it.each([
      ['another version', { v: 2 }],
      ['a word we do not know', { note: 'x' }],
      ['10 kids', { home: { ...good.home, kids: 10 } }],
      ['half a kid', { home: { ...good.home, kids: 1.5 } }],
      ['2 partners', { home: { ...good.home, partner: 2 } }],
      ['a helper with nobody at home', { home: NOBODY, school: null }],
      ['kids as the helper', { helper: { who: 'kids', share: 'half' } }],
      ['a helper without a share', { helper: { who: 'partner', share: null } }],
      ['a group twice', { away: [good.away[0], good.away[0]] }],
      ['a partner in two places', { away: [{ who: 'partner', n: 1, php: 500 }] }],
      ['sending 0', { away: [{ who: 'parents', n: 1, php: 0 }] }],
      ['too much', { away: [{ who: 'parents', n: 1, php: 2_000_001 }] }],
      ['kids at home, no word on school', { school: null }],
      ['school with no kid at home', { home: { ...NOBODY, partner: 1 } }]
   ])('refuses %s', (_name, over) => {
      expect(familyPeopleFrom({ ...good, ...over })).toBeNull();
   });
   it('an older server, or anything odd, is the switch off', () => {
      for (const s of [null, {}, { on: 'true' }, { on: false, show: true }]) expect(familyPeopleStateFrom(s)).toEqual(FAMILY_PEOPLE_OFF);
      expect(familyPeopleStateFrom({ on: true, show: true, kids: 12, helper: 'kids', sends: true, saved: {} })).toEqual({
         on: true,
         show: true,
         kids: 9,
         others: null,
         inSchool: null,
         gender: null,
         helper: null,
         sends: true,
         saved: null
      });
      // The other people from "About you": a whole number, or not known.
      const others = (n: unknown) => familyPeopleStateFrom({ on: true, show: true, others: n }).others;
      expect([others(0), others(3), others(-1), others('2'), others(1.5)]).toEqual([0, 3, null, null, null]);
      // How many are in school, from "About you": a whole number, or not asked.
      const inSchool = (n: unknown) => familyPeopleStateFrom({ on: true, show: true, in_school: n }).inSchool;
      expect([inSchool(0), inSchool(2), inSchool(null), inSchool('1'), inSchool(-1)]).toEqual([0, 2, null, null, null]);
      // Woman or Man is for the picture only: the two words, or nothing.
      const gender = (g: unknown) => familyPeopleStateFrom({ on: true, show: true, gender: g }).gender;
      expect([gender('female'), gender('male'), gender('other'), gender(1)]).toEqual(['female', 'male', null, null]);
   });
});

describe('what the team reads and can ask', () => {
   const family = card({
      home: { ...NOBODY, kids: 2, partner: 1 },
      helper: { who: 'partner', share: 'half' },
      away: [{ who: 'parents', n: 2, php: 2000 }],
      school: { php: 1000 }
   });
   const ask = (o: Parameters<typeof person>[0]) => {
      const u = person(o);
      return familyQuestions(sum(u), u.loan_checkin).map((q) => q.key);
   };
   it('says who is where in one line', () => {
      expect(familyText(family)).toBe('Them + 2 kids + partner = 4 at home. Somewhere else: 2 parents');
      expect(familyFact(sum(person({ pay: 20_000, family })))).toBe('4 at home, ₱3,000 a month for family');
      expect(familyFact(sum(person({ pay: 20_000, family: card() })))).toBe('Just them at home, nothing sent to family');
   });
   it('nothing odd: nothing to ask, and nothing at all without the card', () => {
      expect(ask({ pay: 20_000, family })).toEqual([]);
      expect(familyQuestions(sum(person({ pay: 20_000, kids: 2 })), { answers: { payback: 'family' } })).toEqual([]);
   });
   it('each question on its own', () => {
      expect(ask({ pay: 20_000, family, answers: { payback: 'family' } })).toEqual(['payback']);
      expect(ask({ pay: 5000, family })).toEqual(['half']);
      expect(ask({ pay: 20_000, family, remit: 4000 })).toEqual(['pay_card']);
      expect(ask({ pay: 20_000, family, remit: 2300 })).toEqual([]);
      expect(ask({ pay: 20_000, family, answers: { work: 'family' } })).toEqual(['both_ways']);
      expect(ask({ pay: 20_000, family: { ...family, helper: null }, answers: { billsby: { who: 'family' } } })).toEqual(['who_pays']);
      expect(ask({ pay: 20_000, family: { ...family, school: { php: null } } })).toEqual(['unsure']);
   });
   it('other numbers than they had said before the card: both are said, and a kind thing to ask', () => {
      const u = {
         ...person({ pay: 20_000, family }),
         family_before: [
            { kids: 0, others: 0, at: '2026-12-14T00:00:00Z' },
            { kids: 5, others: 5 }
         ]
      };
      const [q] = familyQuestions(sum(u), u.loan_checkin);
      expect(q.key).toBe('before');
      // The oldest one: what they had said before the card. Two parents somewhere else count among the others, as on their account.
      expect(q.say).toBe('Before this card they said: nobody. On the card: 2 kids, 3 others.');
      expect(q.ask).toBe('Has something changed at home?');
      for (const nothing of [undefined, null, [], [{}], 'x', [{ kids: 'two' }]])
         expect(familyQuestions(sum({ ...person({ pay: 20_000, family }), family_before: nothing }), null)).toEqual([]);
   });
   it('the partner who helps to pay is not somebody who lives on their money', () => {
      const u = person({ pay: 20_000, family, answers: { payback: 'family' } });
      expect(familyQuestions(sum(u), u.loan_checkin)[0].say).toContain('4 people live on their money');
   });
   it('never more than two', () => {
      expect(ask({ pay: 5000, family, remit: 4000, answers: { payback: 'family', work: 'family' } })).toEqual(['payback', 'half']);
   });
   it('compares with the history only for people they named as family themselves', () => {
      const goes = {
         currency: 'PHP',
         days: 60,
         recipients: [
            { key: 'a', php: 3000 },
            { key: 'b', php: 9000 }
         ]
      } as unknown as MoneyGoes;
      expect(namedFamilyMonth(goes, new Map())).toBeNull();
      expect(namedFamilyMonth(goes, new Map([['b', 'loan' as const]]))).toBeNull();
      expect(
         namedFamilyMonth(
            goes,
            new Map([
               ['a', 'family' as const],
               ['b', 'rent' as const]
            ])
         )
      ).toBe(1500);
      expect(namedFamilyMonth({ ...goes, days: 10 }, new Map([['a', 'family' as const]]))).toBeNull();
   });
});

describe('the opened rows', () => {
   /** The words on the screen, without the tags and the joiners that keep a line together. */
   const words = (el: Parameters<typeof renderToStaticMarkup>[0]) =>
      renderToStaticMarkup(el)
         .replace(/<[^>]+>/g, ' ')
         .replace(/\u2060/g, '')
         .replace(/\s+/g, ' ')
         .replace(/₱ /g, '₱');
   const family = card({ home: { ...NOBODY, kids: 2, partner: 1 }, helper: { who: 'partner', share: 'half' }, school: { php: 1000 } });
   it('the Family row has the same range of basics as the sum', () => {
      const h = sum(person({ pay: 20_000, family }));
      const text = words(createElement(FamilyBlock, { household: h, questions: [], goes: null }));
      expect(text).toContain('Basics for 4 people');
      expect(text).toContain('₱2,945 to ₱4,650');
      expect(text).toContain(basicsNote(h));
   });
   it('money left: the pay box has the range, and says what they were not sure of', () => {
      const known = words(createElement(MoneyLeftBlock, { household: sum(person({ pay: 20_000, family })) }));
      expect(known).toContain('₱14,350 to ₱16,055');
      // Their own school figure is off before the box's family block, and the tile above it says so.
      expect(known).toContain('after school, before the basics');
      const open = words(
         createElement(MoneyLeftBlock, { household: sum(person({ pay: 20_000, family: { ...family, school: { php: null } } })) })
      );
      expect(open).toContain('Not sure: school costs');
      expect(open).not.toContain('before the basics');
   });
});
