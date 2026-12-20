// "Call today" page: reading the server, the row words, the chips, and the page itself. Made-up people only.
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CallTodaySection from '@/app/admin/CallTodaySection';
import {
   addDays,
   CALL_QUEUE_CLOSED,
   callQueueStateFrom,
   type CallRow,
   lateText,
   manilaToday,
   messageTarget,
   MESSENGER_INBOX_URL,
   phoneText,
   previewCallRows,
   promiseDay,
   rowTag,
   triedText
} from '@/lib/callQueue';

const db = vi.hoisted(() => ({
   calls: [] as Array<[string, unknown]>,
   list: null as unknown,
   mark: 'saved' as unknown
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: (name: string, args?: unknown) => {
         db.calls.push([name, args]);
         return Promise.resolve({ data: name === 'call_queue_list' ? db.list : db.mark, error: null });
      }
   })
}));

const NOW = new Date('2026-12-21T02:00:00Z'); // 10:00 Manila, Monday 21 Dec
const row = (patch: Partial<CallRow> = {}): CallRow => ({ ...previewCallRows(NOW)[2], ...patch });

describe('call page: reading the server', () => {
   it('not allowed / odd = closed; off = no rows; on = rows, bad rows dropped', () => {
      expect(callQueueStateFrom(null)).toEqual(CALL_QUEUE_CLOSED);
      expect(callQueueStateFrom({ allowed: false, on: true, rows: [{}] })).toEqual(CALL_QUEUE_CLOSED);
      expect(callQueueStateFrom({ allowed: true, on: false, rows: [{ kind: 'silent' }] })).toEqual({ allowed: true, on: false, rows: [] });
      const s = callQueueStateFrom({
         allowed: true,
         on: true,
         rows: [
            {
               kind: 'silent',
               loan_id: 'l1',
               user_id: 'u1',
               name: 'Ben T.',
               owed: '30',
               days_late: 5,
               phone: '+639170000055',
               tried: 2,
               prefer: 'sms'
            },
            { kind: 'weird', loan_id: 'l2', user_id: 'u2' },
            { kind: 'asked', loan_id: 'l3', user_id: 'u3', phone: 'call me' }
         ]
      });
      expect(s.rows.map((r) => r.loan_id)).toEqual(['l1', 'l3']);
      expect(s.rows[0]).toMatchObject({ owed: 30, tried: 2, prefer: null, phone: '+639170000055' });
      expect(s.rows[1].phone).toBeNull();
   });
});

describe('call page: words', () => {
   it('tags, days, tries, phone', () => {
      expect(rowTag(row({ kind: 'asked' }))).toBe('asked for a call');
      expect(rowTag(row({ kind: 'promised', promised_on: '2026-12-19' }))).toBe('promised 19 Dec');
      expect(rowTag(row({ kind: 'silent' }))).toBe('late, no reply');
      expect([lateText(5), lateText(1), lateText(0), lateText(-1), lateText(-2)]).toEqual([
         '5 days late',
         '1 day late',
         'due today',
         'due in 1 day',
         'due in 2 days'
      ]);
      expect([triedText(0), triedText(1), triedText(3)]).toEqual(['not tried yet', 'tried 1 time', 'tried 3 times']);
      expect(phoneText('+639170000055')).toBe('+63 917 000 0055');
   });
   it('no number: their line, else the first one connected, else nothing', () => {
      expect(messageTarget(row({ phone: null, prefer: 'messenger' }))).toEqual({
         line: 'messenger',
         label: 'Message on Messenger',
         href: MESSENGER_INBOX_URL
      });
      expect(messageTarget(row({ phone: null, prefer: 'whatsapp', username: 'ben' }))?.href).toBe('/admin/whatsapp?q=%40ben');
      expect(messageTarget(row({ phone: null, prefer: 'call', messenger: false, whatsapp: true }))?.line).toBe('whatsapp');
      expect(messageTarget(row({ phone: null, prefer: null, messenger: false, whatsapp: false }))).toBeNull();
   });
   it('"Will pay on" chips are Manila days; a picked date must be today to 60 days', () => {
      const today = manilaToday(NOW);
      expect(today).toBe('2026-12-21');
      expect(manilaToday(new Date('2026-12-21T17:00:00Z'))).toBe('2026-12-22');
      expect(promiseDay('today', today, null)).toBe('2026-12-21');
      expect(promiseDay('tomorrow', today, null)).toBe('2026-12-22');
      expect(promiseDay('in3', today, null)).toBe('2026-12-24');
      expect(promiseDay('pick', today, '2026-12-30')).toBe('2026-12-30');
      expect(promiseDay('pick', today, '2026-12-20')).toBeNull();
      expect(promiseDay('pick', today, addDays(today, 61))).toBeNull();
      expect(promiseDay('pick', today, null)).toBeNull();
      expect(promiseDay(null, today, null)).toBeNull();
   });
});

