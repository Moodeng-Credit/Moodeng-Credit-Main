import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import RepaymentCalendar from '@/app/admin/user/repayments/RepaymentCalendar';
import {
   bkkDay,
   partsLine,
   repayCalendar,
   type RepayLoan,
   repayMonth,
   repayRows,
   repayScale,
   repaySummary,
   rowResult,
   visibleMonths
} from '@/app/admin/user/repayments/repaymentCalendarModel';

// Made-up loans only.
const NOW = Date.parse('2026-12-15T05:00:00Z'); // noon in Bangkok
const TODAY = '2026-12-15';

let n = 0;
const loan = (over: Partial<RepayLoan> = {}): RepayLoan => ({
   id: `loan-${++n}`,
   amount: 40,
   total: 44,
   repaid: 0,
   loan_status: 'Lent',
   repayment_status: 'Unpaid',
   reason: null,
   created_at: '2026-11-01T03:00:00Z',
   funded_at: '2026-11-01T03:00:00Z',
   due_date: '2026-12-05T00:00:00+00:00',
   due_timezone: 'Asia/Manila',
   repayment_schedule_late_at: null,
   repaid_at: null,
   refunded_at: null,
   market: 'PH',
   funding_method: null,
   two_part: false,
   on_hold_reason: null,
   offplatform_settled_at: null,
   is_test: false,
   ...over
});
const paid = (repaid_at: string | null, over: Partial<RepayLoan> = {}) =>
   loan({ repaid: 44, repayment_status: 'Paid', repaid_at, ...over });
const parts = (...dues: string[]) => dues.map((due) => ({ due, amount: 20 }));

const rowOf = (l: RepayLoan, now = NOW) => repayRows([l], now)[0];
const summary = (loans: RepayLoan[], now = NOW) => repaySummary(repayRows(loans, now), bkkDay(now) as string);
const calendar = (loans: RepayLoan[], paydays: number[] | null = null, now = NOW) => repayCalendar(repayRows(loans, now), paydays, now);
const cell = (cal: ReturnType<typeof calendar>, day: string) =>
   repayMonth(cal, day.slice(0, 7))
      .weeks.flat()
      .find((c) => c?.day === day);
const labels = (cal: ReturnType<typeof calendar>, day: string) => cell(cal, day)?.events.map((e) => e.label);

describe('days', () => {
   it('puts timestamps on the Bangkok day, at both ends of it', () => {
      expect(bkkDay('2026-11-10T16:30:00Z')).toBe('2026-11-10'); // 23:30 in Bangkok
      expect(bkkDay('2026-11-10T17:30:00Z')).toBe('2026-11-11'); // 00:30 the next day
      expect(bkkDay(null)).toBeNull();
      expect(bkkDay('not a date')).toBeNull();
   });

   it('never moves a due date saved as midnight UTC', () => {
      expect(rowOf(loan({ due_date: '2026-12-31T00:00:00+00:00' })).dueDay).toBe('2026-12-31');
      expect(labels(calendar([loan({ due_date: '2026-12-31T00:00:00+00:00' })]), '2026-12-31')).toEqual(['Due']);
   });

   it('repaid 23:30 Bangkok on the due day is late in Manila, drawn on the Bangkok day, and says why', () => {
      const l = paid('2026-12-05T16:30:00Z');
      expect(rowOf(l)).toMatchObject({ outcome: 'late', paidDay: '2026-12-05', dueDay: '2026-12-05', early: -1 });
      const day = cell(calendar([l]), '2026-12-05');
      expect(day?.events.map((e) => e.label)).toEqual(['Paid late', 'Due']);
      expect(day?.events[0].detail).toContain('already ended on their clock');
      // The same moment is on time for someone whose clock is Bangkok's.
      expect(rowOf({ ...l, due_timezone: 'Asia/Bangkok' })).toMatchObject({ outcome: 'on_time', early: 0 });
   });
});

