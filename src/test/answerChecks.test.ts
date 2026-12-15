// Answer checks on Emma's list: what the papers say about rent, side income and time in the job (team only, display
// only). The long history is the fixture the server's own metrics code fills (answerCheckFixture.test.ts). Everyone
// here is made up.
import { createElement } from 'react';

import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
   type CheckDoc,
   fullMonths,
   historiesToCheck,
   jobCheck,
   type JobInput,
   payslipNets,
   rentCheck,
   type RentInput,
   sideCheck,
   type SideInput
} from '@/app/admin/scorecard/answerChecks';
import { buildEmmaChecklist, type ChecklistInput, missingText } from '@/app/admin/scorecard/emmaChecklist';
import { EmmaChecklistBlock } from '@/app/admin/scorecard/EmmaChecklistBlock';

const NOW = Date.parse('2026-12-15T03:00:00Z');
const real = JSON.parse(readFileSync('src/test/fixtures/answerCheckHistory.json', 'utf8')) as {
   extracted: Record<string, unknown> & { transactions: Array<Record<string, unknown>> };
   metrics: Record<string, unknown>;
};
const history = (over: Record<string, unknown> = {}, doc: Partial<CheckDoc> = {}): CheckDoc => ({
   created_at: '2026-12-01T02:00:00Z',
   doc_type: 'gcash_history',
   decision: 'approved',
   extracted: { ...real.extracted, ...over },
   metrics: real.metrics,
   ...doc
});
type Row = [date: string, text: string, amount: number];
/** A quiet everyday line every few days, so the days in between count as read. */
const filler = (from: string, days: number): Row[] =>
   Array.from({ length: Math.floor(days / 5) + 1 }, (_, i) => [
      new Date(Date.parse(`${from}T00:00:00Z`) + i * 5 * 86_400_000).toISOString().slice(0, 10),
      'Payment to Puregold Makati',
      -100 - i
   ]);
const rowsDoc = (rows: Row[], over: Partial<CheckDoc> = {}, more: Record<string, unknown> = {}): CheckDoc => ({
   created_at: '2026-12-10T02:00:00Z',
   doc_type: 'gcash_history',
   decision: null,
   extracted: {
      readable: true,
      currency: 'PHP',
      holder_name: 'Carla Demo',
      transactions: [...rows]
         .sort((a, b) => a[0].localeCompare(b[0]))
         .map(([date, description, amount]) => ({ date, description, amount })),
      ...more
   },
   metrics: { not_income: [], income_in: 1, pay: null },
   ...over
});
const rent = (docs: CheckDoc[], over: Partial<RentInput> = {}) =>
   rentCheck({ rent: { mode: 'pay', amount: 3500 }, histories: historiesToCheck(docs, NOW), ownName: 'Carla Demo', ...over });
const side = (docs: CheckDoc[], amount = 5000, over: Partial<SideInput> = {}) =>
   sideCheck({ side: { has: 'yes', amount }, histories: historiesToCheck(docs, NOW), work: 'job', ownName: 'Carla Demo', ...over });
const job = (over: Partial<JobInput>) => jobCheck({ band: 'gt12', work: 'job', docs: [], now: NOW, ...over });

