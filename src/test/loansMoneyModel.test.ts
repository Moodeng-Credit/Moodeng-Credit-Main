import { act, type ComponentType, createElement } from 'react';

import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { homeMoney } from '@/app/admin/adminHomeModel';
import { creditLineSeries, creditLineTakeaway } from '@/app/admin/charts/creditLineChartModel';
import { type ChartLoan, loansFlow, loansFlowTakeaway, moneyOut, moneyOutTakeaway } from '@/app/admin/charts/loansMoneyModel';

const load = vi.hoisted(() => ({ money: vi.fn(), line: vi.fn() }));
vi.mock('@/app/admin/charts/loansMoneyData', () => ({ loadMoneyLoans: load.money, loadLineLoans: load.line }));
vi.mock('@/app/admin/useAdminLive', () => ({ useAdminLiveReload: () => undefined }));

// Friday noon in Manila.
const NOW = Date.parse('2026-12-25T12:00:00+08:00');
const loan = (id: string, over: Partial<ChartLoan> = {}): ChartLoan => ({
   id,
   loan_amount: 20,
   total_repayment_amount: 22,
   repaid_amount: 0,
   repayment_status: 'Unpaid',
   repayment_schedule: null,
   funded_at: '2026-12-01T10:00:00+08:00',
   due_date: '2026-12-15T00:00:00Z',
   due_timezone: 'Asia/Manila',
   repaid_at: null,
   ...over
});
const split = [
   { due: '2026-12-10', amount: 50 },
   { due: '2027-01-10', amount: 60 }
];
const LOANS: ChartLoan[] = [
   loan('late'),
   loan('due-today', { due_date: '2026-12-25T00:00:00Z' }),
   // Paid 3 days after its due day.
   loan('paid-late', { repayment_status: 'Paid', repaid_amount: 22, repaid_at: '2026-12-18T09:00:00+08:00' }),
   // First part half paid and missed; second part not due yet.
   loan('split', {
      loan_amount: 100,
      total_repayment_amount: 110,
      repaid_amount: 30,
      repayment_schedule: split,
      due_date: '2027-01-10T00:00:00Z'
   })
];
const day = (points: ReturnType<typeof moneyOut>, date: string) => points.find((p) => p.date === date);

describe('money with borrowers, day by day', () => {
   const points = moneyOut(LOANS, NOW, 30);

   it('ends on the same numbers as Home', () => {
      const home = homeMoney(
         LOANS.map((l) => ({ ...l, borrower_user_id: l.id })),
         NOW
      );
      expect(points).toHaveLength(30);
      expect(points[29]).toEqual({ date: '2026-12-25', out: home.outstanding, late: home.late });
      expect(points[29]).toEqual({ date: '2026-12-25', out: 124, late: 42 });
   });
   it('is late only once the due day is over, and not after it is paid', () => {
      expect(day(points, '2026-11-30')).toEqual({ date: '2026-11-30', out: 0, late: 0 });
      expect(day(points, '2026-12-10')?.late).toBe(0);
      expect(day(points, '2026-12-11')?.late).toBe(20);
      expect(day(points, '2026-12-15')?.late).toBe(20);
      expect(day(points, '2026-12-16')?.late).toBe(64);
      expect(day(points, '2026-12-17')).toEqual({ date: '2026-12-17', out: 146, late: 64 });
      expect(day(points, '2026-12-18')).toEqual({ date: '2026-12-18', out: 124, late: 42 });
   });
   it('goes by the day where the borrower lives', () => {
      const far = [loan('far', { due_timezone: 'America/Los_Angeles', due_date: '2026-12-24T00:00:00Z' })];
      expect(moneyOut(far, NOW, 1)[0].late).toBe(0);
      expect(moneyOut(far, NOW + 5 * 3_600_000, 1)[0].late).toBe(22);
   });
   it('keeps a loan marked "not counted" out of late, still owed', () => {
      expect(moneyOut(LOANS, NOW, 1, (l) => l.id !== 'late')[0]).toEqual({ date: '2026-12-25', out: 124, late: 20 });
   });
   it('says it in words', () => {
      expect(moneyOutTakeaway(points)).toBe('$124 is with borrowers now, and $42 of it (34%) is late. 29 days ago nothing was late.');
      expect(moneyOutTakeaway(moneyOut([], NOW, 5))).toBe('No money is with borrowers now.');
   });
});

