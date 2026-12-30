// "How do you pay it?" under the rent (switch rent_how, GAPS2.md part A): the chips, the one optional paper row, and
// what must not change: the answers saved, the Continue buttons, and a screen against an older database. Supabase
// mocked; a made-up borrower.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import MoneyNowStep from '@/components/aboutYou/MoneyNowStep';
import RentHowView from '@/components/aboutYou/RentHow';
import { useRentHow } from '@/components/aboutYou/useRentHow';

import { UI } from '@/app/screen/intake/copy';
import IntakeCard from '@/app/screen/intake/IntakeCard';
import { SEND_COPY } from '@/lib/evidence/cardSend';
import { type CheckinAnswers, knownCheckin } from '@/lib/loanCheckin';
import { fetchRentHow, parseRentHow, RENT_HOW_COPY, RENT_HOW_OFF, saveRentHow } from '@/lib/rentHow';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const USER = '00000000-0000-4000-8000-0000000000c3';
const supa = vi.hoisted(() => {
   const calls: Array<{ fn: string; args: unknown }> = [];
   const state: {
      how: unknown;
      missing: boolean;
      saveFails: number;
      replies: unknown[];
      uploadFails: boolean;
      slow: Promise<void> | null;
   } = {
      how: null,
      missing: false,
      saveFails: 0,
      replies: [],
      uploadFails: false,
      slow: null
   };
   const client = {
      rpc: async (fn: string, args?: unknown) => {
         calls.push({ fn, args });
         if (fn === 'rent_how' && state.slow) await state.slow;
         // An older database: the function does not exist.
         if ((fn === 'rent_how' || fn === 'save_rent_how') && state.missing)
            return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
         if (fn === 'rent_how') return Promise.resolve({ data: state.how, error: null });
         if (fn === 'save_rent_how') {
            if (state.saveFails > 0) {
               state.saveFails -= 1;
               return Promise.resolve({ data: null, error: { message: 'offline' } });
            }
            return Promise.resolve({ data: true, error: null });
         }
         return Promise.resolve({ data: true, error: null });
      },
      auth: { getUser: () => Promise.resolve({ data: { user: { id: '00000000-0000-4000-8000-0000000000c3' } }, error: null }) },
      storage: {
         from: (bucket: string) => ({
            upload: (path: string) => {
               calls.push({ fn: `upload:${bucket}`, args: path });
               return Promise.resolve(state.uploadFails ? { data: null, error: { message: 'no' } } : { data: { path }, error: null });
            }
         })
      },
      functions: {
         invoke: (name: string, opts: { body: unknown }) => {
            calls.push({ fn: `invoke:${name}`, args: opts.body });
            return Promise.resolve({ data: state.replies.shift() ?? { ok: true, readable: false, reason: 'unreadable' }, error: null });
         }
      }
   };
   return { calls, client, state };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => true }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
vi.mock('@/i18n/LocalizationProvider', () => ({ useLocalization: () => ({ locale: 'en' }) }));

let root: Root;
let el: HTMLDivElement;
/** The chips with their state, as a card holds it. */
function RentHow({ lang, look, onScreen = false }: { lang: 'en' | 'fil'; look: 'card' | 'signup'; onScreen?: boolean }) {
   return h(RentHowView, { lang, look, rent: useRentHow(true, onScreen) });
}
const flush = () => act(async () => new Promise((r) => setTimeout(r, 0)));
const render = async (node: ReturnType<typeof h>) => {
   await act(async () => root.render(node));
   await flush();
};
const $ = (id: string) => el.querySelector(`[data-testid="${id}"]`);
const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement | undefined;
const click = async (b: Element | null | undefined) => {
   await act(async () => {
      (b as HTMLElement).click();
   });
   await flush();
};
const called = (fn: string) => supa.calls.filter((c) => c.fn === fn);
const send = async () => {
   const input = $('rent-paper-input') as HTMLInputElement;
   Object.defineProperty(input, 'files', { configurable: true, value: [new File(['x'], 'receipt.jpg', { type: 'image/jpeg' })] });
   await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
   });
   await flush();
   await flush();
};

