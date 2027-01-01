import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// "It's in another account" (switch pay_answer_rule): she names it in one tap, and the ask for its history carries the name.
const server = vi.hoisted(() => ({ on: true as unknown, fail: 0, saved: [] as unknown[] }));
vi.mock('posthog-js', () => ({ default: { capture: () => undefined } }));
vi.mock('@/i18n/LocalizationProvider', () => ({ useLocalization: () => ({ locale: 'en' }), useOptionalLocalization: () => null }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: async (fn: string, args?: unknown) => {
         if (fn === 'pay_answer_card_on') return server.on instanceof Error ? { data: null, error: server.on } : { data: server.on, error: null };
         if (fn === 'name_pay_account') {
            if (server.fail > 0) {
               server.fail -= 1;
               return { data: null, error: { message: 'no signal' } };
            }
            server.saved.push(args);
            return { data: true, error: null };
         }
         return { data: null, error: null };
      }
   })
}));
const { default: PayAnswerAccount } = await import('@/components/aboutYou/PayAnswerAccount');
const { default: IntakeCard } = await import('@/app/screen/intake/IntakeCard');

let host: HTMLDivElement;
let root: Root;
const show = (el: ReturnType<typeof h>) => act(async () => root.render(el));
const tap = (words: string) =>
   act(async () => {
      const b = [...host.querySelectorAll('button')].find((x) => x.textContent === words);
      if (!b) throw new Error(`no "${words}" in ${host.textContent}`);
      b.click();
   });
const wait = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
beforeEach(() => {
   Object.assign(server, { on: true, fail: 0, saved: [] });
   host = document.body.appendChild(document.createElement('div'));
   root = createRoot(host);
});
afterEach(async () => {
   await act(async () => root.unmount());
   host.remove();
});

describe.each([true, false])('which account (in the interview’s own look: %s)', (scene) => {
   it('one tap saves it; a bank needs its name first', async () => {
      await show(h(PayAnswerAccount, { lang: 'en', scene }));
      await tap('Maya');
      await wait();
      expect(server.saved).toEqual([{ p_where: 'maya', p_account: null }]);
      await tap('Bank');
      await wait();
      expect(server.saved).toHaveLength(1);
      await tap('BPI');
      await wait();
      expect(server.saved[1]).toEqual({ p_where: 'bank', p_account: 'BPI' });
   });
   it('a picked bank can be changed', async () => {
      await show(h(PayAnswerAccount, { lang: 'en', scene }));
      await tap('Bank');
      await tap('BPI');
      if (scene) {
         expect(host.textContent).not.toContain('Landbank');
         await tap('BPI');
      }
      await tap('Landbank');
      await wait();
      expect(server.saved.at(-1)).toEqual({ p_where: 'bank', p_account: 'Landbank' });
   });
   it('no signal the first time: tried once more', async () => {
      server.fail = 1;
      await show(h(PayAnswerAccount, { lang: 'fil', scene }));
      await tap('GCash');
      await wait();
      expect(server.saved).toEqual([{ p_where: 'gcash', p_account: null }]);
   });
});

describe('on the income card', () => {
   const card = () =>
      h(IntakeCard, {
         card: 'mismatch',
         answers: { mismatch: { v: 'other_account' } },
         lang: 'en',
         onCommit: () => undefined,
         onUpload: () => undefined,
         onSkipUpload: () => undefined,
         onUploadExtra: () => undefined,
         uploadState: 'idle',
         uploadError: null
      } as never);
   it('the switch on: asked over the photo of it', async () => {
      await show(card());
      await wait();
      expect(host.querySelector('[data-testid=pay-answer-account]')).not.toBeNull();
   });
   it.each([false, null, 'on', new Error('no such function')])('off, or not known (%s): the card as it was', async (on) => {
      server.on = on;
      await show(card());
      await wait();
      expect(host.querySelector('[data-testid=pay-answer-account]')).toBeNull();
      expect(server.saved).toEqual([]);
   });
});
