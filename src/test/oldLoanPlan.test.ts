import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { newLoanLine, type OldLoanPlanRow, planState, planTotals } from '@/app/admin/oldLoanPlans';
import type { LocaleCode } from '@/i18n/translations';
import { fixedRepayment, maximumRepayment } from '@/lib/loanPricing';
import { oldLoanSample, oldLoanSplitLine, oldLoanWords, parseOldLoanPlan, withOldLoanExtra } from '@/lib/oldLoanPlan';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: (...a: unknown[]) => rpc(...a) }) }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
const { default: OldLoanPlansSection } = await import('@/app/admin/OldLoanPlansSection');
const { default: OldLoanCard } = await import('@/views/dashboard-v2/components/OldLoanCard');

const LOCALES: LocaleCode[] = ['en', 'fil', 'id', 'th', 'vi'];
const offered = { status: 'offered', owed: 16.5, paid: 0, left: 16.5, per_loan: 1, extra: 0 };
// Made-up people.
const row = (more: Partial<OldLoanPlanRow> = {}): OldLoanPlanRow => ({
   id: 'p1',
   user_id: 'u1',
   name: 'Test Person',
   username: 'test.person',
   status: 'offered',
   owed: 16.5,
   paid: 0,
   left: 16.5,
   per_loan: 1,
   offered_at: '2026-12-24T03:00:00Z',
   started_at: null,
   started_via: null,
   blocked: false,
   old_loan: { id: 'l1', tracking_id: 'T1', amount: 15, total: 16.5, due_date: '2026-12-28T00:00:00Z', vault: true },
   loans: [],
   ...more
});

describe('what they pay back', () => {
   it('is $1 more than the 10%, and never more on a loan in 2 parts', () => {
      expect(withOldLoanExtra(fixedRepayment(15), 1, false)).toBe(17.5);
      expect(withOldLoanExtra(fixedRepayment(13), 1, false)).toBe(15.3);
      expect(withOldLoanExtra(fixedRepayment(15), 0.5, false)).toBe(17);
      expect(withOldLoanExtra(fixedRepayment(100, { split: true }), 1, true)).toBe(107.5);
      expect(withOldLoanExtra(fixedRepayment(15), 0, false)).toBe(16.5);
      expect(withOldLoanExtra(null, 1, false)).toBeNull();
   });

   it('passes the form’s 20% ceiling once the extra is allowed for, also on the smallest loans', () => {
      for (const amount of [5, 10, 15, 25, 60]) {
         const total = withOldLoanExtra(fixedRepayment(amount), 1, false) ?? 0;
         expect(total).toBeLessThanOrEqual((maximumRepayment(amount, null) ?? 0) + 1);
      }
   });
});

describe('the server’s answer', () => {
   it('reads a plan and drops anything else', () => {
      expect(parseOldLoanPlan({ ...offered, status: 'active', paid: '1', left: '15.5', extra: 1 })).toEqual({
         status: 'active',
         owed: 16.5,
         paid: 1,
         left: 15.5,
         perLoan: 1,
         extra: 1
      });
      for (const bad of [null, undefined, 'x', {}, { ...offered, status: 'cancelled' }, { ...offered, left: null }]) expect(parseOldLoanPlan(bad)).toBeNull();
   });
});

describe('the words', () => {
   it('say the amounts in every language and never name the scammer', () => {
      for (const locale of LOCALES) {
         const words = oldLoanWords(locale, oldLoanSample('offered'));
         expect(words.body, locale).toContain('$16.50');
         expect(words.body, locale).toContain('$1');
         expect(words.example, locale).toContain('$15');
         expect(words.example, locale).toContain('$17.50');
         expect(oldLoanWords(locale, oldLoanSample('active')).left, locale).toContain('$12.50');
         expect(oldLoanSplitLine(locale, 17.5, 1), locale).toMatch(/\$16\.50.*\$1/);
         expect(JSON.stringify(words)).not.toMatch(/mahjid|scam|forgiv/i);
      }
   });
});

describe('the admin list', () => {
   it('adds up what was closed and what came back', () => {
      const rows = [row(), row({ id: 'p2', status: 'active', paid: 1, left: 15.5 }), row({ id: 'p3', status: 'done', owed: 11, paid: 11, left: 0 })];
      expect(planTotals(rows)).toEqual({ people: 2, waiting: 1, closed: 27.5, paid: 12, left: 15.5 });
      expect(planState(rows[1]).text).toBe('$15.50 of $16.50 left, $1 a loan');
      expect(newLoanLine({ loan_id: 'n', amount: 15, total: 17.5, extra: 1, due_date: '2027-01-24T00:00:00Z', funded: true, paid: false })).toBe(
         'New loan $15 → $17.50 ($1 for the old one), due 24 Jan: open'
      );
   });
});

describe('on screen', () => {
   let box: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      rpc.mockReset();
      box = document.createElement('div');
      document.body.append(box);
      root = createRoot(box);
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
   });
   const press = async (text: string) => {
      const button = [...box.querySelectorAll('button')].find((b) => b.textContent === text);
      expect(button, text).toBeTruthy();
      await act(async () => button?.click());
   };

   it('admin: "They said yes" says what it costs before it closes the loan', async () => {
      rpc.mockImplementation((fn: string) => Promise.resolve({ data: fn === 'admin_old_loan_plans' ? [row()] : null, error: null }));
      await act(async () => root.render(createElement(MemoryRouter, null, createElement(OldLoanPlansSection))));
      await press('They said yes');
      expect(box.textContent).toContain('You then pay the vault $16.50');
      expect(rpc).not.toHaveBeenCalledWith('admin_old_loan_plan_set', expect.anything());
      await press('Yes, close the old loan');
      expect(rpc).toHaveBeenCalledWith('admin_old_loan_plan_set', { p_plan: 'p1', p_action: 'start' });
   });

   it('admin: no undo once a new loan carries the extra', async () => {
      const loans = [{ loan_id: 'n', amount: 15, total: 17.5, extra: 1, due_date: null, funded: true, paid: false }];
      rpc.mockResolvedValue({ data: [row({ status: 'active', loans })], error: null });
      await act(async () => root.render(createElement(MemoryRouter, null, createElement(OldLoanPlansSection))));
      expect([...box.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Offer it']);
   });

   const card = (onStarted: () => void) =>
      createElement(
         QueryClientProvider,
         { client: new QueryClient() },
         createElement(OldLoanCard, { plan: oldLoanSample('offered'), locale: 'en' as LocaleCode, onStarted })
      );

   it('borrower: one button, and their yes starts it', async () => {
      const onStarted = vi.fn();
      rpc.mockResolvedValue({ data: { ...offered, status: 'active', extra: 1 }, error: null });
      await act(async () => root.render(card(onStarted)));
      expect(box.querySelectorAll('button')).toHaveLength(1);
      await press('OK, close it');
      expect(rpc).toHaveBeenCalledWith('accept_old_loan_plan');
      expect(onStarted).toHaveBeenCalledOnce();
   });

   it('borrower: a failed yes says so and changes nothing', async () => {
      const onStarted = vi.fn();
      rpc.mockResolvedValue({ data: null, error: { message: 'no' } });
      await act(async () => root.render(card(onStarted)));
      await press('OK, close it');
      expect(box.querySelector('[role=alert]')?.textContent).toBe('That did not work. Try again.');
      expect(onStarted).not.toHaveBeenCalled();
   });
});
