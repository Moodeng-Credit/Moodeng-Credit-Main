// A PDF in the big view opens fast: links made with the list, pdf.js loading while the file downloads, and the last ones
// kept open. Every path and link here is made up.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openPdfCopy } from '@/app/admin/openPdfCopy';
import { useRowPapers } from '@/app/admin/scorecard/useRowPapers';
import { photoLinks } from '@/app/admin/user/files/filesApi';
import type { SentFile, SentItem } from '@/app/admin/user/files/filesModel';
import FileViewer from '@/app/admin/user/files/FileViewer';
import { keptPdf } from '@/app/admin/user/files/pdfKeep';
import { openPdf, type PdfPages } from '@/app/admin/user/files/pdfPages';

type Row = { bucket: string; path: string; open_path: string | null };
const io = vi.hoisted(() => ({
   rows: [] as Row[],
   lockedFails: false,
   lockedReads: 0,
   sign: vi.fn(),
   signOne: vi.fn(),
   pdfjsAsked: false,
   getDocument: vi.fn()
}));
vi.mock('pdfjs-dist', () => {
   io.pdfjsAsked = true;
   return { GlobalWorkerOptions: {}, getDocument: io.getDocument };
});
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '/worker.js' }));
vi.mock('@/lib/supabase/client', () => {
   const answer = (data: unknown) => (io.lockedFails ? { data: null, error: { message: 'down' } } : { data, error: null });
   const from = () => {
      io.lockedReads += 1;
      const want: Record<string, string> = {};
      const q = {
         select: () => q,
         eq: (k: string, v: string) => {
            want[k] = v;
            return q;
         },
         in: async (_k: string, paths: string[]) => answer(io.rows.filter((r) => paths.includes(r.path))),
         maybeSingle: async () => answer(io.rows.find((r) => r.bucket === want.bucket && r.path === want.path) ?? null)
      };
      return q;
   };
   const storage = {
      from: (bucket: string) => ({
         createSignedUrls: (paths: string[]) => io.sign(bucket, paths),
         createSignedUrl: (path: string) => io.signOne(bucket, path)
      })
   };
   const functions = { invoke: async () => ({ data: { saved: [] }, error: null }) };
   return { getSupabaseBrowserClient: () => ({ from, storage, functions }) };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const file = (path: string, over: Partial<SentFile> = {}): SentFile => ({
   path,
   name: null,
   kind: /\.pdf$/.test(path) ? 'pdf' : 'photo',
   origin: 'income_doc',
   url: null,
   ...over
});

beforeEach(() => {
   io.rows = [];
   io.lockedFails = false;
   io.lockedReads = 0;
   io.sign.mockReset().mockImplementation(async (bucket: string, paths: string[]) => ({
      data: paths.map((path) => ({ path, signedUrl: `https://x.test/${bucket}/${path}` })),
      error: null
   }));
   io.signOne.mockReset().mockImplementation(async (bucket: string, path: string) => ({
      data: { signedUrl: `https://x.test/fresh/${bucket}/${path}` },
      error: null
   }));
});

// Before anything else opens a PDF: pdf.js is asked for once in this file.
describe('openPdf', () => {
   it('asks for pdf.js while the file is still downloading', async () => {
      io.getDocument.mockReturnValueOnce({ promise: Promise.resolve({ numPages: 3 }) });
      let arrived: (b: ArrayBuffer) => void = () => undefined;
      const opening = openPdf(new Promise<ArrayBuffer>((done) => (arrived = done)));
      await vi.waitFor(() => expect(io.pdfjsAsked).toBe(true));
      expect(io.getDocument).not.toHaveBeenCalled();
      const bytes = new ArrayBuffer(4);
      arrived(bytes);
      expect((await opening).count).toBe(3);
      expect(io.getDocument).toHaveBeenCalledWith({ data: bytes });
   });

   it('a page that could not be drawn is tried again', async () => {
      const getPage = vi.fn().mockRejectedValue(new Error('broken'));
      io.getDocument.mockReturnValueOnce({ promise: Promise.resolve({ numPages: 1, getPage }) });
      const pdf = await openPdf(new ArrayBuffer(1));
      await expect(pdf.page(1)).rejects.toThrow('broken');
      await expect(pdf.page(1)).rejects.toThrow('broken');
      expect(getPage).toHaveBeenCalledTimes(2);
   });
});

describe('links for the list', () => {
   it('photos and PDFs in one request per store; an unlocked copy under the path of the file they sent', async () => {
      io.rows = [
         { bucket: 'income-docs', path: 'u1/locked.pdf', open_path: 'u1/locked-open.pdf' },
         { bucket: 'income-docs', path: 'u1/still.pdf', open_path: null },
         // The same path in another store is another file.
         { bucket: 'proof-requests', path: 'u1/plain.pdf', open_path: 'u1/not-this.pdf' }
      ];
      const urls = await photoLinks([
         file('u1/a.jpg'),
         file('u1/locked.pdf'),
         file('u1/still.pdf'),
         file('u1/plain.pdf'),
         file('p1/b.pdf', { origin: 'proof_request' }),
         file('m1/c.pdf', { url: 'https://x.test/own' }),
         file('u1/d.mp4', { kind: 'video' })
      ]);
      expect(urls).toEqual({
         'u1/a.jpg': 'https://x.test/income-docs/u1/a.jpg',
         'u1/locked.pdf': 'https://x.test/income-docs/u1/locked-open.pdf',
         'u1/still.pdf': 'https://x.test/income-docs/u1/still.pdf',
         'u1/plain.pdf': 'https://x.test/income-docs/u1/plain.pdf',
         'p1/b.pdf': 'https://x.test/proof-requests/p1/b.pdf',
         'm1/c.pdf': 'https://x.test/own'
      });
      expect(io.sign.mock.calls.map(([bucket]) => bucket).sort()).toEqual(['income-docs', 'proof-requests']);
      expect(io.lockedReads).toBe(1);
   });

   it('the locked list cannot be read: the photos still have their links', async () => {
      io.lockedFails = true;
      const urls = await photoLinks([file('u1/a.jpg'), file('u1/locked.pdf')]);
      expect(urls['u1/a.jpg']).toBe('https://x.test/income-docs/u1/a.jpg');
   });

   it('only photos: the locked list is not asked', async () => {
      await photoLinks([file('u1/a.jpg')]);
      expect(io.lockedReads).toBe(0);
   });
});

describe('PDFs kept open', () => {
   const pdf = () => ({ count: 1, page: vi.fn(), close: vi.fn() }) satisfies PdfPages;

   it('opens the same one once, and closes the longest unused when there are more than 6', async () => {
      const made = new Map<string, ReturnType<typeof pdf>>();
      const open = vi.fn();
      const get = (path: string) =>
         keptPdf(path, async () => {
            open(path);
            const p = pdf();
            made.set(path, p);
            return p;
         });
      for (const n of [1, 2, 3, 4, 5, 6]) await get(`k/${n}.pdf`);
      expect(await get('k/1.pdf')).toBe(made.get('k/1.pdf'));
      expect(open).toHaveBeenCalledTimes(6);
      await get('k/7.pdf');
      await vi.waitFor(() => expect(made.get('k/2.pdf')?.close).toHaveBeenCalledTimes(1));
      expect([...made].filter(([, p]) => p.close.mock.calls.length).map(([path]) => path)).toEqual(['k/2.pdf']);
   });

   it('one that did not open is tried again', async () => {
      const open = vi.fn<() => Promise<PdfPages>>().mockRejectedValueOnce(new Error('no')).mockResolvedValue(pdf());
      await expect(keptPdf('k/bad.pdf', open)).rejects.toThrow('no');
      await expect(keptPdf('k/bad.pdf', open)).resolves.toMatchObject({ count: 1 });
      expect(open).toHaveBeenCalledTimes(2);
   });
});

describe('openPdfCopy', () => {
   it('asks once about a file that is not locked or has its copy, every time about one still locked', async () => {
      io.rows = [
         { bucket: 'income-docs', path: 'c/open.pdf', open_path: 'c/open-copy.pdf' },
         { bucket: 'income-docs', path: 'c/locked.pdf', open_path: null }
      ];
      const twice = async (path: string) => {
         io.lockedReads = 0;
         const got = [await openPdfCopy('income-docs', path), await openPdfCopy('income-docs', path)];
         return { got, asked: io.lockedReads };
      };
      expect(await twice('c/plain.pdf')).toEqual({ got: ['c/plain.pdf', 'c/plain.pdf'], asked: 1 });
      expect(await twice('c/open.pdf')).toEqual({ got: ['c/open-copy.pdf', 'c/open-copy.pdf'], asked: 1 });
      expect(await twice('c/locked.pdf')).toEqual({ got: ['c/locked.pdf', 'c/locked.pdf'], asked: 2 });
      io.lockedFails = true;
      expect(await twice('c/unknown.pdf')).toEqual({ got: ['c/unknown.pdf', 'c/unknown.pdf'], asked: 2 });
   });

   it('believes "no row" for five minutes only: the AI may find the file locked later', async () => {
      io.rows = [];
      vi.useFakeTimers();
      try {
         expect(await openPdfCopy('income-docs', 'c/later.pdf')).toBe('c/later.pdf');
         io.rows = [{ bucket: 'income-docs', path: 'c/later.pdf', open_path: 'c/later-copy.pdf' }];
         vi.advanceTimersByTime(4 * 60_000);
         expect(await openPdfCopy('income-docs', 'c/later.pdf')).toBe('c/later.pdf');
         vi.advanceTimersByTime(2 * 60_000);
         expect(await openPdfCopy('income-docs', 'c/later.pdf')).toBe('c/later-copy.pdf');
      } finally {
         vi.useRealTimers();
      }
   });
});

describe('on the screen', () => {
   let host: HTMLDivElement;
   let root: Root;
   const get = vi.fn();
   const settle = async () => {
      for (let i = 0; i < 6; i += 1) await act(async () => new Promise((r) => setTimeout(r, 0)));
   };
   beforeEach(() => {
      get.mockReset().mockImplementation(async () => new Response(new ArrayBuffer(2)));
      vi.stubGlobal('fetch', get);
      vi.stubGlobal('requestIdleCallback', (run: () => void) => window.setTimeout(run, 0));
      vi.stubGlobal('cancelIdleCallback', (id: number) => window.clearTimeout(id));
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['x'])));
      URL.createObjectURL = vi.fn(() => 'blob:page');
      URL.revokeObjectURL = vi.fn();
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
   });
   const doc = (numPages: number) => {
      const getPage = vi.fn(async () => ({
         getViewport: () => ({ width: 10, height: 10 }),
         render: () => ({ promise: Promise.resolve() })
      }));
      return { getPage, task: { promise: Promise.resolve({ numPages, getPage, loadingTask: { destroy: vi.fn() } }) } };
   };
   const show = (paths: string[], urls: Record<string, string>, at = 0) => {
      const items = paths.map(
         (path) =>
            ({
               key: path,
               name: path,
               group: 'pay',
               files: [file(path)],
               facts: [],
               again: [],
               at: '2026-12-10T05:00:00Z'
            }) as unknown as SentItem
      );
      return act(async () =>
         root.render(
            h(FileViewer, {
               userId: 'u1',
               items,
               order: paths,
               open: { key: paths[at], file: 0 },
               setOpen: vi.fn(),
               onClose: vi.fn(),
               onMark: vi.fn(),
               urls
            })
         )
      );
   };
   const page = () => host.querySelector('.pt-page')?.getAttribute('src');

   it('uses the ready link, gets the next page and the next file ready, and opens again without a download', async () => {
      const one = doc(3);
      const two = doc(1);
      io.getDocument.mockReturnValueOnce(one.task).mockReturnValueOnce(two.task);
      const paths = ['v/one.pdf', 'v/two.pdf', 'v/three.pdf'];
      const urls = Object.fromEntries(paths.map((p) => [p, `https://x.test/${p}`]));
      await show(paths, urls);
      await settle();
      expect(page()).toBe('blob:page');
      expect(one.getPage.mock.calls).toEqual([[1], [2]]);
      // One file ahead, not two.
      expect(get.mock.calls).toEqual([['https://x.test/v/one.pdf'], ['https://x.test/v/two.pdf']]);
      expect(two.getPage).not.toHaveBeenCalled();
      act(() => root.unmount());
      root = createRoot(host);
      await show(paths, urls);
      await settle();
      expect(page()).toBe('blob:page');
      expect(get).toHaveBeenCalledTimes(2);
      expect(io.signOne).not.toHaveBeenCalled();
   });

   it('a next file that does not open is not asked for again on every page', async () => {
      const one = doc(4);
      io.getDocument.mockReturnValueOnce(one.task);
      get.mockImplementation(async (link: string) => new Response(new ArrayBuffer(2), { status: link.includes('shut') ? 400 : 200 }));
      await show(['s/one.pdf', 's/shut.pdf'], { 's/one.pdf': 'https://x.test/s/one.pdf', 's/shut.pdf': 'https://x.test/s/shut.pdf' });
      await settle();
      expect(get).toHaveBeenCalledTimes(3);
      for (let turn = 0; turn < 2; turn += 1) {
         act(() => void host.querySelector('dialog')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
         await settle();
      }
      expect(one.getPage.mock.calls).toEqual([[1], [2], [3], [4]]);
      expect(get).toHaveBeenCalledTimes(3);
   });

   it('nothing ahead while the tab is hidden', async () => {
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      const one = doc(2);
      io.getDocument.mockReturnValueOnce(one.task);
      await show(['h/one.pdf', 'h/two.pdf'], { 'h/one.pdf': 'https://x.test/h1', 'h/two.pdf': 'https://x.test/h2' });
      await settle();
      expect(page()).toBe('blob:page');
      expect(one.getPage).toHaveBeenCalledTimes(1);
      expect(get).toHaveBeenCalledTimes(1);
      hidden.mockRestore();
   });

   it('the ready link ran out: a new one is made; when that fails too it says so', async () => {
      get.mockResolvedValueOnce(new Response(null, { status: 400 }));
      io.getDocument.mockReturnValueOnce(doc(1).task);
      await show(['w/old.pdf'], { 'w/old.pdf': 'https://x.test/old' });
      await settle();
      expect(get.mock.calls).toEqual([['https://x.test/old'], ['https://x.test/fresh/income-docs/w/old.pdf']]);
      expect(page()).toBe('blob:page');
      get.mockReset().mockImplementation(async () => new Response(null, { status: 400 }));
      await show(['w/gone.pdf'], { 'w/gone.pdf': 'https://x.test/gone' });
      await settle();
      expect(get).toHaveBeenCalledTimes(2);
      expect(host.textContent).toContain('This PDF does not open here');
   });

   it('the pointer on the button starts the read and opens nothing', async () => {
      let papers: ReturnType<typeof useRowPapers> | null = null;
      function Card() {
         papers = useRowPapers('u1');
         return null;
      }
      act(() => root.render(h(Card)));
      expect(io.lockedReads).toBe(0);
      act(() => papers?.rows.warm?.());
      // The reads of loadFiles have started.
      expect(io.lockedReads).toBeGreaterThan(0);
      await settle();
      expect(papers).toMatchObject({ isOpen: false, about: null });
   });
});
