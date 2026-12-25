// The Documents page opened from a "Help Moodeng say yes" card (?again=1&send=payslip …): straight to sending that one
// document, even when an earlier send is approved or in review. Without ?send= the page is as before. When the page
// has its own question waiting (e.g. "send the other payslip"), that question comes first. Made-up borrower only.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { screenCoverage } from '@/i18n/coverage/fil';
import { localizeNode } from '@/i18n/localizeNode';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';
import { gateMessage, incomeDocGate } from '@/lib/incomeDocSteps';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const supa = vi.hoisted(() => {
   let status: unknown = null;
   let facts: unknown = null;
   let next: unknown = null;
   const chain: unknown = new Proxy(function () {} as unknown as object, {
      get(_t, p) {
         if (p === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
         return chain;
      },
      apply() {
         return chain;
      }
   });
   const rpc = (fn: string) => Promise.resolve({ data: fn === 'get_my_income_document' ? status : fn === 'get_income_doc_requirement' ? facts : fn === 'my_next_step' ? next : null, error: null });
   return {
      setStatus: (s: unknown) => {
         status = s;
      },
      setNext: (n: unknown) => {
         next = n;
      },
      setFacts: (f: unknown) => {
         facts = f;
      },
      client: new Proxy({} as Record<string, unknown>, { get: (_t, p) => (p === 'rpc' ? rpc : chain) })
   };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => false }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

import DocumentsPage from '@/app/documents/page';

const APPROVED = {
   id: '00000000-0000-0000-0000-0000000000d1',
   stage: 'approved',
   file_count: 1,
   sent_at: new Date(Date.now() - 2 * 864e5).toISOString(),
   decided_at: new Date(Date.now() - 864e5).toISOString(),
   reason: null,
   questions: []
};

let container: HTMLDivElement;
let root: Root;
const open = async (url: string) => {
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   await act(async () =>
      root.render(h(QueryClientProvider, { client }, h(MemoryRouter, { initialEntries: [url] }, h(DocumentsPage))))
   );
   await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
   });
   return container.textContent ?? '';
};

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   supa.setStatus(null);
   supa.setFacts(null);
   supa.setNext(null);
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
});

