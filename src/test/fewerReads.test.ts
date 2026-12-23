import { act, createElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useMissingContactLines } from '@/components/ContactLinesCard';

import { useDefaultedBorrowerSupport } from '@/hooks/useDefaultedBorrowerSupport';

import { resetFocusRefresh, takeFocusRefresh } from '@/lib/focusRefresh';
import { KEEP_EQUAL_MS, keepRecentEqual } from '@/store/keepRecentEqual';
import loanReducer, { getUserLoans } from '@/store/slices/loanSlice';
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
