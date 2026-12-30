// "Web Pay payments" on the person page: what shows for each answer, and that a read that failed never looks clean.
// Invented shops, days and amounts only (webPayFixtures.ts, read by the real rule).
import { act, createElement as h, type ReactNode } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import BorrowerScorecard from '@/app/admin/scorecard/BorrowerScorecard';
import { WebPayBlock } from '@/app/admin/scorecard/WebPayBlock';
import { WEB_PAY_FIRST, type WebPayState, webPayView } from '@/app/admin/scorecard/webPayView';
import type { EvidenceLoad } from '@/app/admin/user/evidenceApi';
import type { Dossier } from '@/app/admin/user/userDossierModel';
import { WEB_PAY_LEVELS, webPayFixture } from '@/test/webPayFixtures';

const loadWebPay = vi.hoisted(() => vi.fn());
vi.mock('@/app/admin/user/webPayApi', () => ({ loadWebPay }));
vi.mock('@/app/admin/adminSupabase', () => ({
   getRiskChecks: vi.fn(async () => ({ checks: [], rule_verdict: null, last: null })),
   listProofRequests: vi.fn(async () => []),
   listIncomeDocumentsForUser: vi.fn(async () => []),
   incomeDocumentUrl: vi.fn(),
   proofFileUrl: vi.fn()
}));
vi.mock('@/app/admin/incomeCheck/incomeCheckApi', () => ({ intakeFileUrl: vi.fn() }));
vi.mock('@/lib/supabase/client', () => {
   const query = () => {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order', 'limit', 'in', 'is', 'upsert']) q[m] = () => q;
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
      return q;
   };
   const client = { from: query, rpc: () => Promise.resolve({ data: [], error: null }) };
   return { getSupabaseBrowserClient: () => client };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
   loadWebPay.mockReset();
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

const draw = (node: ReactNode) => act(() => root.render(node));
const again = vi.fn();
const block = (state: WebPayState, saidAbove = false) => draw(h(WebPayBlock, { state, saidAbove, onAgain: again }));
const part = (name: string) => host.querySelector<HTMLElement>(`[data-part="${name}"]`);
const red = () => [...host.querySelectorAll<HTMLElement>('[class*="--bento-bad"]')].map((x) => x.textContent);
const button = (words: RegExp) => [...host.querySelectorAll('button')].find((b) => words.test(b.textContent ?? ''));

describe('what shows', () => {
   it('a count of 0 is left out', () => {
      const texts = Object.fromEntries(WEB_PAY_LEVELS.map((l) => [l, webPayView(webPayFixture(l)).counts.map((c) => c.text)]));
      expect(texts).toEqual({
         betting: ['traced to a betting site: 3 (₱170)', 'traced to somebody else: 1 (₱1,240)', 'name not found: 1 (₱100)'],
         likely: ['name not found: 14 (₱950)'],
         maybe: ['name not found: 4 (₱270)'],
         few: ['name not found: 2 (₱150)'],
         named: ['traced to somebody else: 3 (₱1,180)']
      });
   });

   it('the busiest days say when, how many and how much, and what is not in them', () => {
      expect(webPayView(webPayFixture('maybe'), true).week).toBe('4 in 7 days, 5 Oct to 10 Oct (₱270)');
      expect(webPayView(webPayFixture('likely'), true).week).toBe('7 in 7 days, 5 Oct to 11 Oct (₱500)');
      expect(webPayView(webPayFixture('betting')).week).toBe('4 in 7 days, 5 Oct to 10 Oct (₱270), without those traced to somebody else');
      expect(webPayView(webPayFixture('few')).week).toBeNull();
      const maybe = webPayFixture('maybe');
      expect(webPayView({ ...maybe, week: { from: '2026-10-05', to: '2026-10-05', n: 3, php: 90 } }, true).week).toBe(
         '3 on one day, 5 Oct (₱90)'
      );
   });

   it('the busiest days are left out where the sentence has them already', () => {
      expect(webPayView(webPayFixture('maybe')).week).toBeNull();
      expect(webPayView(webPayFixture('likely')).week).toBeNull();
   });

   it('betting sites come first, whatever order they arrive in', () => {
      const r = webPayFixture('betting');
      expect(webPayView({ ...r, names: [...r.names].reverse() }).names.map((x) => x.bet)).toEqual([true, true, false]);
   });

   it('nothing is said twice when "What doesn’t add up" has its Web Pay line', () => {
      const above = (l: (typeof WEB_PAY_LEVELS)[number]) => webPayView(webPayFixture(l), true);
      expect([above('maybe').line, above('maybe').ask]).toEqual([null, null]);
      expect([above('likely').line, above('likely').ask]).toEqual(['There is betting by name in their papers too.', null]);
      for (const l of ['betting', 'few', 'named'] as const) expect(above(l).line, l).toBe(webPayFixture(l).line);
   });
});

describe('the block', () => {
   it.each(WEB_PAY_LEVELS)('%s: its sentence, its counts and its payments', (level) => {
      const r = webPayFixture(level);
      block(r);
      expect(host.querySelector('h3')?.textContent).toBe('Web Pay payments');
      expect(part('line')?.textContent).toBe(r.line);
      expect(part('counts')?.textContent).toBe(
         webPayView(r)
            .counts.map((c) => c.text)
            .join(' · ')
      );
      expect(host.querySelectorAll('tbody tr')).toHaveLength(Math.min(r.n, WEB_PAY_FIRST));
      expect(Boolean(part('week'))).toBe(level === 'betting');
      expect(Boolean(part('names'))).toBe(r.names.length > 0);
      expect(part('ask')?.textContent ?? null).toBe(r.ask ? `What would settle it${r.ask}` : null);
      // The same pale panel for all: only the sentence has the colour.
      expect(host.querySelector('[data-testid="web-pay"]')?.hasAttribute('data-tone')).toBe(false);
      expect([...host.querySelectorAll('[class*="--bento-warn"]')].map((x) => x.textContent)).toEqual(
         level === 'likely' || level === 'maybe' ? [r.line] : []
      );
      // It decides nothing.
      expect(host.textContent).not.toMatch(/reject|approve/i);
   });

   it('red only on what was traced to a betting site', () => {
      for (const level of ['likely', 'maybe', 'few', 'named'] as const) {
         block(webPayFixture(level));
         expect(red(), level).toEqual([]);
      }
      block(webPayFixture('betting'));
      expect(red()).toEqual([
         'traced to a betting site: 3 (₱170)',
         'Sample Casino, betting site',
         'Sample Bingo, betting site',
         'Sample Bingo, betting site',
         'Sample Casino, betting site',
         'Sample Casino, betting site'
      ]);
      expect(host.querySelector('tbody tr')?.textContent).toBe('10 Oct22:05₱100name not found');
   });

   it('ten payments, then all of them in place, and back', () => {
      block(webPayFixture('likely'));
      expect(host.querySelectorAll('tbody tr')).toHaveLength(10);
      act(() => button(/^Show all 14$/)?.click());
      expect(host.querySelectorAll('tbody tr')).toHaveLength(14);
      act(() => button(/^Show fewer$/)?.click());
      expect(host.querySelectorAll('tbody tr')).toHaveLength(10);
      const r = webPayFixture('likely');
      block({ ...r, pays: r.pays.slice(0, 10) });
      expect(button(/^Show/)).toBeUndefined();
   });

   it('no Web Pay: nothing. Loading: nothing. Not read: it says so and can be tried again', () => {
      block(null);
      expect(host.innerHTML).toBe('');
      block('loading');
      expect(host.innerHTML).toBe('');
      block('failed');
      expect(host.textContent).toBe('Web Pay: not checked. The papers could not be read.Try again');
      act(() => button(/^Try again$/)?.click());
      expect(again).toHaveBeenCalledTimes(1);
      // Still "not checked" while it is read again.
      block('retrying');
      expect(host.textContent).toBe('Web Pay: not checked. The papers could not be read.Trying again…');
      expect(button(/^Trying again/)?.disabled).toBe(true);
   });
});

describe('on the person page', () => {
   const USER = '00000000-0000-4000-8000-000000000001';
   const dossier = {
      user: { id: USER, username: 'test_borrower', display_name: 'Test Borrower', created_at: '2026-11-20T00:00:00.000Z', market: 'ph' },
      loans: [],
      access_requests: [],
      kyc: [],
      kyc_declines: [],
      call_screenings: [],
      call_transcripts: [],
      no_shows: [],
      prescreens: [],
      income_docs: [],
      linked_alert: null
   } as unknown as Dossier;
   const recent = new Date(Date.now() - 3 * 86_400_000).toISOString();
   const evidence = (web: boolean) =>
      ({
         rows: [],
         scans: web
            ? [
                 {
                    id: 's1',
                    doc_type: 'gcash_history',
                    origin: 'income_doc',
                    slot: null,
                    readable: true,
                    paths: ['made/up.jpg'],
                    model: null,
                    created_at: recent,
                    facts: { web_pays: [{ d: recent.slice(0, 10), n: 4, php: 270 }] }
                 }
              ]
            : [],
         prescreen: null,
         statements: [],
         proofRequests: []
      }) as unknown as EvidenceLoad;
   const page = async (web: boolean, withWebPay = true) => {
      const evidenceLoad = Promise.resolve(evidence(web));
      draw(h(BorrowerScorecard, { userId: USER, dossier, evidenceLoad, withWebPay }));
      for (let i = 0; i < 5; i += 1) await act(async () => new Promise((r) => setTimeout(r, 0)));
   };

   it('stands right under "Where the money goes"', async () => {
      loadWebPay.mockResolvedValue(webPayFixture('maybe'));
      await page(false);
      const boxes = [...host.querySelectorAll<HTMLElement>('[data-testid="fold-box"]')].map((b) => b.dataset.box);
      expect(boxes.indexOf('web-pay')).toBe(boxes.indexOf('out') + 1);
      expect(part('line')?.textContent).toBe(webPayFixture('maybe').line);
   });

   it('leaves out the sentence the real "What doesn’t add up" line has', async () => {
      loadWebPay.mockResolvedValue(webPayFixture('maybe'));
      await page(true);
      expect(host.querySelector('[data-doubt="web_pays"]')).not.toBeNull();
      expect(host.textContent?.match(/again and again/g)).toHaveLength(1);
      expect(part('counts')).not.toBeNull();
   });

   it('a failed read says "not checked"; trying again reads once more', async () => {
      loadWebPay.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(webPayFixture('few'));
      await page(false);
      expect(host.querySelector('[data-testid="web-pay-failed"]')).not.toBeNull();
      await act(async () => button(/^Try again$/)?.click());
      expect(loadWebPay).toHaveBeenCalledTimes(2);
      expect(part('line')?.textContent).toBe(webPayFixture('few').line);
   });

   it('the call sheet does not read it', async () => {
      await page(false, false);
      expect(loadWebPay).not.toHaveBeenCalled();
      expect(host.textContent).not.toContain('Web Pay');
   });
});