describe('lent and paid back per week', () => {
   it('puts each amount in its Manila week and leaves undated part payments out', () => {
      const flow = loansFlow(LOANS, NOW, 12, 'dollars');
      const week = (start: string) => flow.weeks.find((w) => w.week === start);
      expect(flow.weeks).toHaveLength(12);
      expect(flow.weeks[11]).toMatchObject({ week: '2026-12-21', label: 'Dec 21', soFar: true });
      expect(week('2026-11-30')).toMatchObject({ lent: 160, back: 0, unpaid: 0 });
      expect(week('2026-12-07')).toMatchObject({ unpaid: 20 });
      expect(week('2026-12-14')).toMatchObject({ back: 22, unpaid: 22 });
      expect(flow).toMatchObject({ totals: { lent: 160, back: 22, unpaid: 42 }, undated: 30 });
      expect(loansFlowTakeaway(flow, 'dollars')).toBe(
         'In the last 12 weeks we lent $160 and $22 came back. $42 came due and is still not paid.'
      );
   });
   it('counts a loan once', () => {
      const missedBoth = loan('both', {
         repayment_schedule: [
            { due: '2026-12-05', amount: 11 },
            { due: '2026-12-15', amount: 11 }
         ]
      });
      const flow = loansFlow([...LOANS, missedBoth], NOW, 12, 'loans');
      expect(flow.totals).toEqual({ lent: 5, back: 1, unpaid: 3 });
      expect(loansFlowTakeaway(flow, 'loans')).toBe(
         'In the last 12 weeks we gave 5 loans and 1 was paid back. 3 came due and are still not paid.'
      );
   });
   it('keeps a loan marked "not counted" out of the red bars, still lent', () => {
      const flow = loansFlow(LOANS, NOW, 12, 'dollars', (l) => l.id !== 'late');
      expect(flow.totals).toEqual({ lent: 160, back: 22, unpaid: 20 });
   });
   it('leaves out what is older than the range', () => {
      expect(loansFlow([loan('old', { funded_at: '2026-06-01T10:00:00+08:00' })], NOW, 12, 'dollars').totals.lent).toBe(0);
   });
});

describe('credit line over time', () => {
   it('splits what was lent into back and still out, without fees', () => {
      const points = creditLineSeries(LOANS, NOW);
      expect(points[0]).toEqual({ date: '2026-12-01', lent: 160, back: 30, out: 130 });
      expect(points[points.length - 1]).toEqual({ date: '2026-12-25', lent: 160, back: 50, out: 110 });
      expect(points).toHaveLength(25);
      expect(creditLineTakeaway(points)).toBe(
         '$160 lent since Dec 1: $50 is back and $110 is still out. The most out at once was $130, on Dec 1.'
      );
      expect(creditLineSeries([], NOW)).toEqual([]);
   });
});

describe('the cards', () => {
   it('draw numbers, say when there are none, and never show a failed read as zero', async () => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const charts: ComponentType[] = [
         (await import('@/app/admin/charts/LoansFlowChart')).default,
         (await import('@/app/admin/charts/MoneyOutChart')).default,
         (await import('@/app/admin/charts/CreditLineChart')).default
      ];
      const draw = async (chart: ComponentType) => {
         const host = document.createElement('div');
         const root = createRoot(host);
         await act(async () => root.render(createElement(chart)));
         const seen = { state: host.querySelector('[data-testid="chart-card"]')?.getAttribute('data-state'), text: host.textContent ?? '' };
         await act(async () => root.unmount());
         return seen;
      };
      const answer = (loans: ChartLoan[]) => {
         load.money.mockResolvedValue({ loans, labels: new Map() });
         load.line.mockResolvedValue({ loans, refunded: 0 });
      };
      for (const chart of charts) {
         answer(LOANS);
         const ready = await draw(chart);
         expect(ready.state).toBe('ready');
         expect(ready.text).toContain('Updated just now');
         answer([]);
         expect((await draw(chart)).state).toBe('empty');
         load.money.mockRejectedValue(new Error('down'));
         load.line.mockRejectedValue(new Error('down'));
         const failed = await draw(chart);
         expect(failed.state).toBe('failed');
         expect(failed.text).not.toContain('$0');
      }
      // The first import of the chart library is slow on a busy machine.
   }, 60_000);
});
