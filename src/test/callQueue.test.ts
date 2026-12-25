// "Call today" page: reading the server, the row words, the chips, and the page itself. Made-up people only.
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CallTodaySection from '@/app/admin/CallTodaySection';
import {
   addDays,
   CALL_QUEUE_CLOSED,
   callQueueStateFrom,
   type CallRow,
   lateText,
   loadCallQueue,
   manilaToday,
   messageTarget,
   MESSENGER_INBOX_URL,
   over30Text,
   phoneText,
   previewCallRows,
   previewHelperCallRows,
   promiseDay,
   rowTag,
   triedText,
   whenText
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
         return Promise.resolve({ data: name === 'call_queue_list' || name === 'followup_call_list' ? db.list : db.mark, error: null });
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
      expect(s.rows[0]).toMatchObject({ owed: 30, tried: 2, prefer: null, phone: '+639170000055', phone_wrong: false });
      expect(s.rows[1].phone).toBeNull();
      expect(s.over30).toBe(0);
   });
   it('a number marked wrong: no number on the row, whatever the server sent', () => {
      const s = callQueueStateFrom({
         allowed: true,
         on: true,
         over_30: 3,
         rows: [{ kind: 'silent', loan_id: 'l1', user_id: 'u1', phone: '+639170000055', phone_wrong: true, days_late: -2 }]
      });
      expect(s.rows[0]).toMatchObject({ phone: null, phone_wrong: true, days_late: 0 });
      expect(s.over30).toBe(3);
   });
   it("what is due now = the repay screen's figure: the part due on a two-payment loan, less an attached fee discount", () => {
      const base = { kind: 'promised', loan_id: 'l1', user_id: 'u1', owed: 70 };
      const two = [
         { due: '2026-12-18', amount: 50 },
         { due: '2027-01-05', amount: 50 }
      ];
      const due = (r: Record<string, unknown>) => callQueueStateFrom({ allowed: true, on: true, rows: [{ ...base, ...r }] }).rows[0].owed;
      // two payments, 30 paid: 20 left of the first part (not the 70 left in all)
      expect(due({ total: 100, repaid: 30, schedule: two })).toBe(20);
      // one payment with a $5 discount attached: 70 left, 65 to pay
      expect(due({ total: 100, repaid: 30, discount_amount: 5, discount_state: 'attached' })).toBe(65);
      // a discount not attached is not taken off
      expect(due({ total: 100, repaid: 30, discount_amount: 5, discount_state: 'sent' })).toBe(70);
      // an older server without total: the owed it sent
      expect(due({})).toBe(70);
   });
});

