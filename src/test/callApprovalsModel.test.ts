import { describe, expect, it } from 'vitest';

import type { AdminCallApprovalRow } from '@/app/admin/adminSupabase';
import {
   buildCallLine,
   buildDaySchedule,
   callResult,
   groupCallApprovals,
   nextToDecide,
   relativeStart,
   waitingLabel
} from '@/app/admin/callApprovalsModel';

const NOW = Date.parse('2026-10-10T12:00:00Z');
const at = (minFromNow: number) => new Date(NOW + minFromNow * 60000).toISOString();

const row = (over: Partial<AdminCallApprovalRow>): AdminCallApprovalRow => ({
   userId: over.userId ?? 'u',
   name: 'Maria',
   username: null,
   loanAccessStatus: 'none',
   callStartsAt: null,
   host: 'emma',
   joinUrl: null,
   attendance: null,
   outcome: null,
   outcomeAt: null,
   request: null,
   ...over
});

describe('groupCallApprovals', () => {
   it('puts calls that have started (or start within 10 min) under needs a decision, oldest first', () => {
      const groups = groupCallApprovals(
         [
            row({ userId: 'soon', callStartsAt: at(5) }),
            row({ userId: 'past', callStartsAt: at(-30) }),
            row({ userId: 'later', callStartsAt: at(60) })
         ],
         NOW
      );
      expect(groups.needsDecision.map((r) => r.userId)).toEqual(['past', 'soon']);
      expect(groups.upcoming.map((r) => r.userId)).toEqual(['later']);
   });

   it('moves decided calls to completed, newest decision first', () => {
      const groups = groupCallApprovals(
         [
            row({ userId: 'a', callStartsAt: at(-90), outcome: 'attended', outcomeAt: at(-70), loanAccessStatus: 'approved' }),
            row({ userId: 'b', callStartsAt: at(-40), outcome: 'no_show', outcomeAt: at(-10) })
         ],
         NOW
      );
      expect(groups.needsDecision).toEqual([]);
      expect(groups.completed.map((r) => r.userId)).toEqual(['b', 'a']);
   });

   it('always shows a no-call approval request, and puts rejected borrowers under completed', () => {
      const groups = groupCallApprovals(
         [
            row({ userId: 'ask', request: { id: 'r1', kind: 'approval', reason: null, createdAt: at(-5) } }),
            row({ userId: 'rejected', callStartsAt: at(-5), loanAccessStatus: 'rejected' })
         ],
         NOW
      );
      expect(groups.needsDecision.map((r) => r.userId)).toEqual(['ask']);
      expect(groups.upcoming).toEqual([]);
      expect(groups.completed.map((r) => r.userId)).toEqual(['rejected']);
      expect(callResult(groups.completed[0])).toBe('rejected');
   });

   it('never drops an undecided call, however old, oldest first', () => {
      const groups = groupCallApprovals(
         [
            row({ userId: 'recent', callStartsAt: at(-60 * 47) }),
            row({ userId: 'old', callStartsAt: at(-60 * 24 * 20) }),
            row({ userId: 'older', callStartsAt: at(-60 * 24 * 25) })
         ],
         NOW
      );
      expect(groups.needsDecision.map((r) => r.userId)).toEqual(['older', 'old', 'recent']);
      expect(groups.completed).toEqual([]);
   });

   it('keeps people who came but were not approved yet, until they are approved or rejected', () => {
      const came = { callStartsAt: at(-60 * 72), outcome: 'attended' as const, outcomeAt: at(-60 * 71) };
      const groups = groupCallApprovals(
         [
            row({ userId: 'came', ...came }),
            row({ userId: 'early', ...came, callStartsAt: at(60) }),
            row({ userId: 'yes', ...came, loanAccessStatus: 'approved' }),
            row({ userId: 'no', ...came, loanAccessStatus: 'rejected' })
         ],
         NOW
      );
      expect(groups.needsDecision.map((r) => r.userId)).toEqual(['came', 'early']);
      expect(groups.upcoming).toEqual([]);
      expect(groups.completed.map((r) => r.userId).sort()).toEqual(['no', 'yes']);
      const line = buildCallLine(groups, NOW);
      expect(line.waiting.map((r) => r.userId)).toEqual(['came', 'early']);
      expect(line.upNext).toBeNull();
      expect(buildDaySchedule([row({ userId: 'came', ...came, callStartsAt: at(-90) })], NOW, NOW - 86400000, NOW)[0].state).toBe(
         'waiting'
      );
   });

   it('keeps a call request that has no call time', () => {
      const request = { id: 'r3', kind: 'call', reason: null, createdAt: at(-60 * 24 * 4) };
      const groups = groupCallApprovals(
         [row({ userId: 'no-time', request }), row({ userId: 'said-no', request, loanAccessStatus: 'rejected' })],
         NOW
      );
      expect(groups.needsDecision.map((r) => r.userId)).toEqual(['no-time']);
      expect(groups.completed.map((r) => r.userId)).toEqual(['said-no']);
      expect(waitingLabel(groups.needsDecision[0], NOW)).toBe('waiting 4 days');
   });

   it('lets a never-marked call go after 2 days when they are already approved for loans', () => {
      const approved = { loanAccessStatus: 'approved' };
      const groups = groupCallApprovals(
         [
            row({ userId: 'recent', ...approved, callStartsAt: at(-60 * 47) }),
            row({ userId: 'old', ...approved, callStartsAt: at(-60 * 49) })
         ],
         NOW
      );
      expect(groups.needsDecision.map((r) => r.userId)).toEqual(['recent']);
      expect(groups.completed.map((r) => r.userId)).toEqual(['old']);
      expect(callResult(groups.completed[0])).toBe('unmarked');
   });

   it('keeps an old undecided call waiting while its call request is still pending', () => {
      const groups = groupCallApprovals(
         [row({ userId: 'stuck', callStartsAt: at(-60 * 50), request: { id: 'r2', kind: 'call', reason: null, createdAt: at(-60 * 52) } })],
         NOW
      );
      expect(groups.needsDecision.map((r) => r.userId)).toEqual(['stuck']);
      expect(groups.completed).toEqual([]);
   });

   it('labels showed-up calls approved and no-shows no-show', () => {
      expect(callResult(row({ outcome: 'attended' }))).toBe('approved');
      expect(callResult(row({ outcome: 'no_show' }))).toBe('no_show');
   });
});

