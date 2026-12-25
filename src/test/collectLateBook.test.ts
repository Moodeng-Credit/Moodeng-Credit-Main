import { describe, expect, it } from 'vitest';

import type { ComingDueParty } from '@/app/admin/adminSupabase';
import {
   agingBands,
   bandHref,
   bandOf,
   type BookLoan,
   buildLateBook,
   collectCounts,
   dueDays,
   firstBand,
   firstOnTimeBand,
   owedSplit,
   readBand,
   rowsInBand,
   rowsOnDay,
   searchBook,
   sumRows,
   whenWords
} from '@/app/admin/collect/lateBook';
import { lateItems } from '@/app/admin/collect/lateItems';
import type { LoanLabel } from '@/app/admin/loanLabels';

// 10:00 in Manila on 20 Jan 2027.
const NOW = Date.parse('2027-01-20T02:00:00Z');
const day = (n: number) => new Date(Date.UTC(2027, 0, 20 + n)).toISOString();

const loan = (id: string, due: number | null, patch: Partial<BookLoan> = {}): BookLoan => ({
   id,
   tracking_id: `LOAN-${id}`,
   borrower_user_id: `user-${id}`,
   loan_status: 'Lent',
   repayment_status: 'Unpaid',
   total_repayment_amount: 10,
   repaid_amount: 0,
   due_date: due == null ? null : day(due),
   due_timezone: 'Asia/Manila',
   ...patch
});
const book = (loans: BookLoan[], labels: Array<[string, LoanLabel]> = [], people: ComingDueParty[] = []) =>
   buildLateBook(loans, { labels: new Map(labels), people: new Map(people.map((p) => [p.id, p])), now: NOW });

const parts = [
   { due: '2027-01-10', amount: 20 },
   { due: '2027-01-19', amount: 20 },
   { due: '2027-01-30', amount: 20 }
];

describe('bands', () => {
   it('puts each number of days in one band', () => {
      const seen = [null, -30, -8, -7, -1, 0, 1, 3, 4, 7, 8, 14, 15, 30, 31].map(bandOf);
      expect(seen).toEqual([
         'later',
         'later',
         'later',
         'week',
         'week',
         'today',
         '1-3',
         '1-3',
         '4-7',
         '4-7',
         '8-14',
         '8-14',
         '15-30',
         '15-30',
         '30+'
      ]);
   });

   it('reads its own links back, "30+" too', () => {
      for (const key of ['today', 'late', '1-3', '30+', 'not-counted'] as const) {
         expect(readBand(new URL(`https://x.test${bandHref(key)}`).searchParams.get('band'))).toBe(key);
      }
      expect(readBand(new URLSearchParams('band=30+').get('band'))).toBe('30+');
      expect(readBand('nonsense')).toBeNull();
      expect(readBand(null)).toBeNull();
   });

   it('goes by the day in the borrower time zone, not UTC', () => {
      const lateEvening = Date.parse('2027-01-20T15:30:00Z'); // 23:30 in Manila, still the due day
      const nextMorning = Date.parse('2027-01-20T16:30:00Z'); // 00:30 in Manila, the day after
      const at = (now: number) => buildLateBook([loan('a', 0)], { now }).rows[0];
      expect(at(lateEvening).band).toBe('today');
      expect(at(nextMorning)).toMatchObject({ band: '1-3', daysLate: 1 });
   });
});

describe('who is in the book', () => {
   it('leaves out test, refunded, closed, paid and unfunded loans', () => {
      const out = book([
         loan('in', -2),
         loan('test', -2, { is_test: true }),
         loan('refunded', -2, { refunded_at: day(-1) }),
         loan('closed', -2, { offplatform_settled_at: day(-1) }),
         loan('paid', -2, { repayment_status: 'Paid' }),
         loan('nothing-left', -2, { repaid_amount: 10 }),
         loan('asked', -2, { loan_status: 'Requested' })
      ]);
      expect(out.rows.map((row) => row.loanId)).toEqual(['in']);
   });

   it('keeps our own accounts in, marked', () => {
      const out = book([loan('t', -2, { borrower_user_id: '56c16e1c-0000-0000-0000-000000000000' }), loan('b', -2)]);
      expect(out.rows.map((row) => row.team)).toEqual([true, false]);
   });
});

