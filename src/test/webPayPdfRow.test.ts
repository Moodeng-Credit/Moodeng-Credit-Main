// moodeng.app/proof/<token>: the row that asks for the GCash history as a PDF (webPayAsk.ts). The card, the guide and its one
// button, and nothing about why. Made-up people only.
import { act, createElement as h } from 'react';

import { existsSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { faultPicture, webPayCard, webPayDays } from '@/lib/paperFaults';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const supa = vi.hoisted(() => {
   const state: { link: unknown; locked: unknown } = { link: null, locked: null };
   const client = {
      rpc: (fn: string) => Promise.resolve({ data: fn === 'get_proof_request' ? state.link : null, error: null }),
      storage: { from: () => ({ upload: () => Promise.resolve({ error: null }) }) }
   };
   return { state, client };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => true }));
vi.mock('@/lib/infoNeeded', async (original) => ({
   ...(await original<object>()),
   fetchLockedLink: () => Promise.resolve({ locked: supa.state.locked, checking: false })
}));
vi.mock('@/components/InfoNeeded', () => ({
   LockedPdfBox: () => h('div', { 'data-testid': 'locked-box' }),
   PdfOpenedLine: () => null,
   useInfoNeeded: () => ({ info: null, user: null, refresh: () => undefined, pdfOpened: false, onOpened: () => undefined })
}));

const { default: ProofRequestPage } = await import('@/app/proof/page');

const ROW = {
   id: 'web_pay_pdf',
   kind: 'proof',
   label: 'Your GCash history as a PDF, last 30 days',
   hint: 'Some payments in your GCash screenshots do not show who got the money.',
   run: { from: '2026-12-17', to: '2026-12-22' }
};
const link = { first_name: 'Ana', message: null, items: [ROW], stage: 'open', ask_again: null, answers: {}, file_counts: {} };

describe('the PDF row on a proof link', () => {
   let box: HTMLElement;
   let root: Root;
   beforeEach(() => {
      supa.state.link = link;
      supa.state.locked = null;
      window.localStorage.clear();
      Element.prototype.scrollIntoView = () => undefined;
      box = document.createElement('div');
      document.body.append(box);
      root = createRoot(box);
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
      vi.restoreAllMocks();
   });
   const open = async () => {
      await act(async () =>
         root.render(
            h(
               MemoryRouter,
               { initialEntries: ['/proof/tok'] },
               h(Routes, null, h(Route, { path: '/proof/:token', element: h(ProofRequestPage) }))
            )
         )
      );
      return box.querySelector('#item-web_pay_pdf') as HTMLElement;
   };
   const tap = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click());
   const button = (row: HTMLElement, words: string) => [...row.querySelectorAll('button')].find((b) => b.textContent === words);

   it('the card: the picture, the fact, what to send; one upload button, no payments, no reason', async () => {
      const row = await open();
      expect(row.querySelector('h3')?.textContent).toBe('Some payments don’t show who got the money');
      expect(row.querySelector('[data-testid="paper-fix"]')?.textContent).toBe('Send your GCash history as a PDF, last 30 days.');
      expect(row.querySelector('img')?.getAttribute('src')).toBe('/papers-faults/web_pay.webp');
      expect(existsSync('public/papers-faults/web_pay.webp')).toBe(true);
      expect(button(row, 'Add the PDF')).toBeTruthy();
      expect(row.querySelector('[data-testid="picked-payments"]')).toBeNull();
      expect(row.querySelector('input:not([type="file"])')).toBeNull();
      expect(box.textContent).not.toMatch(/web pay|gambl|casino|\bbet|2026/i);
   });

   it('the way to get it: the GCash guide by email, in place of the card; its button opens this row’s picker', async () => {
      const row = await open();
      await tap(row.querySelector('[data-testid="web-pay-how"]'));
      const guide = row.querySelector('[data-testid="app-guide"]') as HTMLElement;
      expect(guide.textContent).toContain('Request transaction history');
      expect(guide.textContent).not.toContain('Screenshot');
      expect(box.querySelector('[data-testid="proof-send-bar"]')).toBeNull();
      expect(row.querySelector('[data-testid="paper-fault"]')).toBeNull();
      const picked = vi.fn();
      const input = row.querySelector('input[type="file"]') as HTMLInputElement;
      input.click = picked;
      await tap(guide.querySelector('[data-testid="app-guide-send"]'));
      expect(picked).toHaveBeenCalledTimes(1);
      expect(box.querySelector('[data-testid="proof-send-bar"]')).not.toBeNull();
      expect(row.querySelector('[data-testid="paper-fault"]')).not.toBeNull();
      await tap(row.querySelector('[data-testid="web-pay-how"]'));
      await tap(row.querySelector('[data-testid="app-guide-back"]'));
      expect(row.querySelector('[data-testid="paper-fault"]')).not.toBeNull();
   });

   it('“I don’t have this” still asks why', async () => {
      const row = await open();
      await tap(button(row, 'I don’t have this'));
      expect(row.querySelector('textarea')).not.toBeNull();
      expect(row.querySelector('[data-testid="paper-fault"]')).not.toBeNull();
   });

   it('sent and locked: the password box of the link, as for every row', async () => {
      supa.state.link = { ...link, stage: 'submitted', submitted_at: '2026-12-30T04:00:00Z', file_counts: { web_pay_pdf: 1 } };
      supa.state.locked = { files: ['Your GCash history as a PDF, last 30 days'], tries_left: 10 };
      await open();
      expect(box.querySelector('[data-testid="locked-box"]')).not.toBeNull();
   });
});

describe('its words and dates', () => {
   it('both languages, and a picture that is there', () => {
      for (const lang of ['en', 'fil'] as const) {
         const card = webPayCard(lang);
         expect(faultPicture(card)).toBe('/papers-faults/web_pay.webp');
         expect(`${card.title} ${card.send} ${card.button}`).not.toMatch(/web pay|gambl|sugal|bet/i);
      }
      expect(webPayCard('fil').title).not.toBe(webPayCard('en').title);
   });
   it('the last 30 days; opened late, back to the days we asked about', () => {
      const now = new Date('2026-12-30T04:00:00Z');
      const month = { from: '2026-12-01', to: '2026-12-30' };
      expect(webPayDays('2026-12-17', now).ranges).toEqual([month]);
      expect(webPayDays('2026-11-28', now).ranges).toEqual([{ ...month, from: '2026-11-28' }]);
      for (const odd of [undefined, 'yesterday']) expect(webPayDays(odd, now).ranges).toEqual([month]);
   });
});