describe('the histories looked through', () => {
   it('covers the days of the lines we read, not the printed period', () => {
      const [h] = historiesToCheck(
         [rowsDoc([['2026-11-20', 'Payment to Puregold', -50]], {}, { period_start: '2026-09-01', period_end: '2026-11-22' })],
         NOW
      );
      expect(h).toMatchObject({ from: '2026-11-20', to: '2026-11-22', days: 3 });
   });
   it('a hole of unread days in the middle is not counted', () => {
      const [h] = historiesToCheck(
         [
            rowsDoc([
               ['2026-10-01', 'a', -50],
               ['2026-11-30', 'b', -50]
            ])
         ],
         NOW
      );
      expect(h.days).toBe(15);
   });
   it('left out: declined, unreadable, another currency, older than 90 days, not a history', () => {
      const rows = filler('2026-11-01', 40);
      expect(historiesToCheck([rowsDoc(rows, { decision: 'declined' })], NOW)).toEqual([]);
      expect(historiesToCheck([rowsDoc(rows, {}, { readable: false })], NOW)).toEqual([]);
      expect(historiesToCheck([rowsDoc(rows, {}, { currency: 'IDR' })], NOW)).toEqual([]);
      expect(historiesToCheck([rowsDoc(filler('2026-07-01', 40))], NOW)).toEqual([]);
      expect(historiesToCheck([rowsDoc(rows, { doc_type: 'payslip' })], NOW)).toEqual([]);
      expect(historiesToCheck(null, NOW)).toEqual([]);
   });
   it('two sends of the same paper are one history; a wallet and a bank are two', () => {
      const rows = filler('2026-11-01', 40);
      expect(historiesToCheck([rowsDoc(rows), rowsDoc(filler('2026-11-10', 30))], NOW)).toHaveLength(1);
      expect(historiesToCheck([rowsDoc(rows), rowsDoc(rows, { doc_type: 'bank_statement' }, { institution: 'BDO' })], NOW)).toHaveLength(2);
   });
   it('full calendar months', () => {
      expect(fullMonths('2026-10-01', '2026-11-30')).toEqual(['2026-10', '2026-11']);
      expect(fullMonths('2026-10-02', '2026-11-29')).toEqual([]);
      expect(fullMonths('2025-12-01', '2026-01-31')).toEqual(['2025-12', '2026-01']);
   });
});

describe('rent', () => {
   it('seen: money out of that size in every full month', () => {
      expect(rent([history()])).toEqual({ mark: 'seen', text: 'Rent ₱3,500 · Seen in history: ₱3,500 out on 2 Nov' });
   });
   it('within 10%, and once is enough when no full month is covered', () => {
      expect(rent([rowsDoc([...filler('2026-11-10', 30), ['2026-12-02', 'Sent GCash to Lito Cruz', -3800]])])).toEqual({
         mark: 'seen',
         text: 'Rent ₱3,500 · Seen in history: ₱3,800 out on 2 Dec'
      });
   });
   it('more than one candidate: "about that size", never a name', () => {
      const c = rent([
         rowsDoc([
            ...filler('2026-11-10', 30),
            ['2026-11-20', 'Sent GCash to Lito Cruz', -3500],
            ['2026-12-02', 'Sent GCash to Nena Lim', -3600]
         ])
      ]);
      expect(c).toEqual({ mark: 'seen', text: 'Rent ₱3,500 · Seen in history: a payment of about that size on 2 Dec' });
   });
   it('a shop, a bill company, a loan app or their own account is not rent', () => {
      for (const to of ['Payment to Puregold Makati', 'Payment to Meralco', 'Payment to GLoan', 'Sent GCash to Carla Demo'])
         expect(rent([rowsDoc([...filler('2026-11-10', 30), ['2026-12-02', to, -3500]])])).toMatchObject({ mark: 'not_seen' });
   });
   it('a line that says rent counts, though the money-out card files it under bills', () => {
      expect(rent([rowsDoc([...filler('2026-11-10', 30), ['2026-12-02', 'Apartment rental payment', -3500]])])).toMatchObject({
         mark: 'seen'
      });
   });
   it('there in one full month but not the other: grey, never amber', () => {
      const c = rent([rowsDoc([...filler('2026-10-01', 62), ['2026-10-02', 'Sent GCash to Lito Cruz', -3500]])]);
      expect(c).toEqual({ mark: 'said', text: 'Rent ₱3,500 · Only what they said, but a payment of about that size on 2 Oct' });
   });
   it('not seen: amber only with 28+ days of lines', () => {
      expect(rent([rowsDoc(filler('2026-11-10', 30))])).toEqual({
         mark: 'not_seen',
         text: 'Rent ₱3,500 · Not seen in 31 days of GCash history'
      });
      expect(rent([rowsDoc(filler('2026-11-15', 25))])).toEqual({ mark: 'said', text: 'Rent ₱3,500 · Only what they said' });
      expect(rent([])).toEqual({ mark: 'said', text: 'Rent ₱3,500 · Only what they said' });
   });
   it('every history is looked through, not only the longest', () => {
      const bank = rowsDoc(
         [...filler('2026-11-12', 30), ['2026-12-02', 'Transfer to Lito Cruz', -3500]],
         { doc_type: 'bank_statement' },
         { institution: 'BDO' }
      );
      expect(rent([rowsDoc(filler('2026-10-12', 60)), bank])).toMatchObject({ mark: 'seen' });
   });
   it('paid in cash: never amber', () => {
      expect(rent([rowsDoc(filler('2026-11-10', 30))], { via: 'cash' })).toEqual({
         mark: 'said',
         text: 'Rent ₱3,500 · Only what they said: paid in cash'
      });
   });
   it('proven by a receipt or an agreement; one that says less is amber', () => {
      expect(rent([], { paper: { readable: true, kind: 'receipt', amount: 3500 } })).toEqual({
         mark: 'proven',
         text: 'Rent ₱3,500 · Proven: a rent receipt is on file'
      });
      expect(rent([], { paper: { readable: true, kind: 'agreement', amount: null } })).toMatchObject({
         mark: 'proven',
         text: 'Rent ₱3,500 · Proven: a rental agreement is on file'
      });
      expect(rent([], { paper: { readable: true, kind: 'receipt', amount: 7000 } })?.text).toBe(
         'Rent ₱3,500 · Proven: a rent receipt for ₱7,000 is on file'
      );
      expect(rent([], { paper: { readable: true, kind: 'receipt', amount: 2000 } })).toEqual({
         mark: 'not_seen',
         text: 'Says rent ₱3,500, rent receipt says ₱2,000'
      });
      expect(rent([], { paper: { readable: false } })).toMatchObject({ mark: 'said' });
   });
   it('no mark when they pay none, or gave no amount', () => {
      expect(rent([history()], { rent: { mode: 'none', amount: null } })).toBeNull();
      expect(rent([history()], { rent: { mode: 'pay', amount: null } })).toBeNull();
      expect(rent([history()], { rent: null })).toBeNull();
   });
});

