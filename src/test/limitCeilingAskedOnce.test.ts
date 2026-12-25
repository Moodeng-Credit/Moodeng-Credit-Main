import { act, createElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Home asked the server for the limit rule twice: once for the limit cards, once for "Show your income". Now one
// question answers both, and each keeps its own rules: whose answer it is, how old it may be, what a failure means.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const db = vi.hoisted(() => ({ asked: [] as string[], ceiling: {} as { data: unknown; error: { message: string } | null }, wait: null as null | Promise<void> }));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      rpc: async (name: string) => {
         db.asked.push(name);
         if (db.wait) await db.wait;
         return name === 'my_limit_ceiling' ? db.ceiling : { data: null, error: { message: 'not here' } };
      }
   })
}));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => true }));
vi.mock('@/app/documents/incomeDocUpload', () => ({ fetchIncomeDocStatus: async () => null }));

const { LIMIT_CEILING_QUERY_KEY, useLimitCeilingState } = await import('@/hooks/useLimitCeiling');
const { useIncomeAsk } = await import('@/hooks/useIncomeAsk');

const ask = { ceiling: 50, source: 'sign_up', answered: true, has_proof: false, income_ask: true };
let limit: ReturnType<typeof useLimitCeilingState>;
let income: ReturnType<typeof useIncomeAsk>;
const Home = ({ userId }: { userId: string }) => {
   limit = useLimitCeilingState(true);
   income = useIncomeAsk({ enabled: true, userId, verified: true, joinedAt: null, hasOpenOverdueLoan: false, docStatus: 'none' });
   return null;
};

let host: HTMLDivElement;
let root: Root;
let client: QueryClient;
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 10))));
const show = async (userId = 'u1') => {
   const store = configureStore({ reducer: { auth: () => ({ user: { id: userId } }) } });
   await act(async () =>
      root.render(
         createElement(Provider, {
            key: userId,
            store,
            children: createElement(QueryClientProvider, { client }, createElement(Home, { userId }))
         })
      )
   );
   await settle();
};
const ceilingAsks = () => db.asked.filter((name) => name === 'my_limit_ceiling').length;

beforeEach(() => {
   db.asked = [];
   db.ceiling = { data: ask, error: null };
   db.wait = null;
   localStorage.clear();
   host = document.createElement('div');
   root = createRoot(host);
   client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
   act(() => root.unmount());
   vi.restoreAllMocks();
});

describe('the limit rule, asked once', () => {
   it('one request, and both parts of Home read it', async () => {
      await show();
      expect(ceilingAsks()).toBe(1);
      expect(limit).toMatchObject({ known: true, ceiling: { ceiling: 50, source: 'sign_up' } });
      expect(income.reason).toBe('ask');
   });

   it('no answer from the server: known for the limit cards (no ceiling), and nobody is asked for income', async () => {
      db.ceiling = { data: null, error: null };
      await show();
      expect(limit).toEqual({ known: true, ceiling: null });
      expect(income.reason).toBe('ceiling_unknown');
   });

   it('the next person on this phone never gets the answer of the one before', async () => {
      await show('u1');
      db.ceiling = { data: { ...ask, ceiling: 20, has_proof: true }, error: null };
      await show('u2');
      expect(ceilingAsks()).toBe(2);
      expect(limit.ceiling?.ceiling).toBe(20);
      expect(income.reason).toBe('has_evidence');
   });

   it('a refresh that fails: the limit stays as it was, and nobody is asked for income', async () => {
      await show();
      expect(income.reason).toBe('ask');
      db.ceiling = { data: null, error: { message: 'offline' } };
      await act(async () => void (await client.invalidateQueries({ queryKey: LIMIT_CEILING_QUERY_KEY })));
      await settle();
      expect(limit.ceiling?.ceiling).toBe(50);
      expect(income.reason).toBe('ceiling_unknown');
   });

   it('after a refresh that failed, nobody is asked on the old answer while the next one is on its way', async () => {
      await show();
      db.ceiling = { data: null, error: { message: 'offline' } };
      await act(async () => void (await client.invalidateQueries({ queryKey: LIMIT_CEILING_QUERY_KEY })));
      await settle();
      let arrive = () => undefined as void;
      db.wait = new Promise<void>((resolve) => (arrive = resolve));
      db.ceiling = { data: ask, error: null };
      await act(async () => void client.invalidateQueries({ queryKey: LIMIT_CEILING_QUERY_KEY }));
      await settle();
      expect(ceilingAsks()).toBe(3);
      expect(income.reason).toBe('ceiling_unknown');
      arrive();
      await settle();
      expect(income.reason).toBe('ask');
   });

   it('a first read that fails: the limit is not known, and nobody is asked for income', async () => {
      db.ceiling = { data: null, error: { message: 'offline' } };
      await show();
      expect(limit).toEqual({ known: false, ceiling: null });
      expect(income.reason).toBe('ceiling_unknown');
   });

   it('the income card never opens on an answer over a minute old', async () => {
      await show();
      act(() => root.unmount());
      root = createRoot(host);
      const now = Date.now();
      vi.spyOn(Date, 'now').mockReturnValue(now + 61_000);
      db.ceiling = { data: { ...ask, has_proof: true }, error: null };
      await show();
      expect(ceilingAsks()).toBe(2);
      expect(income.reason).toBe('has_evidence');
   });

   it('after a repayment, a claim or a spin the same refresh reaches both', async () => {
      await show();
      db.ceiling = { data: { ...ask, ceiling: 65, has_proof: true }, error: null };
      await act(async () => void (await client.invalidateQueries({ queryKey: LIMIT_CEILING_QUERY_KEY })));
      await settle();
      expect(ceilingAsks()).toBe(2);
      expect(limit.ceiling?.ceiling).toBe(65);
      expect(income.reason).toBe('has_evidence');
   });
});
