// 2026-12-26: Proof requests signed every photo again on each redraw (about 42 times each in 10 seconds) and the database
// ran out of connections. A photo's link is asked for once, in one request with the others, and only near the screen.
import { act, type ComponentType, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ProofRequestsSection from '@/app/admin/ProofRequestsSection';
import { incomeDocBucket, useTileLinks } from '@/app/admin/useTileLinks';

const store = vi.hoisted(() => ({
   /** Every request for links: the bucket and the paths in it. */
   calls: [] as Array<{ bucket: string; paths: string[] }>,
   down: false
}));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      storage: {
         from: (bucket: string) => ({
            createSignedUrls: async (paths: string[]) => {
               store.calls.push({ bucket, paths });
               if (store.down) return { data: null, error: new Error('too many clients already') };
               return { data: paths.map((path) => ({ path, signedUrl: `https://example.test/${path}`, error: null })), error: null };
            }
         })
      }
   })
}));
const admin = vi.hoisted(() => ({
   listProofRequests: vi.fn(),
   listParkedForInfo: vi.fn(async () => ({})),
   adminPaperChecks: vi.fn(async () => ({ people: {}, not_checked: {} })),
   proofFileUrl: vi.fn(async (path: string) => {
      store.calls.push({ bucket: 'proof-requests', paths: [path] });
      return `https://example.test/${path}`;
   }),
   incomeDocumentUrl: vi.fn(),
   resendProofRequest: vi.fn(),
   reviewProofRequest: vi.fn()
}));
vi.mock('@/app/admin/adminSupabase', () => admin);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
   store.calls = [];
   store.down = false;
   // Without it every row counts as on screen.
   vi.stubGlobal('IntersectionObserver', undefined);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.unstubAllGlobals();
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 60))));
const signed = () => store.calls.flatMap((c) => c.paths).sort();
const pictures = () => [...host.querySelectorAll('img')].map((i) => i.getAttribute('src')).sort();

/** A row whose parent passes a new array on every redraw. */
function Row({ paths }: { paths: string[] }) {
   const { ref, urls } = useTileLinks<HTMLDivElement>([...paths], () => 'proof-requests');
   return h(
      'div',
      { ref },
      paths.map((p) => (urls[p] ? h('img', { key: p, src: urls[p], alt: p }) : null))
   );
}
const draw = (...rows: string[][]) =>
   act(async () =>
      root.render(
         h(
            'div',
            null,
            rows.map((paths, i) => h(Row, { key: i, paths }))
         )
      )
   );

describe('photo links in the admin lists', () => {
   it('Proof requests asks for each photo once, however often the list redraws', async () => {
      const file = (item: string, name: string, mime = 'image/jpeg') => ({ item, path: `list/${name}`, name, mime });
      admin.listProofRequests.mockResolvedValue([
         {
            id: 'r1',
            token: 'tok-r1',
            items: [
               { id: 'cf_bank', kind: 'file', label: 'Bank statement' },
               { id: 'cf_id', kind: 'file', label: 'Work ID' }
            ],
            message: null,
            status: 'submitted',
            answers: {},
            files: [file('cf_bank', 'a.jpg'), file('cf_bank', 'b.jpg'), file('cf_id', 'c.jpg'), file('cf_id', 'd.pdf', 'application/pdf')],
            created_by: 'team',
            created_at: '2026-12-02T07:16:00.000Z',
            expires_at: '2026-12-09T00:00:00.000Z',
            sent_at: null,
            sent_via: [],
            opened_at: null,
            submitted_at: '2026-12-02T07:16:00.000Z',
            submit_count: 1,
            review: null,
            review_note: null,
            reviewed_at: null,
            reviewed_by: null,
            ai_read: null,
            user: { id: 'u1', username: 'someone', display_name: 'Someone' }
         }
      ]);
      const Section = ProofRequestsSection as ComponentType<{ userId: string; onCount: () => void }>;
      const list = () => act(async () => root.render(h(MemoryRouter, null, h(Section, { userId: 'u1', onCount: () => undefined }))));
      await list();
      await settle();
      for (let i = 0; i < 10; i++) await list();
      await settle();
      expect(signed()).toEqual(['list/a.jpg', 'list/b.jpg', 'list/c.jpg']);
      expect(store.calls).toHaveLength(1);
      expect(pictures()).toEqual(['https://example.test/list/a.jpg', 'https://example.test/list/b.jpg', 'https://example.test/list/c.jpg']);
   });

   it('asks only for the new photo when one is added, and for nothing when a row is drawn again', async () => {
      await draw(['add/a.jpg']);
      await settle();
      await draw(['add/a.jpg', 'add/b.jpg']);
      await settle();
      await draw();
      await draw(['add/a.jpg', 'add/b.jpg']);
      await settle();
      expect(store.calls.map((c) => c.paths)).toEqual([['add/a.jpg'], ['add/b.jpg']]);
      expect(pictures()).toHaveLength(2);
   });

   it('a refused request is not repeated by redraws, only when the row is opened again', async () => {
      store.down = true;
      await draw(['down/a.jpg']);
      await settle();
      for (let i = 0; i < 5; i++) await draw(['down/a.jpg']);
      await settle();
      expect(store.calls).toHaveLength(1);
      expect(pictures()).toEqual([]);
      store.down = false;
      await draw();
      await draw(['down/a.jpg']);
      await settle();
      expect(store.calls).toHaveLength(2);
      expect(pictures()).toEqual(['https://example.test/down/a.jpg']);
   });

   it('asks for nothing until the row is near the screen', async () => {
      const seen = new Map<Element, () => void>();
      vi.stubGlobal(
         'IntersectionObserver',
         class {
            constructor(private tell: (entries: Array<{ isIntersecting: boolean }>) => void) {}
            observe(el: Element) {
               seen.set(el, () => this.tell([{ isIntersecting: true }]));
            }
            disconnect() {}
         }
      );
      await draw(['far/a.jpg'], ['far/b.jpg']);
      await settle();
      expect(store.calls).toEqual([]);
      await act(async () => [...seen.values()][1]());
      await settle();
      expect(signed()).toEqual(['far/b.jpg']);
   });

   it('looks for a sign-up history with the pre-screening files', () => {
      expect(incomeDocBucket(`${'a1'.repeat(16)}/history.jpg`)).toBe('pre-screenings');
      expect(incomeDocBucket('someone/payslip.jpg')).toBe('income-docs');
   });
});
