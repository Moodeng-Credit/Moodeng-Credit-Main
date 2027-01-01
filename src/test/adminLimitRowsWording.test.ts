import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { baseLessonsText } from '@/app/admin/user/BaseLessonsRow';
import LimitGrowthRow from '@/app/admin/user/LimitGrowthRow';
import { earnedLines, eventText, type HistoryLoan } from '@/app/admin/user/limitHistoryModel';
import { type AdminStatement, statementText } from '@/app/admin/user/StatementsRow';

// Plain wording of the limit rows on /admin/user/:id: each says only what its data shows. Made-up numbers.
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc: async () => ({ data: null, error: null }) })
}));

const statement = (over: Partial<AdminStatement> = {}): AdminStatement => ({
   id: 's1',
   context: 'registration',
   status: 'complete',
   source_app: null,
   route: null,
   alternative: null,
   files: [],
   income_in_php: 12_000,
   date_from: '2026-11-01',
   date_to: '2026-11-30',
   days_covered: 30,
   bet_total_php: 0,
   bet_days: 0,
   bet_names: [],
   lender_out_php: 0,
   lender_names: [],
   holder_match: null,
   holder_said_mine: false,
   unlock: null,
   problems: [],
   loan_id: null,
   submitted_at: '2026-12-01T03:00:00Z',
   created_at: '2026-12-01T03:00:00Z',
   ...over
});

describe('limit rows on the person page', () => {
   it('limit growth: only says whether WE paused it, never that it grows', () => {
      const html = (paused: boolean) => renderToStaticMarkup(createElement(LimitGrowthRow, { userId: 'u1', paused }));
      expect(html(false)).toContain('Not paused by us');
      expect(html(false)).not.toContain('Growing normally');
      expect(html(true)).toContain('Paused by us');
   });
   it('statements: money not read is never ₱0, and a long file says not every page was read', () => {
      expect(statementText(statement())).toContain('₱12,000 in');
      expect(statementText(statement())).not.toContain('not all pages read');
      // Photos that nobody could check for gambling never read "betting ₱0".
      const photo = (ok: boolean) => statementText(statement({ files: [{ path: 'u/1.jpg', mime: 'image/jpeg', gambling: { ok } }] }));
      expect(photo(true)).toContain('betting ₱0');
      expect(photo(false)).not.toContain('betting ₱0');
      expect(photo(false)).toContain('the photo couldn’t be checked for gambling');
      const unread = statementText(statement({ income_in_php: null, page_capped: true }));
      expect(unread).toContain('money in, betting and other lenders: not read yet');
      expect(unread).toContain('not all pages read');
      expect(unread).not.toContain('₱0');
      expect(statementText(statement({ income_in_php: 0 }))).toContain('₱0 in');
      expect(statementText(statement({ status: 'no_statement' }))).toMatch(/no statement \(nothing sent instead\)$/);
   });
   it('base lessons: reminders and cash-out ticks are not skipped lessons', () => {
      const text = baseLessonsText({ attempts: 4, lesson_wrong_answers: 2, abandoned: { lesson: 1, basket: 1, repay_reminder: 3, cashout_tick: 2 } });
      expect(text).toContain('skipped: basket ×1');
      expect(text).not.toMatch(/repay_reminder|cashout_tick/);
      expect(text).toContain('2 wrong in the lesson');
   });
   it('limit history: a +$1 from the bakery is the bakery game, not the old sure path', () => {
      const event = { at: null, kind: 'sure_bump', amount: 1, from_limit: null, to_limit: null, note: 'bakery', by: null };
      expect(eventText(event)).toBe('Bakery game +$1');
      // Only banked: not shown as a raise.
      expect(eventText({ ...event, kind: 'sure_banked' })).toBe('Bakery game banked +$1');
      expect(eventText({ ...event, note: 'repaid' })).toBe('Sure path bump +$1 · repaid');
      const loan = { claims: [], progression: null, grace: null, spins: [], extras: [], team: [], pace: [] } as unknown as HistoryLoan;
      const sure = [{ kind: 'bump', reason: 'bakery', amount: 1, created_at: null }];
      expect(earnedLines({ ...loan, sure })).toEqual(['bakery game +$1']);
      expect(earnedLines({ ...loan, sure: [{ ...sure[0], kind: 'banked' }] })).toEqual(['bakery game banked +$1']);
      expect(earnedLines({ ...loan, sure: [{ ...sure[0], reason: 'repaid' }] })).toEqual(['sure path: bump +$1 · repaid']);
   });
});
