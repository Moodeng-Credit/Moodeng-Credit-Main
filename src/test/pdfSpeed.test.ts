// A PDF in the big view opens fast: links made with the list, pdf.js loading while the file downloads, and the last ones
// kept open. Every path and link here is made up.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openPdfCopy } from '@/app/admin/openPdfCopy';
import type { EvidenceRow } from '@/app/admin/scorecard/evidenceRows';
import { useRowPapers } from '@/app/admin/scorecard/useRowPapers';
import type { EvidenceLoad } from '@/app/admin/user/evidenceApi';
import { LINKS_AGAIN_MS, loadFiles, photoLinks } from '@/app/admin/user/files/filesApi';
import type { SentFile, SentItem } from '@/app/admin/user/files/filesModel';
import FilesSection from '@/app/admin/user/files/FilesSection';
import FileViewer from '@/app/admin/user/files/FileViewer';
import { PaperInline } from '@/app/admin/user/files/PaperInline';
import { keptPdf } from '@/app/admin/user/files/pdfKeep';
import { openPdf, type PdfPages } from '@/app/admin/user/files/pdfPages';

type Row = { bucket: string; path: string; open_path: string | null };
const io = vi.hoisted(() => ({
   rows: [] as Row[],
   lockedFails: false,
   lockedReads: 0,
   /** Every read, by table or function. */
   reads: [] as string[],
   /** The Messenger files cannot be read this many more times. */
   chatFails: 0,
   incomeDocs: [] as unknown[],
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
   const from = (table: string) => {
      io.reads.push(table);
      if (table === 'locked_pdfs') io.lockedReads += 1;
      const want: Record<string, string> = {};
      const q = {
         select: () => q,
         order: () => q,
         is: () => q,
         limit: () => q,
         then: (ok: (v: unknown) => unknown) =>
            Promise.resolve({ data: table === 'income_documents' ? io.incomeDocs : [], error: null }).then(ok),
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
   const functions = {
      invoke: async (_name: string, { body }: { body: { action: string } }) => {
         io.reads.push(body.action);
         const fails = body.action === 'messenger_files' && io.chatFails > 0;
         if (fails) io.chatFails -= 1;
         return fails ? { data: null, error: new Error('down') } : { data: { saved: [], files: [] }, error: null };
      }
   };
   const rpc = async () => ({ data: null, error: null });
   return { getSupabaseBrowserClient: () => ({ from, storage, functions, rpc }) };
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
   io.reads.length = 0;
   io.chatFails = 0;
   io.incomeDocs = [];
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

   it('the same list again gets the same links for 5 minutes; one with a link missing is made again', async () => {
      vi.useFakeTimers();
      try {
         const list = [file('k1/a.jpg'), file('k1/b.pdf')];
         const first = photoLinks(list);
         // In any order, and while the first ones are still being made.
         expect(await photoLinks([...list].reverse())).toBe(await first);
         expect(io.sign).toHaveBeenCalledTimes(1);
         vi.advanceTimersByTime(LINKS_AGAIN_MS);
         await photoLinks(list);
         expect(io.sign).toHaveBeenCalledTimes(2);
         io.sign.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
         expect(await photoLinks([file('k2/a.jpg')])).toEqual({});
         expect(await photoLinks([file('k2/a.jpg')])).toEqual({ 'k2/a.jpg': 'https://x.test/income-docs/k2/a.jpg' });
      } finally {
         vi.useRealTimers();
      }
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
      expect(io.reads).toEqual([]);
      act(() => papers?.rows.warm?.());
      // The reads of loadFiles have started.
      expect(io.reads.length).toBeGreaterThan(0);
      await settle();
      expect(papers).toMatchObject({ isOpen: false, about: null });
   });

   const chatReads = () => io.reads.filter((r) => r === 'messenger_files').length;
   it('"Files they sent" and the evidence card on one page: their files are read once', async () => {
      function Page() {
         useRowPapers('p1', { cardReady: true });
         return h(FilesSection, { userId: 'p1' });
      }
      act(() => root.render(h(Page)));
      await settle();
      expect(host.textContent).toContain('Nothing sent yet');
      expect(chatReads()).toBe(1);
   });

   it('the card reads them by itself once it is drawn, before any tap', async () => {
      function Card({ cardReady }: { cardReady: boolean }) {
         useRowPapers('p2', { cardReady });
         return null;
      }
      act(() => root.render(h(Card, { cardReady: false })));
      await settle();
      expect(chatReads()).toBe(0);
      act(() => root.render(h(Card, { cardReady: true })));
      await settle();
      expect(chatReads()).toBe(1);
   });

   it('a second tap on a row that shows nothing reads again', async () => {
      let papers: ReturnType<typeof useRowPapers> | null = null;
      function Card() {
         papers = useRowPapers('p3');
         return null;
      }
      const row = { key: 'payslip', label: 'Payslip', state: 'covered', word: '', fact: '' } as EvidenceRow;
      act(() => root.render(h(Card)));
      io.chatFails = 1;
      for (const [says, reads] of [
         [/Could not load everything \(Messenger files\)/, 1],
         [/^No paper here/, 2],
         [/^No paper here/, 3]
      ] as const) {
         act(() => papers?.rows.see(row));
         await settle();
         expect((papers as ReturnType<typeof useRowPapers> | null)?.rows.say?.text).toMatch(says);
         expect(chatReads()).toBe(reads);
      }
   });

   const openInline = (path: string) =>
      act(() =>
         root.render(
            h(PaperInline, {
               label: 'Payslip',
               items: [
                  {
                     key: path,
                     name: 'Payslip',
                     files: [file(path)],
                     place: 'Proof page',
                     at: '2026-12-10T05:00:00Z'
                  } as unknown as SentItem
               ],
               urls: {},
               quoted: null,
               onBig: vi.fn(),
               onClose: vi.fn()
            })
         )
      );
   it.each([
      ['the panel under a row', 'n/inline.pdf', openInline],
      ['the big view', 'n/big.pdf', (path: string) => show([path], {})]
   ])('a PDF opened in %s while its links are being made waits for them', async (_where, path, open) => {
      let signed: () => void = () => undefined;
      io.sign.mockImplementation(async (bucket: string, paths: string[]) => {
         await new Promise<void>((done) => (signed = done));
         return { data: paths.map((p) => ({ path: p, signedUrl: `https://x.test/${bucket}/${p}` })), error: null };
      });
      io.getDocument.mockReturnValueOnce(doc(1).task);
      const links = photoLinks([file(path)]);
      await open(path);
      await settle();
      expect(get).not.toHaveBeenCalled();
      signed();
      await links;
      await settle();
      expect(get.mock.calls).toEqual([[`https://x.test/income-docs/${path}`]]);
      expect(host.querySelector('img[src="blob:page"]')).not.toBeNull();
      // The list's own look at the locked files, and no second one for this file alone.
      expect(io.lockedReads).toBe(1);
      expect(io.signOne).not.toHaveBeenCalled();
   });

   it('a tap long after the card was drawn: new links for the whole list first, no try with one that ran out', async () => {
      const paper = {
         id: 'd1',
         files: [{ path: 'n/late.pdf', name: 'late.pdf', mime: 'application/pdf', size: 1 }],
         status: 'done',
         doc_type: 'payslip',
         verdict: 'looks_good',
         created_at: '2026-12-10T05:00:00.000Z'
      };
      io.incomeDocs = [paper];
      let turn = 0;
      io.sign.mockImplementation(async (_b: string, paths: string[]) => {
         turn += 1;
         return { data: paths.map((p) => ({ path: p, signedUrl: `https://x.test/${turn}/${p}` })), error: null };
      });
      io.getDocument.mockReturnValueOnce(doc(1).task);
      const row = { key: 'payslip', label: 'Payslip', state: 'covered', word: '', fact: '' } as EvidenceRow;
      let tap: () => void = () => undefined;
      function Card() {
         const { rows } = useRowPapers('late', { cardReady: true });
         tap = () => rows.see(row);
         return rows.openRow
            ? h(PaperInline, { label: 'Payslip', items: rows.items, urls: rows.urls, quoted: null, onBig: rows.big, onClose: rows.close })
            : null;
      }
      act(() => root.render(h(Card)));
      await settle();
      expect(io.sign).toHaveBeenCalledTimes(1);
      const later = Date.now() + 11 * 60_000;
      vi.spyOn(Date, 'now').mockImplementation(() => later);
      act(() => tap());
      await settle();
      expect(get.mock.calls).toEqual([['https://x.test/2/n/late.pdf']]);
      expect(host.querySelector('img[src="blob:page"]')).not.toBeNull();
      expect(io.signOne).not.toHaveBeenCalled();
   });

   it('the links that were on their way failed: a new one is made', async () => {
      io.sign.mockResolvedValue({ data: null, error: { message: 'down' } });
      io.getDocument.mockReturnValueOnce(doc(1).task);
      void photoLinks([file('n/lost.pdf')]);
      openInline('n/lost.pdf');
      await settle();
      expect(get.mock.calls).toEqual([['https://x.test/fresh/income-docs/n/lost.pdf']]);
   });
});

describe('one read of their files', () => {
   const chatReads = () => io.reads.filter((r) => r === 'messenger_files').length;
   it('given again for a minute; not after it, not when asked for a new one, not when a place failed', async () => {
      vi.useFakeTimers();
      try {
         const first = loadFiles('r1');
         expect(loadFiles('r1')).toBe(first);
         await first;
         expect(loadFiles('r1')).toBe(first);
         expect(loadFiles('r2')).not.toBe(first);
         const again = loadFiles('r1', undefined, { fresh: true });
         expect(again).not.toBe(first);
         expect(loadFiles('r1')).toBe(again);
         vi.advanceTimersByTime(60_000);
         expect(loadFiles('r1')).not.toBe(again);
         io.chatFails = 1;
         expect((await loadFiles('r3')).failed).toEqual(['Messenger files']);
         expect((await loadFiles('r3')).failed).toEqual([]);
      } finally {
         vi.useRealTimers();
      }
   });

   it('the page’s own evidence read is used, and a new one means a new read', async () => {
      const evidence = () => Promise.resolve({ statements: [] } as unknown as EvidenceLoad);
      const mine = evidence();
      const first = loadFiles('e1', mine);
      expect(loadFiles('e1', mine)).toBe(first);
      expect(loadFiles('e1')).toBe(first);
      expect(loadFiles('e1', evidence())).not.toBe(first);
      await first;
      expect(chatReads()).toBe(2);
   });

   it('a read made before the page had its evidence read serves it too; a later evidence read still reads again', async () => {
      const evidence = () => Promise.resolve({ statements: [] } as unknown as EvidenceLoad);
      const before = chatReads();
      // "Files they sent" is drawn before the page has set its evidence read, then again with it.
      const first = loadFiles('e2');
      const pages = evidence();
      expect(loadFiles('e2', pages)).toBe(first);
      expect(loadFiles('e2', pages)).toBe(first);
      // The team changed something: the page reads its evidence again.
      const newer = loadFiles('e2', evidence());
      expect(newer).not.toBe(first);
      await Promise.all([first, newer]);
      expect(chatReads() - before).toBe(2);
   });
});
