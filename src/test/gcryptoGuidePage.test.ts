import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { suggestedBuyAmount } from '@/views/repay/gcryptoBuyAmount';

const routes = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { routes: { src?: string; dest?: string }[] }).routes;
const servedBy = (path: string) => routes.find((r) => r.src && r.dest && new RegExp(r.src).test(path))?.dest;
const page = readFileSync('public/gcrypto-guide.html', 'utf8');
const text = (id: string) => document.getElementById(id)?.textContent;
const shown = (id: string) => document.getElementById(id)?.hidden === false;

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

describe('the public GCrypto guide (moodeng.app/gcrypto)', () => {
   beforeEach(() => {
      document.body.innerHTML = '';
   });
   afterEach(() => {
      vi.unstubAllGlobals();
      window.history.replaceState({}, '', '/');
   });

   it('opens with and without an amount, and leaves other links alone', () => {
      for (const path of ['/gcrypto', '/gcrypto/', '/gcrypto/16.50', '/gcrypto/20'])
         expect(servedBy(path), path).toBe('/gcrypto-guide.html');
      for (const path of ['/repay', '/gcryptox', '/gcrypto/abc']) expect(servedBy(path), path).toBe('/index.html');
   });

   it('every picture is there', () => {
      const pictures = [...page.matchAll(/<img[^>]*src="([^"]+)"/g)].map((m) => m[1]);
      expect(pictures.length).toBe(5);
      for (const src of pictures) expect(existsSync(`public${src}`), src).toBe(true);
   });

   it('says the same USDC to buy as the Repay page', async () => {
      for (const owed of [0.5, 1, 16.5, 17.25, 33, 110]) {
         await open(`/gcrypto/${owed.toFixed(2)}`, 64.27);
         expect(text('buy'), String(owed)).toBe(suggestedBuyAmount(owed).toFixed(2));
      }
   });

   it('says the pesos to top up, only with a live rate', async () => {
      await open('/gcrypto/16.50', 64.27);
      expect(shown('pesos')).toBe(true);
      expect(text('pesos-php')).toBe('₱1,090');
      await open('/gcrypto/16.50', null);
      expect(shown('pesos')).toBe(false);
   });

   it('without an amount: no made-up numbers', async () => {
      await open('/gcrypto', 64.27);
      expect(text('buy')).toBe('your loan + 0.01');
      for (const id of ['owe', 'pesos', 'copy']) expect(shown(id), id).toBe(false);
   });

   it('switches to Filipino and back, and keeps the amount', async () => {
      await open('/gcrypto/16.50', 64.27);
      const tap = (lang: string) => document.querySelector<HTMLButtonElement>(`[data-lang="${lang}"]`)?.click();
      tap('fil');
      expect(document.querySelector('h1')?.textContent).toBe('Bayaran ang loan mo gamit ang GCash');
      expect(text('buy')).toBe('16.51');
      tap('en');
      expect(document.querySelector('h1')?.textContent).toBe('Pay your loan with GCash');
   });
});
