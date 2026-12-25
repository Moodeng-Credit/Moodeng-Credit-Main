import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PapersPassBlock } from '@/app/admin/scorecard/PapersPassBlock';

// The team's "Let them send without papers" (papers_rule).
const spy = vi.hoisted(() => ({
   calls: [] as Array<[string, Record<string, unknown>]>,
   reply: null as unknown,
   checks: {} as unknown,
   hang: false,
   reads: 0,
   fail: false
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: async (name: string, args: Record<string, unknown>) => {
         // What nobody checked is read when the box opens.
         if (name === 'admin_paper_checks') {
            spy.reads += 1;
            return spy.hang ? new Promise(() => undefined) : { data: spy.checks, error: null };
         }
         spy.calls.push([name, args]);
         return spy.fail ? { data: null, error: { message: 'down' } } : { data: spy.reply, error: null };
      }
   })
}));

let host: HTMLDivElement;
let root: Root;
const show = () => act(async () => root.render(h(PapersPassBlock, { userId: 'u1' })));
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text)!;
const click = (text: string) => act(async () => button(text).click());
const type = (value: string) =>
   act(async () => {
      const input = host.querySelector('input')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
   });

beforeEach(() => {
   spy.calls = [];
   spy.checks = {};
   spy.hang = false;
   spy.reads = 0;
   spy.fail = false;
   host = document.body.appendChild(document.createElement('div'));
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('papers pass', () => {
   it('shows nothing while the rule is off, or when the read fails', async () => {
      spy.reply = { rule_on: false, pass: null };
      await show();
      expect(host.textContent).toBe('');
   });

   it('needs a reason, then saves it and shows the pass; it can be taken back', async () => {
      spy.reply = { rule_on: true, pass: null };
      await show();
      await click('Let them send without papers');
      expect(button('Allow one loan').disabled).toBe(true);
      await type('paid in cash');
      spy.reply = { rule_on: true, pass: { reason: 'paid in cash', ends_at: '2026-12-22T09:00:00Z', by: 'Team' } };
      await click('Allow one loan');
      expect(spy.calls.at(-1)).toEqual(['papers_pass_set', { p_user: 'u1', p_reason: 'paid in cash' }]);
      expect(host.textContent).toContain('until 22 Dec, one loan. paid in cash · Team');
      spy.reply = { rule_on: true, pass: null };
      await click('Take it back');
      expect(spy.calls.at(-1)).toEqual(['papers_pass_set', { p_user: 'u1', p_reason: null }]);
      // With the time its warnings were read, once the database says it: the pass settles only what was on the screen.
      spy.checks = { people: {}, not_checked: {}, at: '2026-01-09T08:00:00Z' };
      await click('Let them send without papers');
      await type('paid in cash');
      await click('Allow one loan');
      expect(spy.calls.at(-1)).toEqual(['papers_pass_set', { p_user: 'u1', p_reason: 'paid in cash', p_seen_at: '2026-01-09T08:00:00Z' }]);
   });

   it('says which photos nobody checked before "Allow one loan", and does not stop it', async () => {
      spy.reply = { rule_on: true, pass: null };
      spy.checks = {
         not_checked: {
            u1: [
               { paper: 'statement', app: 'maya', sent_at: '2026-01-09T03:00:00Z', gambling_photos: 7, gambling_unchecked: 7, auto: false }
            ]
         }
      };
      await show();
      expect(host.textContent).not.toContain('not checked for betting');
      await click('Let them send without papers');
      expect(host.textContent).toContain('Maya history, Jan 9: 7 of 7 photos not checked for bettingAllow it anyway?');
      await type('paid in cash');
      expect(button('Allow one loan').disabled).toBe(false);
   });

   it('waits for the answer, but not for good; and reads again when it is opened again', async () => {
      vi.useFakeTimers();
      try {
         spy.reply = { rule_on: true, pass: null };
         spy.hang = true;
         await show();
         await click('Let them send without papers');
         await type('paid in cash');
         expect(host.textContent).toContain('Checking what nobody looked at…');
         expect(button('Allow one loan').disabled).toBe(true);
         await act(async () => vi.advanceTimersByTime(15_000));
         expect(host.textContent).toContain('Our checks: could not be loadedAllow it anyway?');
         expect(button('Allow one loan').disabled).toBe(false);
         await click('Cancel');
         await click('Let them send without papers');
         expect(spy.reads).toBe(2);
         expect(host.textContent).toContain('Checking what nobody looked at…');
      } finally {
         vi.useRealTimers();
      }
   });

   it('a save that fails says so and keeps the reason', async () => {
      spy.reply = { rule_on: true, pass: null };
      await show();
      await click('Let them send without papers');
      await type('paid in cash');
      spy.fail = true;
      await click('Allow one loan');
      expect(host.textContent).toContain('Could not save. Try again.');
      expect(host.querySelector('input')!.value).toBe('paid in cash');
   });
});
