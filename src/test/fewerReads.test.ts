import { act, createElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useMissingContactLines } from '@/hooks/useMissingContactLines';

import { useDefaultedBorrowerSupport } from '@/hooks/useDefaultedBorrowerSupport';

import { overdueFromMyLoans } from '@/lib/defaultedBorrowerSupport';
import { resetFocusRefresh, takeFocusRefresh } from '@/lib/focusRefresh';
import { KEEP_EQUAL_MS, keepRecentEqual } from '@/store/keepRecentEqual';
import loanReducer, { getUserLoans, mapSupabaseLoanToLoan } from '@/store/slices/loanSlice';
import type { Loan } from '@/types/loanTypes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const db = vi.hoisted(() => ({
   loanReads: [] as Array<(answer: { data: unknown[] | null; error: { message: string } | null }) => void>,
   discountReads: 0,
   switchReads: [] as Array<(answer: { data: boolean | null; error: { message: string } | null }) => void>
}));
vi.mock('@/lib/supabase/client', () => {
   const query = {
      select: () => query,
      eq: () => query,
      neq: () => new Promise((resolve) => db.loanReads.push(resolve))
   };
   const client = { from: () => query, rpc: () => new Promise((resolve) => db.switchReads.push(resolve)) };
   return { isSupabaseBrowserConfigured: () => true, getSupabaseBrowserClient: () => client };
});
vi.mock('@/lib/myLoanFeeDiscounts', () => ({
   fetchMyLoanFeeDiscounts: async () => {
      db.discountReads += 1;
      return [];
   },
   withMyFeeDiscounts: async (_client: unknown, rows: unknown[], discounts: Promise<unknown[]>) => {
      await discounts;
      return rows;
   }
}));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
   db.loanReads = [];
   db.discountReads = 0;
   db.switchReads = [];
   host = document.createElement('div');
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   vi.useRealTimers();
});

describe('overdue check: one read for everyone asking at the same moment', () => {
   const seen: Record<string, ReturnType<typeof useDefaultedBorrowerSupport>> = {};
   const Ask = ({ name, userId, refreshKey }: { name: string; userId: string; refreshKey: number }) => {
      seen[name] = useDefaultedBorrowerSupport(userId, refreshKey);
      return null;
   };
   const show = (asks: Array<[string, string, number]>) =>
      act(async () => root.render(asks.map(([name, userId, refreshKey]) => createElement(Ask, { key: name, name, userId, refreshKey }))));

   it('shares the read, and asks for the discounts without waiting for the loans', async () => {
      await show([
         ['shell', 'u1', 1],
         ['page', 'u1', 1]
      ]);
      expect(db.loanReads).toHaveLength(1);
      expect(db.discountReads).toBe(1);
      expect(seen.page.checked).toBe(false);
      await act(async () => db.loanReads[0]({ data: [], error: null }));
      expect(seen.shell).toEqual(seen.page);
      expect(seen.page).toMatchObject({ checked: true, isLoading: false, error: null });
   });

   it('a refresh after a payment, or another person, never gets a read from before it', async () => {
      await show([['page', 'u1', 1]]);
      await show([['page', 'u1', 2]]);
      expect(db.loanReads).toHaveLength(2);
      await show([['page', 'u2', 2]]);
      expect(db.loanReads).toHaveLength(3);
   });

   it('an error reaches everyone, blocks nobody, and the next check asks again', async () => {
      await show([
         ['shell', 'u1', 1],
         ['page', 'u1', 1]
      ]);
      await act(async () => db.loanReads[0]({ data: null, error: { message: 'offline' } }));
      for (const name of ['shell', 'page']) {
         expect(seen[name]).toMatchObject({ checked: true, isLoading: false, error: 'offline', support: { count: 0 } });
      }
      await show([
         ['shell', 'u1', 1],
         ['page', 'u1', 1],
         ['later', 'u1', 1]
      ]);
      expect(db.loanReads).toHaveLength(2);
   });
});

