import { describe, expect, it } from 'vitest';

import { isOpenOverdueLoan } from '@/utils/loanOverdue';

import {
   INCOME_ASK_COPY,
   INCOME_ASK_JOINED_FROM,
   INCOME_ASK_REQUIRED,
   incomeAskCeiling,
   incomeAskDocStatus,
   type IncomeAskInput,
   shouldAskForIncomeProof
} from '@/lib/incomeAsk';

const NOW = Date.parse('2026-11-28T10:00:00+07:00');
const DAY = 86_400_000;

// A borrower we would ask: verified, Philippines, joined in November, ceiling from an answered sign-up
// question, nothing sent, nothing overdue, never dismissed.
const base: IncomeAskInput = {
   signedIn: true,
   verified: true,
   inPhilippines: true,
   joinedAt: '2026-11-10T09:00:00+07:00',
   ceiling: { known: true, source: 'sign_up', answered: true },
   docStatus: 'none',
   hasOpenOverdueLoan: false,
   lastAskedAt: null,
   now: NOW
};

describe('who is asked to show their income', () => {
   const cases: Array<[string, Partial<IncomeAskInput>, { dashboard: boolean; loanRequest: boolean; reason: string }]> = [
      ['answered sign-up question, nothing sent', {}, { dashboard: true, loanRequest: true, reason: 'ask' }],
      ['signed out', { signedIn: false }, { dashboard: false, loanRequest: false, reason: 'signed_out' }],
      ['unverified', { verified: false }, { dashboard: false, loanRequest: false, reason: 'unverified' }],
      ['Indonesia / not the Philippines', { inPhilippines: false }, { dashboard: false, loanRequest: false, reason: 'not_ph' }],
      [
         'ceiling still loading or unreadable',
         { ceiling: { known: false } },
         { dashboard: false, loanRequest: false, reason: 'ceiling_unknown' }
      ],
      [
         'ceiling set by the team',
         { ceiling: { known: true, source: 'team', answered: true } },
         { dashboard: false, loanRequest: false, reason: 'has_evidence' }
      ],
      [
         'approved income proof',
         { ceiling: { known: true, source: 'income_proof', answered: true } },
         { dashboard: false, loanRequest: false, reason: 'has_evidence' }
      ],
      [
         'evidence the AI read',
         { ceiling: { known: true, source: 'ai_evidence', answered: true } },
         { dashboard: false, loanRequest: false, reason: 'has_evidence' }
      ],
      [
         'any other future source counts as evidence',
         { ceiling: { known: true, source: 'prescreen', answered: true } },
         { dashboard: false, loanRequest: false, reason: 'has_evidence' }
      ],
      [
         'never answered the income question: that card goes first',
         { ceiling: { known: true, source: 'sign_up', answered: false } },
         { dashboard: false, loanRequest: false, reason: 'income_unanswered' }
      ],
      ['document status not read yet', { docStatus: null }, { dashboard: false, loanRequest: false, reason: 'doc_unknown' }],
      ['proof sent and waiting', { docStatus: 'waiting' }, { dashboard: false, loanRequest: false, reason: 'doc_waiting' }],
      [
         'proof approved by the team (even with no readable amount)',
         { docStatus: 'approved' },
         { dashboard: false, loanRequest: false, reason: 'doc_approved' }
      ],
      ['proof declined or sent back: ask again', { docStatus: 'redo' }, { dashboard: true, loanRequest: true, reason: 'ask' }],
      [
         'a loan is overdue: only the repayment matters',
         { hasOpenOverdueLoan: true },
         { dashboard: false, loanRequest: false, reason: 'overdue' }
      ],
      [
         'tapped Later 3 days ago: card hidden, loan request still asks',
         { lastAskedAt: NOW - 3 * DAY },
         { dashboard: false, loanRequest: true, reason: 'ask' }
      ],
      ['tapped Later 8 days ago: card is back', { lastAskedAt: NOW - 8 * DAY }, { dashboard: true, loanRequest: true, reason: 'ask' }],
      [
         'tapped Later exactly 7 days ago: card is back',
         { lastAskedAt: NOW - 7 * DAY },
         { dashboard: true, loanRequest: true, reason: 'ask' }
      ],
      [
         'joined 2026-08-31 (Bangkok): an exception, never asked',
         { joinedAt: '2026-08-31T23:59:59+07:00' },
         { dashboard: false, loanRequest: false, reason: 'joined_early' }
      ],
      [
         'joined 2026-09-01 (Bangkok): asked',
         { joinedAt: '2026-09-01T00:00:00+07:00' },
         { dashboard: true, loanRequest: true, reason: 'ask' }
      ],
      ['joined in November: asked', { joinedAt: '2026-11-20T12:00:00+07:00' }, { dashboard: true, loanRequest: true, reason: 'ask' }],
      [
         'joined 2025-12: never asked',
         { joinedAt: '2025-12-05T08:00:00+07:00' },
         { dashboard: false, loanRequest: false, reason: 'joined_early' }
      ],
      ['join date missing: asked', { joinedAt: null }, { dashboard: true, loanRequest: true, reason: 'ask' }],
      [
         'join date as a Date object',
         { joinedAt: new Date('2026-08-01T00:00:00Z') },
         { dashboard: false, loanRequest: false, reason: 'joined_early' }
      ],
      [
         'joined early AND overdue: still never asked',
         { joinedAt: '2026-06-01T00:00:00+07:00', hasOpenOverdueLoan: true },
         { dashboard: false, loanRequest: false, reason: 'joined_early' }
      ]
   ];
   it.each(cases)('%s', (_name, change, expected) => {
      expect(shouldAskForIncomeProof({ ...base, ...change })).toEqual(expected);
   });

   it('the cutoff is midnight on 1 September 2026 in Bangkok', () => {
      expect(new Date(INCOME_ASK_JOINED_FROM).toISOString()).toBe('2026-08-31T17:00:00.000Z');
   });
});

