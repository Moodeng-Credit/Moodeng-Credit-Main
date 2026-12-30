// The big view of a paper: which papers a row of the evidence card opens, what its marks are, and the zoom. The card
// itself with a click on "See the paper" and then "Open big": nothing is read before the tap. Everyone and everything here is made up.
import { act, createElement as h } from 'react';

import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EvidenceRow } from '@/app/admin/scorecard/evidenceRows';
import { mayHavePaper, useRowPapers } from '@/app/admin/scorecard/useRowPapers';
import { freshLink } from '@/app/admin/user/files/filesApi';
import type { SentFile, SentItem } from '@/app/admin/user/files/filesModel';
import FileViewer from '@/app/admin/user/files/FileViewer';
import { magnifyBy } from '@/app/admin/user/files/Magnifier';
import { PaperInline } from '@/app/admin/user/files/PaperInline';
import {
   fitView,
   keepIn,
   MARK_LOOK,
   markFileOf,
   markName,
   papersForRow,
   ROW_LOOK,
   splitMarks,
   spreadTags,
   startView,
   viewOf,
   zoomAt
} from '@/app/admin/user/files/theatreModel';

import { MARK_KINDS, type PaperMark } from '../../supabase/functions/_shared/paperMarkKinds';

const io = vi.hoisted(() => ({
   load: vi.fn(),
   invoke: vi.fn(),
   doc: (id: string, doc_type: string) => ({
      id,
      files: [{ path: `u1/${id}.jpg`, name: `${id}.jpg`, mime: 'image/jpeg', size: 1 }],
      status: 'done',
      doc_type,
      verdict: 'looks_good',
      created_at: '2026-12-10T05:00:00.000Z'
   })
}));
vi.mock('@/app/admin/user/files/filesApi', () => ({
   loadFiles: io.load,
   photoLinks: vi.fn(async () => ({ 'u1/slip.jpg': 'https://x.test/slip.jpg', 'u1/hist.jpg': 'https://x.test/hist.jpg' })),
   freshLink: vi.fn(async () => 'https://x.test/a'),
   listLink: vi.fn(async (f: { path: string }) => `https://x.test/${f.path.slice(3)}`),
   saveLabelCheck: vi.fn()
}));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ functions: { invoke: io.invoke } }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const file = (path: string, over: Partial<SentFile> = {}): SentFile => ({
   path,
   name: null,
   kind: 'photo',
   origin: 'income_doc',
   url: null,
   ...over
});
const item = (key: string, group: SentItem['group'], over: Partial<SentItem> = {}) =>
   ({ key, group, files: [file(key)], read: 'read', help: null, ...over }) as SentItem;
const mark = (kind: PaperMark['kind'], y: number, page = 1): PaperMark => ({ kind, text: kind, page, x: 100, y, w: 300, h: 20 });

describe('which papers a row opens', () => {
   it('the row’s own kind first, one nobody could read last, nothing of another kind and nothing without a file', () => {
      const all = [
         item('bill', 'bill'),
         item('bad', 'history', { read: 'failed' }),
         item('slip', 'pay'),
         item('h1', 'history'),
         item('gone', 'history', { files: [] })
      ];
      expect(papersForRow(all, 'route').map((i) => i.key)).toEqual(['h1', 'slip', 'bad']);
      expect(papersForRow(all, 'bills').map((i) => i.key)).toEqual(['bill']);
   });

   it('only a row where something was seen has the button', () => {
      const has = (state: EvidenceRow['state']) => mayHavePaper({ state } as EvidenceRow);
      expect((['covered', 'partly', 'ask', 'found'] as const).every(has)).toBe(true);
      expect((['missing', 'not_asked', 'waiting', 'not_needed'] as const).some(has)).toBe(false);
   });
});

