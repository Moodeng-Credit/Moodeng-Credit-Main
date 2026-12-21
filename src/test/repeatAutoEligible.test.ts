import { describe, expect, it } from 'vitest';

import {
   autoApproveLine,
   type EligInput,
   type EligLoan,
   parseAutoFundMode,
   repeatAutoEligible,
   salaryDelayedStreak,
   whyNowLine
} from '../../supabase/functions/_shared/repeatAutoEligible';

// Made-up ids and amounts only (no real borrower data).
const REQ = 'req-1';
const last: EligLoan = {
   id: 'loan-a',
   loan_amount: 25,
   loan_status: 'Lent',
   repayment_status: 'Paid',
   created_at: '2026-11-30T10:00:00Z',
   funded_at: '2026-12-01T02:00:00Z',
   due_date: '2026-12-31T00:00:00Z',
   due_timezone: 'Asia/Manila',
   // Second half starts 2026-12-16 00:00 Manila; paid Dec 20, 11 days before due.
   repaid_at: '2026-12-20T05:00:00Z'
};
const base = (over: Partial<EligInput> = {}): EligInput => ({
   now: Date.parse('2026-12-23T03:00:00Z'),
   request: { id: REQ, loan_amount: 25, created_at: '2026-12-23T03:00:00Z' },
   loans: [
      last,
      {
         id: REQ,
         loan_amount: 25,
         loan_status: 'Requested',
         repayment_status: null,
         created_at: '2026-12-23T03:00:00Z',
         funded_at: null,
         due_date: null
      }
   ],
   cap: { capped: false, soft: false, over: false, cap: null },
   linkedBad: 0,
   lastRead: null,
   timingFlagsAt: [],
   context: {},
   ...over
});
const withLast = (over: Partial<EligLoan>, extra: Partial<EligInput> = {}) =>
   base({ loans: [{ ...last, ...over }, ...base().loans.slice(1)], ...extra });

type Case = [name: string, input: EligInput, eligible: boolean, reason?: string];