describe('rows', () => {
   it('skips requests, refunds and test loans, newest first', () => {
      const rows = repayRows(
         [
            loan({ id: 'old', funded_at: '2026-10-01T03:00:00Z' }),
            loan({ id: 'request', loan_status: 'Requested', funded_at: null }),
            loan({ id: 'refund', refunded_at: '2026-11-20T03:00:00Z' }),
            loan({ id: 'test', is_test: true }),
            loan({ id: 'new', funded_at: '2026-12-01T03:00:00Z' })
         ],
         NOW
      );
      expect(rows.map((r) => r.id)).toEqual(['new', 'old']);
   });

   it('on time: days held and days early', () => {
      const row = rowOf(paid('2026-11-05T03:00:00Z'));
      expect(row).toMatchObject({ outcome: 'on_time', heldDays: 4, termDays: 34, early: 30 });
      expect(rowResult(row, TODAY)).toEqual({ tone: 'on_time', label: 'On time', detail: 'held 4 days · 30 days early' });
   });

   it('late, overdue and open', () => {
      expect(rowResult(rowOf(paid('2026-12-08T03:00:00Z')), TODAY)).toEqual({
         tone: 'late',
         label: 'Late',
         detail: 'held 37 days · 3 days late'
      });
      expect(rowResult(rowOf(loan()), TODAY)).toEqual({
         tone: 'overdue',
         label: 'Overdue',
         detail: 'held 44 days so far · 10 days overdue'
      });
      expect(rowResult(rowOf(loan({ funded_at: '2026-12-10T03:00:00Z', due_date: '2026-12-25' })), TODAY)).toEqual({
         tone: 'open',
         label: 'Open',
         detail: 'held 5 days so far · due in 10 days'
      });
      expect(rowResult(rowOf(loan({ due_date: TODAY })), TODAY).detail).toContain('due today');
   });

   it('paid with no date: says so, no days, no pay mark, no tinted days', () => {
      const l = paid(null);
      const row = rowOf(l);
      expect(row).toMatchObject({ settled: true, paidDateMissing: true, paidDay: null, heldDays: null, early: null });
      expect(rowResult(row, TODAY)).toEqual({ tone: 'unknown', label: 'Paid', detail: 'date not saved' });
      const cal = calendar([l]);
      expect(cal.events.map((e) => e.mark)).toEqual(['sent', 'due_done']);
      expect(cal.spans).toEqual([]);
   });

   it('paid outside the app uses the settled date, but only once the loan is Paid', () => {
      expect(rowOf(paid(null, { offplatform_settled_at: '2026-12-08T03:00:00Z' }))).toMatchObject({
         outcome: 'late',
         paidDay: '2026-12-08',
         early: -3
      });
      expect(rowOf(loan({ offplatform_settled_at: '2026-12-08T03:00:00Z' }))).toMatchObject({ settled: false, outcome: 'overdue' });
   });

   it('very early only from reward_from_at', () => {
      expect(rowOf(paid('2026-11-03T03:00:00Z')).veryEarly).toBe(false);
      expect(rowOf(paid('2026-11-03T03:00:00Z', { reward_from_at: '2026-11-08T03:00:00Z' })).veryEarly).toBe(true);
      expect(rowOf(paid('2026-11-08T03:00:00Z', { reward_from_at: '2026-11-08T03:00:00Z' })).veryEarly).toBe(false);
      expect(rowOf(loan({ reward_from_at: '2026-12-30T03:00:00Z' })).veryEarly).toBe(false);
   });
});

