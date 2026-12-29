// Answer checks on Emma's list: what the papers say about rent, side income and time in the job (team only, display
// only). One rule above all: amber and green need strong evidence, any doubt is grey. The histories carry the numbers
// the server's own metrics code works out (fixtures, pinned by answerCheckFixture.test.ts). Everyone here is made up.
import { act, createElement } from 'react';

import { readFileSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
   type CheckDoc,
   fullMonths,
   historiesToCheck,
   jobCheck,
   type JobInput,
   payslipEmployers,
   payslipNets,
   rentCheck,
   type RentInput,
   sideCheck,
   type SideInput
} from '@/app/admin/scorecard/answerChecks';
import { buildEmmaChecklist, type ChecklistInput, missingText } from '@/app/admin/scorecard/emmaChecklist';
import { EmmaChecklistBlock } from '@/app/admin/scorecard/EmmaChecklistBlock';
import { papersAreTheirs, type ScorecardLoads } from '@/app/admin/scorecard/scorecardStore';

const NOW = Date.parse('2026-12-15T03:00:00Z');
const ME = 'Carla Demo';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const fixture = <T>(name: string) => JSON.parse(readFileSync(`src/test/fixtures/${name}`, 'utf8')) as T;
const real = fixture<{
   extracted: Record<string, unknown> & { transactions: Array<Record<string, unknown>> };
   metrics: Record<string, unknown>;
}>('answerCheckHistory.json');
const history = (over: Record<string, unknown> = {}, doc: Partial<CheckDoc> = {}): CheckDoc => ({
   created_at: '2026-12-01T02:00:00Z',
   doc_type: 'gcash_history',
   decision: 'approved',
   extracted: { ...real.extracted, ...over },
   metrics: real.metrics,
   ...doc
});
type Row = [date: string, text: string, amount: number];
const plus = (from: string, n: number) => new Date(Date.parse(`${from}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** A quiet everyday line every three days, so the days in between count as read. */
const filler = (from: string, days: number): Row[] =>
   Array.from({ length: Math.floor(days / 3) + 1 }, (_, i) => [plus(from, i * 3), 'Payment to Puregold Makati', -100 - i]);
const rowsDoc = (rows: Row[], over: Partial<CheckDoc> = {}, more: Record<string, unknown> = {}): CheckDoc => ({
   created_at: '2026-12-10T02:00:00Z',
   doc_type: 'gcash_history',
   decision: null,
   extracted: {
      readable: true,
      currency: 'PHP',
      holder_name: ME,
      transactions: [...rows]
         .sort((a, b) => a[0].localeCompare(b[0]))
         .map(([date, description, amount]) => ({ date, description, amount })),
      ...more
   },
   metrics: { not_income: [], income_in: 1 },
   ...over
});
const bankDoc = (rows: Row[], more: Record<string, unknown> = {}) =>
   rowsDoc(rows, { doc_type: 'bank_statement' }, { institution: 'BDO', ...more });
const rent = (docs: CheckDoc[], over: Partial<RentInput> = {}) =>
   rentCheck({ rent: { mode: 'pay', amount: 3500 }, histories: historiesToCheck(docs, NOW, ME), ownName: ME, now: NOW, ...over });
const side = (docs: CheckDoc[], amount = 5000, over: Partial<SideInput> = {}) =>
   sideCheck({
      side: { has: 'yes', amount },
      histories: historiesToCheck(docs, NOW, ME),
      work: 'job',
      ownName: ME,
      payslipNets: payslipNets(docs, ME),
      employers: payslipEmployers(docs, ME),
      ...over
   });
const job = (over: Partial<JobInput>) => jobCheck({ band: 'gt12', work: 'job', docs: [], ownName: ME, now: NOW, ...over });

describe('the histories looked through', () => {
   const of = (rows: Row[], more: Record<string, unknown> = {}) => historiesToCheck([rowsDoc(rows, {}, more)], NOW, ME)[0];
   it('covers the days of the lines we read, not the printed period', () => {
      expect(of([['2026-11-20', 'Payment to Puregold', -50]], { period_start: '2026-09-01', period_end: '2026-11-22' })).toMatchObject({
         from: '2026-11-20',
         to: '2026-11-22',
         days: 3
      });
      // a printed end after today is capped
      expect(of(filler('2026-12-01', 12), { period_end: '2026-12-19' }).to).toBe('2026-12-15');
   });
   it('a hole of more than 14 days counts as no days at all', () => {
      const holed = (gap: string) =>
         of([
            ['2026-11-01', 'a', -50],
            [gap, 'b', -50]
         ]).days;
      expect([holed('2026-11-15'), holed('2026-11-16')]).toEqual([15, 2]);
      // 17 days and one stray line; two clusters of 8 days
      expect(of([...filler('2026-11-28', 15), ['2026-10-01', 'Load', -50]]).days).toBe(17);
      expect(of([...filler('2026-10-01', 6), ...filler('2026-12-05', 6)]).days).toBe(14);
   });
   it('how recent it is comes from the main run of lines: one misread date never makes an old history new', () => {
      expect(of([...filler('2026-05-01', 39), ['2026-12-01', 'Load', -50]])).toBeUndefined();
      expect(of([...filler('2025-11-01', 39), ['2027-01-01', 'Load', -5]])).toBeUndefined();
      // and a line dated last year, or after today, is left out of a new one
      expect(
         of([...filler('2026-11-20', 9), ['2025-11-25', 'Load', -5], ['2027-11-25', 'Load', -5], ['2026-02-31', 'Load', -5]])
      ).toMatchObject({
         from: '2026-11-20',
         to: '2026-11-29',
         days: 10
      });
   });
   it('left out: declined, unreadable, another currency, older than 90 days, not a history', () => {
      const rows = filler('2026-11-01', 40);
      for (const doc of [
         rowsDoc(rows, { decision: 'declined' }),
         rowsDoc(rows, {}, { readable: false }),
         rowsDoc(rows, {}, { currency: 'IDR' }),
         rowsDoc(filler('2026-07-01', 40)),
         rowsDoc(rows, { doc_type: 'payslip' })
      ])
         expect(historiesToCheck([doc], NOW, ME)).toEqual([]);
      expect(historiesToCheck(null, NOW)).toEqual([]);
      expect(historiesToCheck([null, 5, 'x'] as never, NOW)).toEqual([]);
   });
   it('every send is kept; of one paper only the longest is the main one; someone else’s never is', () => {
      const rows = filler('2026-11-01', 40);
      const marks = (docs: CheckDoc[]) => historiesToCheck(docs, NOW, ME).map((h) => [h.main, h.other]);
      expect(marks([rowsDoc(filler('2026-11-10', 30)), rowsDoc(rows)])).toEqual([
         [true, false],
         [false, false]
      ]);
      expect(marks([rowsDoc(rows), bankDoc(rows)])).toEqual([
         [true, false],
         [true, false]
      ]);
      expect(marks([rowsDoc(rows, {}, { holder_name: 'Boy Other' })])).toEqual([[false, true]]);
      // masked, missing, or sharing a name: not clearly someone else's
      for (const holder_name of ['CA***A D.', null, 'DEMO, CARLA M.', 'Nena Demo'])
         expect(marks([rowsDoc(rows, {}, { holder_name })])).toEqual([[true, false]]);
   });
   it('full calendar months', () => {
      expect(fullMonths('2026-10-01', '2026-11-30')).toEqual(['2026-10', '2026-11']);
      expect(fullMonths('2026-10-02', '2026-11-29')).toEqual([]);
      expect(fullMonths('2025-12-01', '2026-01-31')).toEqual(['2025-12', '2026-01']);
   });
});

describe('rent', () => {
   const F = filler('2026-11-01', 42);
   const NOT_THERE = 'Rent ₱3,500 · Only what they said: not in 43 days of GCash history. Ask how they pay it';
   it('seen: money out of that size in every full month', () => {
      expect(rent([history()])).toEqual({ mark: 'seen', text: 'Rent ₱3,500 · Seen in history: ₱3,500 out on 2 Nov' });
   });
   it('within 10%, and once is enough when no full month is covered', () => {
      expect(rent([rowsDoc([...filler('2026-11-10', 30), ['2026-12-02', 'Sent GCash to Lito Cruz', -3800]])])).toEqual({
         mark: 'seen',
         text: 'Rent ₱3,500 · Seen in history: ₱3,800 out on 2 Dec'
      });
      expect(rent([rowsDoc([...F, ['2026-11-05', 'Transfer from 09171234567 to 09181234567', -3515]])])).toMatchObject({ mark: 'seen' });
   });
   it('a line that says rent counts, though the money-out card files it under bills', () => {
      expect(rent([rowsDoc([...filler('2026-11-10', 30), ['2026-12-02', 'Apartment rental payment', -3500]])])).toMatchObject({
         mark: 'seen'
      });
   });
   it('two parts to one person in a month that add up to it', () => {
      const parts = (a: Row, b: Row, ...more: Row[]) => rent([rowsDoc([...F, a, b, ...more])]);
      expect(parts(['2026-11-05', 'Sent GCash to Lito Cruz', -1750], ['2026-11-20', 'Sent GCash to Lito Cruz', -1750])).toEqual({
         mark: 'seen',
         text: 'Rent ₱3,500 · Seen in history: ₱3,500 in two parts, the last on 20 Nov'
      });
      // two people, or three payments of which two add up: no
      expect(parts(['2026-11-05', 'Sent GCash to Lito Cruz', -1750], ['2026-11-20', 'Sent GCash to Nena Lim', -1750])).toMatchObject({
         mark: 'said'
      });
      expect(
         parts(
            ['2026-11-05', 'Sent GCash to Lito Cruz', -1750],
            ['2026-11-20', 'Sent GCash to Lito Cruz', -1750],
            ['2026-11-22', 'Sent GCash to Lito Cruz', -900]
         )
      ).toMatchObject({ mark: 'said' });
   });
   it('two people who each got about that much: which one is the rent, nobody can say', () => {
      const c = rent([
         rowsDoc([
            ...filler('2026-11-10', 30),
            ['2026-11-20', 'Sent GCash to Lito Cruz', -3500],
            ['2026-12-02', 'Sent GCash to Nena Lim', -3600]
         ])
      ]);
      expect(c).toEqual({ mark: 'said', text: 'Rent ₱3,500 · Only what they said, but ₱3,600 went out on 2 Dec' });
      // another person every month
      expect(
         rent([
            rowsDoc([
               ...filler('2026-10-01', 75),
               ['2026-10-05', 'Sent GCash to Ana Reyes', -3200],
               ['2026-11-12', 'Sent GCash to Boy Santos', -3800]
            ])
         ])
      ).toMatchObject({ mark: 'said' });
   });
   it('reversed or sent back: not paid', () => {
      const back = (text: string) =>
         rent([rowsDoc([...F, ['2026-11-05', 'Sent GCash to Lito Cruz', -3500], ['2026-11-06', text, 3500]])], { via: 'bank' });
      for (const text of ['Reversal: Sent GCash to Lito Cruz', 'Refund from Lito Cruz', 'Received GCash from Lito Cruz'])
         expect(back(text)).toEqual({
            mark: 'said',
            text: 'Rent ₱3,500 · Only what they said, but ₱3,500 went out on 5 Nov and came back'
         });
      // someone else sending the same amount is not a return; and one return undoes one payment
      expect(back('Received GCash from Nena Lim')).toMatchObject({ mark: 'seen' });
      expect(
         rent([
            rowsDoc([
               ...F,
               ['2026-11-05', 'Sent GCash to Lito Cruz', -3500],
               ['2026-11-05', 'Reversal: Sent GCash to Lito Cruz', 3500],
               ['2026-11-06', 'Sent GCash to Lito Cruz', -3500]
            ])
         ])
      ).toMatchObject({ mark: 'seen', text: 'Rent ₱3,500 · Seen in history: ₱3,500 out on 6 Nov' });
   });
   it('never green for their own account, a bank, cash, a shop, a bill, a relative or a line with no name', () => {
      for (const to of [
         'Sent GCash to Carla Demo',
         'Sent GCash to Demo Carla',
         'Sent GCash to Carla M. Demo',
         'Sent GCash to CA***A D.',
         'Bank Transfer to MariBank Carla Demo',
         'Sent GCash to BDO',
         'Sent GCash to Maya',
         'Transfer to current account',
         'ATM Withdrawal',
         'InstaPay Transfer',
         'Payment to Puregold Makati',
         'Payment to Shopwise Apartment Ridge',
         'Payment to Meralco',
         'Grab Rental',
         'GCrypto Buy',
         'Ace Hardware Cubao',
         'Sent GCash to Nena Demo'
      ])
         // and never amber either: it could have gone on to the landlord from there
         expect(rent([rowsDoc([...F, ['2026-11-05', to, -3500]])], { via: 'bank' }), to).toEqual({
            mark: 'said',
            text: 'Rent ₱3,500 · Only what they said, but ₱3,500 went out on 5 Nov'
         });
      for (const to of ['Payment to GLoan', 'Sent to Moodeng Credit', 'Send Money to MR.CASH PH', 'BingoPlus'])
         expect(rent([rowsDoc([...F, ['2026-11-05', to, -3500]])]), to).toEqual({ mark: 'said', text: NOT_THERE });
   });
   it('not there: grey, unless they said they pay by bank or GCash', () => {
      expect(rent([rowsDoc(F)])).toEqual({ mark: 'said', text: NOT_THERE });
      expect(rent([rowsDoc(F)], { rent: { mode: 'share', amount: 3500 } })).toEqual({ mark: 'said', text: NOT_THERE });
      expect(rent([rowsDoc(F)], { via: 'cash' })).toEqual({ mark: 'said', text: 'Rent ₱3,500 · Only what they said: paid in cash' });
      expect(rent([rowsDoc(F)], { via: 'bank' })).toEqual({ mark: 'not_seen', text: 'Rent ₱3,500 · Not seen in 43 days of GCash history' });
   });
   it('paid by the week, two months at once, with the bills, or to a landlady named like a lender: grey', () => {
      const bank = (rows: Row[]) =>
         rentCheck({
            rent: { mode: 'pay', amount: 5000 },
            via: 'bank',
            histories: historiesToCheck([rowsDoc([...F, ...rows])], NOW, ME),
            ownName: ME,
            now: NOW
         })?.mark;
      const to = (name: string, days: string[], php: number): Row[] => days.map((d) => [d, `Sent GCash to ${name}`, -php] as Row);
      expect(bank([])).toBe('not_seen');
      expect(bank(to('Lito Cruz', ['2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24'], 1250))).toBe('said');
      expect(bank(to('Lito Cruz', ['2026-11-03'], 10000))).toBe('said');
      expect(bank(to('Lito Cruz', ['2026-11-03', '2026-12-03'], 6800))).toBe('said');
      expect(bank([['2026-11-03', 'Rent and kuryente', -6800]])).toBe('said');
      expect(bank(to('Tala Santos', ['2026-11-03', '2026-12-03'], 5000))).toBe('said');
   });
   it('amber needs 31 days, 10 lines, and nothing that could be it', () => {
      const bank = (rows: Row[]) => rent([rowsDoc(rows)], { via: 'bank' })?.mark;
      expect([bank(filler('2026-11-10', 30)), bank(filler('2026-11-10', 27))]).toEqual(['not_seen', 'said']);
      expect(
         bank([
            ['2026-11-01', 'Load', -50],
            ['2026-11-14', 'Load', -50],
            ['2026-11-27', 'Load', -50],
            ['2026-12-10', 'Load', -50]
         ])
      ).toBe('said');
      // with the water bill; money moved to their own bank in bigger sums
      expect(bank([...F, ['2026-11-05', 'Sent GCash to Lito Cruz', -3900]])).toBe('said');
      expect(bank([...F, ['2026-11-05', 'Sent GCash to BDO', -9000]])).toBe('said');
      expect(rent([rowsDoc([...F, ['2026-11-05', 'Sent GCash to BDO', -9000]])], { via: 'bank' })?.text).toBe(
         'Rent ₱3,500 · Only what they said: money also goes to cash or other accounts'
      );
      expect(rent([])).toEqual({ mark: 'said', text: 'Rent ₱3,500 · Only what they said' });
   });
   it('there in one full month but not the other: grey, never amber', () => {
      const c = rent([rowsDoc([...filler('2026-10-01', 62), ['2026-10-02', 'Sent GCash to Lito Cruz', -3500]])], { via: 'bank' });
      expect(c).toEqual({ mark: 'said', text: 'Rent ₱3,500 · Only what they said, but ₱3,500 went out on 2 Oct' });
   });
   it('every send is looked through, not only the longest', () => {
      const paid: Row = ['2026-12-02', 'Sent GCash to Lito Cruz', -3500];
      expect(rent([rowsDoc(filler('2026-10-12', 60)), bankDoc([...filler('2026-11-12', 30), paid])])).toMatchObject({ mark: 'seen' });
      // the newer, shorter send of the same paper has it
      expect(rent([rowsDoc(filler('2026-10-10', 39)), rowsDoc([...filler('2026-11-14', 30), paid])])).toMatchObject({ mark: 'seen' });
      // too short to say "seen", but enough to stop amber
      expect(rent([rowsDoc(F), bankDoc([paid, ['2026-12-10', 'Interest', 1]])], { via: 'bank' })).toMatchObject({ mark: 'said' });
      // October has it, the newer November send does not
      expect(
         rent([rowsDoc(filler('2026-11-01', 39)), rowsDoc([...filler('2026-10-01', 30), ['2026-10-05', 'Sent GCash to Lito Cruz', -3500]])])
      ).toMatchObject({ mark: 'said' });
      // the two parts of one month on two overlapping sends are still two parts
      const parts: Row[] = [
         ['2026-11-20', 'Sent GCash to Lito Cruz', -1750],
         ['2026-11-28', 'Sent GCash to Lito Cruz', -1750]
      ];
      expect(rent([rowsDoc([...F, ...parts]), rowsDoc([...filler('2026-11-14', 30), ...parts])])).toMatchObject({ mark: 'seen' });
   });
   it('a history in someone else’s name: grey', () => {
      const theirs = (rows: Row[]) => rowsDoc(rows, {}, { holder_name: 'Boy Other' });
      const text = 'Rent ₱3,500 · Only what they said: a GCash history on file is in another name (Boy Other)';
      expect(rent([theirs([...F, ['2026-11-05', 'Sent GCash to Lito Cruz', -3500]])])).toEqual({ mark: 'said', text });
      expect(rent([theirs(F)], { via: 'bank' })).toEqual({ mark: 'said', text });
      // next to their own without it: the rent may go from that account
      expect(rent([rowsDoc(F), theirs(F)], { via: 'bank' })).toEqual({ mark: 'said', text });
   });
   it('proven by a receipt or an agreement for about that amount, with the name and date', () => {
      const paper = (over: Record<string, unknown>) =>
         rent([], { paper: { readable: true, kind: 'receipt', amount: 3500, name: ME, dated_on: '2026-12-02', ...over } });
      expect(paper({})).toEqual({ mark: 'proven', text: 'Rent ₱3,500 · Proven: a rent receipt is on file (Carla Demo, 2 Dec 2026)' });
      expect(paper({ kind: 'agreement', dated_on: null })).toEqual({
         mark: 'proven',
         text: 'Rent ₱3,500 · Proven: a rental agreement is on file (Carla Demo, no date)'
      });
      expect(paper({ name: null })?.mark).toBe('proven');
      const greys: Array<[Record<string, unknown>, string]> = [
         [{ name: 'Pedro Penduko' }, 'A rent receipt is on file, in another name (Pedro Penduko, 2 Dec 2026)'],
         [{ dated_on: '2026-08-01' }, 'An old rent receipt is on file (Carla Demo, 1 Aug 2026)'],
         [{ name: 'Pedro Penduko', dated_on: '2019-03-01' }, 'An old rent receipt is on file, in another name (Pedro Penduko, 1 Mar 2019)'],
         [{ amount: null }, 'A rent receipt with no amount is on file (Carla Demo, 2 Dec 2026)'],
         [{ name: null, dated_on: null }, 'A rent receipt is on file (no name, no date)'],
         // half a month, two months, or somebody else's share: never amber, never proven
         [{ amount: 2000 }, 'A rent receipt for ₱2,000 is on file (Carla Demo, 2 Dec 2026)'],
         [{ amount: 7000 }, 'A rent receipt for ₱7,000 is on file (Carla Demo, 2 Dec 2026)']
      ];
      for (const [over, text] of greys) expect(paper(over)).toEqual({ mark: 'said', text: `Rent ₱3,500 · ${text}` });
      expect(rent([], { paper: { readable: false } })).toMatchObject({ mark: 'said' });
      // the history still shows it
      expect(rent([history()], { paper: { readable: true, kind: 'receipt', amount: 2000 } })).toMatchObject({ mark: 'seen' });
   });
   it('no mark when they pay none, or gave no amount', () => {
      expect(rent([history()], { rent: { mode: 'none', amount: null } })).toBeNull();
      expect(rent([history()], { rent: { mode: 'pay', amount: null } })).toBeNull();
      expect(rent([history()], { rent: null })).toBeNull();
   });
});

describe('side income', () => {
   const cases = fixture<{ filler: Row[]; cases: Array<{ name: string; rows: Row[]; metrics: unknown }> }>('answerCheckSideCases.json');
   const docOf = (name: string) => {
      const c = cases.cases.find((x) => x.name === name);
      if (!c) throw new Error(name);
      return rowsDoc([...cases.filler, ...c.rows], { metrics: c.metrics });
   };
   const slip = (net: number, over: Record<string, unknown> = {}): CheckDoc => ({
      created_at: '2026-12-01T00:00:00Z',
      doc_type: 'payslip',
      extracted: { period_end: '2026-11-30', payslip: { employer: 'Northwind Foods', net_pay: net }, ...over }
   });
   const of = (name: string, over: Partial<SideInput> = {}, docs: CheckDoc[] = []) => side([docOf(name), ...docs], 5000, over);
   const NONE = { mark: 'said', text: 'Says ₱5,000 extra, not seen in the history' };
   const UNSURE = { mark: 'said', text: 'Says ₱5,000 extra · Only what they said: can’t tell which money in is extra' };
   const who = (about: string) => ({
      mark: 'said',
      text: `Says ₱5,000 extra · Other money comes in, about ₱${about} a month. Ask who sends it`
   });

   it('pay, loans, betting, refunds and reversals are not extra income', () => {
      for (const c of cases.cases.filter((x) => x.name.startsWith('lender or betting'))) expect(of(c.name), c.name).toEqual(NONE);
      for (const name of ['13th month', 'bonus', 'another payment from the payer', 'nothing but pay', 'reversals and refunds'])
         expect(of(name), name).toEqual(NONE);
      expect(of('halves of another size, net on the payslip', {}, [slip(9000)])).toEqual(NONE);
   });
   it('two accounts in one send: the second one is looked through too, never "not seen" without it', () => {
      const c = cases.cases.find((x) => x.name === 'nothing but pay')!;
      const main = docOf(c.name);
      const second = { doc_type: 'bank_statement', institution: 'BDO', readable: true, currency: 'PHP', holder_name: ME };
      const both = (rows: Row[]): CheckDoc => ({
         ...main,
         extracted: {
            ...(main.extracted as object),
            accounts: [{ ...second, transactions: rows.map(([date, description, amount]) => ({ date, description, amount })) }]
         }
      });
      expect(side([both([])], 5000)).toEqual(NONE);
      const rows: Row[] = [...filler('2026-11-01', 39), ['2026-11-20', 'Payout from Grab', 5000]];
      expect(historiesToCheck([both(rows)], NOW, ME).map((h) => [h.paper, h.main])).toEqual([
         ['GCash history', true],
         ['bank statement', true]
      ]);
      expect(side([both(rows)], 5000)).toEqual(UNSURE);
      // Rent paid from the second account is found there.
      const paid: Row[] = [...filler('2026-11-01', 39), ['2026-12-01', 'Transfer to Landlord Demo rent', -3500]];
      expect(rent([both(paid)])).toEqual(rent([bankDoc(paid)]));
      expect(rent([both(paid)])).not.toEqual(rent([main]));
   });
   it('green only for a platform, a company, customers or many payers', () => {
      for (const name of [
         'a platform',
         'a second employer',
         'ride app payouts',
         'customers by name of the line',
         'twelve different people'
      ])
         expect(of(name), name).toMatchObject({ mark: 'seen' });
      expect(of('a platform')?.text).toBe('Says ₱5,000 extra · Seen in history: about ₱6,756 a month');
      // once is no income yet; a platform's wallet is their own money
      expect(of('one company payment only')).toMatchObject({ mark: 'said' });
      expect(of('own wallet of a platform')).toMatchObject({ mark: 'said' });
   });
   it('a person, a relative, a number, no name: grey, "ask who sends it"', () => {
      for (const name of ['a person', 'a relative', 'a phone number', 'no name', 'sold crypto', 'sent on the next day'])
         expect(of(name), name).toEqual(who('6,756'));
      expect(of('remittance')).toEqual(who('8,107'));
      // unless the side income they named IS family sending money
      expect(of('remittance', { side: { has: 'yes', amount: 5000, from: ['family'] } })).toMatchObject({ mark: 'seen' });
   });
   it('their own name, their own bank or cash they put in: never green, never amber', () => {
      for (const name of [
         'own name',
         'own name, masked',
         'own name, other order',
         'own bank, no name',
         'own bank with a number',
         'cash put in'
      ])
         expect(of(name), name).toEqual(UNSURE);
   });
   it('never a guess which money is the pay', () => {
      expect(of('regular money, no payroll word, the side job bigger')).toEqual(UNSURE);
      expect(of('pay and side of the same size')).toEqual(UNSURE);
      expect(of('about the payslip net, from someone else', {}, [slip(9000)])).toMatchObject({ mark: 'said' });
      expect(of('halves of another size, net on the payslip')).toEqual(UNSURE);
      // a payslip in someone else's name tells nothing
      const theirs = slip(9000, { holder_name: 'Boy Other' });
      expect([payslipNets([theirs], ME), payslipEmployers([theirs], ME)]).toEqual([[], []]);
   });
   it('no work: what a platform pays is the extra; a person is still a question', () => {
      const rows = (from: string): Row[] => [
         ...filler('2026-11-01', 42),
         ['2026-11-10', `Received from ${from}`, 4000],
         ['2026-12-10', `Received from ${from}`, 4000]
      ];
      expect(side([rowsDoc(rows('Fiverr'))], 5000, { work: 'none' })).toMatchObject({ mark: 'seen' });
      expect(side([rowsDoc(rows('Ana Reyes'))], 5000, { work: 'none' })).toMatchObject({ mark: 'said' });
   });
   it('less than they say: grey with the most it can be', () => {
      expect(side([history()], 4900)).toMatchObject({ mark: 'said' });
      expect(side([history()], 20000)).toEqual({ mark: 'said', text: 'Says ₱20,000 extra, history shows at most ₱6,479 a month' });
   });
   it('a dropped send, or a short paper, with other money in it: grey', () => {
      const pay: Row[] = [
         ['2026-11-15', 'Payroll from Northwind Foods', 9000],
         ['2026-11-30', 'Payroll from Northwind Foods', 9000]
      ];
      const main = rowsDoc([...filler('2026-10-24', 42), ...pay]);
      const more = rowsDoc([...filler('2026-11-20', 24), pay[1], ['2026-12-06', 'Received from Ana Reyes', 6000]]);
      expect(side([main, more])).toEqual({
         mark: 'said',
         text: 'Says ₱5,000 extra · Other money comes in on another paper, ₱6,000 in all. Ask who sends it'
      });
      expect(side([main, bankDoc([['2026-12-06', 'Deposit', 6000]])])).toMatchObject({ mark: 'said' });
      // the same send twice, or a second one with only the same pay: nothing new
      expect(side([main, rowsDoc([...filler('2026-11-20', 24), pay[1]])])).toEqual(NONE);
   });
   it('a paper we could not split, an old read, someone else’s history: grey', () => {
      const pay: Row[] = [...filler('2026-11-01', 42), ['2026-11-15', 'Payroll from Northwind Foods', 9000]];
      expect(side([rowsDoc(pay)])).toEqual(NONE);
      expect(side([rowsDoc(pay), bankDoc([...filler('2026-11-12', 30), ['2026-12-01', 'Deposit', 900]])])).toEqual(UNSURE);
      expect(side([rowsDoc(pay, { metrics: { total_in: 1 } })])).toEqual(UNSURE);
      expect(side([rowsDoc(pay, { metrics: { not_income: [], income_in: null } })])).toEqual(UNSURE);
      const text = 'Says ₱5,000 extra · Only what they said: a GCash history on file is in another name (Boy Other)';
      expect(side([rowsDoc(pay, {}, { holder_name: 'Boy Other' })])).toEqual({ mark: 'said', text });
      expect(side([rowsDoc(pay), rowsDoc(pay, {}, { holder_name: 'Boy Other' })])).toEqual({ mark: 'said', text });
   });
   it('never amber under 31 days; no mark when they said none', () => {
      const pay: Row = ['2026-11-30', 'Payroll from Northwind Foods', 9000];
      expect(side([rowsDoc([...filler('2026-11-12', 27), pay])])).toEqual({
         mark: 'said',
         text: 'Says ₱5,000 extra · Only what they said'
      });
      expect(side([rowsDoc([...filler('2026-11-20', 20), pay])])).toEqual({
         mark: 'said',
         text: 'Says ₱5,000 extra · Only what they said'
      });
      expect(sideCheck({ side: { has: 'no', amount: null }, histories: [], work: 'job' })).toBeNull();
   });
});

describe('time in the job', () => {
   type Field = { key: string; label: string; value: string };
   const hired = (value: string, label = 'Date hired'): Field => ({ key: label.toLowerCase().replace(/ /g, '_'), label, value });
   const coe = (fields: string | null | Field[], over: Partial<CheckDoc> = {}, paper: Record<string, unknown> = {}): CheckDoc => ({
      created_at: '2026-12-01T00:00:00Z',
      doc_type: 'other',
      decision: null,
      extracted: { fields: typeof fields === 'string' ? [hired(fields)] : (fields ?? []) },
      metrics: {
         pay_papers: [
            { page: 1, kind: 'coe', agreed: true, name_matches: true, employer: 'Northwind', effective_on: '2026-10-01', ...paper }
         ]
      },
      ...over
   });
   const slip = (employer: string | null, end: string, over: Record<string, unknown> = {}): CheckDoc => ({
      created_at: `${end}T10:00:00Z`,
      doc_type: 'payslip',
      extracted: { period_end: end, payslip: { employer }, ...over }
   });
   const ONLY = { mark: 'said', text: 'Says over a year · Only what they said' };

   it('proven by a COE that fits, with the employer', () => {
      expect(job({ docs: [coe('2024-03-04')] })).toEqual({ mark: 'proven', text: 'Proven: COE from Northwind says since Mar 2024' });
      expect(job({ band: 'lt4', docs: [coe('2026-10-01')] })).toMatchObject({ mark: 'proven' });
      expect(job({ docs: [coe('2024-03-04', {}, { employer: null })] })?.text).toBe('Proven: COE says since Mar 2024');
   });
   it('a COE that says less, or far longer, is amber with both', () => {
      expect(job({ docs: [coe('2026-10-01')] })).toEqual({
         mark: 'not_seen',
         text: 'Says over a year, COE from Northwind says since Oct 2026'
      });
      expect(job({ band: 'lt4', docs: [coe('2019-01-07')] })).toEqual({
         mark: 'not_seen',
         text: 'Says under 4 months, COE from Northwind says since Jan 2019'
      });
      expect(job({ band: '4to12', docs: [coe('2019-01-07')] })).toMatchObject({ mark: 'not_seen' });
   });
   it('a month of rounding is fine; a few months longer is grey', () => {
      expect(job({ docs: [coe('2026-01-10')] })).toMatchObject({ mark: 'proven' });
      expect(job({ docs: [coe('2026-02-20')] })).toMatchObject({ mark: 'said' });
      expect(job({ docs: [coe('2026-05-20')] })).toMatchObject({ mark: 'not_seen' });
   });
   it('an old certificate, one that says they left, or a "regular" date: never proven, never a warning', () => {
      expect(job({ docs: [coe('2021-01-04', {}, { issued_on: '2023-05-10' })] })).toEqual({
         mark: 'said',
         text: 'Says over a year · COE from Northwind says since Jan 2021, but it is from May 2023'
      });
      expect(job({ docs: [coe('2021-01-04', {}, { issued_on: '2026-11-20' })] })).toMatchObject({ mark: 'proven' });
      const left = (label: string, value: string) =>
         job({ docs: [coe([hired('2021-01-04'), { key: 'x', label, value, page: 1, source_text: value } as Field])] });
      expect(left('Employment status', 'Resigned')).toMatchObject({ mark: 'said' });
      expect(left('Remarks', 'was employed until December 2022')).toMatchObject({ mark: 'said' });
      expect(left('Employment status', 'Regular')).toMatchObject({ mark: 'proven' });
      const regular = {
         key: 'date_hired',
         label: 'Date hired as regular employee',
         value: '2026-08-01',
         page: 1,
         source_text: ''
      } as Field;
      expect(job({ docs: [coe([regular])] })).toMatchObject({ mark: 'said' });
      expect(job({ band: 'lt4', docs: [coe('2026-07-10')] })).toMatchObject({ mark: 'proven' });
      expect(job({ band: 'lt4', docs: [coe('2026-04-10')] })).toEqual({
         mark: 'said',
         text: 'Says under 4 months · COE from Northwind says since Apr 2026'
      });
   });
   it('held against the day they answered; a start after that day is grey', () => {
      expect(job({ docs: [coe('2026-01-10')], answeredAt: '2026-06-10T00:00:00Z' })).toMatchObject({ mark: 'not_seen' });
      expect(job({ docs: [coe('2026-10-01')], answeredAt: '2026-06-10T00:00:00Z' })).toEqual({
         mark: 'said',
         text: 'Says over a year · COE from Northwind says since Oct 2026, after they answered'
      });
   });
   it('an end date on it: that job is over, whatever it proves', () => {
      const text = 'Says over a year · COE from Old Co says Jan 2019 to Dec 2022, so it has ended';
      const old = (fields: Field[]) => job({ docs: [coe(fields, {}, { employer: 'Old Co' })] });
      expect(old([hired('2019-01-07'), hired('2022-12-31', 'End date')])).toEqual({ mark: 'said', text });
      expect(old([hired('2019-01-07'), hired('2022-12-31', 'Employed until')])).toEqual({ mark: 'said', text });
      expect(old([hired('2019-01-07 to 2022-12-31', 'Employment period')])).toEqual({ mark: 'said', text });
      for (const value of ['present', 'Up to the present', 'current'])
         expect(old([hired('2019-01-07'), hired(value, 'End date')])).toMatchObject({ mark: 'proven' });
      // an end we cannot read as a date is still an end: look at the paper
      const unsure = {
         mark: 'said',
         text: 'Says over a year · COE from Old Co says since Jan 2019, and may have ended: look at the paper'
      };
      const printed = (source_text: string) => old([{ ...hired('2019-01-07'), source_text } as Field]);
      expect(old([hired('2019-01-07'), hired('Dec 2022', 'End date')])).toEqual(unsure);
      expect(old([hired('2019-01-07 to Dec 2022')])).toEqual(unsure);
      expect(printed('was employed with us from January 7, 2019 to December 31, 2022')).toEqual(unsure);
      expect(printed('This certifies that she was employed as a cashier')).toEqual(unsure);
      for (const text of [
         'has been employed since January 7, 2019 to present',
         'employed from January 7, 2019 up to the present',
         'Date hired: 01/07/2019'
      ])
         expect(printed(text), text).toMatchObject({ mark: 'proven' });
      expect(old([hired('2019-01-07'), hired('N/A', 'End date')])).toMatchObject({ mark: 'proven' });
      // nothing on the paper says it ended: the employer's name is in the mark for the team to judge
      expect(old([hired('2019-01-01')])).toEqual({ mark: 'proven', text: 'Proven: COE from Old Co says since Jan 2019' });
   });
   it('a COE from another employer than the newest payslip is grey', () => {
      expect(job({ docs: [coe('2019-01-07', {}, { employer: 'Old Company' }), slip('Southwind Trading', '2026-11-30')] })).toEqual({
         mark: 'said',
         text: 'Says over a year · COE from Old Company says since Jan 2019, but the newest payslip is from Southwind Trading'
      });
      expect(job({ docs: [coe('2019-01-07'), slip('NORTHWIND FOODS INC.', '2026-11-30')] })).toMatchObject({ mark: 'proven' });
   });
   it('a COE beats a contract, also a newer one; a contract that does not fit is grey', () => {
      const contract = coe('2026-07-01', { created_at: '2026-12-05T00:00:00Z' }, { kind: 'contract' });
      expect(job({ docs: [coe('2022-01-10'), contract] })).toEqual({
         mark: 'proven',
         text: 'Proven: COE from Northwind says since Jan 2022'
      });
      expect(job({ docs: [contract] })).toEqual({ mark: 'said', text: 'Says over a year · contract from Northwind says since Jul 2026' });
      expect(job({ docs: [coe('2024-03-04', {}, { kind: 'contract' })] })).toMatchObject({ mark: 'proven' });
      // a contract's first day printed on a certificate
      expect(job({ docs: [coe([hired('2026-07-01', 'Start date of contract')])] })).toMatchObject({ mark: 'said' });
   });
   it('a date that is no date, or no first day at work, is not read', () => {
      for (const value of ['2024-13-45', '2024-02-31', '0202-03-04', '1900-01-01', '2027-01-01', '2099-01-01', '03/04/2024', '2 years', ''])
         expect(job({ docs: [coe(value)] }), value).toEqual(ONLY);
      for (const label of ['Project start date', 'Regularization start date', 'Date of employment certificate', 'Employment date end'])
         expect(job({ docs: [coe([hired('2026-10-01', label)])] }), label).toEqual(ONLY);
   });
   it('only a COE or contract with their name; the day a salary starts is never the job’s start', () => {
      for (const doc of [
         coe(null),
         coe('2026-10-01', {}, { name_matches: false }),
         coe('2026-10-01', {}, { kind: 'salary_notice' }),
         coe('2026-10-01', { doc_type: 'business_permit' }),
         coe('2026-10-01', { decision: 'declined' })
      ])
         expect(job({ docs: [doc] })).toEqual(ONLY);
   });
   it('the date kept from a sign-up paper, never a payslip’s or an SSS record’s; one that does not fit is grey', () => {
      expect(job({ paperRow: { date: '2024-03-04', doc_type: 'other' } })).toEqual({
         mark: 'proven',
         text: 'Proven: their paper says since Mar 2024'
      });
      expect(job({ paperRow: { date: '2026-10-01', doc_type: 'other' } })).toEqual({
         mark: 'said',
         text: 'Says over a year · their paper says since Oct 2026'
      });
      for (const paperRow of [
         { date: '2026-10-01', doc_type: 'payslip' },
         { date: '2026-10-01', doc_type: 'sss_contributions' },
         { date: '2027-01-01', doc_type: 'other' },
         { date: 5, doc_type: {} }
      ])
         expect(job({ paperRow })).toEqual(ONLY);
   });
   it('pay from the same employer over months: a floor only', () => {
      expect(job({ docs: [slip('Northwind Foods Inc.', '2026-08-15'), slip('NORTHWIND FOODS', '2026-12-15')] })).toEqual({
         mark: 'seen',
         text: 'Pay from NORTHWIND FOODS since Aug 2026 (at least 4 months)'
      });
      // more than they said: both, in grey
      const long = ['2026-04-30', '2026-08-15', '2026-11-30'].map((d) => slip('Northwind', d));
      expect(job({ band: 'lt4', docs: long })).toEqual({
         mark: 'said',
         text: 'Says under 4 months · Pay from Northwind since Apr 2026 (at least 7 months)'
      });
   });
   it('only the employer on the newest payslip, and no long gap between two of them', () => {
      // a long old job, a new one since November
      expect(
         job({ docs: [slip('Old Company', '2026-05-30'), slip('Old Company', '2026-09-30'), slip('Northwind', '2026-11-30')] })
      ).toEqual(ONLY);
      // left and came back; or a year misread
      expect(job({ docs: [slip('Northwind', '2021-01-30'), slip('Northwind', '2026-11-30')] })).toEqual(ONLY);
      expect(job({ docs: [slip('Northwind', '2025-11-30'), slip('Northwind', '2026-09-30'), slip('Northwind', '2026-11-30')] })?.text).toBe(
         'Pay from Northwind since Sep 2026 (at least 2 months)'
      );
      // the newest is too old to be about the job they have now
      expect(job({ docs: [slip('Northwind', '2026-04-30'), slip('Northwind', '2026-07-30')] })).toEqual(ONLY);
   });
   it('no employer printed is no employer: "N/A" twice is not one job', () => {
      for (const name of ['N/A', 'Not shown', 'none', 'Unknown', 'Company Inc', 'The Company', null])
         expect(job({ docs: [slip(name, '2026-08-30'), slip(name, '2026-11-30')] }), String(name)).toEqual(ONLY);
      // a newer slip that names nobody could be another job
      expect(job({ docs: [slip('Northwind', '2026-06-30'), slip('Northwind', '2026-09-30'), slip('N/A', '2026-11-30')] })).toEqual(ONLY);
   });
   it('one payslip, slips from two employers, two in one month, or someone else’s say nothing', () => {
      expect(job({ docs: [slip('Northwind', '2026-11-15')] })).toEqual(ONLY);
      expect(job({ docs: [slip('Northwind', '2026-09-15'), slip('Southwind', '2026-12-15')] })).toEqual(ONLY);
      expect(job({ docs: [slip('Northwind', '2026-11-15'), slip('Northwind', '2026-11-30')] })).toEqual(ONLY);
      const theirs = { holder_name: 'Boy Other' };
      expect(job({ docs: [slip('Northwind', '2026-08-15', theirs), slip('Northwind', '2026-12-15', theirs)] })).toEqual(ONLY);
   });
   it('several slips in one send, and slips read at sign-up, count too', () => {
      const many: CheckDoc = {
         created_at: '2026-12-01T00:00:00Z',
         doc_type: 'payslip',
         extracted: {
            payslip: { employer: 'Northwind' },
            slips: [
               { employer: null, period_end: '2026-09-30' },
               { employer: 'Northwind', period_end: '2026-11-30' }
            ]
         }
      };
      expect(job({ docs: [many] })?.text).toBe('Pay from Northwind since Sep 2026 (at least 2 months)');
      const scan = {
         id: 's',
         origin: 'intake_card',
         slot: 'proof',
         paths: [],
         doc_type: 'payslip',
         readable: true,
         facts: { payslip: { employer: 'Northwind', period_end: '2026-06-30' } },
         model: null,
         created_at: '2026-07-01T00:00:00Z'
      };
      expect(job({ docs: [many], scans: [scan] })?.text).toBe('Pay from Northwind since Jun 2026 (at least 5 months)');
   });
   it('no mark without an answer, or without work for pay', () => {
      expect(job({ band: null })).toBeNull();
      expect(job({ band: 'xx' as never })).toBeNull();
      expect(job({ work: 'family' })).toBeNull();
   });
});

describe('whose papers are on the screen', () => {
   it('marks only when the dossier and the papers are both this person’s', () => {
      const loads = (userId: string, dossierId: string | null): ScorecardLoads => ({
         userId,
         dossier: dossierId ? ({ user: { id: dossierId } } as never) : null,
         evidence: null,
         docs: [],
         risk: null
      });
      // a failed risk check does not hide them
      expect(papersAreTheirs(loads('u1', 'u1'), 'u1')).toBe(true);
      // the page moved on to u2 while the last reads are still u1's, or one of the two is
      expect(papersAreTheirs(loads('u1', 'u1'), 'u2')).toBe(false);
      expect(papersAreTheirs(loads('u2', 'u1'), 'u2')).toBe(false);
      expect(papersAreTheirs(loads('u2', null), 'u2')).toBe(false);
   });
});

/** The list with the answers that are fine unfolded too. */
const unfolded = (checklist: ReturnType<typeof buildEmmaChecklist>): string => {
   const host = document.createElement('div');
   const root = createRoot(host);
   act(() => root.render(createElement(EmmaChecklistBlock, { checklist })));
   act(() => host.querySelector<HTMLButtonElement>('[data-testid="emma-more"]')?.click());
   const html = host.innerHTML;
   act(() => root.unmount());
   return html;
};

describe("on Emma's list", () => {
   const answers = {
      work: 'job',
      jobstart: 'gt12',
      side: { has: 'yes', from: ['ride'], amount: 9000 },
      rent: { mode: 'pay', amount: 3500 },
      bills: { none: false, amount: 1500 }
   };
   const input = (checks: ChecklistInput['checks'], a: Record<string, unknown> = answers): ChecklistInput => ({
      dossier: {
         user: {
            id: 'u1',
            username: 'carlademo',
            display_name: 'Carla Demo',
            loan_checkin: { from: 'sign_up', at: '2026-11-01T00:00:00Z', answers: a, sign_up: a, sign_up_at: '2026-11-01T00:00:00Z' },
            screening_papers: null
         },
         prescreens: [],
         loans: [],
         call_screenings: []
      } as never,
      income: null,
      evidenceRows: [],
      checks
   });
   const bare = (c: ReturnType<typeof buildEmmaChecklist>) => ({ ...c, answers: c.answers.map(({ check: _check, ...x }) => x) });

   it('one mark each under rent, side income and time in the job; nothing else changes', () => {
      const without = buildEmmaChecklist(input(undefined));
      const c = buildEmmaChecklist(input({ docs: [history()], now: NOW }));
      expect(c.answers.filter((a) => a.check).map((a) => [a.key, a.check?.mark])).toEqual([
         ['jobstart', 'said'],
         ['side', 'said'],
         ['home', 'seen']
      ]);
      expect(bare(c)).toEqual(without);
      expect(c.header).toBe(without.header);
      expect(missingText(c)).toBe(missingText(without));
      expect(without.answers.some((a) => a.check)).toBe(false);
   });
   it('the name on an approved ID check decides whose paper it is: a nickname is not another person, a relative is', () => {
      const c = (kyc: unknown[] | undefined, holder = 'Carla Demo', display_name = 'Inday') => {
         const base = input({ docs: [history({ holder_name: holder })], now: NOW });
         const d = base.dossier as never as { user: object };
         return buildEmmaChecklist({
            ...base,
            dossier: { ...d, user: { ...d.user, username: 'cutiepie', display_name }, kyc } as never
         });
      };
      const said = (x: ReturnType<typeof buildEmmaChecklist>) => x.answers.map((a) => a.check?.text ?? '').join(' | ');
      const approved = { session_status: 'Approved', full_name: 'CARLA REYES DEMO' };
      expect(said(c([approved]))).not.toContain('another name');
      expect(said(c([approved]))).toContain('₱3,500 out on 2 Nov');
      // One surname in common is a relative, as the document reader says, whatever the profile is called.
      for (const profile of ['Inday', 'Carla Demo']) {
         expect(said(c([approved], 'Pedro Demo', profile))).toContain('in another name (Pedro Demo)');
         for (const own of ['DEMO, CARLA R.', 'CA***A D.', 'Carla Reyes'])
            expect(said(c([approved], own, profile))).not.toContain('another name');
      }
      // The ID name does not fit; no ID check, or one that was not approved: as before.
      expect(said(c([approved], 'Pedro Sample'))).toContain('in another name (Pedro Sample)');
      expect(said(c(undefined))).toContain('in another name');
      expect(said(c([{ session_status: 'Declined', full_name: 'CARLA REYES DEMO' }]))).toContain('in another name');
   });
   it('the name on the ID only says whose paper it is: money to a relative with the middle name is read as before', () => {
      // Someone else's surname is the borrower's middle name (a mother's side): the rent goes to them every month.
      const rows: Row[] = [
         ...filler('2026-09-25', 75),
         ['2026-10-02', 'Sent money to Lito Reyes', -3500],
         ['2026-11-02', 'Sent money to Lito Reyes', -3500],
         ['2026-12-02', 'Sent money to Lito Reyes', -3500]
      ];
      const rent = (kyc?: unknown[]) => {
         const base = input({ docs: [rowsDoc(rows)], now: NOW });
         return buildEmmaChecklist({ ...base, dossier: { ...(base.dossier as object), kyc } as never }).answers.find(
            (a) => a.key === 'home'
         )?.check;
      };
      expect(rent()?.mark).toBe('seen');
      expect(rent([{ session_status: 'Approved', full_name: 'CARLA REYES DEMO' }])).toEqual(rent());
   });
   it('a question not answered has no mark; documents that did not load give none', () => {
      const c = buildEmmaChecklist(input({ docs: [history()], now: NOW }, { work: 'job' }));
      expect(c.answers.some((a) => a.check)).toBe(false);
      expect(buildEmmaChecklist(input({ docs: null, now: NOW })).answers.some((a) => a.check)).toBe(false);
   });
   it('odd documents never take the list down', () => {
      const odd = [
         null,
         { doc_type: 'gcash_history', extracted: { transactions: 'x' } },
         { doc_type: 'gcash_history', extracted: { transactions: [null, 5, {}] }, metrics: 7 }
      ] as never;
      expect(bare(buildEmmaChecklist(input({ docs: odd, now: NOW })))).toEqual(buildEmmaChecklist(input(undefined)));
   });
   it('shown in its own line and tone, apart from the paper note', () => {
      const html = unfolded(buildEmmaChecklist(input({ docs: [history()], now: NOW })));
      expect(html).toContain('data-mark="seen" data-testid="emma-check"');
      expect(html).toContain('Rent ₱3,500 · Seen in history: ₱3,500 out on 2 Nov');
      expect(html).toMatch(/text-\[#a89bb8\]" data-mark="said"/);
      expect(html).not.toContain('Lito');
      const low = buildEmmaChecklist(
         input({ docs: [history()], now: NOW }, { ...answers, side: { has: 'yes', from: ['ride'], amount: 20000 } })
      );
      // Side income never warns; the same row shown as "not seen" is amber.
      expect(unfolded(low)).not.toContain('not_seen');
      const amber = renderToStaticMarkup(
         createElement(EmmaChecklistBlock, {
            checklist: JSON.parse(JSON.stringify(low).replaceAll('"mark":"said"', '"mark":"not_seen"')) as typeof low
         })
      );
      expect(amber).toMatch(/text-amber-300" data-mark="not_seen"/);
   });
});
