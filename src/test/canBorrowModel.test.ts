import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { CanBorrowView } from '@/app/admin/user/CanBorrowCard';
import {
   type CanBorrow,
   canBorrowHeadline,
   type CanBorrowReason,
   heldText,
   parseCanBorrow,
   raiseText,
   whyText
} from '@/app/admin/user/canBorrowModel';

// "Can borrow now" on /admin/user/:id (public.admin_can_borrow_now). Made-up people and amounts.
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({}) }));

const NOW = Date.parse('2026-12-15T05:00:00Z');
const early = (repaid: string) => ({ loan_id: repaid, repaid_at: repaid, leaves_window_at: repaid });

type Over = Partial<Omit<CanBorrow, 'raise' | 'pace'>> & { raise?: Partial<CanBorrow['raise']>; pace?: Partial<CanBorrow['pace']> };
const person = ({ raise, pace, ...over }: Over = {}): CanBorrow => ({
   can_borrow_now: 20,
   limit: 20,
   usable_limit: 20,
   in_use: 0,
   open_loans: 0,
   open_requests: 0,
   max_open_loans: 3,
   can_request: true,
   main_reason: 'none',
   reasons: [],
   would_be_held: null,
   cap: null,
   overdue_since: null,
   account_status: 'active',
   access_status: 'approved',
   loan_flow: 'open',
   changes_at: null,
   changes_to: null,
   ...over,
   pace: { level: 0, window_days: 30, early_repayments: [], ends_at: null, ...pace },
   raise: {
      blocked: false,
      frozen: false,
      reasons: [],
      proof_state: 'ok',
      proof_missing: [],
      history_days: null,
      month_cap: 3,
      month_used: 1,
      month_left: 2,
      month_frees_at: null,
      ceiling: 35,
      waiting_usd: 0,
      ...raise
   }
});
const why = (over: Over) => whyText(person(over), NOW);
const raise = (over: Partial<CanBorrow['raise']>) => raiseText(person({ raise: over }), NOW);

describe('the first line', () => {
   it('what they can borrow, and the limit beside it', () => {
      expect(canBorrowHeadline(person({ can_borrow_now: 19 }))).toEqual({ big: 'Can borrow now $19', side: 'limit $20' });
      expect(canBorrowHeadline(person({ can_borrow_now: 0, limit: 25 }))).toEqual({ big: 'Can borrow now $0', side: 'limit $25' });
   });
   it('someone not approved never looks as if they had a limit', () => {
      for (const access_status of ['none', 'pending', null]) {
         const c = person({ access_status, can_borrow_now: 0, limit: 15, main_reason: 'not_verified' });
         expect(canBorrowHeadline(c)).toEqual({ big: 'Nothing yet, not approved', side: null });
         expect(raiseText(c, NOW)).toBeNull();
         expect(renderToStaticMarkup(createElement(CanBorrowView, { data: c, now: NOW }))).not.toContain('$');
      }
      expect(canBorrowHeadline(person({ access_status: 'rejected', main_reason: 'rejected' })).big).toBe('Nothing, rejected');
   });
});

describe('why, and when it changes', () => {
   it('repaid early: how often, and when the limit is back', () => {
      const pace = { level: 2, early_repayments: [early('2026-12-10T03:00:00Z'), early('2026-12-15T03:00:00Z')] };
      const held: Over = { main_reason: 'pace', can_borrow_now: 19, usable_limit: 19, pace };
      expect(why({ ...held, changes_at: '2027-01-14T05:06:52Z', changes_to: 20 })).toBe(
         'They repaid early 2 times in 30 days, so it stays near their last loan. Goes back to $20 around Jan 14 if they do not borrow again.'
      );
      expect(why({ ...held, pace: { ...pace, early_repayments: [early('2026-12-15T03:00:00Z')] } })).toContain('early 1 time in 30 days');
      expect(why(held)).toContain('No date yet.');
   });
   it('an open loan, a request, and both', () => {
      const open: Over = { main_reason: 'open_loan', in_use: 25, limit: 25, open_loans: 1 };
      expect(why(open)).toBe('Their open loan uses $25. It frees up when they repay.');
      expect(why({ ...open, open_loans: 2 })).toBe('Their 2 open loans use $25. It frees up when they repay.');
      expect(why({ ...open, open_requests: 1 })).toBe('Their open request uses $25. It frees up when it is removed, or after 7 days.');
      expect(why({ ...open, open_loans: 2, open_requests: 1 })).toContain('open loans and requests use $25');
   });
   it('an open loan that does not explain the number by itself: the pace is said too', () => {
      expect(why({ main_reason: 'open_loan', in_use: 25, limit: 35, usable_limit: 25, open_loans: 1 })).toContain(
         'They are also held at $25 because they repaid early.'
      );
      expect(why({ main_reason: 'open_loan', in_use: 25, limit: 25, usable_limit: 15, open_loans: 1 })).not.toContain('also held');
   });
   it('late: since when, in Bangkok days', () => {
      expect(why({ main_reason: 'overdue', overdue_since: '2026-12-08T17:30:00Z' })).toBe(
         'Late since Dec 9. The app locks them to Repay until they pay.'
      );
      // The year only when it is far away.
      expect(why({ main_reason: 'overdue', overdue_since: '2026-01-05T17:30:00Z' })).toContain('since Jan 6, 2026.');
   });
   it('not approved: a request can go in only when nothing refuses it', () => {
      const none: Over = { main_reason: 'not_approved', access_status: 'none' };
      expect(why(none)).toBe('Not approved yet. A request can go in and waits for the call.');
      const refused = { code: 'contact_lines' as const, enforced_by: 'database' as const, amount: null, until: null };
      expect(why({ ...none, can_request: false, reasons: [refused] })).toBe(
         'Not approved yet. A request cannot go in: their chat apps are not connected.'
      );
      expect(why({ ...none, can_request: false, loan_flow: 'call' })).toContain('cannot go in before that');
   });
   it('every reason has its own plain sentence', () => {
      const codes: CanBorrowReason[] = [
         'banned', 'blocked', 'rejected', 'requests_blocked', 'overdue', 'not_verified', 'not_approved', 'lender_role',
         'id_country', 'contact_lines', 'delete_cooldown', 'open_loan_limit', 'open_loan', 'indonesia_first_loan', 'pace', 'none'
      ]; // prettier-ignore
      const texts = codes.map((main_reason) => why({ main_reason }));
      expect(new Set(texts).size).toBe(codes.length);
      for (const text of texts) expect(text).not.toMatch(/_|—|null|undefined|NaN|\$\?/);
      expect(why({ main_reason: 'requests_blocked' })).toBe('Stopped by the team. No date.');
      expect(why({ main_reason: 'something_new' as CanBorrowReason })).toContain('does not know yet');
   });
});