describe('call page: words', () => {
   it('tags, days, tries, phone', () => {
      expect(rowTag(row({ kind: 'asked' }))).toBe('asked for a call');
      expect(rowTag(row({ kind: 'promised', promised_on: '2026-12-19' }))).toBe('promised 19 Dec');
      expect(rowTag(row({ kind: 'silent' }))).toBe('late, no reply');
      const t = '2026-12-21';
      expect([
         lateText({ days_late: 5, due_on: '2026-12-16' }, t),
         lateText({ days_late: 1, due_on: '2026-12-20' }, t),
         lateText({ days_late: 0, due_on: t }, t),
         lateText({ days_late: 0, due_on: '2026-12-22' }, t),
         lateText({ days_late: 0, due_on: '2026-12-23' }, t),
         lateText({ days_late: 0, due_on: null }, t)
      ]).toEqual(['5 days late', '1 day late', 'due today', 'due in 1 day', 'due in 2 days', 'due today']);
      expect([over30Text(0), over30Text(undefined), over30Text(1), over30Text(4)]).toEqual([
         null,
         null,
         '1 loan over 30 days late is not on this list.',
         '4 loans over 30 days late are not on this list.'
      ]);
      expect([triedText(0), triedText(1), triedText(3)]).toEqual(['not tried yet', 'tried 1 time', 'tried 3 times']);
      expect(phoneText('+639170000055')).toBe('+63 917 000 0055');
   });
   it('a due row: read from the server, the tag says when, the line says the day', () => {
      const due = (r: Record<string, unknown>) =>
         callQueueStateFrom({ allowed: true, on: true, rows: [{ kind: 'due', loan_id: 'l1', user_id: 'u1', due_on: '2026-12-22', ...r }] })
            .rows[0];
      expect([0, 1, 2].map((days_left) => rowTag(due({ days_left })))).toEqual(['due today', 'due tomorrow', 'due in 2 days']);
      expect(rowTag(due({ days_left: 7 }))).toBe('due in 7 days');
      expect(due({}).days_left).toBe(0);
      expect(whenText(due({ days_left: 1 }), '2026-12-21')).toBe('pay by 22 Dec');
      expect(whenText(row({ days_late: 5 }), '2026-12-21')).toBe('5 days late');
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
const render = async (props: { helper?: boolean } = {}) => {
   box = document.body.appendChild(document.createElement('div'));
   root = createRoot(box);
   await act(async () => root.render(createElement(MemoryRouter, null, createElement(CallTodaySection, props))));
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
      // The sample rows are dated from NOW: pin the page's clock to it too, or "due in 2 days" turns late on the day after.
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(NOW);
   });
   afterEach(async () => {
      vi.useRealTimers();
      await act(async () => root.unmount());
      box.remove();
   });

   it('the team reads call_queue_list; the follow-up helper reads followup_call_list (hidden people left out)', async () => {
      expect(await loadCallQueue()).toMatchObject({ allowed: true, on: true });
      expect(db.calls.at(-1)?.[0]).toBe('call_queue_list');
      expect((await loadCallQueue(true))?.rows).toHaveLength(4);
      expect(db.calls.at(-1)?.[0]).toBe('followup_call_list');
      await render();
      expect(db.calls.at(-1)?.[0]).toBe('call_queue_list');
      await act(async () => root.unmount());
      box.remove();
      await render({ helper: true });
      expect(db.calls.at(-1)?.[0]).toBe('followup_call_list');
      expect(cards()).toHaveLength(4);
   });
   it('names open the person for the team; the follow-up helper gets no link into the admin pages', async () => {
      await render();
      expect(cards()[0].querySelector('a[href^="/admin/user/"]')?.textContent).toBe(previewCallRows(NOW)[0].name);
      await act(async () => root.unmount());
      box.remove();
      await render({ helper: true });
      expect(cards()).toHaveLength(4);
      expect(box.querySelector('a[href^="/admin"]')).toBeNull();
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
      expect(jo.textContent).toContain('Number is wrong');
      expect(jo.querySelector('a[href^="tel:"]')).toBeNull();
      expect(jo.querySelector('[data-testid="call-message"]')?.textContent).toBe('Message on Messenger');
      expect([...jo.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Reached', 'No answer']);
      expect(ana.textContent).toMatch(/due in \d+ days?/); // not late yet: never a negative count
   });
   it('never recorded: the whole section is masked for PostHog and Clarity', async () => {
      await render();
      const section = box.querySelector('[data-testid="call-today"]')!;
      expect(section.classList.contains('ph-no-capture')).toBe(true);
      expect(section.getAttribute('data-clarity-mask')).toBe('true');
      // the numbers, names and the note box are inside it
      expect(section.querySelector('a[href^="tel:"]')).not.toBeNull();
      await tap(button('Reached', cards()[0]));
      expect(section.querySelector('#reached-note')).not.toBeNull();
   });
   it("due soon on the team's page: tag, day, number, the same three buttons; a tap saves the call and takes the row off", async () => {
      db.list = { allowed: true, on: true, rows: previewHelperCallRows(NOW) };
      await render();
      expect(cards()).toHaveLength(6);
      const leo = cards()[3];
      expect(leo.textContent).toContain('due in 2 days');
      expect(leo.textContent).toContain('pay by 23 Dec');
      expect(leo.textContent).not.toContain('late');
      expect(leo.querySelector('a[href^="tel:"]')?.getAttribute('href')).toBe('tel:+639170000077');
      expect([...leo.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Reached', 'No answer', 'Wrong number']);
      await tap(button('No answer', leo));
      expect(db.calls.at(-1)).toEqual(['call_queue_mark', { p_loan: 'p-6', p_outcome: 'no_answer', p_promised_on: null, p_note: null }]);
      expect(cards()).toHaveLength(5);
      expect(box.textContent).toContain('Leo P.: back tomorrow.');
   });
   it('over 30 days: one quiet line at the end, not rows', async () => {
      db.list = { allowed: true, on: true, rows: previewCallRows(NOW), over_30: 2 };
      await render();
      expect(box.querySelector('[data-testid="call-over-30"]')?.textContent).toBe('2 loans over 30 days late are not on this list.');
      expect(cards()).toHaveLength(4);
   });
   it('Wrong number: the row stays with "Marked wrong · Undo" and their chat line; Undo puts the number back', async () => {
      await render();
      await tap(button('Wrong number', cards()[2]));
      expect(db.calls.at(-1)).toEqual(['call_queue_mark', { p_loan: 'p-3', p_outcome: 'wrong_number', p_promised_on: null, p_note: null }]);
      expect(cards()).toHaveLength(4);
      const ben = cards()[2];
      expect(ben.querySelector('[data-testid="call-undo"]')?.textContent).toBe('Marked wrong · Undo');
      expect(ben.querySelector('a[href^="tel:"]')).toBeNull();
      expect(ben.querySelector('[data-testid="call-message"]')?.textContent).toBe('Message on WhatsApp');
      expect(box.textContent).toContain('Ben T.: number marked wrong. The team chat was told.');
      db.mark = 'saved';
      await tap(button('Undo', cards()[2]));
      expect(db.calls.find(([n]) => n === 'call_queue_number_right')).toEqual(['call_queue_number_right', { p_user: 'u-3' }]);
      // the page reads the list again: the number is back
      expect(db.calls.at(-1)?.[0]).toBe('call_queue_list');
      expect(cards()[2].querySelector('a[href^="tel:"]')?.getAttribute('href')).toBe('tel:+639170000055');
      expect(cards()[2].querySelector('[data-testid="call-undo"]')).toBeNull();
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
      await tap(button('No answer', cards()[1]));
      expect(cards()).toHaveLength(4);
      expect(cards()[1].textContent).toContain('Could not save. Try again.');
   });
});