beforeEach(() => {
   supa.calls.length = 0;
   Object.assign(supa.state, {
      how: { on: true, via: null, paper: false },
      missing: false,
      saveFails: 0,
      replies: [],
      uploadFails: false,
      slow: null
   });
   el = document.createElement('div');
   document.body.appendChild(el);
   root = createRoot(el);
});
afterEach(async () => {
   await act(async () => root.unmount());
   el.remove();
});

describe('the switch', () => {
   it('anything but a plain yes is off', () => {
      for (const raw of [null, undefined, 'on', [], {}, { on: 'true' }, { on: 1, via: 'cash' }])
         expect(parseRentHow(raw)).toEqual(RENT_HOW_OFF);
      expect(parseRentHow({ on: true, via: 'gcash', paper: 'yes' })).toEqual({ on: true, via: null, paper: false });
      expect(parseRentHow({ on: true, via: 'cash', paper: true })).toEqual({ on: true, via: 'cash', paper: true });
   });
   it('off: nothing shows', async () => {
      supa.state.how = { on: false };
      await render(h(RentHow, { lang: 'en', look: 'card' }));
      expect(el.innerHTML).toBe('');
   });
   it('an older database without the call: nothing shows, and a save is a quiet no', async () => {
      supa.state.missing = true;
      await render(h(RentHow, { lang: 'en', look: 'signup' }));
      expect(el.innerHTML).toBe('');
      expect(await fetchRentHow()).toEqual(RENT_HOW_OFF);
      expect(await saveRentHow('cash')).toBe(false);
   });
});