const cases: Case[] = [
   ['clean repeat request', base(), true],
   ['no loans at all', base({ loans: [] }), false, 'no repaid loan yet'],
   ['only the request itself', base({ loans: base().loans.slice(1) }), false, 'no repaid loan yet'],
   ['last loan refunded does not count as repaid', withLast({ refunded_at: '2026-12-20T06:00:00Z' }), false, 'no repaid loan yet'],
   ['test loan does not count', withLast({ is_test: true }), false, 'no repaid loan yet'],
   ['Partial is not repaid', withLast({ repayment_status: 'Partial' }), false, 'no repaid loan yet'],
   [
      'paid late (2 days after due)',
      withLast(
         { repaid_at: '2027-01-02T05:00:00Z' },
         { now: Date.parse('2027-01-03T00:00:00Z'), request: { id: REQ, loan_amount: 25, created_at: '2027-01-03T00:00:00Z' } }
      ),
      false,
      'last loan was paid late'
   ],
   [
      'paid on the due day (Manila) is on time',
      withLast(
         { repaid_at: '2026-12-31T10:00:00Z', due_date: '2026-12-31T00:00:00Z' },
         { now: Date.parse('2027-01-05T00:00:00Z'), request: { id: REQ, loan_amount: 25, created_at: '2027-01-05T00:00:00Z' } }
      ),
      true
   ],
   ['paid in first half', withLast({ repaid_at: '2026-12-10T05:00:00Z' }), false, 'last loan repaid before its 2nd half'],
   ['paid 30h after funding (first half)', withLast({ repaid_at: '2026-12-02T08:00:00Z' }), false, 'last loan repaid before its 2nd half'],
   [
      'pre-11-27 loan: 48h rule, paid day 3 counts',
      withLast({ funded_at: '2026-11-10T02:00:00Z', due_date: '2026-12-10T00:00:00Z', repaid_at: '2026-11-13T05:00:00Z' }),
      true
   ],
   [
      'pre-11-27 loan: paid within 48h does not',
      withLast({ funded_at: '2026-11-10T02:00:00Z', due_date: '2026-12-10T00:00:00Z', repaid_at: '2026-11-11T05:00:00Z' }),
      false,
      'last loan repaid before its 2nd half'
   ],
   [
      'asks more than last loan',
      base({ request: { id: REQ, loan_amount: 35, created_at: '2026-12-23T03:00:00Z' } }),
      false,
      'asks $35, more than last loan $25'
   ],
   ['asks less than last loan', base({ request: { id: REQ, loan_amount: 15, created_at: '2026-12-23T03:00:00Z' } }), true],
   ['amount as string', base({ request: { id: REQ, loan_amount: '25.00', created_at: '2026-12-23T03:00:00Z' } }), true],
   [
      'another loan still unpaid',
      base({
         loans: [...base().loans, { ...last, id: 'loan-b', repayment_status: 'Unpaid', repaid_at: null, due_date: '2027-01-20T00:00:00Z' }]
      }),
      false,
      'still has an unpaid loan'
   ],
   [
      'another loan overdue',
      base({
         loans: [...base().loans, { ...last, id: 'loan-b', repayment_status: 'Partial', repaid_at: null, due_date: '2026-12-15T00:00:00Z' }]
      }),
      false,
      'has an overdue loan'
   ],
   [
      'refunded unpaid loan is ignored',
      base({
         loans: [
            ...base().loans,
            { ...last, id: 'loan-b', repayment_status: 'Unpaid', repaid_at: null, refunded_at: '2026-12-05T00:00:00Z' }
         ]
      }),
      true
   ],
   ['over hard cap', base({ cap: { capped: true, soft: false, over: true, cap: 20 } }), false, 'over their cap'],
   ['over soft cap', base({ cap: { capped: true, soft: true, over: true, cap: 20 } }), false, 'over their soft cap'],
   ['capped but under it', base({ cap: { capped: true, soft: false, over: false, cap: 60 } }), true],
   ['linked to a bad account', base({ linkedBad: 1 }), false, 'linked to a bad account'],
   ['linked to 3 bad accounts', base({ linkedBad: 3 }), false, 'linked to 3 bad accounts'],
   ['linked lookup failed', base({ linkedBad: null }), false, 'linked-accounts check failed'],
   ['cap lookup failed', base({ cap: null }), false, "couldn't check their cap"],
   ['stored-read lookup failed', base({ failed: { read: true } }), false, "couldn't check the next-loan read"],
   ['timing-flag lookup failed', base({ failed: { flags: true } }), false, "couldn't check loan-timing flags"],
   ['stored read: hold', base({ lastRead: { verdict: 'hold' } }), false, 'next-loan read said hold'],
   ['stored read: check is fine', base({ lastRead: { verdict: 'check' } }), true],
   ['no stored read is fine', base({ lastRead: null }), true],
   ['loan-timing ⚠️ after last funding', base({ timingFlagsAt: ['2026-12-05T00:00:00Z'] }), false, 'loan-timing ⚠️ since their last loan'],
   ['loan-timing ⚠️ before last funding is old news', base({ timingFlagsAt: ['2026-11-20T00:00:00Z'] }), true],
   [
      'asked within 24h of an early repayment',
      base({ now: Date.parse('2026-12-20T20:00:00Z'), request: { id: REQ, loan_amount: 25, created_at: '2026-12-20T20:00:00Z' } }),
      false,
      'asked within 24h of repaying early'
   ],
   [
      'asked 25h after an early repayment',
      base({ now: Date.parse('2026-12-21T06:30:00Z'), request: { id: REQ, loan_amount: 25, created_at: '2026-12-21T06:30:00Z' } }),
      true
   ],
   [
      'asked within 24h of an on-the-due-day repayment is fine',
      withLast(
         { repaid_at: '2026-12-30T20:00:00Z' },
         { now: Date.parse('2026-12-31T02:00:00Z'), request: { id: REQ, loan_amount: 25, created_at: '2026-12-31T02:00:00Z' } }
      ),
      true
   ],
   ['salary delayed once is fine', base({ context: { [REQ]: 'salary_delayed' } }), true],
   [
      'salary delayed twice in a row',
      base({ context: { [REQ]: 'salary_delayed', 'loan-a': 'salary_delayed' } }),
      false,
      'said salary delayed 2 times in a row'
   ],
   ['salary delayed, but last time it was bills', base({ context: { [REQ]: 'salary_delayed', 'loan-a': 'bills_due' } }), true]
];