describe('overdue check: a loans read that brings nothing new asks nothing', () => {
   type Row = Record<string, unknown>;
   const row = (over: Row = {}): Row => ({
      id: 'l1',
      borrower_user_id: 'u1',
      loan_status: 'Lent',
      repayment_status: 'Unpaid',
      repaid_amount: 5,
      total_repayment_amount: 22,
      due_date: '2026-06-10T00:00:00Z',
      due_timezone: 'Asia/Manila',
      ...over
   });
   const late = row({ due_date: '2026-05-01T00:00:00Z' });
   let state: ReturnType<typeof loanReducer>;
   let seen: ReturnType<typeof useDefaultedBorrowerSupport>;
   let draws = 0;
   const readStore = () => overdueFromMyLoans(state, 'u1');
   const Ask = ({ refreshKey, userId = 'u1' }: { refreshKey: number | null; userId?: string | null }) => {
      draws += 1;
      seen = useDefaultedBorrowerSupport(userId, refreshKey, readStore);
      return null;
   };
   const draw = () => act(async () => root.render(createElement(Ask, { refreshKey: state.userLoansFetchedAt })));
   const loansRead = async (rows: Row[], userId = 'u1') => {
      vi.advanceTimersByTime(6_000);
      state = loanReducer(
         state,
         getUserLoans.fulfilled(
            rows.map((r) => mapSupabaseLoanToLoan(r as never)),
            'r',
            { userId }
         )
      );
      await draw();
   };
   const answer = (rows: Row[] | null) =>
      act(async () => db.loanReads[db.loanReads.length - 1]({ data: rows, error: rows ? null : { message: 'offline' } }));
   /** The page is open and the first check has answered with these loans. */
   const start = async (rows: Row[] | null) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime('2026-06-10T04:00:00Z');
      state = loanReducer(undefined, { type: 'start' });
      await draw();
      await answer(rows);
      expect(db.loanReads).toHaveLength(1);
   };

   it.each([
      ['no loan', []],
      ['a loan due today', [row()]],
      ['a late loan', [late]],
      ['a loan with a discount', [row({ fee_discount_amount: 2, fee_discount_state: 'attached' })]],
      ['two loans in another order', [row({ id: 'l2', total_repayment_amount: '33.10' }), late, row({ total_repayment_amount: 10.2 })]]
   ])('%s: the answer stays, without a "checking" in between', async (_label, rows) => {
      await start([...rows].reverse());
      const before = seen;
      const drawsBefore = draws;
      for (let reads = 0; reads < 3; reads++) await loansRead([...rows, { ...late, id: 'lent-by-me', borrower_user_id: 'u2' }]);
      expect(db.loanReads).toHaveLength(1);
      expect(seen).toEqual(before);
      expect(draws).toBe(drawsBefore + 3);
   });

   it.each([
      ['paid in full', [late], [{ ...late, repayment_status: 'Paid', repaid_amount: 22 }]],
      ['paid in part', [late], [{ ...late, repayment_status: 'Partial', repaid_amount: 10 }]],
      ['a new due day', [late], [{ ...late, due_date: '2026-07-01T00:00:00Z' }]],
      [
         'another time zone, where the day is over',
         [row()],
         [row({ due_timezone: 'Pacific/Kiritimati', due_date: '2026-06-09T00:00:00Z' })]
      ],
      ['a discount that came or went', [late], [{ ...late, fee_discount_amount: 2, fee_discount_state: 'attached' }]],
      ['another total', [late], [{ ...late, total_repayment_amount: 24 }]],
      ['just funded', [], [row()]]
   ])('%s: asked at once', async (_label, before, after) => {
      await start(before);
      await loansRead(after);
      expect(db.loanReads).toHaveLength(2);
      await answer(after);
      await loansRead(after);
      expect(db.loanReads).toHaveLength(2);
   });

   it('the due day ends while the page is open: asked with the next loans read', async () => {
      await start([row()]);
      await loansRead([row()]);
      expect(db.loanReads).toHaveLength(1);
      vi.setSystemTime('2026-06-10T16:00:01Z');
      await loansRead([row()]);
      expect(db.loanReads).toHaveLength(2);
      await answer([row()]);
      expect(seen.support).toMatchObject({ count: 1, overdueAmount: 17 });
   });

   it('a check that failed, or has not answered yet, is asked again with every loans read', async () => {
      await start(null);
      expect(seen.error).toBe('offline');
      await loansRead([]);
      expect(db.loanReads).toHaveLength(2);
      await loansRead([]);
      expect(db.loanReads).toHaveLength(3);
   });

   it.each([
      ['the same person signing in again', 'u1'],
      ['another person on this phone', 'u2']
   ])('signed out, then %s: asked anew, and nothing is known until it answers', async (_label, next) => {
      await start([late]);
      await loansRead([late]);
      const drawAs = (userId: string | null) =>
         act(async () => root.render(createElement(Ask, { refreshKey: state.userLoansFetchedAt, userId })));
      await drawAs(null);
      expect(seen).toMatchObject({ checked: false, support: { count: 0, overdueAmount: 0 } });
      await drawAs(next);
      expect(db.loanReads).toHaveLength(2);
      expect(seen).toMatchObject({ checked: false, support: { count: 0, overdueAmount: 0 } });
      await answer([late]);
      expect(seen).toMatchObject({ checked: true, support: { count: 1, overdueAmount: 17 } });
   });

   it('straight from one person to another who owes the same: asked anew', async () => {
      await start([late]);
      await loansRead([late]);
      await act(async () => root.render(createElement(Ask, { refreshKey: state.userLoansFetchedAt, userId: 'u2' })));
      expect(db.loanReads).toHaveLength(2);
      expect(seen.checked).toBe(false);
   });

   it('after a payment it is always asked; loans of another person are never compared', async () => {
      await start([late]);
      await loansRead([late]);
      state = { ...state, userLoansFetchedAt: null };
      await draw();
      expect(db.loanReads).toHaveLength(2);
      await answer([late]);
      await loansRead([late], 'u2');
      expect(db.loanReads).toHaveLength(3);
   });
});

