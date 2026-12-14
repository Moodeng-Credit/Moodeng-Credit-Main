// Admin → Users: the stage tabs (who shows under which), each tab's Smart order, and what one row shows (money
// block, initials, the AI mark on ambition, the dots). Every person and amount here is invented.
import { describe, expect, it } from 'vitest';

import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import type { AiRead } from '@/app/admin/scorecard/aiReads';
import type { StoredScorecard } from '@/app/admin/scorecard/scorecardStore';
import { inStage, peopleText, stageCounts, stageOrder, stageOrderText, STAGES, stagesOf } from '@/app/admin/usersDirectory/directoryStages';
import { ambitionIsAi, initials, moneyView, otherDots, seenWords, whoFallback } from '@/app/admin/usersDirectory/personRowModel';

const person = (id: string, over: Partial<AdminDirectoryUser> = {}): AdminDirectoryUser =>
   ({
      id,
      user_role: 'borrower',
      activeLoanCount: 0,
      overdueLoanCount: 0,
      openRequestCount: 0,
      borrowedLoanCount: 0,
      paidLoanCount: 0,
      lentLoanCount: 0,
      loan_access_status: 'none',
      outstandingDue: 0,
      totalBorrowedAmount: 0,
      lastLoanAt: null,
      created_at: '2026-12-01T00:00:00Z',
      ...over
   }) as AdminDirectoryUser;

describe('stage tabs', () => {
   it('are in the agreed order, Owe now first', () => {
      expect(STAGES.map((s) => s.label)).toEqual([
         'Owe now',
         'Overdue',
         'Asked for a loan',
         'Can borrow',
         'Signing up',
         'Rejected',
         'Lenders',
         'Everyone'
      ]);
      expect(STAGES.find((s) => s.key === 'overdue')?.tone).toBe('danger');
   });

   it('someone overdue is in Owe now AND Overdue (filters, not a partition)', () => {
      const late = person('late', { activeLoanCount: 1, overdueLoanCount: 1, borrowedLoanCount: 2, loan_access_status: 'approved' });
      expect(stagesOf(late)).toEqual(['owe', 'overdue', 'everyone']);
   });

   it('Asked for a loan, Can borrow, Signing up, Rejected, Lenders', () => {
      expect(stagesOf(person('ask', { openRequestCount: 1, loan_access_status: 'approved' }))).toEqual(['asked', 'everyone']);
      // Approved, nothing open: repaid before or never borrowed.
      expect(stagesOf(person('repaid', { loan_access_status: 'approved', borrowedLoanCount: 3, paidLoanCount: 3 }))).toEqual([
         'can_borrow',
         'everyone'
      ]);
      expect(inStage(person('new', { loan_access_status: 'approved' }), 'can_borrow')).toBe(true);
      for (const status of ['none', 'pending', null] as const)
         expect(stagesOf(person('s', { loan_access_status: status }))).toEqual(['signing_up', 'everyone']);
      expect(inStage(person('s', { loan_access_status: 'pending', borrowedLoanCount: 1 }), 'signing_up')).toBe(false);
      expect(inStage(person('s', { user_role: 'unset' }), 'signing_up')).toBe(false);
      expect(stagesOf(person('no', { loan_access_status: 'rejected' }))).toEqual(['rejected', 'everyone']);
      // Rejected but still owes: they belong under Owe now, not Rejected.
      expect(inStage(person('no', { loan_access_status: 'rejected', activeLoanCount: 1 }), 'rejected')).toBe(false);
      expect(stagesOf(person('lend', { user_role: 'lender', loan_access_status: null }))).toEqual(['lenders', 'everyone']);
   });

   it('counts every tab', () => {
      const users = [
         person('a', { activeLoanCount: 1, overdueLoanCount: 1, borrowedLoanCount: 1, loan_access_status: 'approved' }),
         person('b', { activeLoanCount: 1, borrowedLoanCount: 1, loan_access_status: 'approved' }),
         person('c'),
         person('d', { user_role: 'lender', loan_access_status: null })
      ];
      expect(stageCounts(users)).toEqual({
         owe: 2,
         overdue: 1,
         asked: 0,
         can_borrow: 0,
         signing_up: 1,
         rejected: 0,
         lenders: 1,
         everyone: 4
      });
   });
});

