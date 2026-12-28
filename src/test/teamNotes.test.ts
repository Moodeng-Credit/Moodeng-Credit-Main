import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import TeamNotes from '@/app/admin/TeamNotes';

const spy = vi.hoisted(() => ({ calls: [] as Array<[string, Record<string, unknown>]>, reply: [] as unknown, fail: false }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: async (name: string, args: Record<string, unknown>) => {
         spy.calls.push([name, args]);
         return spy.fail ? { data: null, error: { message: 'down' } } : { data: spy.reply, error: null };
      }
   })
}));

const NOTE = {
   id: 'n1',
   source: 'approved',
   lines: [
      { key: 'pay_not_found', text: 'Pay not proven.' },
      { key: 'papers', text: 'Papers not finished: electric bill.' }
   ],
   reason: 'both loans paid on time',
   at: '2026-12-23T06:48:51Z',
   by: 'George'
};
let host: HTMLDivElement;
let root: Root;
const show = (userId = 'u1') => act(async () => root.render(h(TeamNotes, { userId })));
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text)!;
const click = (text: string) => act(async () => button(text).click());

beforeEach(() => {
   spy.calls = [];
   spy.reply = [];
   spy.fail = false;
   host = document.body.appendChild(document.createElement('div'));
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('team notes', () => {
   it('shows what was open when they were approved, why it was OK, and who said so', async () => {
      spy.reply = [NOTE];
      await show();
      expect(host.textContent).toContain('Approved with this still open, 23 Dec, George');
      expect([...host.querySelectorAll('li')].map((l) => l.textContent)).toEqual(NOTE.lines.map((l) => l.text));
      expect(host.textContent).toContain('Why it was OK: both loans paid on time');
   });

   it('no notes: one line, with its button next to it, gone while one is being written', async () => {
      await show();
      const title = host.querySelector('h3')!;
      expect(title.textContent).toBe('Team notesNone.');
      expect(title.parentElement?.contains(button('Add a note'))).toBe(true);
      expect(host.querySelectorAll('p')).toHaveLength(0);
      await click('Add a note');
      expect(host.textContent).not.toContain('None.');
   });

   it('Sorted takes a note away', async () => {
      spy.reply = [NOTE];
      await show();
      spy.reply = [];
      await click('Sorted');
      expect(spy.calls.at(-1)).toEqual(['admin_team_note_done', { p_id: 'n1' }]);
      expect(host.textContent).toContain('None.');
   });

   it('saves a typed note; an empty one cannot be saved', async () => {
      await show();
      await click('Add a note');
      expect(button('Save note').disabled).toBe(true);
      await act(async () => {
         const box = host.querySelector('textarea')!;
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'keep at $29');
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      spy.reply = [{ ...NOTE, source: 'person', reason: null, lines: [{ key: 'typed', text: 'keep at $29' }] }];
      await click('Save note');
      expect(spy.calls.at(-1)).toEqual(['admin_team_note_add', { p_user: 'u1', p_text: 'keep at $29' }]);
      expect(host.textContent).toContain('Note, 23 Dec, George');
      expect(host.querySelector('textarea')).toBeNull();
   });

   it('a failed read never looks like "no notes"', async () => {
      spy.fail = true;
      await show();
      expect(host.textContent).toContain('Could not load the notes.');
      expect(host.textContent).not.toContain('None.');
   });
});
