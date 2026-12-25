// The proof of income page for someone we can't lend to: a thank-you, the answer, and nothing to send, wherever
// their last send stands. The words follow their own loans (repaid / still owing / never borrowed / couldn't read).
// Made-up borrowers only.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import DocumentsPage from '@/app/documents/page';

import { CLOSED_WORDS, closedBody, closedKindOf } from '../../supabase/functions/_shared/closedWords';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Reply = { data: unknown; error: unknown };
const supa = vi.hoisted(() => {
   const state = {
      status: null as unknown,
      plan: { data: null, error: null } as Reply,
      user: { data: null, error: null } as Reply,
      loans: { data: [], error: null } as Reply
   };
   const query = (reply: () => Reply) => {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order', 'limit', 'is', 'in', 'not', 'maybeSingle', 'single']) q[m] = () => q;
      q.then = (res: (v: unknown) => unknown) => Promise.resolve(reply()).then(res);
      return q;
   };
   return {
      state,
      client: {
         auth: { getUser: () => Promise.resolve({ data: { user: { id: 'u-made-up' } } }) },
         rpc: (fn: string) =>
            Promise.resolve(
               fn === 'my_old_loan_plan' ? state.plan : { data: fn === 'get_my_income_document' ? state.status : null, error: null }
            ),
         from: (table: string) =>
            query(() => (table === 'users' ? state.user : table === 'loans' ? state.loans : { data: null, error: null }))
      }
   };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => false }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

const send = (stage: string, questions: unknown[] = []) => [
   {
      id: '00000000-0000-0000-0000-0000000000c1',
      stage,
      file_count: 6,
      sent_at: new Date(Date.now() - 120_000).toISOString(),
      decided_at: null,
      reason: null,
      questions
   }
];
const rejected = (retry: string | null = null) => ({ data: { loan_access_status: 'rejected', loan_access_retry_at: retry }, error: null });
const PAID = { loan_status: 'Lent', repayment_status: 'Paid', refunded_at: null, offplatform_settled_at: null };
const OPEN = { ...PAID, repayment_status: 'Unpaid' };

let container: HTMLDivElement;
let root: Root;
const open = async (url = '/documents', wait = 30) => {
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   await act(async () => root.render(h(QueryClientProvider, { client }, h(MemoryRouter, { initialEntries: [url] }, h(DocumentsPage)))));
   await act(async () => {
      await new Promise((r) => setTimeout(r, wait));
   });
   return container.textContent ?? '';
};
/** Nothing to send, answer or wait for. */
const nothingToDo = (text: string) => {
   expect(container.querySelectorAll('input, textarea').length).toBe(0);
   for (const words of [
      'reply by',
      'Team review',
      'Send another',
      'Send a different',
      'Send again',
      'How do you earn',
      'DOCS',
      'Skip for now'
   ])
      expect(text).not.toContain(words);
   for (const hard of ['rejected', 'declined', 'failed', 'gambling', 'Not approved'])
      expect(text.toLowerCase()).not.toContain(hard.toLowerCase());
};

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   supa.state.status = null;
   supa.state.user = { data: { loan_access_status: 'approved', loan_access_retry_at: null }, error: null };
   supa.state.loans = { data: [], error: null };
   supa.state.plan = { data: null, error: null };
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
});

describe('which words', () => {
   it('follows their loans', () => {
      expect(closedKindOf([], false)).toBe('applied');
      expect(closedKindOf([PAID], false)).toBe('repaid');
      expect(closedKindOf([PAID, OPEN], false)).toBe('owing');
      expect(closedKindOf([PAID, { ...OPEN, repayment_status: 'Partial' }], false)).toBe('owing');
      expect(closedKindOf([{ ...OPEN, refunded_at: '2026-12-01' }], false)).toBe('applied');
      expect(closedKindOf([{ ...OPEN, offplatform_settled_at: '2026-12-01' }], false)).toBe('applied');
      expect(closedKindOf([{ loan_status: 'Requested', repayment_status: 'Unpaid' }], false)).toBe('applied');
      expect(closedKindOf(null, false)).toBe('unknown');
   });
   it('an old loan still being paid off reads "Paid" in their loans: it is said, and an unread one is never "you owe nothing"', () => {
      expect(closedKindOf([PAID], true)).toBe('old_loan');
      expect(closedKindOf([{ ...PAID, refunded_at: '2026-12-01' }], true)).toBe('old_loan');
      expect(closedKindOf([PAID, OPEN], true)).toBe('owing');
      expect(closedKindOf([PAID], null)).toBe('unknown');
      expect(closedBody('old_loan')).toContain('old loan is still to be repaid');
      expect(closedBody('old_loan')).not.toMatch(/due date|owe us/);
   });
   it('only someone who owes nothing is told so, and nobody is told why or "maybe later"', () => {
      expect(closedBody('repaid')).toContain("You don't owe us anything");
      for (const kind of ['owing', 'applied', 'unknown'] as const) expect(closedBody(kind)).not.toContain("don't owe");
      expect(closedBody('owing')).toContain('Please repay your current loan');
      for (const { title, lines } of Object.values(CLOSED_WORDS))
         expect(`${title} ${lines.join(' ')}`).not.toMatch(/reject|declin|fail|gambl|later|right now|yet/i);
   });
});