describe('Smart order', () => {
   it('Owe now / Overdue: overdue first, then the most owed', () => {
      const users = [
         person('small', { activeLoanCount: 1, outstandingDue: 10 }),
         person('late-small', { activeLoanCount: 1, overdueLoanCount: 1, outstandingDue: 5 }),
         person('big', { activeLoanCount: 1, outstandingDue: 120 }),
         person('late-big', { activeLoanCount: 1, overdueLoanCount: 2, outstandingDue: 60 })
      ];
      expect(stageOrder(users, 'owe').map((u) => u.id)).toEqual(['late-big', 'late-small', 'big', 'small']);
      expect(stageOrder(users, 'overdue').map((u) => u.id)).toEqual(['late-big', 'late-small', 'big', 'small']);
      expect(stageOrderText('owe')).toBe('overdue first, then most owed');
   });

   it('Asked for a loan: newest loan activity first, no date last', () => {
      const users = [
         person('old', { lastLoanAt: '2026-12-01T00:00:00Z' }),
         person('none', { lastLoanAt: null }),
         person('new', { lastLoanAt: '2026-12-12T00:00:00Z' })
      ];
      expect(stageOrder(users, 'asked').map((u) => u.id)).toEqual(['new', 'old', 'none']);
      expect(stageOrderText('asked')).toBe('newest request first');
   });

   it('every other tab: newest joined first, by the date (not the order given); ties keep their order', () => {
      const users = [
         person('mid', { created_at: '2026-12-05T00:00:00Z' }),
         person('old', { created_at: '2026-10-01T00:00:00Z' }),
         person('new', { created_at: '2026-12-12T00:00:00Z' }),
         person('mid2', { created_at: '2026-12-05T00:00:00Z' }),
         person('nodate', { created_at: null })
      ];
      for (const stage of ['can_borrow', 'signing_up', 'rejected', 'lenders', 'everyone'] as const)
         expect(stageOrder(users, stage).map((u) => u.id)).toEqual(['new', 'mid', 'mid2', 'old', 'nodate']);
      expect(stageOrderText('signing_up')).toBe('newest joined first');
   });

   it('returns a new array and leaves the input alone', () => {
      const users = [person('a', { created_at: '2026-01-01T00:00:00Z' }), person('b', { created_at: '2026-02-01T00:00:00Z' })];
      const out = stageOrder(users, 'everyone');
      expect(out).not.toBe(users);
      expect(users.map((u) => u.id)).toEqual(['a', 'b']);
   });

   it('people words', () => {
      expect(peopleText(1)).toBe('1 person');
      expect(peopleText(66)).toBe('66 people');
   });
});

describe('a row', () => {
   it('money: owes (with overdue), repaid, nothing yet, lenders', () => {
      expect(
         moneyView(
            person('a', { activeLoanCount: 1, overdueLoanCount: 1, outstandingDue: 44, borrowedLoanCount: 3, totalBorrowedAmount: 120 })
         )
      ).toEqual({ main: 'Owes $44.00', overdue: '· 1 overdue', sub: '3 loans · $120 borrowed', quiet: false });
      expect(moneyView(person('b', { borrowedLoanCount: 2, paidLoanCount: 2, totalBorrowedAmount: 32.5 }))).toEqual({
         main: '2 loans repaid',
         overdue: null,
         sub: '2 loans · $32.50 borrowed',
         quiet: false
      });
      expect(moneyView(person('c'))).toEqual({ main: 'No loans yet', overdue: null, sub: null, quiet: true });
      expect(moneyView(person('d', { user_role: 'lender', lentLoanCount: 7 }))).toMatchObject({ main: '7 loans funded', sub: null });
      expect(moneyView(person('e', { user_role: 'unset', lentLoanCount: 1 }))).toMatchObject({ main: '1 loan funded' });
   });

   it('who line without an AI read: only what the money block does not say, then when they joined', () => {
      const now = Date.parse('2026-12-13T00:00:00Z');
      expect(whoFallback(person('a', { created_at: '2026-11-22T00:00:00Z' }), now)).toBe('joined 3 weeks ago');
      expect(whoFallback(person('b', { openRequestCount: 1, created_at: '2026-12-11T00:00:00Z' }), now)).toBe(
         'asked for a loan · joined 2 days ago'
      );
      expect(whoFallback(person('c', { user_role: 'lender', created_at: '2026-06-01T00:00:00Z' }), now)).toBe(
         'lender · joined 6 months ago'
      );
      expect(whoFallback(person('d', { user_role: 'unset', created_at: null }), now)).toBe('no role');
   });

   it('initials from the shown name', () => {
      expect(initials('Test Maria Santos')).toBe('TS');
      expect(initials('testuser')).toBe('TE');
      expect(initials('  ')).toBe('?');
      expect(initials('Ana (test)')).toBe('AT');
   });

   const stored = (over: Partial<StoredScorecard> = {}): StoredScorecard =>
      ({
         user_id: 'a',
         gambling: 100,
         job: 60,
         ambition: 40,
         income_proof: 85,
         adds_up: null,
         answers: 72,
         call: 25,
         identity: 100,
         accounts: null,
         fraud: 55,
         repays: null,
         gscore: null,
         seen: 8,
         verdict: 'go',
         weak_musts: [],
         rules_version: 2,
         computed_at: '2026-12-12T00:00:00Z',
         ...over
      }) as StoredScorecard;
   const ai = (ambition: number | null) => ({ user_id: 'a', ambition }) as AiRead;

   it('ambition is marked AI only when the stored number is the AI read × 20', () => {
      expect(ambitionIsAi(stored(), ai(2))).toBe(true);
      expect(ambitionIsAi(stored(), ai(3))).toBe(false);
      expect(ambitionIsAi(stored(), ai(null))).toBe(false);
      expect(ambitionIsAi(stored(), undefined)).toBe(false);
      expect(ambitionIsAi(stored({ ambition: null }), ai(2))).toBe(false);
      expect(ambitionIsAi(undefined, ai(2))).toBe(false);
   });

   it('dots only for the other numbers that have a value, with a title; "N of 12 seen"', () => {
      const dots = otherDots(stored());
      expect(dots.map((d) => d.key)).toEqual(['income_proof', 'answers', 'call', 'identity', 'fraud']);
      expect(dots[0]).toEqual({ key: 'income_proof', value: 85, title: 'Income proof 85' });
      expect(seenWords(stored())).toBe('8 of 12 seen');
      expect(otherDots(undefined)).toEqual([]);
      expect(seenWords(undefined)).toBeNull();
   });
});
