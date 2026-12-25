import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FALLBACK_RATE, forgetPhpRateAsked, parsePhpRate, PHP_RATE_KEY, useUsdcRate } from '@/lib/useUsdcRate';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const today = { rate: 64.13, rateOn: daysAgo(0) };

// Every rate each screen drew, in order: what the borrower saw, jumps included.
let seen: Record<string, { value: number; live: boolean }[]>;
let roots: Root[];
function Screen({ name, currency }: { name: string; currency: 'php' | 'eur' }) {
   (seen[name] ??= []).push(useUsdcRate(currency));
   return null;
}
const open = async (name: string, currency: 'php' | 'eur' = 'php') => {
   const root = createRoot(document.createElement('div'));
   roots.push(root);
   await act(async () => root.render(createElement(Screen, { name, currency })));
   return seen[name];
};
const last = (name: string) => seen[name][seen[name].length - 1];

describe('the peso rate borrowers see', () => {
   beforeEach(() => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
      vi.stubGlobal(
         'fetch',
         vi.fn(async () => ({ ok: false }))
      );
      window.localStorage.removeItem(PHP_RATE_KEY);
      forgetPhpRateAsked();
      rpc.mockReset().mockResolvedValue({ data: today, error: null });
      seen = {};
      roots = [];
   });
   afterEach(async () => {
      await act(async () => roots.forEach((r) => r.unmount()));
      vi.useRealTimers();
      vi.unstubAllGlobals();
   });

   it('comes from our own database, and no outside service is asked', async () => {
      await open('repay');
      expect(last('repay')).toEqual({ value: 64.13, live: true });
      expect(rpc).toHaveBeenCalledWith('get_usd_php_rate');
      expect(fetch).not.toHaveBeenCalled();
   });

   it('stays right when our answer fails: the last rate this phone got', async () => {
      window.localStorage.setItem(PHP_RATE_KEY, JSON.stringify({ rate: 64.2, rateOn: daysAgo(2) }));
      for (const fail of [() => Promise.resolve({ data: null, error: { message: 'down' } }), () => Promise.reject(new Error('offline'))]) {
         rpc.mockImplementationOnce(fail);
         await open('repay');
         expect(last('repay')).toEqual({ value: 64.2, live: true });
      }
   });

   it('an old remembered rate is still used, but counts as an estimate', async () => {
      window.localStorage.setItem(PHP_RATE_KEY, JSON.stringify({ rate: 63.5, rateOn: daysAgo(30) }));
      rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
      await open('repay');
      expect(last('repay')).toEqual({ value: 63.5, live: false });
   });

   it('a new phone with no answer gets a number near the real rate, never 58.5', async () => {
      rpc.mockResolvedValue({ data: { rate: null, rateOn: null }, error: null });
      await open('repay');
      expect(last('repay')).toEqual({ value: FALLBACK_RATE.php, live: false });
      expect(FALLBACK_RATE.php).toBeGreaterThanOrEqual(64);
   });

   it('coming back, the amount does not jump', async () => {
      window.localStorage.setItem(PHP_RATE_KEY, JSON.stringify(today));
      const drawn = await open('repay');
      expect(new Set(drawn.map((r) => r.value))).toEqual(new Set([64.13]));
   });

   it('asks once for all screens, again after an hour, and again right away when it failed', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
      await open('a');
      await open('b');
      expect(rpc).toHaveBeenCalledTimes(2);
      await open('c');
      expect(rpc).toHaveBeenCalledTimes(2);
      vi.setSystemTime(Date.now() + 61 * 60_000);
      await open('d');
      expect(rpc).toHaveBeenCalledTimes(3);
   });

   it('never takes a number that cannot be a peso rate', () => {
      for (const bad of [
         null,
         {},
         { rate: 5, rateOn: daysAgo(0) },
         { rate: 640, rateOn: daysAgo(0) },
         { rate: '64', rateOn: daysAgo(0) },
         { rate: 64, rateOn: 'x' },
         { rate: 64 }
      ])
         expect(parsePhpRate(bad), JSON.stringify(bad)).toBeNull();
      expect(parsePhpRate(today)).toEqual(today);
   });

   it('euros still use the market rate', async () => {
      vi.stubGlobal(
         'fetch',
         vi.fn(async () => ({ ok: true, json: async () => ({ 'usd-coin': { eur: 0.85 } }) }))
      );
      await open('cash-out', 'eur');
      expect(last('cash-out')).toEqual({ value: 0.85, live: true });
      expect(rpc).not.toHaveBeenCalled();
   });
});