describe('side income, on the classification the card stored', () => {
   // The real numbers: 4 gifts of ₱1,500 over 61 days, and ₱5,000 back from an own account of which ₱3,000 had been sent
   // there. Pay, the cash-in, the refund and the loan are out. Low = ₱2,990 a month, high = ₱3,987.
   it('seen at 60% or more', () => {
      expect(side([history()], 4900)).toEqual({ mark: 'seen', text: 'Says ₱4,900 extra · Seen in history: about ₱2,990 a month' });
   });
   it('money from an own account that may or may not be extra: grey', () => {
      expect(side([history()], 6000)).toEqual({
         mark: 'said',
         text: 'Says ₱6,000 extra · Only what they said: can’t tell which money in is extra'
      });
   });
   it('less than that: amber with about how much', () => {
      expect(side([history()], 9000)).toEqual({ mark: 'not_seen', text: 'Says ₱9,000 extra, history shows about ₱3,987' });
   });
   const pay: Row[] = [
      ['2026-11-15', 'Payroll from Northwind Foods Inc', 9000],
      ['2026-11-30', 'Payroll from Northwind Foods Inc', 9000]
   ];
   it('none', () => {
      expect(side([rowsDoc([...filler('2026-11-10', 30), ...pay])])).toEqual({
         mark: 'not_seen',
         text: 'Says ₱5,000 extra, not seen in the history'
      });
   });
   it('a cash-in and their own transfer are not extra income', () => {
      expect(
         side([
            rowsDoc([
               ...filler('2026-11-10', 30),
               ...pay,
               ['2026-12-01', 'Cash In via 7-Eleven', 5000],
               ['2026-12-03', 'Received from Carla Demo', 5000]
            ])
         ])
      ).toMatchObject({
         mark: 'not_seen',
         text: 'Says ₱5,000 extra, not seen in the history'
      });
   });
   it('pay known from the payslip (within 2%) is not extra either', () => {
      const doc = rowsDoc([...filler('2026-11-10', 30), ['2026-11-15', 'InstaPay transfer', 9010]]);
      const slips: CheckDoc[] = [
         {
            created_at: '2026-12-01T00:00:00Z',
            doc_type: 'payslip',
            extracted: { payslip: { net_pay: 9000 }, slips: [{ net_pay: 9000 }, { net_pay: 8800 }] }
         }
      ];
      expect(payslipNets(slips)).toEqual([9000, 8800]);
      expect(side([doc], 5000, { payslipNets: payslipNets(slips) })).toMatchObject({ mark: 'not_seen' });
   });
   it('never amber when their pay can’t be told apart, or the read is from before the classification', () => {
      expect(side([rowsDoc([...filler('2026-11-10', 30), ['2026-12-01', 'Received from Ana Reyes', 200]])])).toMatchObject({
         mark: 'said'
      });
      expect(side([history({}, { metrics: { total_in: 51900 } })], 90000)).toMatchObject({ mark: 'said' });
      expect(side([history({}, { metrics: { ...real.metrics, income_in: null } })], 90000)).toMatchObject({ mark: 'said' });
      expect(
         side([rowsDoc([...filler('2026-11-10', 30), ['2026-12-01', 'Received from Ana Reyes', 900]])], 5000, { work: 'family' })
      ).toMatchObject({ mark: 'said' });
   });
   it('no work: what comes in is the extra', () => {
      expect(
         side([rowsDoc([...filler('2026-11-10', 30), ['2026-12-01', 'Received from Ana Reyes', 4000]])], 5000, { work: 'none' })
      ).toMatchObject({ mark: 'seen' });
   });
   it('a second paper we could not split keeps it grey', () => {
      const bank = rowsDoc(
         [...filler('2026-11-12', 30), ['2026-12-01', 'Deposit', 900]],
         { doc_type: 'bank_statement' },
         { institution: 'BDO' }
      );
      expect(side([rowsDoc([...filler('2026-11-10', 30), ...pay]), bank])).toMatchObject({ mark: 'said' });
   });
   it('never amber without 28 days; no mark when they said none', () => {
      expect(side([rowsDoc([...filler('2026-11-20', 20), ...pay])])).toEqual({
         mark: 'said',
         text: 'Says ₱5,000 extra · Only what they said'
      });
      expect(sideCheck({ side: { has: 'no', amount: null }, histories: [], work: 'job' })).toBeNull();
   });
});