let box: HTMLDivElement;
let root: Root;
const render = async () => {
   box = document.body.appendChild(document.createElement('div'));
   root = createRoot(box);
   await act(async () => root.render(createElement(CallTodaySection)));
};
const button = (text: string, within: ParentNode = box) => {
   const b = [...within.querySelectorAll('button')].find((x) => x.textContent === text);
   if (!b) throw new Error(`no "${text}" button`);
   return b;
};
const tap = (el: HTMLElement) => act(async () => el.click());
const cards = () => [...box.querySelectorAll('[data-testid="call-row"]')];

describe('call page', () => {
   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      db.calls = [];
      db.list = { allowed: true, on: true, rows: previewCallRows(NOW) };
      db.mark = 'saved';
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      box.remove();
   });

   it('switch off: says so, no rows', async () => {
      db.list = { allowed: true, on: false, rows: [] };
      await render();
      expect(box.textContent).toContain('The call page is off.');
      expect(cards()).toHaveLength(0);
   });
   it('nobody to call: "No calls today."', async () => {
      db.list = { allowed: true, on: true, rows: [] };
      await render();
      expect(box.querySelector('[data-testid="call-empty"]')?.textContent).toBe('No calls today.');
   });
   it('rows: tag, the number as tap-to-call, night shift, tries; no number = message on their line', async () => {
      await render();
      expect(cards()).toHaveLength(4);
      const [ana, dan, , jo] = cards();
      expect(ana.textContent).toContain('asked for a call');
      expect(ana.textContent).toContain('Night shift: call after 5 pm');
      expect(ana.querySelector('a[href^="tel:"]')?.getAttribute('href')).toBe('tel:+639170000011');
      expect(dan.textContent).toContain('promised');
      expect(dan.textContent).toContain('tried 1 time');
      expect(jo.textContent).toContain('No number');
      expect(jo.querySelector('a[href^="tel:"]')).toBeNull();
      expect(jo.querySelector('[data-testid="call-message"]')?.textContent).toBe('Message on Messenger');
   });
   it('No answer: saved, the row leaves', async () => {
      await render();
      await tap(button('No answer', cards()[2]));
      expect(db.calls.at(-1)).toEqual(['call_queue_mark', { p_loan: 'p-3', p_outcome: 'no_answer', p_promised_on: null, p_note: null }]);
      expect(cards()).toHaveLength(3);
      expect(box.textContent).toContain('Ben T.: back tomorrow.');
   });
   it('Reached: needs a day; saves the day and the note', async () => {
      await render();
      await tap(button('Reached', cards()[0]));
      const save = button('Save', document.body) as HTMLButtonElement;
      expect(save.disabled).toBe(true);
      await tap(button('Tomorrow', document.body));
      const note = document.querySelector<HTMLTextAreaElement>('#reached-note')!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, 'Payday moved');
         note.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await tap(button('Save', document.body));
      const [name, args] = db.calls.at(-1)!;
      expect(name).toBe('call_queue_mark');
      expect(args).toMatchObject({ p_loan: 'p-1', p_outcome: 'reached', p_note: 'Payday moved' });
      expect((args as { p_promised_on: string }).p_promised_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(cards()).toHaveLength(3);
   });
   it('a failed save keeps the row and says so', async () => {
      db.mark = null;
      await render();
      await tap(button('Wrong number', cards()[1]));
      expect(cards()).toHaveLength(4);
      expect(cards()[1].textContent).toContain('Could not save. Try again.');
   });
});