describe('what is due now', () => {
   it('counts only the missed parts of a loan paid back in parts', () => {
      const out = book([loan('p', 10, { total_repayment_amount: 60, repaid_amount: 5, repayment_schedule: parts })]);
      expect(out.rows[0]).toMatchObject({ dueDollars: 35, leftDollars: 55, dueOn: '2027-01-10', daysLate: 10, band: '8-14' });
   });

   it('is the next part while the loan is on time', () => {
      const out = book([loan('p', 10, { total_repayment_amount: 60, repaid_amount: 40, repayment_schedule: parts })]);
      expect(out.rows[0]).toMatchObject({ dueDollars: 20, leftDollars: 20, daysLate: -10, band: 'later' });
   });

   it('is all that is left for one payment, and a loan without a date is never late', () => {
      const out = book([loan('one', -1, { total_repayment_amount: '12.50', repaid_amount: '2.25' }), loan('none', null)]);
      expect(out.rows.map((row) => [row.dueDollars, row.band])).toEqual([
         [10.25, '1-3'],
         [10, 'later']
      ]);
   });
});

describe('totals', () => {
   const marked: Array<[string, LoanLabel]> = [
      ['a', { money: 'bitrepo', notCounted: null }],
      ['scam', { money: 'own', notCounted: 'scam' }]
   ];
   const loans = [
      loan('a', -2),
      loan('a2', -20, { borrower_user_id: 'user-a' }),
      loan('scam', -40),
      loan('today', 0),
      loan('soon', 3),
      loan('far', 25)
   ];
   const out = book(loans, marked);

   it('counts a person once, and never a loan marked "not counted"', () => {
      expect(collectCounts(out)).toEqual({
         latePeople: 1,
         lateLoans: 2,
         lateDollars: 20,
         dueTodayPeople: 1,
         dueTodayDollars: 10,
         dueWeekPeople: 1,
         dueWeekDollars: 10
      });
      expect(rowsInBand(out, 'not-counted').map((row) => row.loanId)).toEqual(['scam']);
      expect(rowsInBand(out, '30+')).toEqual([]);
   });

   it('splits everything owed into parts that add up', () => {
      const split = owedSplit(out);
      expect(split).toMatchObject({ total: 60, onTime: 30, late: 20, notCounted: 10, people: 5 });
      expect(split.onTime + split.late + split.notCounted).toBe(split.total);
      expect(split.byMoney).toEqual([
         { money: 'bitrepo', dollars: 10 },
         { money: 'own', dollars: 10 },
         { money: null, dollars: 40 }
      ]);
   });

   it('does not call the coming parts of a late loan late', () => {
      const split = owedSplit(book([loan('p', 10, { total_repayment_amount: 60, repayment_schedule: parts })]));
      expect(split).toMatchObject({ total: 60, late: 40, onTime: 20 });
   });

   it('says when the marks could not be read', () => {
      expect(out.labelsMissing).toBe(false);
      expect(book(loans).labelsMissing).toBe(true);
      expect(book([]).labelsMissing).toBe(false);
   });

   it('gives the chart the same numbers as the bands', () => {
      const bands = agingBands(out);
      expect(bands.map((band) => band.key)).toEqual(['today', 'week', '1-3', '4-7', '8-14', '15-30', '30+', 'not-counted']);
      expect(bands.find((band) => band.key === '1-3')).toMatchObject({ people: 1, dollars: 10, tone: 'warn' });
   });

   it('gives the calendar today and the next days, and the same loans for a picked day', () => {
      const days = dueDays(out, 5);
      expect(days.map((option) => [option.label, option.dollars])).toEqual([
         ['Wed 20', 10],
         ['Thu 21', 0],
         ['Fri 22', 0],
         ['Sat 23', 10],
         ['Sun 24', 0]
      ]);
      expect(days[0].isToday).toBe(true);
      expect(rowsOnDay(out, '2027-01-23').map((row) => row.loanId)).toEqual(['soon']);
   });

   it('puts every coming part of a late loan on its own day, less what was paid', () => {
      const late = book([loan('parts', 10, { total_repayment_amount: 60, repaid_amount: 45, repayment_schedule: parts })]);
      expect(dueDays(late, 14).filter((option) => option.dollars > 0)).toMatchObject([{ date: '2027-01-30', dollars: 15, people: 1 }]);
      const missed = book([loan('missed', 10, { total_repayment_amount: 60, repayment_schedule: parts })]);
      expect(rowsInBand(missed, 'late')).toHaveLength(1);
      expect(dueDays(missed, 14).reduce((sum, option) => sum + option.dollars, 0)).toBe(20);
   });
});

