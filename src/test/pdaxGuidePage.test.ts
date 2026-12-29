import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LOCALE_STORAGE_KEY } from '@/i18n/translations';
import { PHP_RATE_KEY } from '@/lib/useUsdcRate';
import { pictureGuideHref } from '@/views/repay/RepayStory';

const routes = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { routes: { src?: string; dest?: string }[] }).routes;
const servedBy = (path: string) => routes.find((r) => r.src && r.dest && new RegExp(r.src).test(path))?.dest;
const page = readFileSync('public/pdax-guide.html', 'utf8');
const text = (id: string) => document.getElementById(id)?.textContent;
const shown = (id: string) => document.getElementById(id)?.hidden === false;
const tap = (lang: string) => document.querySelector<HTMLButtonElement>(`[data-lang="${lang}"]`)?.click();

const open = async (path: string, rate: number | null) => {
   window.history.replaceState({}, '', path);
   vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: rate !== null, json: async () => ({ 'usd-coin': { php: rate } }) }))
   );
   document.body.innerHTML = /<body>([\s\S]*)<script>/.exec(page)?.[1] ?? '';
   new Function(/<script>([\s\S]*)<\/script>/.exec(page)?.[1] ?? '')();
   await new Promise((done) => setTimeout(done, 0));
};

describe('the public PDAX guide (moodeng.app/pdax)', () => {
   beforeEach(() => {
      document.body.innerHTML = '';
   });
   afterEach(() => {
      vi.unstubAllGlobals();
      window.localStorage.removeItem(PHP_RATE_KEY);
      window.localStorage.removeItem(LOCALE_STORAGE_KEY);
      window.history.replaceState({}, '', '/');
   });

   it('opens with and without an amount, and leaves other links alone', () => {
      for (const path of ['/pdax', '/pdax/', '/pdax/16.50', '/pdax/20']) expect(servedBy(path), path).toBe('/pdax-guide.html');
      for (const path of ['/repay', '/pdaxx', '/pdax/abc']) expect(servedBy(path), path).toBe('/index.html');
   });

   it('the repay page opens it with the amount still missing', () => {
      expect(pictureGuideHref('pdax', 16.5)).toBe('/pdax/16.50');
      for (const missing of [null, 0]) expect(pictureGuideHref('pdax', missing)).toBe('/pdax');
   });

   it('every picture is there', () => {
      const pictures = [...page.matchAll(/<img[^>]*src="([^"]+)"/g)].map((m) => m[1]);
      expect(pictures.length).toBe(7);
      for (const src of pictures) expect(existsSync(`public${src}`), src).toBe(true);
   });

   it('says the same pesos as the Repay page, in both places', async () => {
      // The sum in Repay.tsx (pdaxPesosValue). When it changes there, this line fails and the page must follow.
      const repay = readFileSync('src/views/repay/Repay.tsx', 'utf8');
      expect(repay).toContain('Math.ceil(((amountShortfall + 0.5) * phpRate * 1.03) / 10) * 10');
      for (const owed of [1, 16.5, 33, 110]) {
         await open(`/pdax/${owed.toFixed(2)}`, 64.27);
         const pesos = (Math.ceil(((owed + 0.5) * 64.27 * 1.03) / 10) * 10).toLocaleString('en-PH');
         expect(text('buy'), String(owed)).toBe(`₱${pesos}`);
         expect(text('pesos-php')).toBe(`₱${pesos}`);
         for (const id of ['owe', 'pesos', 'buy', 'copy']) expect(shown(id), id).toBe(true);
         expect(shown('buy-any')).toBe(false);
      }
   });

   it('copies the plain number, without the comma', async () => {
      await open('/pdax/16.50', 64.27);
      const writeText = vi.fn(async () => undefined);
      vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText } });
      document.getElementById('copy')?.click();
      expect(writeText).toHaveBeenCalledWith('1130');
   });

   it('no amount, no rate, or an old rate: no made-up pesos', async () => {
      const none = (why: string) => {
         for (const id of ['pesos', 'buy', 'copy']) expect(shown(id), `${why}: ${id}`).toBe(false);
         expect(text('buy-any'), why).toBe('the pesos on your Repay page');
      };
      await open('/pdax', 64.27);
      none('no amount');
      expect(shown('owe')).toBe(false);
      await open('/pdax/16.50', null);
      none('no rate');
      const old = new Date(Date.now() - 9 * 86_400_000).toISOString().slice(0, 10);
      window.localStorage.setItem(PHP_RATE_KEY, JSON.stringify({ rate: 64.13, rateOn: old }));
      await open('/pdax/16.50', null);
      none('old rate');
   });

   it('uses the rate the app kept', async () => {
      const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
      window.localStorage.setItem(PHP_RATE_KEY, JSON.stringify({ rate: 64.13, rateOn: yesterday }));
      await open('/pdax/16.50', null);
      expect(text('buy')).toBe('₱1,130');
   });

   it('opens in the language of the app, switches back, and keeps the amount', async () => {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, 'fil');
      await open('/pdax/16.50', 64.27);
      expect(document.documentElement.lang).toBe('fil');
      expect(document.querySelector('h1')?.textContent).toBe('Bayaran ang loan mo gamit ang PDAX');
      tap('en');
      expect(document.querySelector('h1')?.textContent).toBe('Pay your loan with PDAX');
      expect(text('buy')).toBe('₱1,130');
   });
});