describe('Documents page ?send=', () => {
   it('approved send on file, no ?send=: the status screen, as before', async () => {
      supa.setStatus([APPROVED]);
      const text = await open('/documents?again=1');
      expect(text).toContain('You’re approved!');
      expect(text).not.toContain('What can you send?');
   });

   it('approved send on file, ?send=payslip: straight to sending a payslip', async () => {
      supa.setStatus([APPROVED]);
      const text = await open('/documents?again=1&send=payslip');
      expect(text).not.toContain('You’re approved!');
      expect(text).not.toContain('How do you earn?');
      expect(text).toContain('A photo or screenshot of your latest payslip.');
      // The example shows both halves of the month, never one half alone.
      expect(text).toContain('Oct 16–31');
      expect(text).toContain('Not only one half');
   });

   it('?send=wallet_history and ?send=bank_statement open their own document', async () => {
      expect(await open('/documents?again=1&send=wallet_history')).toContain('Screenshots of your recent transaction history.');
      // The whole list, not one receipt, above the example.
      expect(container.querySelector('.pgx [data-testid=list-not-receipt]')).not.toBeNull();
      act(() => root.unmount());
      root = createRoot(container);
      const bank = await open('/documents?again=1&send=bank_statement');
      expect(bank).not.toContain('How do you earn?');
      expect(bank).not.toContain('What can you send?');
   });

   it('an unknown ?send= is ignored', async () => {
      const text = await open('/documents?again=1&send=selfie');
      expect(text).toContain('How do you earn?');
   });

   it('a question waiting on the page comes first', async () => {
      supa.setStatus([{ ...APPROVED, stage: 'in_review', questions: [{ id: 'p0', q: 'Please send the other payslip too.', kind: 'file' }] }]);
      const text = await open('/documents?again=1&send=payslip');
      expect(text).toContain('Please send the other payslip too.');
   });

   it('our AI was down and the paper waits: says so, no "Read and checked", no loan request yet', async () => {
      supa.setStatus([{ ...APPROVED, stage: 'in_review' }]);
      const latest = { id: APPROVED.id, created_at: APPROVED.sent_at, read: false, failed: false, useful: false };
      for (const url of ['/documents', '/documents?back=loan&amount=20&repay=22']) {
         supa.setFacts({ tiers: [], latest: { ...latest, waiting: true } });
         const text = await open(url);
         expect(text).toContain('No need to send it again.');
         expect(text).toContain('Waiting to be read');
         expect(text).not.toContain('Read and checked');
         expect(text).not.toContain('Send my loan request');
         act(() => root.unmount());
         root = createRoot(container);
      }
      supa.setFacts({ tiers: [], latest: { ...latest, read: true, waiting: false } });
      expect(await open('/documents')).toContain('Read and checked');
   });

   it('the same screen in Filipino: every waiting line is translated, nothing half English', async () => {
      const phrases = buildPhraseMap('fil', screenCoverage);
      supa.setStatus([{ ...APPROVED, stage: 'in_review' }]);
      const latest = { id: APPROVED.id, created_at: APPROVED.sent_at, read: false, failed: false, useful: false, waiting: true };
      supa.setFacts({ tiers: [], latest });
      for (const url of ['/documents', '/documents?back=loan&amount=20&repay=22']) {
         await open(url);
         localizeNode(container, 'fil', phrases);
         const text = container.textContent ?? '';
         expect(text).toContain('Hindi na kailangang i-send ulit. Bumalik ka na lang mamaya');
         expect(text).toContain('Naghihintay na mabasa');
         expect(text).toContain('Pagtingin ng team');
         expect(text).not.toMatch(/No need|come back later|reader isn|Waiting to|Team review|we got it|reach you there/);
         act(() => root.unmount());
         root = createRoot(container);
      }
      // The loan form's card is one long string: it only translates when the whole string matches.
      const gate = incomeDocGate(40, { steps: [{ min: 1, months: 0 }], latest: { ...latest, createdAt: Date.now() }, doc: null } as never, Date.now());
      expect(gate.ok).toBe(false);
      if (!gate.ok) expect(getTranslation(phrases, gateMessage(gate))).toContain('Nasa amin na ang papel mo');
   });

   it('garbled print: they are asked to message us first, and never told which words', async () => {
      supa.setStatus([{ ...APPROVED, stage: 'resend', reason: 'garbled_print' }]);
      const text = await open('/documents');
      expect(text).toContain('We can’t use this photo');
      expect(text).toContain('Please message us on Facebook to continue');
      expect(text).not.toMatch(/try that again|\bAI\b|fake/);
      const taps = [...container.querySelectorAll('a, button')].map((b) => b.textContent?.trim());
      expect(taps.indexOf('Message us on Facebook')).toBeGreaterThan(-1);
      expect(taps.indexOf('Message us on Facebook')).toBeLessThan(taps.indexOf('Send another document'));
   });
});

describe('Documents page after a send, sign-up still open', () => {
   const IN_REVIEW = { ...APPROVED, stage: 'in_review', sent_at: new Date(Date.now() - 6e4).toISOString(), decided_at: null };
   const next = (stage: string, step: string) => ({ on: true, stage, step, whose: 'them', items: [], have: [], link: '/screen' });

   it('says the sign-up is not finished and gives the way back, never "nothing to do"', async () => {
      supa.setStatus([IN_REVIEW]);
      supa.setNext(next('interview_open', 'finish_interview'));
      const text = await open('/documents');
      expect(text).toContain('But your sign-up is not finished yet.');
      expect(text).toContain('Finish my sign-up');
      expect(text).not.toContain('You don’t need to do anything');
   });

   it('sign-up sent, or the step could not be read: the waiting screen as before', async () => {
      supa.setStatus([IN_REVIEW]);
      for (const n of [next('decision', 'reading'), null]) {
         supa.setNext(n);
         act(() => root.unmount());
         root = createRoot(container);
         const text = await open('/documents');
         expect(text).toContain('You don’t need to do anything until then.');
         expect(text).not.toContain('Finish my sign-up');
      }
   });
});