describe('the list', () => {
   it('has the longest wait on top, then the most money', () => {
      const out = book([loan('x', -1), loan('y', -3), loan('z', -3, { total_repayment_amount: 50 })]);
      expect(rowsInBand(out, '1-3').map((row) => row.loanId)).toEqual(['z', 'y', 'x']);
      expect(sumRows(rowsInBand(out, 'late')).people).toBe(3);
   });

   it('has the nearest due day on top while nobody is late', () => {
      expect(rowsInBand(book([loan('x', 6), loan('y', 2)]), 'week').map((row) => row.loanId)).toEqual(['y', 'x']);
   });

   it('finds people by name in every band', () => {
      const ana = { id: 'user-x', username: 'ana_made_up', email: null, telegram_username: null, wallet_address: null };
      const out = book([loan('x', 40), loan('y', -3)], [], [ana]);
      expect(searchBook(out, ' @ANA ').map((row) => row.loanId)).toEqual(['x']);
      expect(searchBook(out, 'loan-y').map((row) => row.loanId)).toEqual(['y']);
      expect(searchBook(out, '  ')).toEqual([]);
   });

   it('opens on due today, else on everyone late', () => {
      expect(firstBand(book([loan('x', 0), loan('y', -3)]))).toBe('today');
      expect(firstBand(book([loan('x', 5), loan('y', -3)]))).toBe('late');
      expect(firstBand(book([]))).toBe('today');
   });

   it('"Not late" on Home never opens on the late people', () => {
      expect(firstOnTimeBand(book([loan('x', 0), loan('y', -3)]))).toBe('today');
      expect(firstOnTimeBand(book([loan('x', 5), loan('y', -3)]))).toBe('week');
      expect(firstOnTimeBand(book([loan('x', 20), loan('y', -3)]))).toBe('later');
      expect(firstOnTimeBand(book([loan('y', -3)]))).toBe('today');
   });

   it('says when in words', () => {
      expect([null, 1, 4, 0, -1, -5].map(whenWords)).toEqual([
         'no due date',
         '1 day late',
         '4 days late',
         'due today',
         'due tomorrow',
         'due in 5 days'
      ]);
   });
});

describe('late people on Home', () => {
   const user = (id: string, name: string | null) => ({
      id: `user-${id}`,
      username: `sample-${id}`,
      display_name: name,
      facebook_name: null
   });

   it('names each person once, the longest late first, with all their late loans together', () => {
      const late = rowsInBand(book([loan('a', -2), loan('b', -9), loan('c', -5, { borrower_user_id: 'user-a' }), loan('d', 3)]), 'late');
      const items = lateItems(late, [user('a', 'Ana Sample'), user('b', null), user('d', 'Dee Sample')]);
      expect(items.map((item) => [item.title, item.detail, item.href])).toEqual([
         ['sample-b', '$10.00, 9 days late', bandHref('8-14')],
         ['Ana Sample', '$20.00, 5 days late, 2 loans', bandHref('4-7')]
      ]);
   });

   it('leaves out a person whose name is not loaded yet', () => {
      expect(lateItems(rowsInBand(book([loan('a', -2)]), 'late'), [])).toEqual([]);
   });
});