describe('nextToDecide', () => {
   const a = row({ userId: 'a', callStartsAt: at(-3000) });
   const b = row({ userId: 'b', callStartsAt: at(-2000) });
   const c = row({ userId: 'c', callStartsAt: at(-1000) });
   const soon = row({ userId: 'soon', callStartsAt: at(5) });
   const next = (rows: AdminCallApprovalRow[], from: AdminCallApprovalRow, skip?: Set<string>) =>
      nextToDecide(rows, from, NOW, skip)?.userId ?? null;

   it('goes down the list, then back to the top, never to a call that has not started', () => {
      expect(next([c, soon, a, b], a)).toBe('b');
      expect(next([c, soon, a, b], c)).toBe('a');
      expect(next([soon, c], c)).toBeNull();
   });

   it('still knows its place once the current call is decided', () => {
      const decided = { ...b, outcome: 'no_show' as const, outcomeAt: at(0) };
      expect(next([a, decided, c], decided)).toBe('c');
      expect(next([a, c], b)).toBe('c');
   });

   it('passes over people left for later', () => {
      expect(next([a, b, c], a, new Set(['a', 'b']))).toBe('c');
      expect(next([a, b], a, new Set(['a', 'b']))).toBeNull();
   });
});

describe('waitingLabel', () => {
   it('counts whole days since the call', () => {
      expect(waitingLabel(row({ callStartsAt: at(-60 * 5) }), NOW)).toBe('waiting less than a day');
      expect(waitingLabel(row({ callStartsAt: at(-60 * 25) }), NOW)).toBe('waiting 1 day');
      expect(waitingLabel(row({ callStartsAt: at(-60 * 24 * 6) }), NOW)).toBe('waiting 6 days');
      expect(waitingLabel(row({}), NOW)).toBe('waiting, no call time');
   });
});

describe('relativeStart', () => {
   it('reads naturally either side of the start', () => {
      expect(relativeStart(at(12), NOW)).toBe('in 12 min');
      expect(relativeStart(at(-5), NOW)).toBe('started 5 min ago');
      expect(relativeStart(at(-180), NOW)).toBe('started 3 h ago');
   });
});

