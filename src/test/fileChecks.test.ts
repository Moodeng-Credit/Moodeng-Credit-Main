// The three lines on every photo and PDF: AI, address and numbers, dates. Made-up papers of a made-up person; only the reads
// and the links are stand-ins.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as FilesApi from '@/app/admin/user/files/filesApi';
import { checkedBy, checkFileOf, checkLines, type FileChecks, type SavedCheck, toLookAt } from '@/app/admin/user/files/fileChecksModel';
import type { SentFile, SentItem } from '@/app/admin/user/files/filesModel';
import FilesSection from '@/app/admin/user/files/FilesSection';
import FileViewer from '@/app/admin/user/files/FileViewer';
import { PaperInline } from '@/app/admin/user/files/PaperInline';

import { CHECK_KINDS } from '../../supabase/functions/_shared/fileCheckKinds';

const rpc = vi.hoisted(() => vi.fn());
const loadFiles = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));
vi.mock(
   '@/app/admin/user/files/filesApi',
   () =>
      ({
         freshLink: vi.fn(async (f: { path: string }) => `https://x.test/${f.path}`),
         listLink: vi.fn(async (f: { path: string }) => `https://x.test/${f.path}`),
         loadFiles,
         photoLinks: vi.fn(async () => ({}))
      }) satisfies Partial<typeof FilesApi>
);
vi.mock('@/app/admin/user/files/useMarks', () => ({
   useMarks: () => ({ of: () => [], again: () => undefined, ready: true, markable: false })
}));

const file = (path: string, over: Partial<SentFile> = {}): SentFile => ({
   path,
   name: null,
   kind: 'photo',
   origin: null,
   url: null,
   ...over
});
const saved = (
   state: SavedCheck['state'],
   reason: string | null = null,
   by: SavedCheck['by'] = 'code',
   at = '2026-12-29T03:00:00Z'
): SavedCheck => ({ state, reason, by, at });
const checks = (path: string, c: FileChecks['checks'], chat = false): FileChecks => ({ bucket: 'income-docs', path, chat, checks: c });

describe('what the three lines say', () => {
   const lines = (c: FileChecks['checks'] | null, kind: SentFile['kind'] = 'photo', chat = false) =>
      checkLines({ kind }, c ? checks('a', c, chat) : undefined);

   it('always three, in George’s order; nobody checked it = it says so, and that is no tick', () => {
      expect(lines(null).map((l) => [l.kind, l.state])).toEqual(CHECK_KINDS.map((k) => [k, 'none']));
      expect(lines(null).every((l) => /not checked yet$/.test(l.says))).toBe(true);
      expect(lines({ ai: saved('ok') }).map((l) => l.state)).toEqual(['ok', 'none', 'none']);
   });

   it('a tick says what was not found, never that the file is real or not made by AI', () => {
      const says = lines({ ai: saved('ok'), numbers: saved('ok'), dates: saved('ok') }).map((l) => l.says);
      expect(says).toEqual(['No AI stamp found', 'No fake address or number found', 'No fake date found']);
      expect(says.join(' ')).not.toMatch(/not AI|real|genuine/i);
   });

   it('a photo from Messenger lost its stamp: can’t tell, also before anybody checked. A PDF keeps it, and a find stays', () => {
      expect(lines({ ai: saved('ok') }, 'photo', true)[0]).toMatchObject({ state: 'cannot', why: expect.stringContaining('Messenger') });
      expect(lines({}, 'photo', true)[0].state).toBe('cannot');
      expect(lines({ ai: saved('ok') }, 'pdf', true)[0].state).toBe('ok');
      expect(lines({ ai: saved('look', 'drawn letters', 'claude') }, 'photo', true)[0]).toMatchObject({
         state: 'look',
         why: 'drawn letters'
      });
   });

   it('who checked it and when', () => {
      expect(checkedBy(undefined)).toBeNull();
      expect(checkedBy(checks('a', { ai: saved('ok'), dates: saved('ok', null, 'claude', '2026-12-30T03:00:00Z') }))).toMatch(
         /^Checked by our app, .*29.*, and by Claude, .*30/
      );
   });

   it('photos, iPhone photos and PDFs have them; a video or a file we have no copy of does not', () => {
      expect(checkFileOf(file('u/a.jpg'))).toEqual({ bucket: 'income-docs', path: 'u/a.jpg' });
      expect(checkFileOf(file('u/a.heic', { kind: 'heic' }))).not.toBeNull();
      expect(checkFileOf(file('m/a.jpg', { url: 'https://x.test/1' }))?.bucket).toBe('messenger-attachments');
      expect(checkFileOf(file('a.mp4', { kind: 'video' }))).toBeNull();
      expect(checkFileOf(file('messenger:1'))).toBeNull();
   });
});