describe('marks', () => {
   it('every kind has a name, and every row looks for kinds that exist', () => {
      expect(Object.keys(MARK_LOOK).sort()).toEqual([...MARK_KINDS].sort());
      for (const r of Object.values(ROW_LOOK)) expect(r.kinds.every((k) => (MARK_KINDS as readonly string[]).includes(k))).toBe(true);
   });

   it('the row’s own first, from top to bottom, this page only', () => {
      const { main, rest } = splitMarks([mark('betting', 500), mark('loan', 50), mark('betting', 200), mark('betting', 10, 2)], 1, [
         'betting'
      ]);
      expect(main.map((m) => m.y)).toEqual([200, 500]);
      expect(rest.map((m) => m.kind)).toEqual(['loan']);
   });

   it('the company on a bill is not called their employer', () => {
      expect(markName('employer', 'bill')).toBe('Company');
      expect(markName('employer', 'pay')).toBe('Employer');
      expect(markName('bill_total', 'bill')).toBe('Amount to pay');
   });

   it('a video or an unsaved chat picture has none', () => {
      expect(markFileOf(file('a.mp4', { kind: 'video' }))).toBeNull();
      expect(markFileOf(file('messenger:1'))).toBeNull();
      expect(markFileOf(file('p/1.jpg', { url: 'https://x.test/1' }))).toEqual({ bucket: 'messenger-attachments', path: 'p/1.jpg' });
   });
});

describe('zoom', () => {
   const stage = { w: 1000, h: 800 };
   const fit = fitView(stage, { w: 600, h: 1200 }, true);
   it('the whole page fits, with room for the names beside it', () => {
      expect(fit.h).toBeLessThanOrEqual(800);
      expect(stage.w - (fit.x + fit.w)).toBeGreaterThan(196);
   });
   it('the spot under the pointer stays, and it never gets smaller than the whole page', () => {
      const at = { x: 400, y: 400 };
      const v = zoomAt(fit, 3, at, stage, fit);
      expect((at.x - v.x) / v.w).toBeCloseTo((at.x - fit.x) / fit.w, 5);
      expect(zoomAt(v, 0.001, at, stage, fit)).toEqual(fit);
   });
   it('a picked mark ends up on the stage and the page cannot be dragged away', () => {
      const m = mark('loan', 900);
      const v = viewOf(m, stage, fit);
      const y = v.y + (m.y / 1000) * v.h;
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(stage.h);
      const far = keepIn({ ...v, x: 9999, y: -99999 }, stage);
      expect(far.x).toBeLessThan(stage.w);
      expect(far.y + far.h).toBeGreaterThan(0);
   });
   it('opens as wide as the stage from the top; a phone screenshot no wider than a phone held close; never smaller than whole', () => {
      const a4 = { w: 1800, h: 2546 };
      const v = startView(stage, a4, false);
      expect(v.w).toBeGreaterThan(stage.w * 0.95);
      expect(v.y).toBeGreaterThanOrEqual(0);
      expect(v.w / v.h).toBeCloseTo(a4.w / a4.h, 5);
      expect(startView({ w: 1900, h: 900 }, { w: 1080, h: 2400 }, false).w).toBe(620);
      expect(startView({ w: 1900, h: 900 }, a4, false).w).toBe(1500);
      const wide = { w: 2000, h: 500 };
      expect(startView(stage, wide, false)).toEqual(fitView(stage, wide, false));
   });
   it('the magnifying glass shows more than the page does, small pages the most', () => {
      expect([magnifyBy(500) > 2.5, magnifyBy(1400), magnifyBy(100)]).toEqual([true, 2, 3]);
   });
   it('names never sit on top of each other', () => {
      const ys = spreadTags([100, 102, 104, 795], 30, 800);
      ys.slice(1).forEach((y, i) => expect(y - ys[i]).toBeGreaterThanOrEqual(30));
      expect(ys[3]).toBeLessThanOrEqual(785);
   });
});