describe('the chips and the paper row', () => {
   for (const look of ['card', 'signup'] as const)
      it(`${look}: two chips; a tap is saved once, and only Cash opens the row`, async () => {
         await render(h(RentHow, { lang: 'en', look }));
         expect(el.textContent).toBe('How do you pay it?GCash or bankCash');
         await click(button('GCash or bank'));
         expect($('rent-paper')).toBeNull();
         await click(button('Cash'));
         expect($('rent-paper')?.textContent).toBe('Add a rent receipt or agreementI don’t have one');
         await click(button('Cash'));
         expect(called('save_rent_how').map((c) => c.args)).toEqual([{ p_via: 'bank' }, { p_via: 'cash' }]);
      });
   it('a save that fails once is sent again', async () => {
      supa.state.saveFails = 1;
      expect(await saveRentHow('cash')).toBe(true);
      expect(called('save_rent_how')).toHaveLength(2);
   });
   it('what they said before is picked; a paper already read is not asked for again', async () => {
      supa.state.how = { on: true, via: 'cash', paper: true };
      await render(h(RentHow, { lang: 'en', look: 'card' }));
      expect(button('Cash')?.getAttribute('aria-checked')).toBe('true');
      expect($('rent-paper-input')).toBeNull();
      expect($('rent-paper-done')?.textContent).toBe('Got it, thank you.');
   });
   it('"I don’t have one" closes the row and asks nothing more', async () => {
      supa.state.how = { on: true, via: 'cash', paper: false };
      await render(h(RentHow, { lang: 'en', look: 'card' }));
      await click($('rent-paper-none'));
      expect($('rent-paper')).toBeNull();
      expect(supa.calls.filter((c) => c.fn !== 'rent_how')).toEqual([]);
   });
   it('sent as its own card, never as a bill', async () => {
      supa.state.how = { on: true, via: 'cash', paper: false };
      supa.state.replies = [{ ok: true, readable: true, reason: 'read' }];
      await render(h(RentHow, { lang: 'en', look: 'card' }));
      await send();
      const path = called('upload:income-docs')[0].args as string;
      expect(path).toMatch(new RegExp(`^${USER}/evidence/rent-[A-Za-z0-9-]{1,64}\\.jpg$`));
      expect(called('invoke:check-loan-input')[0].args).toEqual({ kind: 'evidence_card_read', card: 'rent', path });
      expect($('rent-paper-done')).not.toBeNull();
   });
   it('not readable: one kind line; after the third try, that’s okay, and the row asks no more', async () => {
      supa.state.how = { on: true, via: 'cash', paper: false };
      supa.state.replies = [
         { ok: true, readable: false, reason: 'unreadable' },
         { ok: true, readable: false, reason: 'not_rent' }
      ];
      await render(h(RentHow, { lang: 'en', look: 'card' }));
      await send();
      expect($('rent-paper')?.textContent).toContain(SEND_COPY.retry.rent.en);
      await send();
      expect($('rent-paper')?.textContent).toContain(SEND_COPY.retry.rent.en);
      await send();
      expect($('rent-paper')?.textContent).toBe(RENT_HOW_COPY.okay.en);
      expect($('rent-paper-input')).toBeNull();
   });
   it('a file that did not go up; over today’s limit (or switched off): that’s okay, never "tomorrow"', async () => {
      supa.state.how = { on: true, via: 'cash', paper: false };
      supa.state.uploadFails = true;
      await render(h(RentHow, { lang: 'en', look: 'card' }));
      await send();
      expect($('rent-paper')?.textContent).toContain(RENT_HOW_COPY.failed.en);
      supa.state.uploadFails = false;
      supa.state.replies = [{ ok: false, readable: false, reason: 'limit' }];
      await send();
      expect($('rent-paper')?.textContent).toBe(RENT_HOW_COPY.okay.en);
      await act(async () => root.unmount());
      root = createRoot(el);
      supa.state.replies = [{ ok: false, readable: false, reason: 'off' }];
      await render(h(RentHow, { lang: 'en', look: 'card' }));
      await send();
      expect($('rent-paper')?.textContent).toBe(RENT_HOW_COPY.okay.en);
   });
   it('our reader was down: we have it, so nothing more is asked; a read that never came back is not a try', async () => {
      supa.state.how = { on: true, via: 'cash', paper: false };
      const lost = { ok: false, readable: false, reason: 'failed' };
      supa.state.replies = [lost, lost, lost, lost, { ok: true, readable: false, reason: 'failed' }];
      await render(h(RentHow, { lang: 'en', look: 'card' }));
      for (let i = 0; i < 4; i += 1) {
         await send();
         expect($('rent-paper')?.textContent).toContain(RENT_HOW_COPY.failed.en);
         expect($('rent-paper-input')).not.toBeNull();
      }
      await send();
      expect($('rent-paper-done')?.textContent).toContain(RENT_HOW_COPY.got.en);
   });
   const thereAndBack = async () => {
      await click(button('GCash or bank'));
      expect($('rent-paper')).toBeNull();
      await click(button('Cash'));
   };
   it('switching the chip never asks again: a receipt that was read, "I don’t have one", and the tries so far', async () => {
      supa.state.replies = [{ ok: true, readable: true, reason: 'read' }];
      await render(h(RentHow, { lang: 'en', look: 'card' }));
      await click(button('Cash'));
      await send();
      await thereAndBack();
      expect($('rent-paper-done')).not.toBeNull();
      expect($('rent-paper-input')).toBeNull();
      for (const end of ['none', 'tries']) {
         await act(async () => root.unmount());
         root = createRoot(el);
         await render(h(RentHow, { lang: 'en', look: 'card' }));
         await click(button('Cash'));
         if (end === 'none') await click($('rent-paper-none'));
         else for (let i = 0; i < 3; i += 1) await send();
         await thereAndBack();
         expect($('rent-paper-input'), end).toBeNull();
      }
   });
   it('a save that failed twice: the same chip saves it', async () => {
      supa.state.saveFails = 2;
      await render(h(RentHow, { lang: 'en', look: 'card' }));
      await click(button('Cash'));
      expect(called('save_rent_how')).toHaveLength(2);
      await click(button('Cash'));
      await click(button('Cash'));
      expect(called('save_rent_how')).toHaveLength(3);
   });
   it('a slow first save that fails never writes over the second tap', async () => {
      supa.state.saveFails = 1;
      const first = saveRentHow('cash');
      await Promise.resolve();
      expect(called('save_rent_how')).toHaveLength(1);
      expect(await saveRentHow('bank')).toBe(true);
      expect(await first).toBe(false);
      expect(called('save_rent_how').map((c) => c.args)).toEqual([{ p_via: 'cash' }, { p_via: 'bank' }]);
   });
   it('said aloud, 44 px to tap, and a ring when the keyboard is on the upload', async () => {
      supa.state.replies = [{ ok: true, readable: true, reason: 'read' }];
      await render(h(RentHow, { lang: 'en', look: 'signup' }));
      expect(button('Cash')?.className).toContain('min-h-[44px]');
      await click(button('Cash'));
      expect($('rent-paper-none')?.className).toContain('min-h-[44px]');
      expect($('rent-paper-input')?.closest('label')?.className).toContain('focus-within:ring-2');
      const live = $('rent-paper')?.querySelector('[role="status"]');
      expect(live?.textContent).toBe('');
      await send();
      expect(live?.isConnected && live.textContent).toBe('Got it, thank you.');
   });
   it('an answer that comes while the spot is on the screen: no chips this time, so nothing moves under a finger', async () => {
      let go = () => {};
      supa.state.slow = new Promise((r) => {
         go = r;
      });
      await render(h(RentHow, { lang: 'en', look: 'card', onScreen: true }));
      await act(async () => go());
      await flush();
      expect($('rent-how')).toBeNull();
      await render(h(RentHow, { lang: 'en', look: 'card', onScreen: false }));
      expect($('rent-how')).toBeNull();
      expect(called('rent_how')).toHaveLength(1);
   });
   it('gone on to the next question while it uploads: the file is still read', async () => {
      supa.state.how = { on: true, via: 'cash', paper: false };
      await render(h(RentHow, { lang: 'en', look: 'card' }));
      const input = $('rent-paper-input') as HTMLInputElement;
      Object.defineProperty(input, 'files', { configurable: true, value: [new File(['x'], 'r.jpg', { type: 'image/jpeg' })] });
      await act(async () => {
         input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await act(async () => root.render(h('p', null, 'next')));
      await flush();
      await flush();
      expect(called('invoke:check-loan-input')).toHaveLength(1);
      expect(el.textContent).toBe('next');
   });
   it('few words, and never a promise, a limit, or what we checked', () => {
      for (const t of Object.values(RENT_HOW_COPY)) {
         expect(`${t.en} ${t.fil}`).not.toMatch(/approv|limit|safe|check|not found|hindi nakita/i);
         expect(t.en.split(' ').length).toBeLessThanOrEqual(8);
      }
   });
});

// The whole "Your money now" answer as it is saved today (the home card has been live since 2026-12-15 23:05).
const TODAY: CheckinAnswers = {
   work: 'job',
   jobstart: 'gt12',
   worktime: { type: 'full', days: 6, hours: 8 },
   side: { has: 'no', from: [], amount: null },
   rent: { mode: 'pay', amount: 3500 },
   bills: { none: false, amount: 1200 },
   debts: { has: 'no', who: [], monthly: null, late: null },
   app: { used: 'no', total: null, why: null, gscore: null },
   payback: 'payday',
   backup: 'wait'
} as CheckinAnswers;

describe('on "Your money now"', () => {
   it('an answer saved in today’s shape is still whole: every part is kept as it was', () => {
      // (How they'll repay and their backup plan are asked again each time, as today.)
      const kept = Object.fromEntries(Object.entries(TODAY).filter(([k]) => k !== 'payback' && k !== 'backup'));
      expect(knownCheckin(JSON.parse(JSON.stringify(TODAY)))).toMatchObject(kept);
   });
   const toHome = async () => {
      await render(h(MoneyNowStep, { mode: 'full', known: TODAY, onDone: () => {} }));
      await click(button('Continue'));
   };
   it('on: under the rent amount, before the bills; Continue does not wait for it', async () => {
      await toHome();
      const text = el.textContent ?? '';
      expect(text.indexOf('How do you pay it?')).toBeGreaterThan(text.indexOf('Rent a month'));
      expect(text.indexOf('How do you pay it?')).toBeLessThan(text.indexOf('Water and electricity a month'));
      expect((button('Continue') as HTMLButtonElement).disabled).toBe(false);
   });
   it('not asked when they pay no rent', async () => {
      await toHome();
      await click(button('I own my home'));
      expect($('rent-how')).toBeNull();
   });
   for (const on of [false, true])
      it(`switch ${on ? 'on, with a tap' : 'off'}: what is saved for the loan has today’s shape, nothing more`, async () => {
         supa.state.how = { on, via: null, paper: false };
         await toHome();
         if (on) await click(button('Cash'));
         for (let i = 0; i < 3; i += 1) await click(button('Continue'));
         await click(el.querySelector('[data-testid="money-payback"] button'));
         await click(el.querySelector('[data-testid="money-backup"] button'));
         await click(button('Continue'));
         const saved = called('save_loan_checkin');
         expect(saved).toHaveLength(1);
         const answers = Object.values(saved[0].args as Record<string, unknown>).find((v) => v && typeof v === 'object') as CheckinAnswers;
         expect(Object.keys(answers).sort()).toEqual(Object.keys(TODAY).sort());
         expect(answers.rent).toEqual({ mode: 'pay', amount: 3500 });
      });
   it('"Still the same?" asks nothing new', async () => {
      await render(h(MoneyNowStep, { mode: 'recheck', known: TODAY, onDone: () => {} }));
      expect(el.textContent).toContain('Still the same?');
      expect($('rent-how')).toBeNull();
      expect(called('rent_how')).toHaveLength(0);
   });
});

describe('on the sign-up rent card', () => {
   const onCommit = vi.fn();
   const card = (rent: unknown) =>
      render(h(IntakeCard as never, { card: 'rent', lang: 'en', answers: { work: 'job', rent }, reads: {}, onCommit } as never));
   it('only once an amount is in, and never with an answer that means no rent', async () => {
      await card(undefined);
      expect($('rent-how')).toBeNull();
      await act(async () => root.unmount());
      root = createRoot(el);
      await card({ mode: 'none', amount: null });
      expect($('rent-how')).toBeNull();
   });
   const type = async (value: string) => {
      if (!el.querySelector('#intake-rent')) await click(button('Yes, I pay rent'));
      const box = el.querySelector('#intake-rent') as HTMLInputElement;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(box, value);
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await flush();
   };
   it('the answer comes after Next can be tapped: no chips, Next stays where it is', async () => {
      let go = () => {};
      supa.state.slow = new Promise((r) => {
         go = r;
      });
      await card(undefined);
      await type('3500');
      expect((button(UI.next.en) as HTMLButtonElement).disabled).toBe(false);
      await act(async () => go());
      await flush();
      expect($('rent-how')).toBeNull();
   });
   it('Next does not wait for it, and the rent answer goes on in today’s shape (so the meter moves as before)', async () => {
      onCommit.mockClear();
      await card(undefined);
      expect(called('rent_how')).toHaveLength(1);
      await type('3500');
      expect($('rent-how')).not.toBeNull();
      await click(button('Cash'));
      const next = button(UI.next.en) as HTMLButtonElement;
      expect(next.disabled).toBe(false);
      await click(next);
      expect(onCommit).toHaveBeenCalledWith({ mode: 'pay', amount: 3500 }, false);
   });
});
