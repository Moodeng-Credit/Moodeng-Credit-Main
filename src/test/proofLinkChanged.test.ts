// moodeng.app/proof/<token>: what we ask for changed while the page was open (a paper came in another way, or the loan's
// reason changed). Sending says what changed and keeps the photos that still fit, not "check your connection" for ever.
// Made-up people and papers.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const supa = vi.hoisted(() => {
   const state: { link: unknown; next: unknown; submitError: string | null; submits: Array<{ p_files: Array<{ item: string }> }> } = {
      link: null,
      next: null,
      submitError: null,
      submits: []
   };
   const client = {
      rpc: (fn: string, args: { p_files: Array<{ item: string }> }) => {
         if (fn === 'get_proof_request') return Promise.resolve({ data: state.link, error: null });
         if (fn === 'submit_proof_request') {
            state.submits.push(args);
            const error = state.submitError ? { message: state.submitError } : null;
            // The list changed on the server before this send.
            if (state.next) state.link = state.next;
            return Promise.resolve({ data: null, error });
         }
         return Promise.resolve({ data: null, error: null });
      },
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

const HISTORY = { id: 'papers_history', kind: 'proof', label: 'One month of GCash or bank history', hint: null };
const PAYSLIPS = { id: 'papers_payslips', kind: 'proof', label: 'Payslips for the whole month', hint: null };
const GSCORE = { id: 'papers_gscore', kind: 'proof', label: 'Your GScore', hint: null };
const link = (items: unknown[], over: Record<string, unknown> = {}) => ({
   first_name: 'Maria',
   message: null,
   items,
   stage: 'open',
   ask_again: null,
   answers: {},
   file_counts: {},
   papers_rule: true,
   on_file: [],
   ...over
});

describe('proof link: the list changed while the page was open', () => {
   let box: HTMLElement;
   let root: Root;
   beforeEach(() => {
      Object.assign(supa.state, { link: null, next: null, submitError: null, submits: [] });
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
   });
   const settle = () => act(async () => new Promise((r) => setTimeout(r, 20)));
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
      await settle();
   };
   const pick = async (id: string) => {
      const field = box.querySelector(`#item-${id} input[type=file]`) as HTMLInputElement;
      Object.defineProperty(field, 'files', { configurable: true, value: [new File(['x'], `${id}.jpg`, { type: 'image/jpeg' })] });
      await act(async () => field.dispatchEvent(new Event('change', { bubbles: true })));
   };
   const send = async () => {
      const button = [...box.querySelectorAll('button')].find((b) => /^Send/.test(b.textContent ?? ''));
      await act(async () => button?.click());
      await settle();
   };

   it('one paper came in another way, another is asked now: said in few words, the photo that fits is kept', async () => {
      supa.state.link = link([HISTORY, PAYSLIPS]);
      supa.state.next = link([PAYSLIPS, GSCORE], { on_file: [HISTORY.label] });
      supa.state.submitError = 'add a file for every proof';
      await open();
      await pick('papers_history');
      await pick('papers_payslips');
      await send();
      expect(box.textContent).not.toContain('Check your connection');
      expect(box.textContent).toContain('This list changed. We have: One month of GCash or bank history. Please add: Your GScore.');
      expect(box.textContent).toContain('Nagbago ang listahan.');
      expect(box.querySelector('#item-papers_history')).toBeNull();
      expect(box.querySelectorAll('#item-papers_payslips li')).toHaveLength(1);
      expect(box.querySelectorAll('#item-papers_gscore li')).toHaveLength(0);
      // Adding the new one is enough.
      supa.state.submitError = null;
      supa.state.next = null;
      await pick('papers_gscore');
      await send();
      expect(supa.state.submits.at(-1)?.p_files.map((f) => f.item)).toEqual(['papers_payslips', 'papers_gscore']);
      expect(box.textContent).not.toContain('This list changed');
   });

   it('the same paper row now asks for something else (a bill, then a prescription): the photo no longer fits', async () => {
      const bill = { id: 'papers_gcash', kind: 'proof', label: 'The bill to pay', hint: null };
      supa.state.link = link([{ ...GSCORE, id: 'x1', label: 'Proof of work' }, PAYSLIPS]);
      supa.state.next = link([{ ...bill, id: 'x1', label: 'Your work visa' }, PAYSLIPS]);
      supa.state.submitError = 'file not found';
      await open();
      await pick('x1');
      await pick('papers_payslips');
      await send();
      expect(box.querySelectorAll('#item-x1 li')).toHaveLength(0);
      expect(box.querySelectorAll('#item-papers_payslips li')).toHaveLength(1);
      expect(box.textContent).toContain('Not needed now: Proof of work. Please add: Your work visa.');
   });

   it('everything came in meanwhile: the page says it is sent, not "closed"', async () => {
      supa.state.link = link([PAYSLIPS]);
      supa.state.next = link([PAYSLIPS], { stage: 'submitted' });
      supa.state.submitError = 'link closed';
      await open();
      await pick('papers_payslips');
      await send();
      expect(box.textContent).not.toContain('This link is closed');
      expect(box.querySelector('#item-papers_payslips')).toBeNull();
   });

   it('the list is the same: the connection message, as before, and nothing is lost', async () => {
      supa.state.link = link([PAYSLIPS]);
      supa.state.submitError = 'Failed to fetch';
      await open();
      await pick('papers_payslips');
      await send();
      expect(box.textContent).toContain('Couldn’t send. Check your connection and try again.');
      expect(box.querySelectorAll('#item-papers_payslips li')).toHaveLength(1);
   });
});
