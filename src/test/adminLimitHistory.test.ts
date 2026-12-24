import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
   bkkShort,
   earnedLines,
   eventText,
   heldText,
   type HistoryLoan,
   holdLines,
   joinLines,
   paidMark,
   parseLimitHistory,
   parseRiskVerdicts,
   sortedChecks,
   whyNothingText
} from '@/app/admin/user/limitHistoryModel';
import { LimitHistoryView } from '@/app/admin/user/LimitHistoryPanel';

// Made-up ids and amounts only.
const loan = (over: Partial<HistoryLoan> = {}): HistoryLoan => ({
   id: 'loan-1',
   tracking_id: 'T-1',
   amount: 15,
   limit_when_requested: 15,
   limit_at_repayment: 15,
   funded_at: '2026-11-15T15:26:00Z',
   due_date: '2026-11-29T00:00:00Z',
   repaid_at: '2026-11-17T06:32:00Z',
   refunded_at: null,
   held_hours: 39.1,
   repayment_status: 'Paid',
   on_time: true,
   in_grace: false,
   counts_from: '2026-11-17T15:26:00Z',
   progression: null,
   spins: [],
   claims: [],
   extras: [],
   sure: [],
   grace: null,
   holds: [],
   pace: [],
   team: [],
   earned: false,
   decided_none: false,
   why_nothing: null,
   ...over
});

describe('admin limit history: times', () => {
   it('shows Bangkok time as "Nov 15 22:26"', () => {
      expect(bkkShort('2026-11-15T15:26:00Z')).toBe('Nov 15 22:26');
      expect(bkkShort('2026-12-05T17:05:00Z')).toBe('Dec 6 00:05');
      expect(bkkShort(null)).toBe('—');
   });
   it('says how long the loan was held', () => {
      expect(heldText(39.1)).toBe('1.6 days');
      expect(heldText(5.24)).toBe('5.2 hours');
      expect(heldText(24)).toBe('1 day');
      expect(heldText(null)).toBe('—');
   });
});

describe('admin limit history: paid mark', () => {
   it('tells on time, grace, late, open and refunded apart', () => {
      expect(paidMark(loan()).label).toBe('on time');
      expect(paidMark(loan({ on_time: false, in_grace: true })).icon).toBe('🟡');
      expect(paidMark(loan({ on_time: false, in_grace: false })).label).toBe('late');
      expect(paidMark(loan({ repaid_at: null })).label).toBe('open');
      expect(paidMark(loan({ refunded_at: '2026-11-16T00:00:00Z' })).label).toBe('refunded');
   });

   it('an old loan the Mahjid program closed is still to repay, never refunded', () => {
      const data = {
         now: null,
         events: [],
         loans: [loan({ repaid_at: null, refunded_at: '2026-12-24T05:00:00Z', why_nothing: 'refunded' })]
      };
      const show = (closedIds?: string[]) => renderToStaticMarkup(createElement(LimitHistoryView, { data, closedIds }));
      expect(show(['loan-1'])).toContain('still to repay');
      expect(show(['loan-1'])).toContain('closed: no growth');
      expect(show(['loan-1'])).not.toMatch(/refunded/i);
      expect(show()).toContain('refunded: no growth');
   });
});

