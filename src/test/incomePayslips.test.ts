// Every payslip we hold, the month they add up to, and that none of it moves the one payslip the numbers rest on.
// Every person, employer and amount here is invented.
import { describe, expect, it } from 'vitest';

import { buildIncomePicture, incomeNumbers, type PictureDoc, type PictureInput } from '@/app/admin/scorecard/incomePicture';
import type { ScanRow } from '@/lib/evidence/teamView';

type Slip = Record<string, unknown>;
const slip = (gross: number, net: number, lines: Array<[string, number]> = [], over: Slip = {}): Slip => ({
   employer: 'Sample Trading Inc.',
   gross_pay: gross,
   net_pay: net,
   total_deductions: gross - net,
   deduction_lines: lines.map(([label, amount]) => ({ label, amount })),
   ...over
});
const doc = (
   from: string | null,
   to: string | null,
   payslip: Slip,
   at = `${to ?? '2026-12-01'}T03:00:00.000Z`,
   extracted: Slip = {}
): PictureDoc => ({
   created_at: at,
   doc_type: 'payslip',
   verdict: 'looks_good',
   extracted: { currency: 'PHP', period_start: from, period_end: to, payslip, ...extracted }
});
const scan = (
   from: string,
   to: string,
   gross: number,
   net: number,
   lines: Array<[string, number]> = [],
   at = '2026-12-05T03:00:00.000Z'
): ScanRow => ({
   id: 's1',
   origin: 'income_doc',
   slot: null,
   paths: ['u/test.jpg'],
   doc_type: 'payslip',
   readable: true,
   facts: {
      payslip: {
         employer: 'Sample Trading Inc.',
         gross_pay: gross,
         net_pay: net,
         total_deductions: gross - net,
         deductions: lines.map(([label, amount]) => ({ label, amount })),
         period_start: from,
         period_end: to
      }
   },
   model: 'test',
   created_at: at
});
const listed = (from: string | null, to: string | null, gross: number, net: number, over: Slip = {}) => ({
   period_start: from,
   period_end: to,
   gross_pay: gross,
   net_pay: net,
   employer: 'Sample Trading',
   frequency: null,
   total_deductions: gross - net,
   ...over
});

const GOV: Array<[string, number]> = [
   ['SSS', 900],
   ['PhilHealth', 450],
   ['Pag-IBIG', 200]
];
/** The newest half with the month's contributions on it, and the older half with a late deduction only. */
const second = doc('2026-11-16', '2026-11-30', slip(9000, 7450, GOV));
const first = doc('2026-11-01', '2026-11-15', slip(9000, 8700, [['Late', 300]]));
/** One send with both halves: `own` = the one read in full. */
const send = (own: Slip) =>
   doc('2026-11-01', '2026-11-30', own, undefined, {
      slips: [listed('2026-11-16', '2026-11-30', 9000, 7450), listed('2026-11-01', '2026-11-15', 9000, 8700)]
   });
const both = send(slip(9000, 7450, GOV));
const picture = (docs: PictureDoc[], scans: ScanRow[] = [], over: Partial<PictureInput> = {}) =>
   buildIncomePicture({ docs, scans, ...over })!;

describe('the numbers that are stored rest on the one payslip read best, as before', () => {
   // Written down from the code before the other payslips were read.
   const before = {
      v: 1,
      currency: 'PHP',
      gross: 9000,
      net: 7450,
      left: 83,
      government: 17,
      loans: 0,
      attendance: 0,
      company: 0,
      unexplained: 0,
      lenders: 0,
      detail: 'lines',
      period_days: 15,
      landing: null,
      landing_named: false,
      history_days: null,
      missing: ['history']
   };
   it.each([
      ['one payslip', [second], []],
      ['a second one with a total only', [second, doc('2026-11-01', '2026-11-15', slip(9000, 8700))], []],
      ['two listed in one send, and a scan of the older half', [both], [scan('2026-11-01', '2026-11-30', 9000, 8700)]]
   ] as Array<[string, PictureDoc[], ScanRow[]]>)('%s', (_name, docs, scans) => {
      expect(incomeNumbers(picture(docs, scans))).toEqual(before);
   });

   it('listed payslips that add up do not stand in for a send that does not', () => {
      const pic = picture([send(slip(5000, 7450))]);
      expect(pic).toMatchObject({ payslip: null, payslipUnreadable: true });
      expect(incomeNumbers(pic)).toMatchObject({ gross: null, detail: null, missing: ['payslip_clear', 'history'] });
      expect(pic.payslips).toHaveLength(2);
   });
});

