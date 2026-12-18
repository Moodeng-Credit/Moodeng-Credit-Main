// moodeng.app/proof/<token> after the team pressed "Ask again": the files sent before are still on the link, but they are
// not the answer. Send waits for a new file or a new answer. Made-up people and papers.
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

const { changedItems } = await import('@/lib/proofRequests');

const WORK = { id: 'work', kind: 'proof' as const, label: 'Proof you work at your company', hint: null };
const WALLET = { id: 'wallet', kind: 'proof' as const, label: 'GCash or Maya history', hint: null };
const JOB = { id: 'q_job', kind: 'question' as const, label: 'What is your job?' };
const link = (over: Record<string, unknown> = {}) => ({
   first_name: 'Maria',
   message: null,
   items: [WORK, WALLET],
   stage: 'open',
   ask_again: 'We only see Nov 1–6. Please send all pages.',
   answers: {},
   file_counts: { work: 1, wallet: 3 },
   ...over
});

describe('what changed since the last send', () => {
   it('a new file, a new or changed answer, or "I don’t have this" counts; the same answer does not', () => {
      const items = [WORK, WALLET, JOB];
      const sent = { q_job: { text: 'Teacher' }, work: { text: 'My ID' } };
      expect(changedItems(items, sent, sent, {})).toEqual([]);
      expect(changedItems(items, sent, { ...sent, q_job: { text: ' Teacher ' }, wallet: { missing: false } }, {})).toEqual([]);
      expect(changedItems(items, sent, sent, { wallet: 1 })).toEqual(['wallet']);
      expect(changedItems(items, sent, { ...sent, q_job: { text: 'Teacher, 5 years' } }, {})).toEqual(['q_job']);
      expect(changedItems(items, sent, { ...sent, wallet: { missing: true, text: 'App is locked' } }, {})).toEqual(['wallet']);
      expect(changedItems(items, null, {}, {})).toEqual([]);
   });
});

describe('proof link: asked again', () => {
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

   const click = async (label: RegExp) => {
      const button = [...box.querySelectorAll('button')].find((b) => label.test(b.textContent ?? ''));
      await act(async () => button?.click());
   };

   it('only the old files: Send does not go out, and says what to do', async () => {
      supa.state.link = link();
      await open();
      expect(box.textContent).toContain('2 of 3 done');
      expect(box.textContent).not.toContain('Ready to send');
      expect(box.textContent).not.toContain('✓ 3 files sent before');
      await send();
      expect(supa.state.submits).toHaveLength(0);
      expect(box.textContent).toContain('Please add the new photo or PDF first.');
   });

   it('one new file is enough, under either part', async () => {
      supa.state.link = link();
      await open();
      await send();
      await pick('wallet');
      expect(box.textContent).toContain('Ready to send');
      expect(box.textContent).not.toContain('Please add the new photo or PDF first.');
      await send();
      expect(supa.state.submits.at(-1)?.p_files.map((f) => f.item)).toEqual(['wallet']);
   });

   it('someone who can’t send it can say why', async () => {
      supa.state.link = link();
      await open();
      await click(/I don’t have this/);
      await send();
      expect(supa.state.submits).toHaveLength(0);
      const field = box.querySelector('#item-work textarea') as HTMLTextAreaElement;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(field, 'My app is locked');
         field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await send();
      expect(supa.state.submits).toHaveLength(1);
   });

   it('a link that was not asked again still goes with the files already there', async () => {
      supa.state.link = link({ ask_again: null });
      await open();
      expect(box.textContent).toContain('✓ 3 files sent before');
      await send();
      expect(supa.state.submits).toHaveLength(1);
   });
});
