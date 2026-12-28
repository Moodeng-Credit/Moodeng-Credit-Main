// "See the paper" on the evidence card drops the papers down under the row, in the page. The whole card is drawn, with made-up
// papers of a made-up person; only the reads, the links and pdf.js are stand-ins.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as FilesApi from '@/app/admin/user/files/filesApi';
import type * as MarksModule from '@/app/admin/user/files/useMarks';
import { partsOn } from '@/app/admin/call/sectionMap';
import BorrowerScorecard from '@/app/admin/scorecard/BorrowerScorecard';
import type { SentItem } from '@/app/admin/user/files/filesModel';
import { PaperInline } from '@/app/admin/user/files/PaperInline';
import type { Dossier } from '@/app/admin/user/userDossierModel';

import { betFacts } from '../../supabase/functions/_shared/betWhose';

const io = vi.hoisted(() => ({
   docs: [] as unknown[],
   evidence: null as unknown,
   load: vi.fn(),
   fresh: vi.fn(),
   open: vi.fn(),
   marks: vi.fn(),
   pages: 3
}));
vi.mock('@/app/admin/sharedLoads', () => ({
   sharedDossier: async () => null,
   sharedIncomeDocs: async () => io.docs,
   sharedRiskChecks: async () => null,
   sharedAiRead: async () => null,
   sharedVideoAnswers: async () => null,
   sharedProofRequests: async () => []
}));
vi.mock('@/app/admin/user/evidenceApi', () => ({ sharedEvidence: async () => io.evidence, loadPaperNotes: async () => [] }));
vi.mock('@/app/admin/scorecard/MissedByChecks', () => ({ MissedByChecks: () => null }));
vi.mock('@/app/admin/scorecard/PapersPassBlock', () => ({ PapersPassBlock: () => null }));
vi.mock(
   '@/app/admin/user/files/filesApi',
   async () =>
      ({
         loadFiles: io.load,
         photoLinks: vi.fn(async (files: Array<{ path: string }>) =>
            Object.fromEntries(files.map((f) => [f.path, `https://x.test/${f.path}`]))
         ),
         freshLink: io.fresh,
         listLink: vi.fn(async (f: { path: string }) => `https://x.test/${f.path}`),
         saveLabelCheck: vi.fn()
      }) satisfies Partial<typeof FilesApi>
);
vi.mock('@/app/admin/user/files/pdfPages', () => ({ openPdf: io.open }));
vi.mock('@/app/admin/user/files/useMarks', async (original) => {
   const real = await original<typeof MarksModule>();
   return {
      ...real,
      useMarks: (...args: unknown[]) => {
         io.marks(...args);
         return { of: () => [], again: () => undefined, ready: true, markable: false };
      }
   };
});
vi.mock('@/lib/supabase/client', () => {
   const q: Record<string, unknown> = {};
   for (const m of ['select', 'eq', 'order', 'limit', 'in', 'is', 'upsert']) q[m] = () => q;
   q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
   return { getSupabaseBrowserClient: () => ({ from: () => q, rpc: async () => ({ data: null, error: null }) }) };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const USER = '00000000-0000-4000-8000-000000000001';
const slipDoc = (id: string, path: string, from: string, to: string, over: Record<string, unknown> = {}) => ({
   id,
   files: [{ path, name: path, mime: /pdf$/.test(path) ? 'application/pdf' : 'image/jpeg', size: 1 }],
   status: 'done',
   doc_type: 'payslip',
   verdict: 'looks_good',
   flags: [],
   created_at: `${to}T05:00:00.000Z`,
   extracted: {
      currency: 'PHP',
      period_start: from,
      period_end: to,
      payslip: {
         employer: 'Sample Trading Inc.',
         gross_pay: 12000,
         net_pay: 11000,
         total_deductions: 1000,
         deduction_lines: [{ label: 'SSS', amount: 1000 }]
      }
   },
   ...over
});
const PDF = slipDoc('new', 'u/new.pdf', '2026-11-16', '2026-11-30');
const PHOTO = slipDoc('old', 'u/old.jpg', '2026-11-01', '2026-11-15');
const BILL = { ...slipDoc('bill', 'u/bill.jpg', '2026-11-01', '2026-11-15'), doc_type: 'bill', extracted: null };
const HISTORY = {
   ...slipDoc('hist', 'u/hist.jpg', '2026-11-01', '2026-11-30'),
   doc_type: 'gcash_history',
   extracted: { currency: 'PHP', period_start: '2026-11-01', period_end: '2026-11-30' }
};
const input = (docs: unknown[]) => ({
   docs,
   dossierDocs: [],
   proofs: [],
   statements: [],
   prescreens: [],
   messenger: [],
   scans: [],
   checks: [],
   sentFor: {}
});
const dossier = {
   user: { id: USER, username: 'test_borrower', display_name: 'Test Borrower', market: 'ph', about_kids: 2 },
   loans: [],
   access_requests: [],
   kyc: [],
   kyc_declines: [],
   call_screenings: [],
   call_transcripts: [],
   no_shows: [],
   prescreens: [],
   income_docs: [],
   linked_alert: null
} as unknown as Dossier;

let host: HTMLDivElement;
let root: Root;
const settle = async () => {
   for (let i = 0; i < 8; i += 1) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const q = (sel: string) => host.querySelector<HTMLElement>(sel);
const all = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)];
const tap = async (el: Element | null | undefined) => {
   act(() => (el as HTMLElement).click());
   await settle();
};
const see = (row: string) => q(`[data-cell="${row}"] [data-testid="see-paper"]`);
const alts = () => all('[data-testid="paper-inline"] img').map((i) => i.getAttribute('alt'));

beforeEach(() => {
   vi.clearAllMocks();
   io.evidence = null;
   io.docs = [PDF, PHOTO, HISTORY];
   io.load.mockResolvedValue({ failed: [], input: input([PDF, PHOTO, HISTORY, BILL]) });
   io.fresh.mockImplementation(async (f: { path: string }) => `https://x.test/fresh/${f.path}`);
   io.pages = 3;
   io.open.mockImplementation(async (data: Promise<ArrayBuffer>) => {
      await data;
      return { count: io.pages, page: async (n: number) => `blob:page-${n}`, close: vi.fn() };
   });
   vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new ArrayBuffer(1)))
   );
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.unstubAllGlobals();
});