describe('repeatAutoEligible', () => {
   it('has at least 25 cases', () => expect(cases.length).toBeGreaterThanOrEqual(25));
   it.each(cases)('%s', (_name, input, eligible, reason) => {
      const r = repeatAutoEligible(input);
      expect(r.eligible).toBe(eligible);
      if (eligible) expect(r.reasons).toEqual([]);
      if (reason) expect(r.reasons).toContain(reason);
   });

   it('collects every failing rule', () => {
      const r = repeatAutoEligible(
         base({ linkedBad: 2, lastRead: { verdict: 'hold' }, request: { id: REQ, loan_amount: 40, created_at: '2026-12-23T03:00:00Z' } })
      );
      expect(r.reasons).toEqual(['asks $40, more than last loan $25', 'linked to 2 bad accounts', 'next-loan read said hold']);
   });

   it('uses the latest repaid loan', () => {
      const older: EligLoan = {
         ...last,
         id: 'loan-0',
         loan_amount: 60,
         funded_at: '2026-10-01T00:00:00Z',
         due_date: '2026-10-31T00:00:00Z',
         repaid_at: '2026-10-25T00:00:00Z'
      };
      expect(
         repeatAutoEligible(
            base({ loans: [older, ...base().loans], request: { id: REQ, loan_amount: 40, created_at: '2026-12-23T03:00:00Z' } })
         ).reasons
      ).toContain('asks $40, more than last loan $25');
   });
});

describe('salary delayed streak', () => {
   const loans: EligLoan[] = [
      { ...last, id: 'x1', created_at: '2026-10-01T00:00:00Z' },
      { ...last, id: 'x2', created_at: '2026-11-01T00:00:00Z' },
      { ...last, id: 'x3', created_at: '2026-12-01T00:00:00Z' }
   ];
   it('counts back from this request until another answer', () => {
      expect(
         salaryDelayedStreak(REQ, loans, { [REQ]: 'salary_delayed', x3: 'salary_delayed', x2: 'salary_delayed', x1: 'emergency' })
      ).toBe(3);
      expect(salaryDelayedStreak(REQ, loans, { [REQ]: 'salary_delayed', x2: 'salary_delayed' })).toBe(1);
      expect(salaryDelayedStreak(REQ, loans, { x3: 'salary_delayed' })).toBe(0);
   });
});

describe('mode switch and card lines', () => {
   it('anything unexpected is off', () => {
      expect(parseAutoFundMode(undefined)).toBe('off');
      expect(parseAutoFundMode('')).toBe('off');
      expect(parseAutoFundMode('yes')).toBe('off');
      expect(parseAutoFundMode(' Observe ')).toBe('observe');
      expect(parseAutoFundMode('on')).toBe('on');
   });
   it('card line: yes, or no with at most 2 reasons', () => {
      expect(autoApproveLine({ eligible: true, reasons: [] })).toBe('🤖 Would auto-approve: yes');
      expect(autoApproveLine({ eligible: false, reasons: ['a', 'b', 'c'] })).toBe('🤖 Would auto-approve: no — a; b');
   });
   it('why-now line', () => {
      expect(whyNowLine({ category: 'salary_delayed', note: ' boss pays  late ' })).toBe("🕒 Why now: Salary delayed — 'boss pays late'");
      expect(whyNowLine({ category: 'emergency', note: null, photo_path: 'u/why-now/x.jpg' })).toBe('🕒 Why now: An emergency · 📷 photo');
   });
});
