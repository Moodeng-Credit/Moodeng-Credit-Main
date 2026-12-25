import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import RowNotes from '@/app/admin/collect/RowNotes';
import { notesGroup } from '@/app/admin/home/homeData';
import { reminderWords, type TeamNote } from '@/app/admin/teamNotesApi';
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

   it('keeps their answers on Messenger apart, under their own name', async () => {
      spy.notes = [...spy.notes, { ...note('c', 'chat', 'We asked: How are you paid? They said: "cash po"', 'Testcora Tres'), by: null }];
      await show();
      expect(text()).not.toContain('cash po');
      await press('Answers on Messenger 1');
      expect(text()).toContain('They said: "cash po"');
      expect(text()).toContain('Their answers on Messenger, 23 Dec');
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

describe('A day for a note', () => {
   const at = Date.parse('2026-12-31T18:00:00Z'); // already Jan 1 in Bangkok
   const dated = (id: string, remindOn: string | null) => ({ ...note(id, 'person', `Text ${id}`, `Person ${id}`), remindOn });

   it('comes back on Home on its day and stays until sorted; not before, and never without a day', () => {
      const group = notesGroup(
         [dated('soon', '2027-01-02'), dated('today', '2027-01-01'), dated('past', '2026-12-30'), dated('none', null)],
         at
      );
      expect(group.items.map((item) => item.id)).toEqual(['today', 'past']);
      expect(group.total).toBe(2);
      expect(group.items[0]).toMatchObject({ title: 'Person today', detail: 'Text today', userId: 'user-today' });
   });

   it('says which day', () => {
      expect(reminderWords('2027-01-01', '2027-01-01')).toBe('Reminder today');
      expect(reminderWords('2027-01-02', '2027-01-01')).toBe('Reminder on 2 Jan');
      expect(reminderWords('2026-12-30', '2027-01-01')).toBe('Reminder was 30 Dec');
   });

   it('opens on the notes for today, and saves a new day', async () => {
      spy.notes = [dated('x', '2026-01-05'), dated('y', null)];
      await show();
      expect(text()).toContain('For today 1');
      expect(text()).toContain('Text x');
      expect(text()).not.toContain('Text y');
      await press('Reminder was');
      await act(async () => {
         const box = host.querySelector<HTMLInputElement>('input[type=date]')!;
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, '2099-01-02');
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await press('Save day');
      expect(spy.calls).toContainEqual(['admin_team_note_remind', { p_id: 'x', p_on: '2099-01-02' }]);
   });
});

describe('Notes on a Collect row', () => {
   it('shows what a person typed first, and nothing when there is no note', async () => {
      await act(async () => root.render(h(RowNotes, { notes: spy.notes as TeamNote[] })));
      expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
         'New date agreed, no fee.',
         'Papers not finished: electric bill.'
      ]);
      const chat = note('c', 'chat', 'They said: "cash po"', 'Testcora Tres');
      await act(async () => root.render(h(RowNotes, { notes: [chat, ...spy.notes] as TeamNote[] })));
      expect([...host.querySelectorAll('li')].map((li) => li.textContent).at(-1)).toBe('They said: "cash po"');
      await act(async () => root.render(h(RowNotes, { notes: [] })));
      expect(text()).toBe('');
   });
});