describe('"See the paper"', () => {
   const LINE = { key: 'gambling', label: 'Gambling', state: 'found', word: 'Found', fact: 'BingoPlus' } as EvidenceRow;
   let host: HTMLDivElement;
   let root: ReturnType<typeof createRoot>;
   function Card({ row = LINE }: { row?: EvidenceRow }) {
      const { rows, about, order, files, isOpen } = useRowPapers('u1');
      return h(
         'div',
         null,
         h('button', { onClick: () => rows.see(row), id: 'see' }, rows.say?.text ?? 'see'),
         rows.openRow
            ? h(PaperInline, {
                 label: row.label,
                 items: rows.items,
                 urls: rows.urls,
                 quoted: rows.quoted,
                 onBig: rows.big,
                 onClose: rows.close
              })
            : null,
         isOpen && about && files.open
            ? h(FileViewer, {
                 about,
                 items: files.items,
                 onClose: () => files.setOpen(null),
                 onMark: files.onMark,
                 open: files.open,
                 order,
                 setOpen: files.setOpen,
                 urls: files.urls,
                 userId: 'u1'
              })
            : null
      );
   }
   const settle = async () => {
      for (let i = 0; i < 6; i += 1) await act(async () => new Promise((r) => setTimeout(r, 0)));
   };
   const tap = async (sel: string) => {
      act(() => (host.querySelector(sel) as HTMLElement).click());
      await settle();
   };
   const BIG = '[aria-label^="Open big"]';
   const input = {
      docs: [io.doc('slip', 'payslip'), io.doc('hist', 'gcash_history')],
      dossierDocs: [],
      proofs: [],
      statements: [],
      prescreens: [],
      messenger: [],
      scans: [],
      checks: [],
      sentFor: {}
   };
   beforeEach(() => {
      vi.clearAllMocks();
      io.load.mockResolvedValue({ failed: [], input });
      io.invoke.mockImplementation(
         async (_n: string, { body }: { body: { make?: boolean; files: Array<{ bucket: string; path: string }> } }) => ({
            data: { saved: body.make ? body.files.map((f) => ({ ...f, marks: [mark('betting', 200), mark('loan', 300)] })) : [] },
            error: null
         })
      );
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });

   it('reads nothing before the tap, shows the row’s paper in the page, and big with its marks first', async () => {
      act(() => root.render(h(Card)));
      await settle();
      expect(io.load).not.toHaveBeenCalled();
      await tap('#see');
      expect(io.load).toHaveBeenCalledTimes(1);
      // The paper drops down in the page first, and marks cost money: none are asked for there.
      expect(host.querySelector('dialog')).toBeNull();
      expect(host.querySelector('[data-testid="paper-inline"] img')?.getAttribute('src')).toBe('https://x.test/hist.jpg');
      expect(io.invoke).not.toHaveBeenCalled();
      await tap(BIG);
      expect(host.querySelector('dialog')?.getAttribute('aria-label')).toBe('Gambling: GCash history');
      const list = host.querySelector('[data-testid="paper-marks"]')?.textContent ?? '';
      expect(list.indexOf('Betting')).toBeGreaterThan(-1);
      expect(list.indexOf('Loan')).toBeGreaterThan(list.indexOf('Also on this page'));
      // Only the history is behind this row: the payslip is not sent to the AI.
      const made = io.invoke.mock.calls
         .filter(([, o]) => o.body.make)
         .flatMap(([, o]) => o.body.files.map((f: { path: string }) => f.path));
      expect(made).toEqual(['u1/hist.jpg']);
   });

   it('closing the big view goes back to the paper in the page; it opens again without reading the files again', async () => {
      act(() => root.render(h(Card)));
      await tap('#see');
      await tap(BIG);
      act(() => host.querySelector('dialog')?.dispatchEvent(new Event('close')));
      await settle();
      expect(host.querySelector('dialog')).toBeNull();
      expect(host.querySelector('[data-testid="paper-inline"]')).not.toBeNull();
      await tap(BIG);
      expect(host.querySelector('dialog')).not.toBeNull();
      expect(io.load).toHaveBeenCalledTimes(1);
   });

   it('a chat video: one we saved plays, one we have no copy of says so and offers no button that cannot work', async () => {
      const show = async (f: SentFile) => {
         const video = {
            ...item(f.path, 'other', { files: [f] }),
            name: 'Video',
            place: 'Messenger',
            at: '2026-12-10T05:00:00.000Z',
            how: 'Not read by an AI',
            facts: [],
            again: []
         } as unknown as SentItem;
         const none = () => undefined;
         act(() =>
            root.render(
               h('div', { key: f.path }, [
                  h(PaperInline, { key: 'in', label: 'x', items: [video], urls: {}, quoted: null, onBig: none, onClose: none }),
                  h(FileViewer, {
                     key: 'big',
                     items: [video],
                     onClose: none,
                     onMark: async () => undefined,
                     open: { key: f.path, file: 0 },
                     order: [f.path],
                     setOpen: none,
                     urls: {},
                     userId: 'u1'
                  })
               ])
            )
         );
         await settle();
      };
      await show(file('u1/a.mp4', { kind: 'video', origin: null, url: 'https://x.test/a.mp4' }));
      expect(host.querySelector('dialog video')).not.toBeNull();
      expect(host.textContent).toContain('Open in a new tab');
      vi.mocked(freshLink).mockClear();
      await show(file('messenger:1', { kind: 'video', origin: null }));
      expect(host.querySelector('dialog video')).toBeNull();
      expect(host.querySelector('dialog')?.textContent).toContain('We have no copy of this video');
      expect(host.querySelector('[data-testid="paper-inline"]')?.textContent).toContain('We have no copy of this video');
      expect(host.querySelector('dialog a')?.textContent).toContain('Open the Page inbox');
      expect(host.textContent).not.toMatch(/Open the file|Open in a new tab|New tab/);
      expect(freshLink).not.toHaveBeenCalled();
   });

   it('no paper behind the row: it says so instead of opening an empty view', async () => {
      act(() => root.render(h(Card, { row: { ...LINE, key: 'bills', label: 'Rent and bills' } })));
      await tap('#see');
      expect(host.querySelector('[data-testid="paper-inline"]')).toBeNull();
      expect(host.querySelector('#see')?.textContent).toMatch(/^No paper here/);
   });

   it('the marks did not work: the paper still shows, and it can be tried again', async () => {
      io.invoke.mockResolvedValue({ data: null, error: new Error('down') });
      act(() => root.render(h(Card)));
      await tap('#see');
      await tap(BIG);
      expect(host.querySelector('dialog img')).not.toBeNull();
      expect(host.querySelector('[data-testid="paper-marks"]')?.textContent).toMatch(/could not mark this one.*Try again/);
   });

   describe('the amount the row quotes', () => {
      const paths = ['u1/two-1.jpg', 'u1/two-2.jpg'];
      const PAY = {
         ...LINE,
         key: 'payslip',
         label: 'Payslip',
         state: 'covered',
         quote: { paper: { docId: 'two', paths }, amount: 8000, say: '₱8,000' }
      } as EvidenceRow;
      const net = (text: string): PaperMark[] => [{ ...mark('net_pay', 200), text }];
      const answer = (saved: Record<string, string>, made: Record<string, string>) =>
         io.invoke.mockImplementation(
            async (_n: string, { body }: { body: { make?: boolean; files: Array<{ bucket: string; path: string }> } }) => {
               const from = body.make ? { ...saved, ...made } : saved;
               return {
                  data: { saved: body.files.flatMap((f) => (from[f.path] ? [{ ...f, marks: net(from[f.path]) }] : [])) },
                  error: null
               };
            }
         );
      const now = () => host.querySelector('.pt-thumb[aria-current]')?.getAttribute('aria-label') ?? '';
      const says = () => host.querySelector('[data-testid="quoted-amount"]')?.textContent ?? '';
      beforeEach(() => {
         const two = { ...io.doc('two', 'payslip'), files: paths.map((path) => ({ path, name: path, mime: 'image/jpeg', size: 1 })) };
         const newer = { ...io.doc('slip', 'payslip'), created_at: '2026-12-12T05:00:00.000Z' };
         io.load.mockResolvedValue({ failed: [], input: { ...input, docs: [newer, two] } });
      });

      it('opens the quoted payslip, not the newest, and goes to its photo when the marks are already saved', async () => {
         answer({ [paths[0]]: '7,500.00', [paths[1]]: 'Net 8,000.00', 'u1/slip.jpg': '8,000.00' }, {});
         act(() => root.render(h(Card, { row: PAY })));
         await tap('#see');
         await tap(BIG);
         expect(now()).toContain('2 of 3');
         expect(says()).toBe('');
      });

      it('marks made just now never move the page: a button goes there', async () => {
         answer({}, { [paths[0]]: '7,500.00', [paths[1]]: 'Net 8,000.00', 'u1/slip.jpg': '9,000.00' });
         act(() => root.render(h(Card, { row: PAY })));
         await tap('#see');
         await tap(BIG);
         expect(now()).toContain('1 of 3');
         expect(says()).toBe('Go to the page with ₱8,000');
         await tap('[data-testid="quoted-amount"] button');
         expect(now()).toContain('2 of 3');
         expect(says()).toBe('');
      });

      it('no photo of it shows the amount: it says so', async () => {
         answer({ [paths[0]]: '7,500.00', [paths[1]]: '7,600.00', 'u1/slip.jpg': '9,000.00' }, {});
         act(() => root.render(h(Card, { row: PAY })));
         await tap('#see');
         await tap(BIG);
         expect(now()).toContain('1 of 3');
         expect(says()).toMatch(/^₱8,000 is not marked on any page here/);
      });
   });
});
