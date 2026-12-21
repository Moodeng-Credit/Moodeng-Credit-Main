// The Documents page opened from a "Help Moodeng say yes" card (?again=1&send=payslip …): straight to sending that one
// document, even when an earlier send is approved or in review. Without ?send= the page is as before. When the page
// has its own question waiting (e.g. "send the other payslip"), that question comes first. Made-up borrower only.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const supa = vi.hoisted(() => {
   let status: unknown = null;
   const chain: unknown = new Proxy(function () {} as unknown as object, {
      get(_t, p) {
         if (p === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
         return chain;
      },
      apply() {
         return chain;
      }
   });
   const rpc = (fn: string) => Promise.resolve({ data: fn === 'get_my_income_document' ? status : null, error: null });
   return {
      setStatus: (s: unknown) => {
         status = s;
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
});