describe('the papers under a row', () => {
   const onPaperOpen = vi.fn();
   const draw = async () => {
      act(() => root.render(h(BorrowerScorecard, { userId: USER, dossier, onPaperOpen })));
      await settle();
   };

   it('a tap shows every page of every paper under the row, with the sums above; a second tap puts them away', async () => {
      await draw();
      expect(q('[data-testid="payslip-split"]')).toBeNull();
      expect(see('payslip')?.getAttribute('aria-expanded')).toBe('false');
      await tap(see('payslip'));
      const panel = q('[data-cell="payslip"] > [data-testid="paper-inline"]');
      expect(panel?.getAttribute('aria-label')).toBe('Papers: Payslip');
      expect(panel?.className).toContain('ph-no-capture');
      expect(panel?.dataset.clarityMask).toBe('true');
      expect(panel?.querySelector('h4')?.textContent).toBe('The papers: 2');
      expect(alts()).toEqual(['Payslip, page 1 of 3', 'Payslip, page 2 of 3', 'Payslip, page 3 of 3', 'Payslip']);
      expect(q('dialog')).toBeNull();
      const sums = q('[data-cell="payslip"] [data-testid="payslip-split"]');
      expect(sums && panel && sums.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(see('payslip')?.textContent).toBe('Hide');
      expect(see('payslip')?.getAttribute('aria-label')).toBe('Hide the paper: Payslip');
      expect(see('payslip')?.getAttribute('aria-expanded')).toBe('true');
      expect(onPaperOpen.mock.calls).toEqual([[true]]);
      await tap(see('payslip'));
      expect(q('[data-testid="paper-inline"]')).toBeNull();
      expect(see('payslip')?.textContent).toBe('Paper');
      expect(onPaperOpen.mock.calls).toEqual([[true], [false]]);
      expect(io.load).toHaveBeenCalledTimes(1);
   });

   it('the rows lie in titled blocks, in order, and a fold opens inside its own row', async () => {
      await draw();
      const blocks = all('[data-testid="evidence-card"] > [data-testid="fold-box"]');
      const rows = (b: HTMLElement) => [...b.querySelectorAll<HTMLElement>('[data-cell]')].map((r) => r.dataset.cell);
      expect(blocks.map((b) => document.getElementById(b.getAttribute('aria-labelledby') ?? '')?.outerHTML.slice(0, 3))).toEqual([
         '<h3',
         '<h3',
         '<h3'
      ]);
      expect(blocks.map((b) => b.querySelector('h3')?.textContent)).toEqual(['Their pay', 'Where the money goes', 'Also checked']);
      expect(rows(blocks[0])).toEqual(['payslip', 'history', 'landing', 'route', 'payday']);
      expect(rows(blocks[1])).toEqual(['bills', 'gambling', 'left']);
      expect(rows(blocks[2]).length).toBeGreaterThan(0);
      // Nothing is open to begin with, the money left included.
      expect(all('[data-testid="evidence-card"] [aria-expanded="true"]')).toEqual([]);
      expect(q('[data-cell="left"] [data-box="after-bills"]')).toBeNull();
      await tap(q('[data-cell="left"] [data-testid="row-details"]'));
      expect(q('[data-cell="left"] [data-box="after-bills"]')).not.toBeNull();
   });

   it('a closed row is one line with all of it in its title; "Details" opens it and says what it opens', async () => {
      await draw();
      const line = () => q('[data-cell="payslip"] [data-testid="evidence-line"]');
      const details = () => q('[data-cell="payslip"] [data-testid="row-details"]');
      expect(line()?.className).toContain('line-clamp-1');
      expect(line()?.title).toContain('received');
      expect(details()?.textContent).toBe('Details');
      expect(details()?.getAttribute('aria-label')).toBe('Details: what is taken from the pay');
      expect(details()?.getAttribute('aria-expanded')).toBe('false');
      await tap(details());
      expect(line()?.className).not.toContain('line-clamp-1');
      expect(line()?.hasAttribute('title')).toBe(false);
      expect(details()?.getAttribute('aria-expanded')).toBe('true');
      expect(q('[data-cell="left"] [data-testid="row-details"]')?.getAttribute('aria-label')).toBe('Details: the sum');
   });

   it('the links have short words and their full names, once each, on the line of the label', async () => {
      await draw();
      const links = all('[data-cell="payslip"] [data-part="links"] button');
      expect(links.map((b) => [b.textContent, b.getAttribute('aria-label')])).toEqual([
         ['Paper', 'See the paper: Payslip'],
         ['Details', 'Details: what is taken from the pay']
      ]);
      expect(all('[data-cell="payslip"] [data-testid="see-paper"]')).toHaveLength(1);
   });

   it('on the narrow card every row is laid out the same: label and status, then the text with the links at its end', async () => {
      vi.stubGlobal(
         'ResizeObserver',
         class {
            cb: (e: unknown[]) => void;
            constructor(cb: (e: unknown[]) => void) {
               this.cb = cb;
            }
            observe() {
               this.cb([{ contentRect: { width: 390 } }]);
            }
            disconnect() {}
         }
      );
      const line = (cell: string, part: string) => /row-start-(\d)/.exec(q(`[data-cell="${cell}"] ${part}`)?.className ?? '')?.[1];
      try {
         await draw();
         // A short label and a long one: the links are in the same place, so they line up down the card.
         for (const cell of ['payslip', 'left'])
            expect([
               line(cell, '[data-part="links"]'),
               line(cell, '[data-part="word"]'),
               line(cell, '[data-testid="evidence-line"]')
            ]).toEqual(['2', '1', '2']);
         // Opened, the text has the whole line and the links come after it.
         await tap(q('[data-cell="payslip"] [data-testid="row-details"]'));
         expect(line('payslip', '[data-part="links"]')).toBe('4');
         expect(q('[data-cell="payslip"] [data-testid="evidence-line"]')?.className).toContain('col-end-5');
      } finally {
         vi.unstubAllGlobals();
         vi.restoreAllMocks();
      }
   });

   it('the main figures go where the page wants them, and nowhere without a place; a press opens the row they are from', async () => {
      await draw();
      expect(document.querySelector('[data-testid="glance"]')).toBeNull();
      const slot = document.createElement('div');
      act(() => root.render(null));
      act(() => root.render(h(BorrowerScorecard, { userId: USER, dossier, glanceSlot: slot })));
      expect(slot.querySelectorAll('[data-testid="glance-loading"] > div')).toHaveLength(4);
      await settle();
      expect(slot.querySelector('[data-testid="glance-loading"]')).toBeNull();
      expect([...slot.querySelectorAll('button')].map((b) => (b as HTMLElement).dataset.tile)).toEqual(['pay', 'left', 'who', 'betting']);
      expect(slot.querySelector('[data-tile="pay"]')?.textContent).toBe('Pay a month₱22,0002 payslips');
      expect(q('[data-cell="payslip"] [data-testid="evidence-line"]')?.textContent).toContain('₱22,000 received');
      const details = () => q('[data-cell="payslip"] [data-testid="row-details"]')?.getAttribute('aria-expanded');
      expect(details()).toBe('false');
      document.body.append(slot);
      await tap(slot.querySelector('[data-tile="pay"]'));
      expect(details()).toBe('true');
      // The row it leads to is marked, once; the figures came where grey lines were, so they fade in.
      expect(q('.ev-landed')?.dataset.cell).toBe('payslip');
      expect(slot.querySelectorAll('.ev-came')).toHaveLength(4);
      // Again: it stays open.
      await tap(slot.querySelector('[data-tile="pay"]'));
      expect(details()).toBe('true');
      slot.remove();
      expect(partsOn(host).map((x) => x.key)).toEqual(['evidence', 'told']);
      expect(q('[data-part="told"] [data-testid="emma-checklist"]')).not.toBeNull();
      expect(q('[data-part="evidence"]')?.dataset.attention).toBe(
         String(q('[data-cell][data-state="ask"], [data-cell][data-state="found"]') !== null)
      );
   });

   it('on the wide card an opened row has the whole width for its text, with the status next to the label', async () => {
      await draw();
      const at = (part: string) => q(`[data-cell="payslip"] ${part}`)?.className ?? '';
      expect(at('[data-testid="evidence-line"]')).toContain('col-start-3');
      await tap(q('[data-cell="payslip"] [data-testid="row-details"]'));
      expect(at('[data-testid="evidence-line"]')).toContain('col-start-2 col-end-5 row-start-2');
      expect(at('[data-part="word"]')).toContain('col-start-3 row-start-1');
      expect(at('[data-part="links"]')).toContain('col-start-4 row-start-1');
   });

   it('Gambling says whose betting it is once: in the row, and opened only in its details', async () => {
      const whose = { result: 'family', says: 'family', said: [], money: 'cant_tell', pro: [], con: [], clash: [], next: 'none' };
      io.evidence = {
         rows: [],
         scans: [],
         prescreen: null,
         statements: [],
         proofRequests: [],
         receiptBets: [],
         betWhose: { whose, facts: betFacts([]), read_at: '2026-12-02T02:00:00Z' }
      };
      await draw();
      const row = () => q('[data-cell="gambling"]');
      const times = () => row()?.textContent?.split('We can’t prove that').length;
      expect(times()).toBe(2);
      await tap(row()?.querySelector('[data-testid="row-details"]'));
      expect(row()?.querySelector('[data-box="whose"]')?.textContent).toContain('We can’t prove that');
      expect(times()).toBe(2);
      await tap(row()?.querySelector('[data-testid="row-details"]'));
      expect(times()).toBe(2);
   });

   it('a row that is cut off can be opened though nothing folds out under it', async () => {
      const tall = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(40);
      try {
         await draw();
         const details = () => q('[data-cell="payday"] [data-testid="row-details"]');
         expect(details()?.getAttribute('aria-label')).toBe('Details: Payday');
         await tap(details());
         expect(q('[data-cell="payday"] [data-testid="evidence-line"]')?.className).not.toContain('line-clamp-1');
         await tap(details());
         expect(details()?.getAttribute('aria-expanded')).toBe('false');
      } finally {
         tall.mockRestore();
      }
   });

   it('another row takes its place, and the page keeps the room it gave', async () => {
      await draw();
      await tap(see('payslip'));
      const other = all('[data-testid="see-paper"]').find((b) => b.closest('li')?.dataset.cell !== 'payslip');
      const row = other?.closest('li')?.dataset.cell;
      await tap(other);
      expect(all('[data-testid="paper-inline"]').map((p) => p.closest('li')?.dataset.cell)).toEqual([row]);
      expect(see('payslip')?.textContent).toBe('Paper');
      expect(onPaperOpen.mock.calls).toEqual([[true]]);
   });

   it('no AI marks in the page; "Open big" opens the big view on that paper, with them', async () => {
      await draw();
      await tap(see('payslip'));
      expect(io.marks).not.toHaveBeenCalled();
      const papers = all('[data-testid="inline-paper"]');
      await tap(papers[1].querySelector('[aria-label="Open big: Payslip"]'));
      // The big view is a download of its own.
      await vi.waitFor(async () => {
         await settle();
         expect(q('dialog')).not.toBeNull();
      }, 20_000);
      expect(q('dialog .pt-page')?.getAttribute('src')).toBe('https://x.test/u/old.jpg');
      expect(io.marks).toHaveBeenCalled();
      act(() => void q('dialog')?.dispatchEvent(new Event('close')));
      await settle();
      expect(q('dialog')).toBeNull();
      expect(q('[data-testid="paper-inline"]')).not.toBeNull();
   }, 30_000);
});

describe('PaperInline', () => {
   const onBig = vi.fn();
   const file = (path: string, kind = 'photo') => ({ path, kind, name: null, origin: 'income_doc', url: null });
   const paper = (key: string, files: unknown[], name = 'Payslip') =>
      ({ key, name, files, place: 'Proof page', at: '2026-12-10T05:00:00Z' }) as unknown as SentItem;
   const draw = async (
      items: SentItem[],
      urls: Record<string, string> = {},
      quoted: Parameters<typeof PaperInline>[0]['quoted'] = null
   ) => {
      act(() => root.render(h(PaperInline, { label: 'Payslip', items, urls, quoted, onBig, onClose: vi.fn() })));
      await settle();
   };

   it('a photo whose link ran out gets one new link, then says it did not load', async () => {
      await draw([paper('a', [file('i/a.jpg')])], { 'i/a.jpg': 'https://x.test/old' });
      const fail = async () => {
         act(() => void q('img')?.dispatchEvent(new Event('error')));
         await settle();
      };
      expect(q('img')?.getAttribute('src')).toBe('https://x.test/old');
      await fail();
      expect(q('img')?.getAttribute('src')).toBe('https://x.test/fresh/i/a.jpg');
      await fail();
      expect(q('img')).toBeNull();
      expect(host.textContent).toContain('This picture did not load');
      expect(io.fresh).toHaveBeenCalledTimes(1);
   });

   it('a click makes a page twice as large, and back', async () => {
      await draw([paper('a', [file('i/a.jpg')])], { 'i/a.jpg': 'https://x.test/a' });
      const page = () => q('button[aria-pressed]');
      expect(q('img')?.getAttribute('draggable')).toBe('false');
      expect(page()?.className).toContain('w-full');
      const before = q('img');
      await tap(page());
      expect(page()?.getAttribute('aria-pressed')).toBe('true');
      expect(page()?.className).toContain('w-[200%]');
      expect(q('img')).toBe(before);
      await tap(page());
      expect(page()?.getAttribute('aria-pressed')).toBe('false');
   });

   it('a long PDF shows 12 pages and a button for the rest', async () => {
      io.pages = 15;
      await draw([paper('l', [file('i/long.pdf', 'pdf')])]);
      expect(all('img')).toHaveLength(12);
      await tap(all('button').find((b) => b.textContent === 'Show the other 3 pages'));
      expect(all('img')).toHaveLength(15);
   });

   it('a PDF that does not open says so, and one closed meanwhile is opened again', async () => {
      io.open.mockRejectedValue(new Error('locked'));
      await draw([paper('s', [file('i/shut.pdf', 'pdf')])]);
      expect(host.textContent).toContain('This PDF does not open here. Open it in a new tab.');
      let broken = true;
      io.open.mockReset().mockImplementation(async () => ({
         count: 1,
         page: async () => {
            if (!broken) return 'blob:again';
            broken = false;
            throw new Error('closed');
         },
         close: vi.fn()
      }));
      await draw([paper('c', [file('i/closed.pdf', 'pdf')])]);
      expect(q('img')?.getAttribute('src')).toBe('blob:again');
   });

   it('"Open big" starts where the number was read; every other file has its own; a video is not played here', async () => {
      await draw(
         [paper('m', [file('i/1.jpg'), file('i/2.pdf', 'pdf')]), paper('v', [file('i/v.mp4', 'video')], 'Video')],
         {},
         { key: 'm', file: 1, page: 2 }
      );
      await tap(q('[aria-label="Open big: Payslip"]'));
      await tap(q('[aria-label="Open big: Payslip, file 2 of 2"]'));
      await tap(q('[aria-label="Open big: Video, the video"]'));
      expect(onBig.mock.calls).toEqual([
         ['m', 1, 2],
         ['m', 1, 2],
         ['v', 0, undefined]
      ]);
      expect(q('video')).toBeNull();
      expect(q('img')?.getAttribute('alt')).toBe('Payslip, file 1 of 2');
   });
});