describe('buildCallLine', () => {
   it('splits the line into on now, still waiting, up next and later', () => {
      const rows = [
         row({ userId: 'old', callStartsAt: at(-300) }),
         row({ userId: 'live', callStartsAt: at(-10) }),
         row({ userId: 'soon', callStartsAt: at(5) }),
         row({ userId: 'next', callStartsAt: at(40) }),
         row({ userId: 'after', callStartsAt: at(90) }),
         row({ userId: 'ask', request: { id: 'r1', kind: 'approval', reason: null, createdAt: at(-5) } })
      ];
      const line = buildCallLine(groupCallApprovals(rows, NOW), NOW);
      expect(line.onNow.map((r) => r.userId)).toEqual(['live']);
      expect(line.waiting.map((r) => r.userId).sort()).toEqual(['ask', 'old']);
      expect(line.upNext?.userId).toBe('soon');
      expect(line.later.map((r) => r.userId)).toEqual(['next', 'after']);
   });

   it('keeps back-to-back calls from piling up as on now', () => {
      const rows = [
         row({ userId: 'a', callStartsAt: at(0) }),
         row({ userId: 'b', callStartsAt: at(15) }),
         row({ userId: 'c', callStartsAt: at(30) })
      ];
      const lineAt = (min: number) => {
         const t = NOW + min * 60000;
         const line = buildCallLine(groupCallApprovals(rows, t), t);
         return [
            line.onNow.map((r) => r.userId),
            line.waiting.map((r) => r.userId),
            line.upNext?.userId ?? null,
            line.later.map((r) => r.userId)
         ];
      };
      expect(lineAt(5)).toEqual([['a'], [], 'b', ['c']]);
      expect(lineAt(20)).toEqual([['b'], ['a'], 'c', []]);
      expect(lineAt(-30)).toEqual([[], [], 'a', ['b', 'c']]);
   });

   it('moves a call up the line when its time changes', () => {
      const rows = [row({ userId: 'a', callStartsAt: at(60) }), row({ userId: 'b', callStartsAt: at(120) })];
      expect(buildCallLine(groupCallApprovals(rows, NOW), NOW).upNext?.userId).toBe('a');
      const moved = [rows[0], { ...rows[1], callStartsAt: at(30) }];
      const line = buildCallLine(groupCallApprovals(moved, NOW), NOW);
      expect(line.upNext?.userId).toBe('b');
      expect(line.later.map((r) => r.userId)).toEqual(['a']);
   });
});

describe('buildDaySchedule', () => {
   const dayStart = NOW - 12 * 3600000;
   const dayEnd = dayStart + 24 * 3600000;

   it('lists the day in time order with where each call stands', () => {
      const rows = [
         row({ userId: 'later', callStartsAt: at(180) }),
         row({ userId: 'done', callStartsAt: at(-120), outcome: 'attended', outcomeAt: at(-100), loanAccessStatus: 'approved' }),
         row({ userId: 'missed', callStartsAt: at(-90), outcome: 'no_show', outcomeAt: at(-60) }),
         row({ userId: 'undecided', callStartsAt: at(-60) }),
         row({ userId: 'live', callStartsAt: at(-5) }),
         row({ userId: 'next', callStartsAt: at(45) }),
         row({ userId: 'tomorrow', callStartsAt: at(24 * 60) }),
         row({ userId: 'ask', request: { id: 'r1', kind: 'approval', reason: null, createdAt: at(-5) } })
      ];
      const schedule = buildDaySchedule(rows, NOW, dayStart, dayEnd);
      expect(schedule.map((e) => [e.row.userId, e.state])).toEqual([
         ['done', 'approved'],
         ['missed', 'no_show'],
         ['undecided', 'waiting'],
         ['live', 'now'],
         ['next', 'next'],
         ['later', 'upcoming']
      ]);
   });

   it('shows another day without marking anyone next unless they really are', () => {
      const rows = [row({ userId: 'today', callStartsAt: at(30) }), row({ userId: 'tomorrow', callStartsAt: at(24 * 60) })];
      const schedule = buildDaySchedule(rows, NOW, dayEnd, dayEnd + 24 * 3600000);
      expect(schedule.map((e) => [e.row.userId, e.state])).toEqual([['tomorrow', 'upcoming']]);
   });
});
