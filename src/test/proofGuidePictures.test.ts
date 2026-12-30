// moodeng.app/proof/<token>: the papers guide's ✓ / ✗ pictures on the asks they fit (2026-12-20). The papers rule's
// rows and the call sheet's payslips open the example sheet; the 2–3 month history asks (preset "wallet", call sheet
// "cf_bank") open the picker straight away (the sheet says "Send the whole month"). Nothing on proof of work, address,
// remittance, or once a file is picked. Made-up people and papers.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const supa = vi.hoisted(() => {
   const state: { link: unknown } = { link: null };
   const client = {
      rpc: (fn: string) => Promise.resolve({ data: fn === 'get_proof_request' ? state.link : null, error: null }),
      storage: { from: () => ({ upload: () => Promise.resolve({ error: null }) }) }
   };
   return { state, client };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => true }));
vi.mock('@/lib/infoNeeded', async (original) => ({
   ...(await original<object>()),
   fetchLockedLink: () => Promise.resolve({ locked: null, checking: false })
}));
vi.mock('@/components/InfoNeeded', () => ({
   LockedPdfBox: () => null,
   PdfOpenedLine: () => null,
   useInfoNeeded: () => ({ info: null, user: null, refresh: () => undefined, pdfOpened: false, onOpened: () => undefined })
}));

const { default: ProofRequestPage } = await import('@/app/proof/page');

const ITEMS = [
   { id: 'wallet', kind: 'proof', label: 'GCash or Maya history', hint: 'Screenshots of the last 2–3 months' },
   { id: 'cf_bank', kind: 'proof', label: 'Your GCash or bank statement', hint: 'The last 3 months' },
   { id: 'cf_payslips', kind: 'proof', label: 'Payslips for one whole month', hint: 'Both the 15th and the 30th' },
   { id: 'papers_history', kind: 'proof', label: 'One month of GCash or bank history', hint: null },
   { id: 'work', kind: 'proof', label: 'Proof you work at your company', hint: null },
   { id: 'address', kind: 'proof', label: 'Proof of address', hint: null },
   { id: 'remittance', kind: 'proof', label: 'Money you get from abroad', hint: null },
   { id: 'q_payday', kind: 'question', label: 'When do you get paid each month?' }
];
const link = { first_name: 'Maria', message: null, items: ITEMS, stage: 'open', ask_again: null, answers: {}, file_counts: {} };

describe('proof link: what-to-send pictures', () => {
   let box: HTMLElement;
   let root: Root;
   beforeEach(() => {
      supa.state.link = link;
      window.localStorage.clear();
      URL.createObjectURL = () => 'blob:x';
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
      await act(async () => new Promise((r) => setTimeout(r, 20)));
   };
   const strip = (id: string) => box.querySelector(`#item-${id} [data-testid=guide-strip]`) as HTMLButtonElement | null;

   it('pictures on the history and payslip asks only', async () => {
      await open();
      const withPictures = ITEMS.filter((i) => strip(i.id)).map((i) => i.id);
      expect(withPictures).toEqual(['wallet', 'cf_bank', 'cf_payslips', 'papers_history']);
      expect(box.querySelector('#item-cf_payslips [data-testid=guide-pic-payslip-halves]')).not.toBeNull();
      expect(box.querySelector('#item-wallet [data-testid=guide-pic-history-list]')).not.toBeNull();
      expect(box.querySelector('#item-wallet [data-testid=guide-pic-history-one-receipt]')).not.toBeNull();
   });

   it('two strips with the same button name each point to their own paper name (screen readers)', async () => {
      await open();
      expect(strip('wallet')?.getAttribute('aria-label')).toBe(strip('cf_bank')?.getAttribute('aria-label'));
      const paper = (id: string) => document.getElementById(strip(id)?.getAttribute('aria-describedby') ?? '')?.textContent;
      expect(paper('wallet')).toBe('GCash or Maya history');
      expect(paper('cf_bank')).toBe('Your GCash or bank statement');
   });

   it('the call sheet payslips: a tap opens the example sheet, its button the picker of that ask', async () => {
      await open();
      const clicks: string[] = [];
      vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
         clicks.push(this.closest('section')?.id ?? '?');
      });
      await act(async () => strip('cf_payslips')!.click());
      const sheet = document.querySelector('[role=dialog]');
      expect(sheet?.textContent).toContain('Send the whole month');
      const add = [...(sheet?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.includes('Add photo or PDF'));
      await act(async () => add!.click());
      expect(document.querySelector('[role=dialog]')).toBeNull();
      expect(clicks).toEqual(['item-cf_payslips']);
   });

   it('a 2–3 month history ask: a tap opens the picker, never the "whole month" sheet', async () => {
      await open();
      const clicks: string[] = [];
      vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
         clicks.push(this.closest('section')?.id ?? '?');
      });
      await act(async () => strip('wallet')!.click());
      expect(document.querySelector('[role=dialog]')).toBeNull();
      expect(clicks).toEqual(['item-wallet']);
   });

   it('the words speak of a call only on a link made on the call sheet', async () => {
      await open();
      expect(box.textContent).toContain('Please send proof of what you told us on the call. It takes about 2 minutes.');
   });
   it('a link made by hand: no call', async () => {
      supa.state.link = { ...link, items: ITEMS.filter((i) => !i.id.startsWith('cf_')) };
      await open();
      expect(box.textContent).toContain('Please send what we ask for below. It takes about 2 minutes.');
      expect(box.textContent).not.toMatch(/\bcall\b/);
   });

   it('gone once a file is picked for that ask', async () => {
      await open();
      const field = box.querySelector('#item-wallet input[type=file]') as HTMLInputElement;
      Object.defineProperty(field, 'files', { configurable: true, value: [new File(['x'], 'history.jpg', { type: 'image/jpeg' })] });
      await act(async () => field.dispatchEvent(new Event('change', { bubbles: true })));
      expect(strip('wallet')).toBeNull();
      expect(strip('cf_bank')).not.toBeNull();
   });
});