describe('admin limit history: what a loan earned', () => {
   it('folds a step and its claim into one line', () => {
      const lines = earnedLines(
         loan({
            progression: { kind: 'step', from_limit: 15, to_limit: 16, created_at: '2026-12-02T02:11:00Z' },
            claims: [{ amount: 1, source: 'step', earned_at: '2026-12-02T02:11:00Z', claimed_at: '2026-12-06T02:11:00Z' }]
         })
      );
      expect(lines).toEqual(['+$1 step (claimed Dec 6)']);
   });
   it('names a repay +1 claim, a lost spin, a waiting spin and month-cap room', () => {
      expect(earnedLines(loan({ claims: [{ amount: 1, source: 'repay', earned_at: 'x', claimed_at: '2026-12-06T05:00:00Z' }] }))).toEqual([
         '+$1 repaid (claimed Dec 6)'
      ]);
      expect(
         earnedLines(
            loan({
               progression: { kind: 'spin', from_limit: 20, to_limit: 20, created_at: null },
               spins: [
                  { kind: 'early', drawn: 0, bonus: 0, from_limit: 20, to_limit: 20, applied_at: '2026-12-02T00:00:00Z', unlocks_at: null }
               ]
            })
         )
      ).toEqual(['spin +$0']);
      expect(
         earnedLines(
            loan({
               spins: [
                  { kind: 'spin', drawn: 3, bonus: 0, from_limit: 20, to_limit: 23, applied_at: null, unlocks_at: '2026-12-08T03:00:00Z' }
               ]
            })
         )
      ).toEqual(['spin +$3 waiting, opens Dec 8 10:00']);
      expect(earnedLines(loan({ extras: [{ kind: 'admin', amount: 1, created_at: null }] }))).toEqual(['+$1 by the team']);
   });
   it('folds a month-cap extra into the claim, quest or team row that recorded the same raise', () => {
      expect(
         earnedLines(
            loan({
               claims: [{ amount: 1, source: 'repay', earned_at: 'x', claimed_at: null }],
               extras: [{ kind: 'repay', amount: 1, created_at: null }]
            })
         )
      ).toEqual(['+$1 repaid (waiting to be claimed)']);
      expect(
         earnedLines(
            loan({
               extras: [{ kind: 'admin', amount: 1, created_at: null }],
               team: [
                  {
                     at: '2026-12-06T13:22:00Z',
                     kind: 'credit_limit_raised_manual',
                     amount: 1,
                     from_limit: 15,
                     to_limit: 16,
                     note: 'paid early',
                     by: 'teammate'
                  }
               ]
            })
         )
      ).toEqual(['Raised by hand +$1 by teammate (paid early)']);
      expect(earnedLines(loan({ extras: [{ kind: 'game', amount: 1, created_at: null }] }))).toEqual(['+$1 game (counted in the month)']);
   });
   it('reads a grace step, paid or only a half saved', () => {
      expect(
         earnedLines(
            loan({
               grace: { would_step: 2, paid: 1, halves_after: 0 },
               progression: { kind: 'step', from_limit: 20, to_limit: 21, created_at: null },
               claims: [{ amount: 1, source: 'step', earned_at: 'x', claimed_at: null }]
            })
         )
      ).toEqual(['grace: +$1 (half of $2) (waiting to be claimed)']);
      expect(earnedLines(loan({ grace: { would_step: 1, paid: 0, halves_after: 1 } }))).toEqual([
         'grace: nothing paid, half saved (half of $1)'
      ]);
   });
   it('earns nothing from a "none" progression on its own', () => {
      expect(earnedLines(loan({ progression: { kind: 'none', from_limit: 20, to_limit: 20, created_at: null } }))).toEqual([]);
   });
});

describe('admin limit history: why nothing', () => {
   it('says what the saved rows show, and "unknown" otherwise', () => {
      expect(whyNothingText(loan({ why_nothing: 'too_early' }))).toBe('nothing: under 48h');
      expect(whyNothingText(loan({ why_nothing: 'too_early', held_hours: 100 }))).toBe(
         'nothing: repaid before it counted (from Nov 17 22:26)'
      );
      expect(whyNothingText(loan({ why_nothing: 'late' }))).toBe('nothing: paid late');
      expect(whyNothingText(loan({ why_nothing: 'not_full_limit', amount: 10, limit_when_requested: 20 }))).toBe(
         'nothing: not the full limit ($10 of $20)'
      );
      expect(whyNothingText(loan({ why_nothing: 'paused' }))).toBe('held: growth paused');
      expect(whyNothingText(loan({ why_nothing: 'not_approved' }))).toBe('held: not approved');
      expect(whyNothingText(loan({ why_nothing: 'before_deploy' }), '2026-12-01T02:13:00Z')).toBe(
         'old system (repaid before Dec 1 09:13): any raise was not saved per loan'
      );
      expect(whyNothingText(loan({ why_nothing: 'unknown' }))).toBe('nothing: reason unknown');
      expect(whyNothingText(loan({ why_nothing: 'unknown', decided_none: true }))).toContain('reason not saved');
      expect(whyNothingText(loan({ why_nothing: 'not_repaid' }))).toBe('not repaid yet');
      expect(whyNothingText(loan())).toBeNull();
   });
   it('lists holds with how they ended', () => {
      expect(
         holdLines(
            loan({
               holds: [
                  { reason: 'paused', detail: null, result: 'applied', created_at: null, resolved_at: '2026-12-02T05:00:00Z' },
                  { reason: 'failed', detail: 'timeout', result: null, created_at: null, resolved_at: null }
               ]
            })
         )
      ).toEqual(['growth paused · resolved Dec 2 (applied)', 'an error (timeout) · still open']);
   });
});