describe('which files have something to look at', () => {
   const look = (files: SentFile[], ...found: FileChecks[]) => toLookAt(files, new Map(found.map((f) => [`${f.bucket}/${f.path}`, f])));
   const a = file('u/a.jpg');
   const all = (state: SavedCheck['state']) => ({ ai: saved(state), numbers: saved(state), dates: saved(state) });

   it('a tick, "can’t tell" and nothing saved are nothing to look at', () => {
      expect(look([a], checks('u/a.jpg', all('ok')))).toEqual([]);
      expect(look([a], checks('u/a.jpg', all('cannot')))).toEqual([]);
      expect(look([a], checks('u/a.jpg', {}))).toEqual([]);
      expect(look([a])).toEqual([]);
   });

   it('a look on AI: that line, with the words the big view has', () => {
      const found = checks('u/a.jpg', { ai: saved('look', 'The file has an AI stamp.'), dates: saved('ok') });
      expect(look([a], found)).toEqual([{ file: a, page: null, lines: [checkLines(a, found)[0]] }]);
   });

   it('what can’t be real comes first', () => {
      const [one] = look([a], checks('u/a.jpg', { ai: saved('look'), numbers: saved('look'), dates: saved('bad') }));
      expect(one.lines.map((l) => [l.kind, l.state])).toEqual([
         ['dates', 'bad'],
         ['ai', 'look'],
         ['numbers', 'look']
      ]);
   });

   it('says which page of a paper it is', () => {
      const files = [a, file('u/b.jpg'), file('u/c.jpg')];
      const found = look(files, checks('u/a.jpg', all('look')), checks('u/b.jpg', all('ok')), checks('u/c.jpg', all('bad')));
      expect(found.map((f) => [f.file.path, f.page])).toEqual([
         ['u/a.jpg', 1],
         ['u/c.jpg', 3]
      ]);
   });

   it('not a photo from Messenger only because its stamp is gone, and not a video', () => {
      expect(look([a], checks('u/a.jpg', { ai: saved('ok') }, true))).toEqual([]);
      expect(look([file('u/v.mp4', { kind: 'video' })], checks('u/v.mp4', all('bad')))).toEqual([]);
   });
});

