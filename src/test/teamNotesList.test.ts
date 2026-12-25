import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import RowNotes from '@/app/admin/collect/RowNotes';
import type { TeamNote } from '@/app/admin/teamNotesApi';
import TeamNotesSection from '@/app/admin/TeamNotesSection';

const spy = vi.hoisted(() => ({ calls: [] as Array<[string, unknown]>, notes: [] as unknown[], down: '' }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: async (name: string, args: unknown) => {
         spy.calls.push([name, args]);
         return spy.down === name ? { data: null, error: { message: 'down' } } : { data: spy.notes, error: null };
      }
   })
}));
vi.mock('@/app/admin/useAdminLive', () => ({ useAdminLiveReload: () => undefined }));

const note = (id: string, source: TeamNote['source'], text: string, name: string) => ({
   id,
   source,
   lines: [{ key: 'typed', text }],
   reason: null,
   at: '2026-12-23T06:48:51Z',
   by: 'George',
   userId: `user-${id}`,
   name,
   username: null
});
let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? '';
const press = (label: string) =>
   act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith(label))!.click());
const show = () => act(async () => root.render(h(MemoryRouter, null, h(TeamNotesSection))));

beforeEach(() => {
   spy.calls = [];
   spy.down = '';
   spy.notes = [
      note('a', 'approved', 'Papers not finished: electric bill.', 'Testana Uno'),
      note('b', 'person', 'New date agreed, no fee.', 'Testben Dos')
   ];
   host = document.body.appendChild(document.createElement('div'));
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('Team notes list', () => {
   it('opens on what the team wrote, and the other kinds are one tap away', async () => {
      await show();
      expect(text()).toContain('New date agreed, no fee.');
      expect(text()).not.toContain('electric bill');
      await press('Open when approved');
      expect(text()).toContain('electric bill');
   });

   it('takes a note off only when it was saved', async () => {
      await show();
      spy.down = 'admin_team_note_done';
      await press('Sorted');
      expect(text()).toContain('Could not save');
      expect(text()).toContain('New date agreed');
      spy.down = '';
      await press('Sorted');
      expect(spy.calls.at(-1)).toEqual(['admin_team_note_done', { p_id: 'b' }]);
      expect(text()).not.toContain('New date agreed');
   });

   it('says so when the notes cannot be read', async () => {
      spy.down = 'admin_open_team_notes';
      await show();
      expect(text()).toContain('Could not load the notes.');
   });
});

describe('Notes on a Collect row', () => {
   it('shows what a person typed first, and nothing when there is no note', async () => {
      await act(async () => root.render(h(RowNotes, { notes: spy.notes as TeamNote[] })));
      expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
         'New date agreed, no fee.',
         'Papers not finished: electric bill.'
      ]);
      await act(async () => root.render(h(RowNotes, { notes: [] })));
      expect(text()).toBe('');
   });
});