describe('split loans', () => {
   it('2 parts, nothing paid, first part not due yet', () => {
      const l = loan({ funded_at: '2026-12-10T03:00:00Z', due_date: '2027-01-10', total: 40, schedule: parts('2026-12-26', '2027-01-10') });
      const row = rowOf(l);
      expect(row.outcome).toBe('open');
      expect(row.parts.map((p) => p.status)).toEqual(['to_pay', 'to_pay']);
      expect(partsLine(row, TODAY)).toBe('0 of 2 parts paid. Part 1 is due Dec 26.');
      expect(summary([l])).toBe('Nothing repaid in full yet. 1 loan is open, next part due Dec 26.');
      // The last part is the due day: one mark, not two.
      expect(labels(calendar([l]), '2027-01-10')).toEqual(['Part\u00a02']);
   });

   it('6 parts, one paid, the second missed, and no pay date shown for any part', () => {
      const l = loan({
         repaid: 20,
         total: 120,
         repayment_status: 'Partial',
         due_date: '2027-02-01',
         schedule: parts('2026-11-16', '2026-12-01', '2026-12-16', '2027-01-01', '2027-01-16', '2027-02-01')
      });
      const row = rowOf(l);
      expect(row.outcome).toBe('overdue');
      expect(row.parts.map((p) => p.status)).toEqual(['paid', 'missed', 'to_pay', 'to_pay', 'to_pay', 'to_pay']);
      expect(rowResult(row, TODAY)).toMatchObject({
         tone: 'overdue',
         label: 'Part missed',
         detail: expect.stringMatching(/part \d is \d+ days? late$/)
      });
      // Pink from the day the part was missed, not from the last due day months away.
      const span = repayCalendar([row], [], NOW).spans[0];
      expect(span.due).toBe(row.parts.find((p) => p.status === 'missed')?.due);
      expect(partsLine(row, TODAY)).toBe('1 of 6 parts paid ($20 of $120). Part 2 missed, it was due Dec 1. Part 3 is due Dec 16.');
      expect(summary([l])).toBe('Part 2 of 6 is missed, it was due Dec 1. Nothing repaid in full yet.');
      const cal = calendar([l]);
      expect(cal.events.some((e) => e.mark.startsWith('paid'))).toBe(false);
      expect(labels(cal, '2026-12-01')).toEqual(['Part\u00a02 missed']);
   });

   it('a part is missed only once its due day has ended on their clock', () => {
      const l = loan({ due_date: '2027-01-10', schedule: parts('2026-12-15', '2027-01-10') });
      expect(rowOf(l).parts[0].status).toBe('to_pay');
      expect(rowOf(l, Date.parse('2026-12-15T15:59:00Z')).parts[0].status).toBe('to_pay');
      expect(rowOf(l, Date.parse('2026-12-15T16:00:00Z')).parts[0].status).toBe('missed');
   });

   it('half a part does not cover it, and a Paid loan covers every part', () => {
      const schedule = parts('2026-11-20', '2026-12-05');
      expect(rowOf(loan({ repaid: 19.5, schedule })).parts.map((p) => p.status)).toEqual(['missed', 'missed']);
      expect(rowOf(paid('2026-12-01T03:00:00Z', { repaid: 0, schedule })).parts.map((p) => p.status)).toEqual(['paid', 'paid']);
   });

   it('caught up after a late part is open, and the row still says a part was late', () => {
      const l = loan({
         repaid: 20,
         total: 40,
         due_date: '2027-01-10',
         repayment_schedule_late_at: '2026-12-07T03:00:00Z',
         schedule: parts('2026-12-05', '2027-01-10')
      });
      expect(rowResult(rowOf(l), TODAY)).toMatchObject({ tone: 'open', label: 'Open' });
      expect(partsLine(rowOf(l), TODAY)).toBe('1 of 2 parts paid ($20 of $40). Part 2 is due Jan 10, 2027. One part was paid late.');
      expect(summary([l])).toBe('Nothing repaid in full yet. 1 loan is open, next part due Jan 10, 2027.');
   });
});

describe('a split loan whose parts did not come with it', () => {
   it('stays overdue, and never claims nothing is missed', () => {
      const l = loan({ repaid: 20, due_date: '2027-01-10', two_part: true, repayment_schedule_late_at: '2026-12-07T03:00:00Z' });
      expect(rowResult(rowOf(l), TODAY)).toMatchObject({ tone: 'overdue', label: 'Overdue' });
      expect(summary([l])).toBe('1 open loan had a part paid late. Nothing repaid in full yet. 1 loan is open, due Jan 10, 2027.');
   });
});