describe('admin limit history: parsing and events', () => {
   it('drops rows without ids and keeps numbers as numbers', () => {
      const parsed = parseLimitHistory({
         now: { stored_limit: '18', effective_limit: 18, pending_claims: 0, earned_limit: 18, paused: false, deployed_at: null },
         loans: [
            { id: 'loan-a', amount: '15.000000', held_hours: 39.1, earned: true, claims: [{ amount: 1, source: 'step' }] },
            { amount: 5 }
         ],
         events: [
            {
               at: '2026-12-06T13:22:00Z',
               kind: 'credit_limit_raised_manual',
               amount: 1,
               from_limit: 15,
               to_limit: 16,
               note: 'paid early',
               by: 'teammate'
            },
            { at: 'x' }
         ]
      });
      expect(parsed?.now?.stored_limit).toBe(18);
      expect(parsed?.loans).toHaveLength(1);
      expect(parsed?.loans[0].amount).toBe(15);
      expect(parsed?.events).toHaveLength(1);
      expect(eventText(parsed!.events[0])).toBe('Raised by hand +$1 ($15 → $16) · paid early · by teammate');
      expect(parseLimitHistory(null)).toBeNull();
   });
   it('words a top set and a pace quest', () => {
      expect(
         eventText({
            at: null,
            kind: 'limit_ceiling_set',
            amount: null,
            from_limit: null,
            to_limit: null,
            note: 'top $25 (g2)',
            by: 'teammate'
         })
      ).toBe('Top set · top $25 (g2) · by teammate');
      expect(eventText({ at: null, kind: 'pace_chomp3', amount: 2, from_limit: 15, to_limit: 17, note: null, by: null })).toBe(
         'Pace quest chomp3 +$2 ($15 → $17)'
      );
   });
});

describe('admin pre-funding AI check', () => {
   it('parses verdicts and puts flagged checks first', () => {
      const rows = parseRiskVerdicts([
         {
            id: 'v1',
            stage: 'pre_fund',
            verdict: 'careful',
            rule_verdict: 'go',
            checks: [
               { key: 'account', title: 'Account', status: 'ok', lines: [] },
               { key: 'shared', title: 'Shared', status: 'watch', lines: ['same Wi-Fi'] },
               { key: 'mule', title: 'Mule', status: 'stop', lines: ['x'] },
               { key: 'odd', title: 'Odd', status: 'weird', lines: [1, 'y'] }
            ],
            ai: { verdict: 'careful', summary: 'Looks fine.', worries: ['one'], ask_on_call: ['two'] },
            created_at: '2026-12-05T01:00:00Z'
         },
         { stage: 'pre_call' }
      ]);
      expect(rows).toHaveLength(1);
      expect(rows[0].checks[3]).toEqual({ key: 'odd', title: 'Odd', status: 'none', lines: ['y'] });
      expect(sortedChecks(rows[0].checks).map((c) => c.status)).toEqual(['stop', 'watch', 'none', 'ok']);
      expect(rows[0].ai?.ask_on_call).toEqual(['two']);
      expect(parseRiskVerdicts({})).toEqual([]);
   });
});

describe('joinLines', () => {
   it('puts one full stop between lines, whether or not a line has its own', () => {
      expect(joinLines(['Who sent it is not checked.', 'Repaid early..', 'one more'])).toBe(
         'Who sent it is not checked. Repaid early. one more'
      );
      expect(joinLines([])).toBe('');
   });
});
