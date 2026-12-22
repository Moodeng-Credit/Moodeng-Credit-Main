// The big view of a paper: which papers a row of the evidence card opens, what its marks are, and the zoom. The card
// itself with a click on "See the paper": nothing is read before the tap. Everyone and everything here is made up.
import { act, createElement as h } from 'react';

import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EvidenceRow } from '@/app/admin/scorecard/evidenceRows';
import { mayHavePaper, useRowPapers } from '@/app/admin/scorecard/useRowPapers';
import type { SentFile, SentItem } from '@/app/admin/user/files/filesModel';
import FileViewer from '@/app/admin/user/files/FileViewer';
import {
   fitView,
   keepIn,
   MARK_LOOK,
   markFileOf,
   papersForRow,
   ROW_LOOK,
   splitMarks,
   spreadTags,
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

   it('reads nothing before the tap, then opens the row’s paper with its marks first', async () => {
      act(() => root.render(h(Card)));
      await settle();
      expect(io.load).not.toHaveBeenCalled();
      await tap('#see');
      expect(io.load).toHaveBeenCalledTimes(1);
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

   it('closing it does not open it again; a second tap does, without reading the files again', async () => {
      act(() => root.render(h(Card)));
      await tap('#see');
      act(() => host.querySelector('dialog')?.dispatchEvent(new Event('close')));
      await settle();
      expect(host.querySelector('dialog')).toBeNull();
      await tap('#see');
      expect(host.querySelector('dialog')).not.toBeNull();
      expect(io.load).toHaveBeenCalledTimes(1);
   });

   it('no paper behind the row: it says so instead of opening an empty view', async () => {
      act(() => root.render(h(Card, { row: { ...LINE, key: 'bills', label: 'Rent and bills' } })));
      await tap('#see');
      expect(host.querySelector('dialog')).toBeNull();
      expect(host.querySelector('#see')?.textContent).toMatch(/^No paper here/);
   });

   it('the marks did not work: the paper still shows, and it can be tried again', async () => {
      io.invoke.mockResolvedValue({ data: null, error: new Error('down') });
      act(() => root.render(h(Card)));
      await tap('#see');
      expect(host.querySelector('dialog img')).not.toBeNull();
      expect(host.querySelector('[data-testid="paper-marks"]')?.textContent).toMatch(/could not mark this one.*Try again/);
   });
});
