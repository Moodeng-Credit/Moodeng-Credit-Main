// @vitest-environment jsdom
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CallFollowupsPanel from '@/app/admin/CallFollowupsPanel';
import type { BookLoan } from '@/app/admin/collect/lateBook';
import ProofRequestComposer from '@/app/admin/ProofRequestComposer';
import { stillOwes } from '@/app/admin/stillOwes';

// Asking for papers from somebody who still owes us (George 2026-12-28). Made-up people and loans.
const api = vi.hoisted(() => ({
   agentProofPicks: vi.fn(),
   createProofRequest: vi.fn(),
   getCallFollowups: vi.fn(),
   openProofLinks: vi.fn(),
   resendProofRequest: vi.fn()
}));
vi.mock('@/app/admin/adminSupabase', () => api);
const db = vi.hoisted(() => ({ answer: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => {
      const query: Record<string, unknown> = { limit: () => db.answer() };
      for (const step of ['select', 'eq', 'in']) query[step] = () => query;
      return { from: () => query };
   }
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const DAY = 86_400_000;
const loan = (over: Partial<BookLoan> = {}): BookLoan => ({
   id: 'l1',
   borrower_user_id: 'u1',
   loan_status: 'Lent',
   repayment_status: 'Unpaid',
   total_repayment_amount: 27.5,
   repaid_amount: 0,
   due_date: '2027-01-02T00:00:00+00:00',
   ...over
});
const NOW = Date.parse('2026-12-28T06:00:00Z');

describe('the words', () => {
   it('one loan, before, on and after its due day', () => {
      expect(stillOwes([loan()], NOW)?.words).toBe('Still owes $27.50, due Jan 2');
      expect(stillOwes([loan()], Date.parse('2027-01-02T06:00:00Z'))?.words).toBe('Still owes $27.50, due today');
      expect(stillOwes([loan()], Date.parse('2027-01-03T06:00:00Z'))?.words).toBe('Still owes $27.50, 1 day late');
      expect(stillOwes([loan()], Date.parse('2027-01-07T06:00:00Z'))?.words).toBe('Still owes $27.50, 5 days late');
   });
   it('only what is left counts, and two loans are added up', () => {
      expect(stillOwes([loan({ repayment_status: 'Partial', repaid_amount: 7.5 })], NOW)?.words).toBe('Still owes $20, due Jan 2');
      expect(stillOwes([loan({ id: 'l2', due_date: '2027-01-20T00:00:00+00:00' }), loan()], NOW)?.words).toBe(
         'Still owes $55 on 2 loans, the first is due Jan 2'
      );
   });
   it('no due date: only the money', () => expect(stillOwes([loan({ due_date: null })], NOW)?.words).toBe('Still owes $27.50'));
   it('paid, closed, or only asked for: nothing', () => {
      expect(stillOwes([], NOW)).toBeNull();
      expect(
         stillOwes(
            [
               loan({ repayment_status: 'Paid', repaid_amount: 27.5 }),
               loan({ loan_status: 'Requested' }),
               loan({ refunded_at: '2026-12-20T00:00:00Z' })
            ],
            NOW
         )
      ).toBeNull();
   });
});

describe('the two boxes that ask for papers', () => {
   let root: Root;
   let host: HTMLElement;
   beforeEach(() => {
      host = document.body.appendChild(document.createElement('div'));
      root = createRoot(host);
      vi.resetAllMocks();
      api.openProofLinks.mockResolvedValue([]);
      api.createProofRequest.mockResolvedValue({ id: 'r1', token: 'made-up-token' });
      api.getCallFollowups.mockResolvedValue({
         ai: true,
         unknownSkips: [],
         suggestions: [{ ask: true, from: 'always', why: 'Every time', item: { id: 'bank', kind: 'proof', label: 'Bank statement' } }]
      });
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      host.remove();
   });
   const nothing = () => {};
   const askForProof = () =>
      act(async () => root.render(createElement(ProofRequestComposer, { userId: 'u1', name: 'Ana', onClose: nothing })));
   const afterCall = () =>
      act(async () =>
         root.render(
            createElement(CallFollowupsPanel, {
               userId: 'u1',
               name: 'Ana',
               firstName: 'Ana',
               notes: '',
               redFlags: '',
               onBack: nothing,
               onFinish: nothing
            })
         )
      );
   const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(name));
   const press = (name: string) => {
      const found = button(name);
      if (!found) throw new Error(`no button "${name}"`);
      return act(async () => found.click());
   };
   const open = { data: [loan({ due_date: new Date(Date.now() - 4 * DAY).toISOString() })], error: null };

   it('they owe us: red line on top, and it can still be sent', async () => {
      db.answer.mockResolvedValue(open);
      await askForProof();
      expect(host.querySelector('[role="alert"]')?.textContent).toContain('Still owes $27.50');
      await press('Proof you work at your company');
      expect(button('link anyway, for 1 thing')?.disabled).toBe(false);
      await press('link anyway, for 1 thing');
      expect(api.createProofRequest).toHaveBeenCalledTimes(1);
   });
   it('the box after a call says it too', async () => {
      db.answer.mockResolvedValue(open);
      await afterCall();
      expect(host.querySelector('[role="alert"]')?.textContent).toContain('Still owes $27.50');
      expect(button('Send to them anyway (1)')?.disabled).toBe(false);
   });
   it('they owe nothing: no red line, the same buttons as before', async () => {
      db.answer.mockResolvedValue({ data: [], error: null });
      await askForProof();
      expect(host.querySelector('[role="alert"]')).toBeNull();
      await press('Proof you work at your company');
      expect(button('Make the link for 1 thing')?.disabled).toBe(false);
      await afterCall();
      expect(host.querySelector('[role="alert"]')).toBeNull();
      expect(button('Send to them (1)')?.disabled).toBe(false);
   });
   it('nothing goes out before we have looked', async () => {
      db.answer.mockReturnValue(new Promise(() => {}));
      await askForProof();
      await press('Proof you work at your company');
      expect(button('Checking if they still owe us')?.disabled).toBe(true);
      await afterCall();
      expect(button('Send to them (1)')?.disabled).toBe(true);
   });
   it('their loans can not be read: it says so, never "owes nothing"', async () => {
      db.answer.mockResolvedValue({ data: null, error: { message: 'down' } });
      await askForProof();
      expect(host.querySelector('[role="alert"]')?.textContent).toContain('We could not check if they still owe us');
   });
});