describe('a request that would wait for the team', () => {
   it('over a hard cap, before the call, after a missed call; never for a soft cap or when not approved', () => {
      expect(heldText(person({ would_be_held: 'over_cap', cap: { usd: 15, soft: false, left: 15 } }))).toBe(
         'A request over $15 waits for the team (cap $15).'
      );
      expect(heldText(person({ would_be_held: 'over_cap', cap: { usd: 15, soft: false, left: 0 } }))).toBe(
         'Any request waits for the team (cap $15).'
      );
      expect(heldText(person({ would_be_held: 'awaiting_call' }))).toContain('first call');
      expect(heldText(person({ would_be_held: 'no_show' }))).toContain('missed their call');
      expect(heldText(person({ cap: { usd: 15, soft: true, left: 15 } }))).toBeNull();
      expect(heldText(person({ main_reason: 'not_approved', would_be_held: 'awaiting_call' }))).toBeNull();
   });
});

describe('raises', () => {
   it('what is missing, and when the month opens again', () => {
      expect(
         raise({
            blocked: true,
            reasons: ['month_used', 'proof_missing'],
            proof_state: 'send',
            proof_missing: ['history', 'bill'],
            history_days: 17,
            month_left: 0,
            month_frees_at: '2027-01-09T06:05:19Z'
         })
      ).toBe(
         "Limit can't grow yet: we still need a month of money history (17 days so far) and a bill; they used this month's raises, opens again Jan 9."
      );
      expect(raise({ blocked: true, reasons: ['proof_missing'], proof_state: 'send', proof_missing: ['income', 'history', 'bill'] })).toBe(
         "Limit can't grow yet: we still need proof of income, a month of money history and a bill."
      );
      expect(raise({ blocked: true, reasons: ['proof_missing'], proof_state: 'checking', proof_missing: ['bill'] })).toContain(
         'still reading what they sent'
      );
   });
   it('at the top, paused, late, tier 1', () => {
      expect(raise({ blocked: true, reasons: ['at_ceiling'] })).toBe("Limit can't grow yet: it is at its top ($35).");
      expect(raise({ blocked: true, reasons: ['paused', 'overdue'] })).toBe("Limit can't grow yet: we paused it; they are late.");
      expect(raise({ blocked: true, frozen: true, reasons: ['no_tier', 'at_ceiling'] })).toBe(
         "Limit can't grow yet: tier 1 does not grow."
      );
   });
   it('a reason this page does not know: still a whole sentence', () => {
      expect(raise({ blocked: true, reasons: ['something_new' as never] })).toBe("Limit can't grow yet.");
   });
   it('nothing in the way: how much is left; members on the old steps have no month', () => {
      expect(raise({})).toBe('Limit can grow by up to $2 more this month (top $35).');
      expect(raise({ waiting_usd: 1 })).toContain('$1 they already earned is waiting.');
      expect(raise({ reasons: ['no_tier'], month_cap: null, month_left: null })).toBe(
         'Limit can grow by the old steps, with no monthly limit.'
      );
   });
});

describe('the card', () => {
   it('reads the answer, and shows nothing without one', () => {
      expect(parseCanBorrow(null)).toBeNull();
      expect(parseCanBorrow({})).toBeNull();
      expect(parseCanBorrow(person())?.limit).toBe(20);
   });
   it('puts the number first, then why, then raises', () => {
      const html = renderToStaticMarkup(
         createElement(CanBorrowView, {
            data: person({ main_reason: 'open_loan', can_borrow_now: 8, in_use: 12, open_loans: 1 }),
            now: NOW
         })
      );
      const at = ['Can borrow now $8', 'limit $20', 'Their open loan uses $12', 'Limit can grow'].map((text) => html.indexOf(text));
      expect(at.every((i) => i >= 0)).toBe(true);
      expect([...at].sort((a, b) => a - b)).toEqual(at);
   });
});