describe('on the page', () => {
   let root: Root;
   let box: HTMLDivElement;
   const item: SentItem = {
      key: 'a',
      group: 'pay',
      name: 'Payslip',
      place: 'Documents page',
      at: '2026-12-29T02:00:00Z',
      files: [file('u/a.jpg'), file('u/b.jpg')],
      sentAs: null,
      label: 'Payslip',
      was: null,
      how: 'Read by our AI',
      why: null,
      whyText: null,
      facts: [],
      mark: null,
      docId: null,
      again: [],
      readGroup: 'pay',
      read: 'read',
      slot: null,
      help: null,
      helpWhy: null
   };
   const video: SentItem = { ...item, key: 'v', name: 'Video', files: [file('u/v.mp4', { kind: 'video' })] };
   const draw = async (what: Parameters<Root['render']>[0]) => {
      await act(async () => root.render(what));
      await act(async () => undefined);
   };
   const viewer = (key = 'a', n = 0) =>
      h(FileViewer, {
         userId: 'u',
         items: [item, video],
         order: ['a', 'v'],
         open: { key, file: n },
         setOpen: () => undefined,
         onClose: () => undefined,
         onMark: async () => undefined,
         urls: { 'u/a.jpg': 'https://x.test/a', 'u/b.jpg': 'https://x.test/b' }
      } as unknown as Parameters<typeof FileViewer>[0]);
   const shown = () => [...box.querySelectorAll('[data-testid="file-checks"]')];
   const statesOf = (el: Element) => [...el.querySelectorAll('li')].map((li) => li.getAttribute('data-state'));

   beforeEach(() => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
      box = document.body.appendChild(document.createElement('div'));
      root = createRoot(box);
      rpc.mockReset();
      rpc.mockResolvedValue({
         data: [
            checks('u/a.jpg', {
               ai: saved('look', 'The file has an AI stamp.'),
               numbers: saved('bad', 'The address on it is an example.'),
               dates: saved('ok')
            })
         ],
         error: null
      });
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      box.remove();
      vi.unstubAllGlobals();
   });

   it('the big view: above the photo, with the reason, asked once for all files', async () => {
      await draw(viewer());
      expect(shown()).toHaveLength(1);
      expect(statesOf(shown()[0])).toEqual(['look', 'bad', 'ok']);
      expect(shown()[0].textContent).toContain('The address on it is an example.');
      // In the part with the photo, not in the list beside it: on a phone that list is under the photo.
      expect(shown()[0].parentElement?.className).toBe('pt-left');
      await draw(viewer('a', 1));
      expect(statesOf(shown()[0])).toEqual(['none', 'none', 'none']);
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc).toHaveBeenCalledWith('admin_file_checks', {
         p_files: [
            { bucket: 'income-docs', path: 'u/a.jpg' },
            { bucket: 'income-docs', path: 'u/b.jpg' }
         ]
      });
      await draw(viewer('v'));
      expect(shown()).toHaveLength(0);
   });

   it('could not be loaded: says so, never "not checked yet", and can be tried again', async () => {
      rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
      await draw(viewer());
      expect(shown()[0].textContent).toContain('could not be loaded');
      expect(shown()[0].textContent).not.toContain('not checked');
      await act(async () => shown()[0].querySelector('button')?.click());
      expect(statesOf(shown()[0])).toEqual(['look', 'bad', 'ok']);
   });

   it('under an evidence row: on each file of the paper', async () => {
      await draw(
         h(PaperInline, { label: 'Payslip', items: [item], urls: {}, quoted: null, onBig: () => undefined, onClose: () => undefined })
      );
      expect(shown().map(statesOf)).toEqual([
         ['look', 'bad', 'ok'],
         ['none', 'none', 'none']
      ]);
   });

   describe('the list "Files they sent"', () => {
      const doc = (id: string, ...paths: string[]) => ({
         id,
         files: paths.map((path) => ({ path, name: path, mime: 'image/jpeg', size: 1 })),
         status: 'done',
         doc_type: 'payslip',
         flags: [],
         created_at: '2026-12-29T02:00:00Z'
      });
      const onLook = vi.fn();
      const list = async (...docs: ReturnType<typeof doc>[]) => {
         const none = { dossierDocs: [], proofs: [], statements: [], prescreens: [], messenger: [], scans: [], checks: [], sentFor: {} };
         loadFiles.mockResolvedValue({ failed: [], input: { ...none, docs } });
         onLook.mockReset();
         await draw(h(FilesSection, { userId: 'u', onLook }));
         await act(async () => undefined);
      };
      const rows = () => [...box.querySelectorAll('[data-testid="sent-file"]')];
      const press = (text: string) =>
         act(async () => [...box.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)?.click());

      it('names the file, counts it, filters on it and tells the page around it', async () => {
         await list(doc('one', 'u/a.jpg'), doc('two', 'u/b.jpg'));
         expect(rows()).toHaveLength(2);
         const [row, ...others] = rows().filter((r) => r.getAttribute('data-look') === 'true');
         expect(others).toEqual([]);
         expect(row.textContent).toContain('A name, address or number can’t be real. The address on it is an example.');
         expect(row.textContent).toContain('AI or editing: look at it. The file has an AI stamp.');
         expect(row.textContent).not.toContain('No fake date found');
         expect(box.querySelector('[role="status"]')?.textContent).toBe('1 file to look at closely: Show');
         expect(onLook).toHaveBeenLastCalledWith(1);
         await press('To look at 1');
         expect(rows()).toEqual([row]);
         await press('All 2');
         expect(rows()).toHaveLength(2);
         await press('Show');
         expect(rows()).toHaveLength(1);
      });

      it('at most three lines in a row, what can’t be real among them', async () => {
         const two = { ai: saved('look'), numbers: saved('look') };
         rpc.mockResolvedValue({
            data: [checks('u/a.jpg', two), checks('u/b.jpg', two), checks('u/c.jpg', { dates: saved('bad', 'There is no 31 June.') })],
            error: null
         });
         await list(doc('one', 'u/a.jpg', 'u/b.jpg', 'u/c.jpg'));
         expect(rows()[0].textContent).toContain('Page 3: A date can’t be real. There is no 31 June.');
         expect(rows()[0].textContent).toContain('and 2 more: open the file');
      });

      it('nothing found: 0, and the filter says so. Could not be loaded: says so, no filter, and can be tried again', async () => {
         rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
         rpc.mockResolvedValue({ data: [], error: null });
         await list(doc('one', 'u/a.jpg'));
         expect(box.textContent).toContain('The three checks could not be loaded.');
         expect(box.textContent).not.toContain('To look at');
         await press('Try again');
         expect(box.textContent).not.toContain('could not be loaded');
         await press('To look at 0');
         expect(box.textContent).toContain('No files to look at.');
         expect(onLook.mock.calls.every(([n]) => n === 0)).toBe(true);
      });
   });
});