describe('the loan-request step and overdue loans', () => {
   it('overdue: the step does not show', () => {
      expect(shouldAskForIncomeProof({ ...base, hasOpenOverdueLoan: true }).loanRequest).toBe(false);
   });
   it('nothing overdue: the step shows', () => {
      expect(shouldAskForIncomeProof({ ...base, hasOpenOverdueLoan: false }).loanRequest).toBe(true);
   });
   it('overdue status not known yet (loading or failed): the step does not show', () => {
      expect(shouldAskForIncomeProof({ ...base, hasOpenOverdueLoan: undefined })).toEqual({
         dashboard: false,
         loanRequest: false,
         reason: 'overdue_unknown'
      });
   });
});

describe('an open overdue loan (same rule as the dashboard)', () => {
   const now = new Date(NOW); // 2026-11-28 10:00 Bangkok = 11:00 Manila
   const open = { loanStatus: 'Lent', repaymentStatus: 'Unpaid', refundedAt: null, dueTimezone: 'Asia/Manila' };
   it.each([
      ['on time (due in 5 days)', { ...open, dueDate: '2026-12-03T00:00:00.000Z' }, false],
      ['due today', { ...open, dueDate: '2026-11-28T00:00:00.000Z' }, false],
      ['one day past due', { ...open, dueDate: '2026-11-27T00:00:00.000Z' }, true],
      ['partly repaid and past due', { ...open, repaymentStatus: 'Partial', dueDate: '2026-11-27T00:00:00.000Z' }, true],
      ['fully repaid', { ...open, repaymentStatus: 'Paid', dueDate: '2026-11-20T00:00:00.000Z' }, false],
      ['refunded', { ...open, refundedAt: '2026-11-21T00:00:00.000Z', dueDate: '2026-11-20T00:00:00.000Z' }, false],
      ['a request nobody funded', { ...open, loanStatus: 'Requested', dueDate: '2026-11-20T00:00:00.000Z' }, false],
      [
         // The dashboard reads the FINAL due date (loans.due_date), so a late first part alone is not overdue.
         'two payments, first part late, final day ahead',
         {
            ...open,
            dueDate: '2026-12-20T00:00:00.000Z',
            repaymentSchedule: [
               { due: '2026-11-20', amount: 40 },
               { due: '2026-12-20', amount: 40 }
            ]
         },
         false
      ]
   ])('%s', (_name, loan, expected) => {
      expect(isOpenOverdueLoan(loan, now)).toBe(expected);
   });

   it('uses the loan’s own timezone: past the due day in Manila, still the due day in Jakarta', () => {
      const at = new Date('2026-11-27T16:30:00.000Z'); // 00:30 Nov 28 Manila, 23:30 Nov 27 Jakarta
      const loan = { ...open, dueDate: '2026-11-27T00:00:00.000Z' };
      expect(isOpenOverdueLoan({ ...loan, dueTimezone: 'Asia/Manila' }, at)).toBe(true);
      expect(isOpenOverdueLoan({ ...loan, dueTimezone: 'Asia/Jakarta' }, at)).toBe(false);
   });
});

describe('reading the server answers', () => {
   it.each([
      ['checking', 'waiting'],
      ['in_review', 'waiting'],
      ['approved', 'approved'],
      ['resend', 'redo'],
      ['declined', 'redo'],
      [null, 'none'],
      [undefined, 'none'],
      ['something_new', 'none']
   ] as const)('document stage %s → %s', (stage, expected) => {
      expect(incomeAskDocStatus(stage)).toBe(expected);
   });

   it.each([
      [
         { ceiling: 60, source: 'sign_up', answered: true },
         { known: true, source: 'sign_up', answered: true }
      ],
      [
         { ceiling: 60, source: 'sign_up', answered: false },
         { known: true, source: 'sign_up', answered: false }
      ],
      [
         { ceiling: 60, source: 'sign_up' },
         { known: true, source: 'sign_up', answered: true }
      ],
      [
         { ceiling: 140, source: 'income_proof', proof_until: '2027-01-01' },
         { known: true, source: 'income_proof', answered: true }
      ],
      [
         { ceiling: 60, source: 'ai_evidence' },
         { known: true, source: 'ai_evidence', answered: true }
      ],
      [{ ceiling: 0, source: 'sign_up' }, { known: false }],
      [{ ceiling: 'x', source: 'sign_up' }, { known: false }],
      [{ ceiling: 60 }, { known: false }],
      [null, { known: false }],
      ['oops', { known: false }]
   ])('ceiling %j → %j', (raw, expected) => {
      expect(incomeAskCeiling(raw)).toEqual(expected);
   });
});

describe('the words', () => {
   it('is an invitation by default, not a requirement', () => {
      expect(INCOME_ASK_REQUIRED).toBe(false);
   });

   it('has every line in English and Filipino, and never says "wallet"', () => {
      const en = INCOME_ASK_COPY.en;
      const fil = INCOME_ASK_COPY.fil;
      expect(Object.keys(fil).sort()).toEqual(Object.keys(en).sort());
      for (const copy of [en, fil]) {
         const lines = Object.values(copy).flat();
         expect(lines.every((line) => typeof line === 'string' && line.trim().length > 0)).toBe(true);
         expect(lines.join(' ')).not.toMatch(/wallet/i);
      }
      expect(en.stepFacts).toHaveLength(3);
      expect(fil.stepFacts).toHaveLength(3);
   });
});
