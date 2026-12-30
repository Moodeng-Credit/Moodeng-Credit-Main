// moodeng.app/proof/<token>: what the page tells our analytics. Which things were asked and how many files, never a name,
// a file name, the words they type or the link. Made-up people and papers.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const seen = vi.hoisted(() => [] as Array<[string, Record<string, unknown>]>);
vi.mock('posthog-js', () => ({ default: { capture: (e: string, p: Record<string, unknown>) => seen.push([e, p]) } }));

const supa = vi.hoisted(() => {
   const state: { link: unknown; next: unknown; submitError: string | null; submitCode: string; submits: Array<{ p_files: Array<{ item: string }> }> } = {
      link: null,
      next: null,
      submitError: null,
      submitCode: '',
      submits: []
   };
   const upload = vi.fn((_path: string, _file: File): Promise<{ error: { message: string } | null }> => Promise.resolve({ error: null }));
   const client = {
      rpc: (fn: string, args: { p_files: Array<{ item: string }> }) => {
         if (fn === 'get_proof_request') return Promise.resolve({ data: state.link, error: null });
         if (fn === 'submit_proof_request') {
            state.submits.push(args);
            const error = state.submitError ? { message: state.submitError, code: state.submitCode } : null;
            // The list changed on the server before this send.
            if (state.next) state.link = state.next;
            return Promise.resolve({ data: null, error });
         }
         return Promise.resolve({ data: null, error: null });
      },
      storage: { from: () => ({ upload }) }
   };
   return { state, client, upload };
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

const { askedCode } = await import('@/lib/analytics/proofLink');

const WORK = { id: 'work', kind: 'proof' as const, label: 'Proof you work at your company', hint: null };
const OWN = { id: 'p_x7k2ab', kind: 'proof' as const, label: 'A letter from Maria’s aunt' };
const link = (over: Record<string, unknown> = {}) => ({
   first_name: 'Maria',
   message: null,
   items: [WORK, OWN],
   stage: 'open',
   ask_again: null,
   answers: {},
   file_counts: {},
   ...over
});

describe('proof link events', () => {
   let box: HTMLElement;
   let root: Root;
   beforeEach(() => {
      Object.assign(supa.state, { link: null, next: null, submitError: null, submitCode: '', submits: [] });
      window.localStorage.clear();
      seen.length = 0;
      supa.upload.mockReset().mockResolvedValue({ error: null });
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
   it('shown, a file picked, "I don’t have this", not ready, sent: codes and counts only', async () => {
      supa.state.link = link();
      await open();
      await pick('work');
      await send();
      const cant = [...box.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'I don’t have this') as HTMLButtonElement;
      await act(async () => cant.click());
      const why = box.querySelector('#item-p_x7k2ab textarea') as HTMLTextAreaElement;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(why, 'She lives in Cebu');
         why.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await send();
      const place = 'proof_link';
      expect(seen).toEqual([
         ['proof_link_shown', { place, stage: 'open', items: ['work', 'custom'], asked_again: false, papers_rule: false }],
         ['proof_link_pick', { place, item: 'work', files: 1, refused: 0 }],
         ['proof_link_not_ready', { place, missing: ['custom'], needs_new: false }],
         ['proof_link_cant', { place, item: 'custom' }],
         ['proof_link_send', { place, items: ['work', 'custom'], cant: ['custom'], files: 1 }],
         ['proof_link_sent', { place, items: ['work', 'custom'], cant: ['custom'], files: 1 }]
      ]);
      expect(supa.state.submits).toHaveLength(1);
      expect(JSON.stringify(seen)).not.toMatch(/Maria|aunt|Cebu|jpg|tok/);
      // Right after the send, before the server's own numbers: what just went up.
      expect(box.querySelector('h1')?.textContent).toBe('Sent ✓');
      expect([...box.querySelectorAll('[data-testid=proof-got] li')].map((li) => li.textContent)).toEqual([
         'Proof you work at your company1 file',
         'A letter from Maria’s auntYou told us you can’t get this'
      ]);
   });

   it('a send the server refuses, and a link that is not there', async () => {
      supa.state.link = link({ items: [WORK] });
      supa.state.submitError = 'link closed';
      await open();
      await pick('work');
      await send();
      expect(seen.at(-1)).toEqual(['proof_link_failed', { place: 'proof_link', why: 'closed' }]);
   });

   it('one file does not go up: nothing is sent, and Send again uploads only that one, for the same thing', async () => {
      supa.state.link = link();
      await open();
      await pick('work');
      await pick('p_x7k2ab');
      supa.upload.mockImplementation((path) => Promise.resolve({ error: path.includes('/work/') ? { message: 'Failed to fetch' } : null }));
      await send();
      await act(async () => new Promise((r) => setTimeout(r, 1600)));
      expect(box.textContent).toContain('Some files didn’t upload. Check your connection and try again.');
      expect(seen.at(-1)).toEqual(['proof_link_failed', { place: 'proof_link', why: 'upload', files: 1 }]);
      expect(supa.state.submits).toHaveLength(0);
      const other = supa.upload.mock.calls.map(([path]) => path).filter((path) => path.includes('/p_x7k2ab/'));
      expect(other).toHaveLength(1);
      supa.upload.mockReset().mockResolvedValue({ error: null });
      await send();
      const again = supa.upload.mock.calls.map(([path]) => path);
      expect(again).toEqual([expect.stringMatching(/^tok\/work\//)]);
      expect(supa.state.submits[0].p_files).toMatchObject([
         { item: 'work', path: again[0] },
         { item: 'p_x7k2ab', path: other[0] }
      ]);
   });

   it('the last step fails: a clear no keeps the file for the next tap, no answer sends it up fresh', async () => {
      const uploads = async (code: string, message: string) => {
         supa.state.link = link({ items: [WORK] });
         Object.assign(supa.state, { submitError: message, submitCode: code });
         await open();
         await pick('work');
         await send();
         supa.upload.mockClear();
         await send();
         act(() => root.unmount());
         root = createRoot(box);
         return supa.upload.mock.calls.length;
      };
      expect(await uploads('P0001', 'answer every question')).toBe(0);
      expect(await uploads('', 'TypeError: Failed to fetch')).toBe(1);
      expect(await uploads('P0001', 'link closed')).toBe(1);
   });

   it('says which thing by our own code only', () => {
      expect(['wallet', 'papers_electric', 'cf_bank', 'q_job', 'q_contact', 'p_ab12cd', 'q_zz9'].map(askedCode)).toEqual([
         'wallet',
         'papers_electric',
         'cf_bank',
         'q_job',
         'q_contact',
         'custom',
         'custom'
      ]);
   });
});