describe('time in the job', () => {
   const coe = (start: string | null, over: Partial<CheckDoc> = {}, paper: Record<string, unknown> = {}): CheckDoc => ({
      created_at: '2026-12-01T00:00:00Z',
      doc_type: 'other',
      decision: null,
      extracted: { fields: start ? [{ key: 'date_hired', label: 'Date hired', value: start }] : [] },
      metrics: {
         pay_papers: [
            { page: 1, kind: 'coe', agreed: true, name_matches: true, employer: 'Northwind', effective_on: '2026-10-01', ...paper }
         ]
      },
      ...over
   });
   it('proven by a COE that fits', () => {
      expect(job({ docs: [coe('2024-03-04')] })).toEqual({ mark: 'proven', text: 'Proven: COE says since Mar 2024' });
      expect(job({ band: 'lt4', docs: [coe('2026-10-01')] })).toMatchObject({ mark: 'proven' });
   });
   it('a COE that says less is amber', () => {
      expect(job({ docs: [coe('2026-10-01')] })).toEqual({ mark: 'not_seen', text: 'Says over a year, COE says since Oct 2026' });
   });
   it('a month of rounding is fine, and longer than they said is never amber', () => {
      expect(job({ docs: [coe('2026-01-10')] })).toMatchObject({ mark: 'proven' });
      expect(job({ docs: [coe('2026-02-20')] })).toMatchObject({ mark: 'not_seen' });
      expect(job({ band: 'lt4', docs: [coe('2024-03-04')] })).toMatchObject({ mark: 'proven' });
   });
   it('held against the day they answered, not today', () => {
      expect(job({ docs: [coe('2026-01-10')], answeredAt: '2026-06-10T00:00:00Z' })).toMatchObject({ mark: 'not_seen' });
   });
   it('only a COE or contract with their name; the day a salary starts is never the job’s start', () => {
      expect(job({ docs: [coe(null)] })).toMatchObject({ mark: 'said' });
      expect(job({ docs: [coe('2026-10-01', {}, { name_matches: false })] })).toMatchObject({ mark: 'said' });
      expect(job({ docs: [coe('2026-10-01', {}, { kind: 'salary_notice' })] })).toMatchObject({ mark: 'said' });
      expect(job({ docs: [coe('2026-10-01', { doc_type: 'business_permit' })] })).toMatchObject({ mark: 'said' });
      expect(job({ docs: [coe('2026-10-01', { decision: 'declined' })] })).toMatchObject({ mark: 'said' });
      expect(job({ docs: [coe('2026-10-01', {}, { kind: 'contract' })] })?.text).toBe('Says over a year, contract says since Oct 2026');
   });
   it('the date kept from a sign-up paper, never a payslip’s or an SSS record’s', () => {
      expect(job({ paperRow: { date: '2024-03-04', doc_type: 'other' } })).toEqual({
         mark: 'proven',
         text: 'Proven: their paper says since Mar 2024'
      });
      expect(job({ paperRow: { date: '2026-10-01', doc_type: 'payslip' } })).toMatchObject({ mark: 'said' });
      expect(job({ paperRow: { date: '2026-10-01', doc_type: 'sss_contributions' } })).toMatchObject({ mark: 'said' });
   });
   const slip = (employer: string, end: string): CheckDoc => ({
      created_at: `${end}T10:00:00Z`,
      doc_type: 'payslip',
      extracted: { period_end: end, payslip: { employer } }
   });
   it('pay from the same employer over months: a floor only', () => {
      expect(job({ docs: [slip('Northwind Foods Inc.', '2026-08-15'), slip('NORTHWIND FOODS', '2026-12-15')] })).toEqual({
         mark: 'seen',
         text: 'Pay from the same employer since Aug 2026 (at least 4 months)'
      });
   });
   it('one payslip, or slips from two employers, or two in the same month say nothing', () => {
      expect(job({ docs: [slip('Northwind', '2026-03-15')] })).toEqual({ mark: 'said', text: 'Says over a year · Only what they said' });
      expect(job({ docs: [slip('Northwind', '2026-03-15'), slip('Southwind', '2026-12-15')] })).toMatchObject({ mark: 'said' });
      expect(job({ docs: [slip('Northwind', '2026-11-15'), slip('Northwind', '2026-11-30')] })).toMatchObject({ mark: 'said' });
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
      expect(job({ docs: [many] })?.text).toBe('Pay from the same employer since Sep 2026 (at least 2 months)');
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
      expect(job({ docs: [many], scans: [scan] })?.text).toBe('Pay from the same employer since Jun 2026 (at least 5 months)');
   });
   it('no mark without an answer, or without work for pay', () => {
      expect(job({ band: null })).toBeNull();
      expect(job({ work: 'family' })).toBeNull();
   });
});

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
         ['side', 'not_seen'],
         ['home', 'seen']
      ]);
      expect(bare(c)).toEqual(without);
      expect(c.header).toBe(without.header);
      expect(missingText(c)).toBe(missingText(without));
      expect(without.answers.some((a) => a.check)).toBe(false);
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
      const html = renderToStaticMarkup(
         createElement(EmmaChecklistBlock, { checklist: buildEmmaChecklist(input({ docs: [history()], now: NOW })) })
      );
      expect(html).toContain('data-mark="seen" data-testid="emma-check"');
      expect(html).toContain('Rent ₱3,500 · Seen in history: ₱3,500 out on 2 Nov');
      expect(html).toMatch(/text-amber-500" data-mark="not_seen"/);
      expect(html).toMatch(/text-\[#8c7fa3\]" data-mark="said"/);
      expect(html).not.toContain('Lito');
   });
});