describe('Documents page, turned down', () => {
   it('an old loan still being paid off: said, with no due date; paid off = the repaid words; unread = true for everyone', async () => {
      const plan = { owed: 9, paid: 1, left: 8, per_loan: 1, extra: 0 };
      supa.state.user = rejected();
      supa.state.loans = { data: [PAID], error: null };
      supa.state.plan = { data: { ...plan, status: 'active' }, error: null };
      const text = await open();
      expect(text).toContain('Your old loan is still to be repaid.');
      expect(text).not.toMatch(/due date|owe us anything/);
      nothingToDo(text);
      act(() => root.unmount());
      root = createRoot(container);
      supa.state.plan = { data: { ...plan, paid: 9, left: 0, status: 'done' }, error: null };
      expect(await open()).toContain(CLOSED_WORDS.repaid.title);
      act(() => root.unmount());
      root = createRoot(container);
      supa.state.plan = { data: null, error: { message: 'offline' } };
      expect(await open()).toContain(CLOSED_WORDS.unknown.title);
   });
   it('repaid, with a send in review and an open question: the closed card, nothing else', async () => {
      supa.state.user = rejected();
      supa.state.loans = { data: [PAID], error: null };
      supa.state.status = send('in_review', [{ id: 'q1', q: 'Could you send your bank statement?', kind: 'file' }]);
      const text = await open();
      expect(text).toContain(CLOSED_WORDS.repaid.title);
      expect(text).toContain("You don't owe us anything");
      expect(text).not.toContain('Could you send your bank statement?');
      nothingToDo(text);
   });

   it.each(['in_review', 'declined', 'resend', 'approved', 'checking'])('never borrowed, last send %s: the closed card', async (stage) => {
      supa.state.user = rejected();
      supa.state.status = send(stage);
      const text = await open();
      expect(text).toContain(CLOSED_WORDS.applied.title);
      nothingToDo(text);
   });

   it('nothing sent yet, or sent here by a card that asks for a payslip: no upload', async () => {
      supa.state.user = rejected();
      nothingToDo(await open('/documents?again=1&send=payslip'));
   });

   it('still owing: asked to repay, never told they owe nothing', async () => {
      supa.state.user = rejected();
      supa.state.loans = { data: [PAID, OPEN], error: null };
      const text = await open();
      expect(text).toContain('Please repay your current loan');
      expect(text).toContain('Repay my loan');
      expect(text).not.toContain("don't owe");
      nothingToDo(text);
   });

   it('loans could not be read: the careful words', async () => {
      supa.state.user = rejected();
      supa.state.loans = { data: null, error: { message: 'offline' } };
      const text = await open();
      expect(text).toContain('If you have a loan with us, please repay it');
      expect(text).not.toContain("don't owe");
   });

   it('closed only for now: the day they can ask again', async () => {
      supa.state.user = rejected(new Date(Date.now() + 20 * 864e5).toISOString());
      const text = await open();
      expect(text).toContain('You can ask again from');
      nothingToDo(text);
   });

   it('turned down by the read of what they just sent: the closed card follows "checking"', async () => {
      supa.state.status = send('checking');
      const before = await open();
      expect(before).not.toContain('Thank you for');
      supa.state.user = rejected();
      supa.state.status = send('declined');
      await act(async () => {
         await new Promise((r) => setTimeout(r, 4300));
      });
      const text = container.textContent ?? '';
      expect(text).toContain(CLOSED_WORDS.applied.title);
      nothingToDo(text);
   }, 10_000);
});

describe('Documents page, everyone else', () => {
   it('approved borrower, send in review: as before', async () => {
      supa.state.status = send('in_review');
      const text = await open();
      expect(text).toContain('The team is reviewing your document.');
      expect(text).toContain('Send another document');
   });
   it('their account could not be read: as before', async () => {
      supa.state.user = { data: null, error: { message: 'offline' } };
      expect(await open()).toContain('How do you earn?');
   });
});
