// Admin → Users: the stage tabs (who shows under which), each tab's Smart order, the "Late right now" box and what one
// row shows. Every person and amount here is invented.
import { describe, expect, it } from 'vitest';

import type { MoneyLoan } from '@/app/admin/adminHomeModel';
import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import { isFreshRequest } from '@/app/admin/freshRequest';
import { countsLate, type LoanLabels, NO_LABELS, readLoanLabels } from '@/app/admin/loanLabels';
import type { AiRead } from '@/app/admin/scorecard/aiReads';
import { checkView } from '@/app/admin/scorecard/DirectoryScores';
import type { StoredScorecard } from '@/app/admin/scorecard/scorecardStore';
import { inStage, peopleText, stageCounts, stageOrder, stageOrderText, STAGES, stagesOf } from '@/app/admin/usersDirectory/directoryStages';
import {
   ambitionIsAi,
   dueByPerson,
   dueState,
   lateByMoney,
   lateNames,
   lateNow,
   notCountedLate,
   notCountedNames,
   openLoansOf,
   quietLateCells,
   riskVerdict,
   ROW_COLUMNS,
   rowCells,
   shortDate,
   tagsByPerson,
   whoFallback,
   withLateCount
} from '@/app/admin/usersDirectory/personRowModel';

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

   it('someone who owes is in Owe now or in Overdue, never both', () => {
      const late = person('late', { activeLoanCount: 1, overdueLoanCount: 1, borrowedLoanCount: 2, loan_access_status: 'approved' });
      expect(stagesOf(late)).toEqual(['overdue', 'everyone']);
      expect(stagesOf({ ...late, overdueLoanCount: 0 })).toEqual(['owe', 'everyone']);
      // One late and one not late: Overdue.
      expect(stagesOf({ ...late, activeLoanCount: 2 })).toEqual(['overdue', 'everyone']);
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
         owe: 1,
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
   it('Owe now / Overdue: the most owed first', () => {
      const users = [
         person('small', { outstandingDue: 10 }),
         person('big', { outstandingDue: 120 }),
         person('mid', { outstandingDue: 60 })
      ];
      expect(stageOrder(users, 'owe').map((u) => u.id)).toEqual(['big', 'mid', 'small']);
      expect(stageOrder(users, 'overdue').map((u) => u.id)).toEqual(['big', 'mid', 'small']);
      expect(stageOrderText('owe')).toBe('most owed first');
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
   it('who line without an AI read: only what the money block does not say, then when they joined', () => {
      const now = Date.parse('2026-12-13T00:00:00Z');
      expect(whoFallback(person('a', { created_at: '2026-11-22T00:00:00Z' }), now)).toBe('Joined 3 weeks ago');
      expect(whoFallback(person('b', { openRequestCount: 1, created_at: '2026-12-11T00:00:00Z' }), now)).toBe(
         'Asked for a loan, joined 2 days ago'
      );
      expect(whoFallback(person('c', { user_role: 'lender', created_at: '2026-06-01T00:00:00Z' }), now)).toBe(
         'Lender, joined 6 months ago'
      );
      expect(whoFallback(person('d', { user_role: 'unset', created_at: null }), now)).toBe('No role');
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

   it('the risk verdict is never "go" for an empty account', () => {
      expect(riskVerdict(stored())).toBe('go');
      expect(riskVerdict(undefined)).toBe('none');
      const empty = { gambling: null, job: null, ambition: null, income_proof: null, adds_up: null, answers: null, call: null };
      expect(riskVerdict(stored(empty))).toBe('none');
      expect(riskVerdict(stored({ ...empty, verdict: 'stop' }))).toBe('stop');
   });

   it('a check in words: an AI read alone is never "Weak", not seen is never a zero', () => {
      expect(checkView('job', 85)).toEqual({ words: 'OK', tone: 'good' });
      expect(checkView('job', 60)).toEqual({ words: 'Check it', tone: 'warn' });
      expect(checkView('ambition', 20)).toEqual({ words: 'Weak', tone: 'bad' });
      expect(checkView('ambition', 20, true)).toEqual({ words: 'Check it', tone: 'warn' });
      expect(checkView('call', null)).toEqual({ words: 'Not seen yet', tone: 'plain' });
      expect([100, 60, 0].map((n) => checkView('gambling', n).words)).toEqual(['None found', 'They mentioned it', 'Found']);
   });
});

const NOW = Date.parse('2026-12-22T09:00:00Z');
const loan = (who: string, due: string, owed: number, over: Partial<MoneyLoan> = {}): MoneyLoan => ({
   borrower_user_id: who,
   total_repayment_amount: owed,
   repaid_amount: 0,
   repayment_status: 'Unpaid',
   funded_at: '2026-12-01T00:00:00Z',
   due_date: `${due}T00:00:00+00:00`,
   ...over
});
const words = (u: AdminDirectoryUser, stage: Parameters<typeof rowCells>[1], loans: MoneyLoan[] = []) =>
   rowCells(u, stage, dueByPerson(loans, NOW).get(u.id), NOW).map((c) => [c.main, c.sub].filter(Boolean).join(', '));

describe('when their loans are due', () => {
   it('takes the first open loan, and counts only the late part as late', () => {
      const due = dueByPerson(
         [
            loan('a', '2027-01-05', 30),
            loan('a', '2026-12-18', 66.5, { repaid_amount: '16.5' }),
            loan('a', '2026-12-01', 40, { repayment_status: 'Paid' }),
            loan('a', '2026-12-02', 40, { funded_at: null })
         ],
         NOW
      );
      expect(due.get('a')).toEqual({ date: '2026-12-18T00:00:00+00:00', days: -4, openLoans: 2, lateAmount: 50 });
      expect(dueByPerson(null, NOW).size).toBe(0);
   });

   it('the due day itself is "today", not late, even while the list counts it overdue', () => {
      const u = person('a', { activeLoanCount: 1, overdueLoanCount: 1, outstandingDue: 20 });
      const due = dueByPerson([loan('a', '2026-12-22', 20)], NOW);
      expect(dueState(u, due.get('a'))).toBe('today');
      expect(lateNow([u], due)).toBeNull();
      expect(dueState(u, undefined)).toBe('late');
      expect(dueState(person('b'), undefined)).toBe('none');
   });
});

describe('which tab a loan due today goes under', () => {
   it('follows the row: due today is Owe now, late is Overdue, no dates = the list’s own count', () => {
      const u = person('a', { activeLoanCount: 1, overdueLoanCount: 1, borrowedLoanCount: 1, outstandingDue: 20 });
      const at = (due: string) => withLateCount(u, dueByPerson([loan('a', due, 20)], NOW).get('a'));
      expect(stagesOf(at('2026-12-22'))).toEqual(['owe', 'everyone']);
      expect(stagesOf(at('2026-12-20'))).toEqual(['overdue', 'everyone']);
      expect(withLateCount({ ...u, overdueLoanCount: 0 }, dueByPerson([loan('a', '2026-12-20', 20)], NOW).get('a')).overdueLoanCount).toBe(
         1
      );
      expect(withLateCount(u, undefined)).toBe(u);
   });

   it('late only on loans the team left out: Owe now, not Overdue', () => {
      const u = person('a', { activeLoanCount: 1, overdueLoanCount: 1, borrowedLoanCount: 1, outstandingDue: 20 });
      const counted = (due: string) => dueByPerson([loan('a', due, 20)], NOW).get('a');
      // None of their loans counts: an explicit zero, or the list's own count would keep them under Overdue.
      expect(stagesOf(withLateCount(u, undefined, true))).toEqual(['owe', 'everyone']);
      // A loan that counts and is on time, beside a late one left out: also Owe now.
      expect(stagesOf(withLateCount(u, counted('2026-12-28')))).toEqual(['owe', 'everyone']);
      // A loan that counts and is late keeps them under Overdue, whatever else is left out.
      expect(stagesOf(withLateCount(u, counted('2026-12-20')))).toEqual(['overdue', 'everyone']);
      // No open loan at all: untouched.
      expect(withLateCount({ ...u, activeLoanCount: 0 }, undefined, true).overdueLoanCount).toBe(1);
   });
});

describe('a loan request older than a week', () => {
   it('is not someone asking any more', () => {
      const asked = (created_at: string | null) => isFreshRequest({ created_at }, NOW);
      expect(asked('2026-12-22T08:00:00Z')).toBe(true);
      expect(asked('2026-12-15T09:00:00Z')).toBe(true);
      expect(asked('2026-12-15T08:59:00Z')).toBe(false);
      expect(asked('2026-02-19T00:00:00Z')).toBe(false);
      expect(asked(null)).toBe(false);
   });
});

describe('Late right now', () => {
   const owes = (id: string, name: string, owed: number, over: Partial<AdminDirectoryUser> = {}) =>
      person(id, { display_name: name, activeLoanCount: 1, overdueLoanCount: 1, outstandingDue: owed, ...over });

   it('adds up what is late from everyone, most days late first', () => {
      const users = [
         owes('m', 'Marites Kalabaw', 44),
         owes('j', 'Jomar Bituin', 96.5, { activeLoanCount: 2 }),
         owes('l', 'Lovely Sampaguita', 80, { overdueLoanCount: 0 })
      ];
      const loans = [loan('m', '2026-12-21', 44), loan('j', '2026-12-18', 66.5), loan('j', '2027-01-10', 30), loan('l', '2026-12-28', 80)];
      const late = lateNow(users, dueByPerson(loans, NOW));
      expect(late?.total).toBe(110.5);
      expect(lateNames(late!.people)).toBe('Jomar, 4 days · Marites, 1 day');
   });

   it('names three, then how many more', () => {
      const people = ['Ana', 'Ben', 'Cy', 'Dee', 'Eli'].map((name, i) => ({ id: name, name, days: 9 - i }));
      expect(lateNames(people)).toBe('Ana, 9 days · Ben, 8 days · Cy, 7 days and 2 more');
   });

   it('nobody late = no box', () => {
      expect(lateNow([person('a'), owes('b', 'B', 20, { overdueLoanCount: 0 })], new Map())).toBeNull();
   });

   it('without due dates: names only, and an amount only when all they owe is late', () => {
      expect(lateNow([owes('a', 'Ana Test', 20)], new Map())).toEqual({ total: 20, people: [{ id: 'a', name: 'Ana', days: null }] });
      expect(lateNow([owes('a', 'Ana Test', 20, { activeLoanCount: 2 })], new Map())?.total).toBeNull();
      expect(lateNames([{ id: 'a', name: 'Ana', days: null }])).toBe('Ana');
   });

   it('a late test loan (not among the real loans) is left out', () => {
      const due = dueByPerson([loan('a', '2026-12-20', 20)], NOW);
      expect(lateNow([owes('a', 'Ana', 20), owes('t', 'Testy', 500)], due)).toMatchObject({ total: 20, people: [{ id: 'a' }] });
   });
});

describe('loans the team left out of the late number', () => {
   const owes = (id: string, name: string, owed: number, over: Partial<AdminDirectoryUser> = {}) =>
      person(id, { display_name: name, activeLoanCount: 1, overdueLoanCount: 1, outstandingDue: owed, ...over });
   const users = [
      owes('a', 'Ana Mangga', 20),
      owes('b', 'Belle Kalamansi', 100),
      owes('c', 'Carlo Bayabas', 16.5),
      owes('d', 'Dee Atis', 16.5)
   ];
   // Belle pays in parts and missed one of 20; the rest of her 100 is not due yet.
   const parts = [
      { due: '2026-11-22', amount: 20 },
      { due: '2026-12-11', amount: 20 },
      { due: '2027-01-11', amount: 80 }
   ];
   const loans = [
      loan('a', '2026-12-18', 20, { id: 'la' }),
      loan('b', '2027-01-11', 120, { id: 'lb', repaid_amount: 20, repayment_status: 'Partial', repayment_schedule: parts }),
      loan('c', '2026-12-02', 16.5, { id: 'lc' }),
      loan('d', '2026-12-03', 16.5, { id: 'ld' })
   ];
   const labels: LoanLabels = readLoanLabels([
      { loan_id: 'la', money: 'lender', not_counted: null },
      { loan_id: 'lb', money: 'own', not_counted: 'separate' },
      { loan_id: 'lc', money: 'bitrepo', not_counted: 'written_down' },
      { loan_id: 'ld', money: 'bitrepo', not_counted: 'scam' }
   ]);
   const counted = (list: MoneyLoan[], marks: LoanLabels = labels) =>
      dueByPerson(
         list.filter((l) => countsLate(l, marks)),
         NOW
      );

   it('every loan counts until the team marks it, and an unknown label is dropped', () => {
      expect(countsLate({ id: 'la' }, NO_LABELS)).toBe(true);
      expect(countsLate({}, labels)).toBe(true);
      expect(countsLate({ id: 'lb' }, labels)).toBe(false);
      expect(readLoanLabels([{ loan_id: 'x', money: 'mystery', not_counted: 'forgiven' }, { money: 'own' }, null]).get('x')).toEqual({
         money: null,
         notCounted: null
      });
      expect(readLoanLabels(undefined).size).toBe(0);
   });

   it('the late number and its names hold only the loans that count', () => {
      const late = lateNow(users, counted(loans), true);
      expect(late).toEqual({ total: 20, people: [{ id: 'a', name: 'Ana', days: 4 }] });
   });

   it('only marked loans late = nobody late, never the list’s own count of what they owe', () => {
      const marked = loans.slice(1);
      const people = users.slice(1);
      expect(counted(marked).size).toBe(0);
      expect(lateNow(people, counted(marked), dueByPerson(marked, NOW).size > 0)).toBeNull();
      // Without saying the dates were loaded, it would fall back to their rows and count all $133.
      expect(lateNow(people, counted(marked))?.total).toBe(133);
   });

   it('names who was left out and why, with only the part that is late', () => {
      const out = notCountedLate(users, loans, labels, NOW);
      expect(out?.total).toBe(53);
      expect(out?.people).toEqual([
         { id: 'b', name: 'Belle', kind: 'separate', amount: 20 },
         { id: 'c', name: 'Carlo', kind: 'written_down', amount: 16.5 },
         { id: 'd', name: 'Dee', kind: 'scam', amount: 16.5 }
      ]);
      expect(notCountedNames(out!.people, { separate: 'separate', written_down: 'written down', scam: 'scam' })).toBe(
         'Belle, separate · Carlo, written down · Dee, scam'
      );
      // Marked but not late yet, nothing marked, or no labels read: no line.
      expect(notCountedLate(users, [loan('b', '2026-12-28', 100, { id: 'lb' })], labels, NOW)).toBeNull();
      expect(notCountedLate(users, loans, NO_LABELS, NOW)).toBeNull();
   });

   it('splits the late money that counts by whose money it is', () => {
      const more = [...loans, loan('e', '2026-12-20', 22, { id: 'le' }), loan('f', '2026-12-19', 16.5, { id: 'lf' })];
      const marks = readLoanLabels([
         { loan_id: 'la', money: 'lender' },
         { loan_id: 'lc', money: 'bitrepo', not_counted: 'written_down' },
         { loan_id: 'le', money: 'bitrepo' },
         { loan_id: 'lf', money: 'bitrepo' }
      ]);
      expect(lateByMoney(more, marks, new Set(['a', 'c', 'e', 'f']), NOW)).toEqual([
         { money: 'bitrepo', amount: 38.5 },
         { money: 'lender', amount: 20 }
      ]);
      // Only the people the box names, and nothing without labels.
      expect(lateByMoney(more, marks, new Set(['a']), NOW)).toEqual([{ money: 'lender', amount: 20 }]);
      expect(lateByMoney(more, NO_LABELS, new Set(['a', 'e']), NOW)).toEqual([]);
   });

   it('a row carries its loans’ labels, and a late row that is not counted says so quietly', () => {
      const tags = tagsByPerson(loans, labels);
      expect(tags.get('a')).toEqual({ money: ['lender'], notCounted: [] });
      expect(tags.get('b')).toEqual({ money: ['own'], notCounted: ['separate'] });
      expect(tagsByPerson(loans, NO_LABELS).size).toBe(0);
      const cells = quietLateCells(rowCells(users[2], 'overdue', dueByPerson(loans, NOW).get('c'), NOW));
      expect(cells[1]).toMatchObject({ main: '20 days late', kind: 'state', tone: 'plain', sub: 'not counted' });
      expect(cells[0]).toMatchObject({ main: '$16.50', kind: 'money' });
   });

   it('Manage lists their open loans, the one due first on top', () => {
      const two = [
         ...loans,
         loan('c', '2027-01-05', 30, { id: 'lc2' }),
         loan('c', '2026-11-01', 40, { id: 'paid', repayment_status: 'Paid' })
      ];
      expect(openLoansOf(two, 'c', labels, NOW)).toEqual([
         { id: 'lc', left: 16.5, date: '2026-12-02T00:00:00+00:00', days: -20, money: 'bitrepo', notCounted: 'written_down' },
         { id: 'lc2', left: 30, date: '2027-01-05T00:00:00+00:00', days: 14, money: null, notCounted: null }
      ]);
      expect(openLoansOf([loan('z', '2026-12-02', 16.5)], 'z', labels, NOW)).toEqual([]);
   });
});

describe('the three columns', () => {
   it('Owe now: owes, due, borrowed', () => {
      const u = person('a', { activeLoanCount: 1, paidLoanCount: 3, borrowedLoanCount: 4, outstandingDue: 66.5, totalBorrowedAmount: 90 });
      expect(words(u, 'owe', [loan('a', '2026-12-18', 66.5)])).toEqual(['$66.50', '4 days late', '4 times, $90 in all']);
      expect(words(u, 'owe', [loan('a', '2026-12-28', 66.5)])[1]).toBe('Dec 28');
      expect(words(u, 'owe', [loan('a', '2026-12-22', 66.5)])[1]).toBe('Due today');
      expect(words(u, 'owe')[1]).toBe('Not due yet');
      expect(words({ ...u, overdueLoanCount: 1 }, 'owe')[1]).toBe('Late');
   });

   it('a first loan is said in words, and an open request is not borrowing', () => {
      const first = person('a', { activeLoanCount: 1, borrowedLoanCount: 1, outstandingDue: 22, totalBorrowedAmount: 20 });
      expect(words(first, 'owe')[2]).toBe('First loan, $20 in all');
      expect(words({ ...first, openRequestCount: 1, borrowedLoanCount: 2, totalBorrowedAmount: 60 }, 'owe')[2]).toBe('First loan');
      expect(words(person('b', { openRequestCount: 1, borrowedLoanCount: 1 }), 'asked')).toEqual(['Nothing', 'Not known', 'Not yet']);
   });

   it('an old loan the Mahjid program closed counts as borrowed, not as "Not yet"', () => {
      // Stored as refunded, so neither the active nor the repaid count has it.
      const u = person('m', { borrowedLoanCount: 1, totalBorrowedAmount: 15, cs: 15, loan_access_status: 'approved' });
      const cells = (over: Partial<AdminDirectoryUser>, stage: Parameters<typeof rowCells>[1], closed: number) =>
         rowCells({ ...u, ...over }, stage, undefined, NOW, closed).map((c) => [c.main, c.sub].filter(Boolean).join(', '));
      expect(cells({}, 'can_borrow', 1)[2]).toBe('1 time, $15 in all');
      expect(cells({}, 'can_borrow', 0)[2]).toBe('Not yet');
      expect(cells({}, 'everyone', 1)[0]).toBe('1 closed by us');
      expect(cells({ paidLoanCount: 1, borrowedLoanCount: 3, openRequestCount: 1 }, 'asked', 1)[2]).toBe('2 times');
      expect(cells({ activeLoanCount: 1, borrowedLoanCount: 2, totalBorrowedAmount: 30 }, 'owe', 1)[2]).toBe('2 times, $30 in all');
   });

   it('stages with no loan show what is known there', () => {
      const joined = { created_at: '2026-12-13T12:00:00Z', lastSeenAt: '2026-12-20T05:00:00Z' };
      expect(words(person('s', { ...joined, loan_access_status: 'pending' }), 'signing_up')).toEqual([
         'Dec 13',
         'Pending call',
         '2 days ago'
      ]);
      expect(words(person('r', { ...joined, loan_access_status: 'rejected' }), 'rejected')).toEqual(['Dec 13', 'Not yet', '2 days ago']);
      expect(words(person('l', { ...joined, user_role: 'lender', lentLoanCount: 1 }), 'lenders')).toEqual(['1 loan', 'None yet', 'Dec 13']);
      expect(words(person('c', { cs: 30, loan_access_status: 'approved' }), 'can_borrow')).toEqual(['$30', 'None yet', 'Not yet']);
   });

   it('Everyone says in words where each person is', () => {
      const now = (over: Partial<AdminDirectoryUser>, loans: MoneyLoan[] = []) => words(person('a', over), 'everyone', loans)[1];
      const owing = { activeLoanCount: 1, outstandingDue: 20, loan_access_status: 'approved' } as const;
      expect(now(owing, [loan('a', '2026-12-28', 20)])).toBe('Due Dec 28');
      expect(now(owing)).toBe('Not due yet');
      expect(now({ ...owing, account_status: 'banned' }, [loan('a', '2026-12-18', 20)])).toBe('4 days late');
      expect(now({ openRequestCount: 1 })).toBe('Asked for a loan');
      expect(now({ loan_access_status: 'approved' })).toBe('Can borrow');
      expect(now({ loan_access_status: 'rejected' })).toBe('Rejected');
      expect(now({ user_role: 'lender', loan_access_status: null })).toBe('Lender');
      expect(now({ loan_access_status: 'rejected', account_status: 'banned' })).toBe('Banned');
   });

   it('no cell in any tab is ever empty or a zero', () => {
      for (const u of [person('a', { created_at: null }), person('l', { user_role: 'lender' }), person('n', { user_role: 'unset' })])
         for (const { key } of STAGES) {
            const cells = rowCells(u, key, undefined, NOW);
            expect(cells.map((c) => c.label)).toEqual([...ROW_COLUMNS[key]]);
            for (const c of cells) expect(c.main).toMatch(/^(?!\$?0\b).+/);
         }
   });

   it('dates: no year when near, a year when far', () => {
      expect(shortDate('2027-01-03T00:00:00Z', NOW, true)).toBe('Jan 3');
      expect(shortDate('2025-10-01T00:00:00Z', NOW, true)).toBe('Oct 1, 2025');
      expect(shortDate(null, NOW)).toBeNull();
      expect(shortDate('nope', NOW)).toBeNull();
   });
});
