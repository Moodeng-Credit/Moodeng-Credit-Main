// Government contributions and tax by the official rates. Every amount was worked out by hand from the rates.
import { describe, expect, it } from 'vitest';

import { expectedGov, govCheck, govVerdict } from '@/app/admin/scorecard/govDeductions';
import type { BarPart } from '@/app/admin/scorecard/incomePicture';

describe('expectedGov', () => {
   it.each([
      // gross, SSS, PhilHealth, Pag-IBIG, tax, together
      [12000, 600, 300, 200, 0, 1100],
      [15000, 750, 375, 200, 0, 1325],
      [18000, 900, 450, 200, 0, 1550],
      // 22,925 after contributions: 15% of 2,092
      [25000, 1250, 625, 200, 314, 2389],
      // 37,050: 1,875 + 20% of 3,717
      [40000, 1750, 1000, 200, 2618, 5568],
      // 115,550: 8,541.80 + 25% of 48,883
      [120000, 1750, 2500, 200, 20763, 25213],
      // 195,550: 33,541.80 + 30% of 28,883
      [200000, 1750, 2500, 200, 42207, 46657],
      // 795,550: 183,541.80 + 35% of 128,883
      [800000, 1750, 2500, 200, 228651, 233101]
   ])('₱%i a month', (gross, sssPhp, philhealthPhp, pagibigPhp, taxPhp, totalPhp) => {
      expect(expectedGov(gross)).toEqual({ sssPhp, philhealthPhp, pagibigPhp, taxPhp, totalPhp, gsis: false });
   });

   it('SSS goes in steps of ₱500, from ₱250 to ₱1,750', () => {
      const sss = (gross: number) => expectedGov(gross).sssPhp;
      expect([23749.99, 23750, 24249.99, 24250].map(sss)).toEqual([1175, 1200, 1200, 1225]);
      expect([3000, 5249, 5250].map(sss)).toEqual([250, 250, 275]);
      expect([34749, 34750, 90000].map(sss)).toEqual([1725, 1750, 1750]);
   });

   it('PhilHealth counts pay from ₱10,000 to ₱100,000; Pag-IBIG is 1% up to ₱1,500 and ₱200 at most', () => {
      expect([6000, 10000, 100000, 150000].map((g) => expectedGov(g).philhealthPhp)).toEqual([250, 250, 2500, 2500]);
      expect([1500, 1501, 10000, 50000].map((g) => expectedGov(g).pagibigPhp)).toEqual([15, 30, 200, 200]);
   });

   it('a government employee pays GSIS, 9%, instead of SSS', () => {
      // 40,000 − 3,600 − 1,000 − 200 = 35,200: 1,875 + 20% of 1,867
      expect(expectedGov(40000, { gsis: true })).toEqual({
         sssPhp: 3600,
         philhealthPhp: 1000,
         pagibigPhp: 200,
         taxPhp: 2248,
         totalPhp: 7048,
         gsis: true
      });
   });

   it('no pay, nothing taken', () => {
      for (const g of [0, -500, NaN]) expect(expectedGov(g).totalPhp).toBe(0);
   });
});

describe('govCheck', () => {
   const gov = (php: number, ...labels: string[]): BarPart => ({
      key: 'government',
      label: 'Government and tax',
      php,
      share: php / 18000,
      lines: labels.map((label) => ({ label, php: php / labels.length }))
   });

   it('what the payslips show next to what the rates say', () => {
      expect(govCheck({ gross: 18000, bar: [gov(1800, 'SSS', 'PhilHealth')], detail: 'lines' })).toMatchObject({
         expected: { totalPhp: 1550, gsis: false },
         seenPhp: 1800,
         overPhp: 250
      });
      expect(govCheck({ gross: 18000, bar: [gov(1000, 'SSS')], detail: 'lines' }).overPhp).toBe(-550);
   });

   it('kinds read and no government line = zero seen; kinds not read = not known', () => {
      expect(govCheck({ gross: 18000, bar: [], detail: 'lines' })).toMatchObject({ seenPhp: 0, overPhp: -1550 });
      expect(govCheck({ gross: 18000, bar: [gov(900, 'SSS')], detail: 'total' })).toMatchObject({ seenPhp: null, overPhp: null });
   });

   it('none, some or all of the payslips list their deductions', () => {
      const month = { gross: 18000, bar: [gov(900, 'SSS')], count: 2 };
      expect(govCheck({ ...month, bar: [], detail: 'total', listed: { count: 0, totalOnly: 2 } }).partly).toBeUndefined();
      const some = govCheck({ ...month, detail: 'total', listed: { count: 1, totalOnly: 1 } });
      expect(some).toMatchObject({ seenPhp: null, overPhp: null, partly: { php: 900, count: 1, of: 2, totalOnly: 1 } });
      expect(govVerdict(some)).toBe('unknown');
      expect(govCheck({ ...month, detail: 'lines', listed: { count: 2, totalOnly: 0 } })).toEqual(govCheck({ ...month, detail: 'lines' }));
   });

   it('GSIS on a government line, not a GSIS loan', () => {
      expect(govCheck({ gross: 40000, bar: [gov(3600, 'GSIS Premium')], detail: 'lines' }).expected.gsis).toBe(true);
      expect(govCheck({ gross: 40000, bar: [], detail: 'total' }, ['GSIS']).expected.gsis).toBe(true);
      expect(govCheck({ gross: 40000, bar: [], detail: 'total' }, ['GSIS Loan', 'SSS']).expected.gsis).toBe(false);
   });
});

describe('govVerdict', () => {
   const at = (seenPhp: number | null, totalPhp: number) =>
      govVerdict({ expected: { ...expectedGov(0), totalPhp }, seenPhp, overPhp: seenPhp == null ? null : seenPhp - totalPhp });
   it('more needs both ₱300 and a fifth of the estimate; less is under half of it', () => {
      expect(at(1299, 1000)).toBe('about');
      expect(at(1300, 1000)).toBe('more');
      expect(at(3500, 3000)).toBe('about');
      expect(at(3600, 3000)).toBe('more');
      expect(at(500, 1000)).toBe('about');
      expect(at(499, 1000)).toBe('less');
      expect(at(0, 1000)).toBe('less');
   });
   it('kinds not read: no word on it', () => expect(at(null, 1000)).toBe('unknown'));
});
