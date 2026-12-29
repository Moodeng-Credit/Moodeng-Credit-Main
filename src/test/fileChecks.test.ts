// The three lines on every photo and PDF: AI, address and numbers, dates. Made-up papers of a made-up person; only the reads
// and the links are stand-ins.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as FilesApi from '@/app/admin/user/files/filesApi';
import { checkedBy, checkFileOf, checkLines, type FileChecks, type SavedCheck } from '@/app/admin/user/files/fileChecksModel';
import type { SentFile, SentItem } from '@/app/admin/user/files/filesModel';
import FileViewer from '@/app/admin/user/files/FileViewer';
import { PaperInline } from '@/app/admin/user/files/PaperInline';

import { CHECK_KINDS } from '../../supabase/functions/_shared/fileCheckKinds';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));
vi.mock(
   '@/app/admin/user/files/filesApi',
   () =>
      ({
         freshLink: vi.fn(async (f: { path: string }) => `https://x.test/${f.path}`),
         listLink: vi.fn(async (f: { path: string }) => `https://x.test/${f.path}`)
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
});