describe('summary', () => {
   const old = { funded_at: '2026-10-01T03:00:00Z', due_date: '2026-11-04' };

   it('no loans, and only a request', () => {
      expect(summary([])).toBe('No loans yet.');
      expect(summary([loan({ loan_status: 'Requested', funded_at: null })])).toBe('No loans yet.');
   });

   it('one loan', () => {
      expect(summary([paid('2026-11-05T03:00:00Z', { reward_from_at: '2026-11-08T03:00:00Z' })])).toBe(
         'Repaid their only loan on time. Kept the money 4 days and paid 30 days before it was due. It was repaid very early.'
      );
      expect(summary([paid('2026-12-08T03:00:00Z')])).toBe(
         'Repaid their only loan late. Kept the money 37 days and paid 3 days after it was due.'
      );
   });

   it('two on time, very early only when the database says so', () => {
      const a = paid('2026-10-11T03:00:00Z', old); // held 10, 24 early
      const b = paid('2026-11-05T03:00:00Z'); // held 4, 30 early
      const base = 'Repaid 2 of 2 on time. Keeps the money about 7 days and pays about 27 days before it is due.';
      expect(summary([a, b])).toBe(base);
      const from = (l: RepayLoan) => ({ ...l, reward_from_at: '2026-11-30T00:00:00Z' });
      expect(summary([from(a), from(b)])).toBe(`${base} Both repaid very early.`);
      expect(summary([from(a), b])).toBe(`${base} 1 repaid very early.`);
   });

   it('overdue comes first, and early and late are never averaged together', () => {
      expect(summary([loan(), paid('2026-10-25T03:00:00Z', old), paid('2026-11-08T03:00:00Z', old)])).toBe(
         '1 loan is overdue by 10 days. Repaid 1 of 2 on time. Keeps the money about 31 days. Pays about 10 days early when on time, about 4 days late when not.'
      );
   });

   it('only open', () => {
      expect(summary([loan({ funded_at: '2026-12-10T03:00:00Z', due_date: '2026-12-25' })])).toBe(
         'Nothing repaid in full yet. 1 loan is open, due Dec 25.'
      );
   });

   it('averages skip a loan with no saved pay date and say how many were counted', () => {
      const text = summary([paid(null), paid('2026-10-11T03:00:00Z', old), paid('2026-10-09T03:00:00Z', old)]);
      expect(text).toBe(
         'Repaid 2 of 2 on time. 1 more is paid, but the date was not saved. Keeps the money about 9 days and pays about 25 days before it is due (from 2 of 3 repaid loans).'
      );
      expect(summary([paid(null)])).toBe('Repaid 1 loan, but the date was not saved, so we cannot say if it was on time.');
   });
});