describe('payslips: every one, each once', () => {
   const ends = (docs: PictureDoc[], scans: ScanRow[] = []) => picture(docs, scans).payslips.map((p) => [p.periodStart, p.period, p.net]);
   const halves = [
      ['2026-11-16', '2026-11-30', 7450],
      ['2026-11-01', '2026-11-15', 8700]
   ];

   it('newest pay period first, whatever order they were sent in', () => {
      expect(ends([first, second])).toEqual(halves);
      expect(ends([])).toEqual([]);
   });

   it('leaves out one to send again, one in another name, and one that does not add up', () => {
      expect(ends([{ ...first, verdict: 'resend' }, second])).toEqual([halves[0]]);
      expect(ends([{ ...first, other_name: true }, second])).toEqual([halves[0]]);
      expect(ends([doc('2026-11-01', '2026-11-15', slip(5000, 8700)), second])).toEqual([halves[0]]);
   });

   it('the same payslip sent twice, or in both stores, counts once, with its kinds', () => {
      const again = doc('2026-11-16', '2026-11-30', slip(9000.4, 7450.2), '2026-12-09T03:00:00.000Z');
      const pic = picture([second, again, first], [scan('2026-11-16', '2026-11-30', 9000, 7450)]);
      expect(pic.payslips).toHaveLength(2);
      expect(pic.payslips[0].detail).toBe('lines');
   });

   it('two copies with their kinds: the newest read', () => {
      const again = doc('2026-11-16', '2026-11-30', slip(9000, 7450, [['Coop Loan', 1550]]), '2026-12-09T03:00:00.000Z');
      expect(picture([again, second]).payslips.map((p) => p.lenders)).toEqual([['Coop Loan']]);
   });

   it('several listed in one send: the one read in full takes the place of its own copy', () => {
      const pic = picture([both]);
      expect(ends([both])).toEqual(halves);
      expect(pic.payslips.map((p) => p.detail)).toEqual(['lines', 'total']);
      // Also when one amount on it was read differently, and when it is none of them.
      expect(ends([send(slip(9010, 7450, GOV))])).toEqual(halves);
      expect(ends([send(slip(18000, 16150))])).toEqual(halves);
   });

   it('the same pay on both halves: still two payslips, the lines on the newest', () => {
      const twin = doc('2026-11-01', '2026-11-30', slip(9000, 7450, GOV), undefined, {
         slips: [listed('2026-11-01', '2026-11-15', 9000, 7450), listed('2026-11-16', '2026-11-30', 9000, 7450)]
      });
      expect(picture([twin]).payslips.map((p) => [p.period, p.detail])).toEqual([
         ['2026-11-30', 'lines'],
         ['2026-11-15', 'total']
      ]);
      // A scan of the other half keeps its own days, though the pay is the same.
      expect(ends([second], [scan('2026-11-01', '2026-11-15', 9000, 7450)]).map((x) => x[1])).toEqual(['2026-11-30', '2026-11-15']);
   });

   it('a scan with the days of the whole send is the payslip with that pay, not a third one', () => {
      expect(ends([both], [scan('2026-11-01', '2026-11-30', 9000, 8700, [['Late', 300]])])).toEqual(halves);
   });
});