describe('WhatsApp reminders switch: asked once, unknown until answered', () => {
   let lines: Array<ReturnType<typeof useMissingContactLines>> = [];
   const Ask = ({ at }: { at: number }) => {
      lines[at] = useMissingContactLines();
      return null;
   };
   const client = () => new QueryClient();
   const show = (queryClient: QueryClient, count: number, user: object = { id: 'u1', hasMessengerLink: true }) => {
      lines = [];
      const store = configureStore({ reducer: { auth: () => ({ user }) }, middleware: (get) => get({ serializableCheck: false }) });
      const asks = Array.from({ length: count }, (_, at) => createElement(Ask, { key: at, at }));
      return act(async () =>
         root.render(createElement(Provider, { store, children: createElement(QueryClientProvider, { client: queryClient }, asks) }))
      );
   };
   const answer = (value: { data: boolean | null; error: { message: string } | null }) =>
      act(async () => {
         db.switchReads.shift()?.(value);
         await new Promise((resolve) => setTimeout(resolve, 5));
      });

   it('three askers, one question; "known" only after the answer', async () => {
      await show(client(), 3);
      expect(db.switchReads).toHaveLength(1);
      expect(lines.every((line) => !line.known && !line.any)).toBe(true);
      await answer({ data: true, error: null });
      expect(lines.every((line) => line.known && line.whatsapp)).toBe(true);
   });

   it('an error counts as "off" and known, and the next screen asks again', async () => {
      const queryClient = client();
      await show(queryClient, 1);
      await answer({ data: null, error: { message: 'offline' } });
      expect(lines[0]).toMatchObject({ known: true, whatsapp: false });
      act(() => root.unmount());
      root = createRoot(host);
      await show(queryClient, 1);
      expect(db.switchReads).toHaveLength(1);
      expect(lines[0].known).toBe(false);
      await answer({ data: true, error: null });
      expect(lines[0]).toMatchObject({ known: true, whatsapp: true });
   });

   it('WhatsApp already connected: nothing to ask', async () => {
      await show(client(), 1, { id: 'u1', hasMessengerLink: true, whatsappVerified: true });
      expect(db.switchReads).toHaveLength(0);
      expect(lines[0].known).toBe(true);
   });
});

describe('a fetch that brings nothing new', () => {
   it('keeps the old object for a minute, then takes the new one', () => {
      vi.useFakeTimers();
      const first = keepRecentEqual(null, { id: 'u1', tags: ['a'] });
      expect(keepRecentEqual(first, { id: 'u1', tags: ['a'] })).toBe(first);
      expect(keepRecentEqual(first, { id: 'u1', tags: ['b'] })).toEqual({ id: 'u1', tags: ['b'] });
      vi.advanceTimersByTime(KEEP_EQUAL_MS);
      const next = { id: 'u1', tags: ['a'] };
      expect(keepRecentEqual(first, next)).toBe(next);
   });

   it('loans: same array when equal, new when anything changed, and the fetch time always moves', () => {
      vi.useFakeTimers();
      const loan = (repaid: number) => [{ id: 'l1', repaidAmount: repaid }] as unknown as Loan[];
      const fetched = (state: ReturnType<typeof loanReducer> | undefined, loans: Loan[]) =>
         loanReducer(state, getUserLoans.fulfilled(loans, 'r', { userId: 'u1' }));
      const one = fetched(undefined, loan(0));
      vi.advanceTimersByTime(1_000);
      const two = fetched(one, loan(0));
      expect(two.loans.gloans).toBe(one.loans.gloans);
      expect(two.userLoansFetchedAt).toBe((one.userLoansFetchedAt ?? 0) + 1_000);
      expect(two.userLoansFetchedFor).toBe('u1');
      const three = fetched(two, loan(5));
      expect(three.loans.gloans).toEqual(loan(5));
      expect(fetched(three, []).loans.gloans).toEqual([]);
   });
});

describe('coming back to the app', () => {
   it('three events at once are one reload; each listener keeps its own gap', () => {
      vi.useFakeTimers();
      resetFocusRefresh();
      expect([takeFocusRefresh(5_000), takeFocusRefresh(5_000), takeFocusRefresh(60_000)]).toEqual([true, false, false]);
      vi.advanceTimersByTime(5_000);
      expect(takeFocusRefresh(60_000)).toBe(false);
      expect(takeFocusRefresh(5_000)).toBe(true);
      vi.advanceTimersByTime(60_000);
      expect(takeFocusRefresh(60_000)).toBe(true);
   });
});