describe('calendar', () => {
   it('runs Monday to Sunday', () => {
      const dec = repayMonth(calendar([loan()]), '2026-12'); // Dec 1 2026 is a Tuesday
      expect(dec.title).toBe('December 2026');
      expect(dec.weeks[0].map((c) => c?.n ?? null)).toEqual([null, 1, 2, 3, 4, 5, 6]);
      expect(dec.weeks.flat().filter(Boolean)).toHaveLength(31);
   });

   it('shows every event of a busy day', () => {
      const cal = calendar([paid('2026-12-05T03:00:00Z'), loan({ funded_at: '2026-12-05T06:00:00Z', due_date: '2027-01-05' })]);
      expect(labels(cal, '2026-12-05')).toEqual(['Paid', 'Due', 'Sent']);
   });

   it('tints the days they held the money, and the days past due apart', () => {
      const cal = calendar([loan()]);
      expect(cell(cal, '2026-11-01')?.holding).toBe('holding');
      expect(cell(cal, '2026-12-05')?.holding).toBe('holding');
      expect(cell(cal, '2026-12-06')?.holding).toBe('past_due');
      expect(cell(cal, TODAY)).toMatchObject({ holding: 'past_due', today: true });
      expect(cell(cal, '2026-12-16')?.holding).toBe('no');
   });

   it('payday 31 is the last day of a 30-day month; no payday, no dots', () => {
      const days = (cal: ReturnType<typeof calendar>, month: string) =>
         repayMonth(cal, month)
            .weeks.flat()
            .filter((c) => c?.payday)
            .map((c) => c?.n);
      expect(days(calendar([loan()], [15, 31]), '2026-11')).toEqual([15, 30]);
      expect(days(calendar([loan()], [15, 31]), '2026-12')).toEqual([15, 31]);
      expect(days(calendar([loan()], [30]), '2027-02')).toEqual([28]);
      expect(days(calendar([loan()]), '2026-11')).toEqual([]);
   });

   it('opens on the latest event up to today and stays inside the months with data', () => {
      const done = calendar([
         paid('2026-10-11T03:00:00Z', { funded_at: '2026-09-20T03:00:00Z', due_date: '2026-10-20' }),
         paid('2026-11-05T03:00:00Z', { due_date: '2027-01-05' })
      ]);
      expect(done.range).toEqual({ min: '2026-09', max: '2027-01' });
      expect(visibleMonths(done, null, 1)).toEqual({ months: ['2026-11'], hasPrev: true, hasNext: true });
      expect(visibleMonths(done, null, 2)).toEqual({ months: ['2026-10', '2026-11'], hasPrev: true, hasNext: true });
      expect(visibleMonths(done, '2020-01', 2)).toEqual({ months: ['2026-09', '2026-10'], hasPrev: false, hasNext: true });
      expect(visibleMonths(done, '2030-01', 2)).toEqual({ months: ['2026-12', '2027-01'], hasPrev: true, hasNext: false });
      // Still owing since last month: today is on screen too.
      const open = calendar([loan({ funded_at: '2026-11-20T03:00:00Z', due_date: '2027-01-05' })]);
      expect(visibleMonths(open, null, 2).months).toEqual(['2026-11', '2026-12']);
      // Everything in one month, and nothing at all.
      const one = calendar([paid('2026-11-05T03:00:00Z', { due_date: '2026-11-20' })]);
      expect(visibleMonths(one, null, 2)).toEqual({ months: ['2026-11'], hasPrev: false, hasNext: false });
      expect(visibleMonths(calendar([]), null, 2).months).toEqual([]);
   });

   it('a loan overdue for months does not squash the other bars', () => {
      const rows = repayRows([loan({ funded_at: '2026-06-01T03:00:00Z', due_date: '2026-07-01' }), paid('2026-11-05T03:00:00Z')], NOW);
      expect(repayScale(rows)).toMatchObject({ days: 68, cut: true });
      expect(repayScale(repayRows([paid('2026-11-05T03:00:00Z')], NOW))).toMatchObject({ days: 34, cut: false, ticks: [0, 10, 20, 30] });
   });
});

describe('the card', () => {
   const html = (loans: RepayLoan[]) => renderToStaticMarkup(createElement(RepaymentCalendar, { loans, paydayDays: [15, 30], now: NOW }));

   it('renders with nothing, and with a bit of everything, without long dashes', () => {
      const empty = html([]);
      expect(empty).toContain('How they repay');
      expect(empty).toContain('No loans yet.');
      expect(empty).not.toContain('<table');
      const full = html([
         loan(),
         paid(null),
         paid('2026-12-08T03:00:00Z'),
         paid('2026-11-05T03:00:00Z', { reward_from_at: '2026-11-08T03:00:00Z' }),
         loan({ amount: null, total: null, funded_at: null, due_date: null }),
         loan({ repaid: 20, due_date: '2027-01-10', schedule: parts('2026-11-20', '2026-12-01', '2027-01-10') })
      ]);
      for (const text of [
         'Overdue',
         'very early',
         'date not saved',
         'Part\u00a02 missed',
         'Sent date not saved',
         'December 2026',
         'payday'
      ]) {
         expect(full).toContain(text);
      }
      expect(full).not.toMatch(/[—]|NaN|undefined|null/);
   });
});