describe('payslipsMonth: the payslips that make one month', () => {
   const month = (docs: PictureDoc[], over: Partial<PictureInput> = {}) => {
      const { payslipsMonth, monthShort } = picture(docs, [], over);
      return { payslipsMonth, monthShort };
   };

   it('adds two halves up, kind by kind', () => {
      const { payslipsMonth, monthShort } = month([first, second]);
      expect(monthShort).toBeNull();
      expect(payslipsMonth).toMatchObject({
         count: 2,
         days: 30,
         gross: 18000,
         net: 16150,
         detail: 'lines',
         from: '2026-11-01',
         to: '2026-11-30'
      });
      expect(payslipsMonth?.taken).toBeCloseTo(1850 / 18000);
      expect(payslipsMonth?.bar.map((b) => [b.key, b.php])).toEqual([
         ['government', 1550],
         ['attendance', 300],
         ['left', 16150]
      ]);
      expect(payslipsMonth?.bar.reduce((n, b) => n + b.share, 0)).toBeCloseTo(1);
   });

   it('lines with the same label become one', () => {
      const more = doc('2026-11-01', '2026-11-15', slip(9000, 8700, [['sss ', 300]]));
      expect(month([more, second]).payslipsMonth?.bar[0].lines).toEqual([
         { label: 'SSS', php: 1200 },
         { label: 'PhilHealth', php: 450 },
         { label: 'Pag-IBIG', php: 200 }
      ]);
   });

   it('one with a total only hides the kinds; one with nothing taken does not', () => {
      expect(month([doc('2026-11-01', '2026-11-15', slip(9000, 8000)), second]).payslipsMonth?.detail).toBe('total');
      expect(month([doc('2026-11-01', '2026-11-15', slip(9000, 9000)), second]).payslipsMonth?.detail).toBe('lines');
   });

   it('one half is 1 of 2; an older or overlapping one does not complete it', () => {
      const short = { payslipsMonth: null, monthShort: { have: 1, need: 2 } };
      expect(month([second])).toEqual(short);
      expect(month([second, doc('2026-10-01', '2026-10-15', slip(9000, 8700))])).toEqual(short);
      expect(month([second, doc('2026-11-10', '2026-11-24', slip(9000, 8700))])).toEqual(short);
      // A whole month's payslip is no half.
      expect(month([second, doc('2026-10-16', '2026-11-15', slip(18000, 16000))])).toEqual(short);
   });

   it('a payday missing in between is no month: 1 of 2', () => {
      const older = doc('2026-10-16', '2026-10-31', slip(9000, 7450, GOV));
      expect(month([second, older])).toEqual({ payslipsMonth: null, monthShort: { have: 1, need: 2 } });
      // With the one in between, the month is the newest two.
      expect(month([second, older, first]).payslipsMonth).toMatchObject({ count: 2, from: '2026-11-01', to: '2026-11-30' });
   });

   it('a monthly payslip is a month by itself, and only the newest counts', () => {
      const nov = doc('2026-11-01', '2026-11-30', slip(18000, 16000));
      expect(month([doc('2026-10-01', '2026-10-31', slip(18000, 15000)), nov]).payslipsMonth).toMatchObject({ count: 1, net: 16000 });
   });

   it('weekly pay needs four', () => {
      const weeks = [1, 8, 15, 22].map((d) => {
         const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}`;
         return doc(day(d), day(d + 6), slip(4000, 3800));
      });
      expect(month(weeks.slice(1))).toEqual({ payslipsMonth: null, monthShort: { have: 3, need: 4 } });
      // The second week missing: three of the month's four are held.
      expect(month(weeks.filter((_, i) => i !== 1))).toEqual({ payslipsMonth: null, monthShort: { have: 3, need: 4 } });
      expect(month(weeks).payslipsMonth).toMatchObject({ count: 4, days: 28, gross: 16000 });
   });

   it('two employers are never added together; both stay in the list', () => {
      const other = doc('2026-11-01', '2026-11-15', slip(5000, 4900, [], { employer: 'Example Foods' }));
      const pic = picture([second, other]);
      expect(pic).toMatchObject({ payslipsMonth: null, monthShort: { have: 1, need: 2 } });
      expect(pic.payslips.map((p) => p.employer)).toEqual(['Sample Trading Inc.', 'Example Foods']);
      expect(month([second, other, first]).payslipsMonth?.gross).toBe(18000);
      // The same name written another way, or not printed, is the same employer.
      const named = (employer: string | null) => doc('2026-11-01', '2026-11-15', slip(9000, 8700, [], { employer }));
      for (const e of ['SAMPLE TRADING', null]) expect(month([second, named(e)]).payslipsMonth?.count).toBe(2);
   });

   it('days not known: no month, and no “1 of 2” either', () => {
      const none = { payslipsMonth: null, monthShort: null };
      expect(month([doc(null, '2026-11-30', slip(9000, 7450))])).toEqual(none);
      expect(month([])).toEqual(none);
   });

   it('never adds pay in two currencies', () => {
      const dollars = doc('2026-11-01', '2026-11-15', slip(300, 290), undefined, { currency: 'USD' });
      expect(month([second, dollars])).toEqual({ payslipsMonth: null, monthShort: { have: 1, need: 2 } });
   });
});
