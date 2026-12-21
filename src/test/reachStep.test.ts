// The "How do we reach you?" card, rendered: SMS never traps anyone, a number on another account is a clear message,
// and what is saved is what they chose. Made-up numbers only.
import { act, createElement } from 'react';

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ReachStep, { NewNumberRow, NO_CODE_AFTER_S, useReachCard } from '@/components/aboutYou/ReachStep';

import type { CodeSend, ReachAnswer, ReachNumber, ReachState } from '@/lib/reach';

const fake = vi.hoisted(() => ({
   state: { show: true, messenger: true, whatsapp: false, phone: null } as ReachState,
   send: (): Promise<CodeSend> => Promise.resolve({ ok: true }),
   confirm: (): Promise<boolean> => Promise.resolve(true),
   save: (): Promise<boolean> => Promise.resolve(true),
   saved: [] as ReachAnswer[],
   numbers: [] as ReachNumber[],
   tracked: [] as Record<string, unknown>[],
   asked: 0
}));
vi.mock('posthog-js', () => ({ default: { capture: (_: string, p: Record<string, unknown>) => fake.tracked.push(p) } }));
vi.mock('@/i18n/LocalizationProvider', () => ({ useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/lib/reach', async (real) => ({
   ...(await real<typeof import('@/lib/reach')>()),
   reachState: () => {
      fake.asked++;
      return Promise.resolve(fake.state);
   },
   sendReachCode: () => fake.send(),
   confirmReachCode: () => fake.confirm(),
   saveReach: (a: ReachAnswer) => {
      fake.saved.push(a);
      return fake.save();
   },
   saveReachNumber: (a: ReachNumber) => {
      fake.numbers.push(a);
      return fake.save();
   }
}));

let box: HTMLDivElement;
let root: Root;
const done = vi.fn();
const render = async (numberOnly = false) => {
   box = document.body.appendChild(document.createElement('div'));
   root = createRoot(box);
   await act(async () => root.render(createElement(ReachStep, { onDone: done, numberOnly })));
};

beforeEach(() => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   Object.assign(fake, {
      state: { show: true, messenger: true, whatsapp: false, phone: null },
      send: () => Promise.resolve({ ok: true }),
      confirm: () => Promise.resolve(true),
      save: () => Promise.resolve(true),
      saved: [],
      numbers: [],
      tracked: [],
      asked: 0
   });
   done.mockClear();
});
afterEach(async () => {
   await act(async () => root.unmount());
   box.remove();
   vi.useRealTimers();
});

const button = (text: string) => {
   const b = [...box.querySelectorAll('button')].find((x) => x.textContent === text);
   if (!b) throw new Error(`no "${text}" button in: ${box.textContent}`);
   return b;
};
const has = (text: string) => [...box.querySelectorAll('button')].some((x) => x.textContent === text);
const tap = (text: string) => act(async () => button(text).click());
const type = (id: string, text: string) =>
   act(async () => {
      const input = box.querySelector<HTMLInputElement>(`[data-testid="${id}"]`)!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
   });
const toLine = async () => {
   await type('reach-phone-input', '0917 000 0001');
   await tap('Send code');
   await type('reach-code', '123456');
   await tap('Confirm');
};

describe('the "How do we reach you?" card', () => {
   it('shows the confirmed lines, confirms the number by code, and saves what they chose', async () => {
      fake.state = { show: true, messenger: true, whatsapp: true, phone: null, callPromise: true };
      await render();
      expect(box.querySelector('[data-testid="reach-messenger"]')?.textContent).toContain('Confirmed');
      expect(box.querySelector('[data-testid="reach-whatsapp"]')?.textContent).toContain('Confirmed');
      expect(button('Send code').disabled).toBe(true);
      await toLine();
      expect(box.textContent).toContain('Which one do you check most?');
      for (const t of ['WhatsApp', 'Night shift', 'Continue']) await tap(t);
      expect(box.textContent).toContain('We message you 2 days before payday');
      expect(box.textContent).toContain('3 days of silence: we call you');
      await tap('I agree');
      expect(fake.saved).toEqual([
         {
            prefer: 'whatsapp',
            awake: 'night',
            phone: '+639170000001',
            phone_verified: true,
            phone_taken: false,
            network: null,
            call_promise: true
         }
      ]);
      expect(done).toHaveBeenCalledTimes(1);
      // The number never goes to analytics.
      expect(JSON.stringify(fake.tracked)).not.toContain('917');
   });

   it('the deal: 4 rows while the call page is on, 3 without the call promise', async () => {
      fake.state = { show: true, messenger: true, whatsapp: true, phone: null, callPromise: false };
      await render();
      await toLine();
      for (const t of ['WhatsApp', 'Daytime', 'Continue']) await tap(t);
      const rows = () => box.querySelectorAll('[data-testid="reach-deal"] li');
      expect(rows()).toHaveLength(3);
      expect(box.textContent).toContain('We message you 2 days before payday');
      expect(box.textContent).not.toContain('we call you');
      await act(async () => root.unmount());
      box.remove();
      fake.state = { show: true, messenger: true, whatsapp: true, phone: null, callPromise: true };
      await render();
      await toLine();
      for (const t of ['WhatsApp', 'Daytime', 'Continue']) await tap(t);
      expect(rows()).toHaveLength(4);
      expect(box.textContent).toContain('3 days of silence: we call you');
   });
   it('the answer stores what the screen showed: 3 lines = call_promise false, 4 = true', async () => {
      fake.state = { show: true, messenger: true, whatsapp: true, phone: null, callPromise: false };
      await render();
      await toLine();
      for (const t of ['WhatsApp', 'Daytime', 'Continue', 'I agree']) await tap(t);
      expect(fake.saved.at(-1)?.call_promise).toBe(false);
   });
   it('number marked wrong: the number screen only; the new number is saved alone and the card closes', async () => {
      fake.state = { show: true, messenger: true, whatsapp: true, phone: null, callPromise: true };
      await render(true);
      expect(box.textContent).toContain('We couldn’t reach your number');
      expect(box.textContent).toContain('Add a new one.');
      // no "confirmed" rows: a new number is typed and confirmed by code
      expect(box.querySelector('[data-testid="reach-messenger"]')).toBeNull();
      await toLine();
      expect(fake.numbers).toEqual([{ phone: '+639170000001', phone_verified: true, phone_taken: false, network: null }]);
      expect(fake.saved).toEqual([]);
      expect(done).toHaveBeenCalledTimes(1);
      expect(box.textContent).not.toContain('Which one do you check most?');
      expect(JSON.stringify(fake.tracked)).not.toContain('917');
   });
   it('a new number while they sign in with a phone: no code is sent (it would change their sign-in phone)', async () => {
      const sent = vi.fn(() => Promise.resolve({ ok: true } as CodeSend));
      fake.send = sent;
      fake.state = { show: true, messenger: true, whatsapp: true, phone: '+639170000002', callPromise: true };
      await render(true);
      // no shortcut with the old sign-in phone: a new number is typed
      expect(box.querySelector('[data-testid="reach-phone"]')).toBeNull();
      await type('reach-phone-input', '0917 000 0003');
      await tap('Continue');
      expect(sent).not.toHaveBeenCalled();
      expect(fake.numbers).toEqual([{ phone: '+639170000003', phone_verified: false, phone_taken: false, network: null }]);
      expect(done).toHaveBeenCalledTimes(1);
   });
   it('only the lines that exist are offered', async () => {
      await toLineWith({ show: true, messenger: false, whatsapp: true, phone: null });
      expect(has('WhatsApp')).toBe(true);
      expect(has('Phone call')).toBe(true);
      expect(has('Text message')).toBe(false);
      expect(has('Messenger')).toBe(false);
   });

   it('a failed send shows "Continue without a code" at once; the number is saved as typed', async () => {
      fake.send = () => Promise.resolve({ ok: false, taken: false, message: 'Text codes don’t reach Smart' });
      await render();
      await type('reach-phone-input', '0917 000 0001');
      await tap('Send code');
      expect(box.querySelector('[role="alert"]')?.textContent).toContain('We couldn’t text a code.');
      await tap('Continue without a code');
      for (const t of ['Phone call', 'Daytime', 'Continue', 'I agree']) await tap(t);
      expect(fake.saved).toEqual([
         {
            prefer: 'call',
            awake: 'day',
            phone: '+639170000001',
            phone_verified: false,
            phone_taken: false,
            network: null,
            call_promise: false
         }
      ]);
   });

   it('a Smart number: no code is sent, no error, saved as typed with network smart', async () => {
      const sent = vi.fn(() => Promise.resolve({ ok: true } as CodeSend));
      fake.send = sent;
      await render();
      await type('reach-phone-input', '0918 000 0001');
      await tap('Send code');
      expect(sent).not.toHaveBeenCalled();
      expect(box.querySelector('[role="alert"]')).toBeNull();
      expect(box.querySelector('[data-testid="reach-smart"]')?.textContent).toBe('Saved. We can’t text Smart numbers yet.');
      for (const t of ['Phone call', 'Night shift', 'Continue', 'I agree']) await tap(t);
      expect(fake.saved).toEqual([
         {
            prefer: 'call',
            awake: 'night',
            phone: '+639180000001',
            phone_verified: false,
            phone_taken: false,
            network: 'smart',
            call_promise: false
         }
      ]);
   });

   it('a code that never comes: after 60 s they can go on without it', async () => {
      vi.useFakeTimers();
      await render();
      await type('reach-phone-input', '0917 000 0001');
      await tap('Send code');
      expect(has('Continue without a code')).toBe(false);
      expect(has('Change number')).toBe(true);
      await act(async () => vi.advanceTimersByTime(NO_CODE_AFTER_S * 1000));
      await tap('Continue without a code');
      expect(box.textContent).toContain('When are you awake?');
   });

   it('a number on another account is a clear message, not a crash, and is saved for the team', async () => {
      fake.send = () => Promise.resolve({ ok: false, taken: true, message: '' });
      await render();
      await type('reach-phone-input', '0917 000 0001');
      await tap('Send code');
      expect(box.querySelector('[role="alert"]')?.textContent).toContain('That number is on another account.');
      await tap('Continue without a code');
      for (const t of ['Messenger', 'Daytime', 'Continue', 'I agree']) await tap(t);
      expect(fake.saved[0]).toMatchObject({ phone: '+639170000001', phone_verified: false, phone_taken: true });
   });

   it('a wrong code says so and stays on the code', async () => {
      fake.confirm = () => Promise.resolve(false);
      await render();
      await type('reach-phone-input', '0917 000 0001');
      await tap('Send code');
      await type('reach-code', '000000');
      await tap('Confirm');
      expect(box.querySelector('[role="alert"]')?.textContent).toBe('That code didn’t work. Check the latest text.');
      expect(box.querySelector('[data-testid="reach-code"]')).not.toBeNull();
   });

   it('already signed in with a phone: shown with a tick, no code asked', async () => {
      fake.state = { show: true, messenger: false, whatsapp: false, phone: '+639170000002' };
      await render();
      expect(box.querySelector('[data-testid="reach-phone"]')?.textContent).toContain('+63 917 000 0002');
      expect(box.querySelector('[data-testid="reach-phone-input"]')).toBeNull();
      await tap('Continue');
      // One line: nothing to choose.
      expect(has('Phone call')).toBe(false);
      for (const t of ['Daytime', 'Continue', 'I agree']) await tap(t);
      expect(fake.saved).toEqual([
         {
            prefer: 'call',
            awake: 'day',
            phone: '+639170000002',
            phone_verified: true,
            phone_taken: false,
            network: null,
            call_promise: false
         }
      ]);
   });

   it('a save that fails twice lets them go on to the form', async () => {
      fake.save = () => Promise.resolve(false);
      await render();
      await toLine();
      for (const t of ['Messenger', 'Daytime', 'Continue', 'I agree']) await tap(t);
      expect(box.querySelector('[role="alert"]')?.textContent).toBe('Couldn’t save. Try again.');
      expect(done).not.toHaveBeenCalled();
      await tap('I agree');
      expect(done).toHaveBeenCalledTimes(1);
   });
});

describe('"We couldn\'t reach your number" row (dashboard, Repay, late-loan page, "Can\'t pay on time?" sheet)', () => {
   const renderRow = async (props: { enabled: boolean }) => {
      box = document.body.appendChild(document.createElement('div'));
      root = createRoot(box);
      await act(async () => root.render(createElement(NewNumberRow, props)));
   };
   const row = () => box.querySelector('[data-testid="new-number-row"]');

   it('off (not enabled): asks nothing and shows nothing', async () => {
      fake.state = { show: true, messenger: true, whatsapp: false, phone: null, numberWrong: true };
      await renderRow({ enabled: false });
      expect(fake.asked).toBe(0);
      expect(row()).toBeNull();
   });
   it('number not marked wrong (or reach_card off): nothing shows', async () => {
      fake.state = { show: false, messenger: true, whatsapp: false, phone: null, numberWrong: false };
      await renderRow({ enabled: true });
      expect(fake.asked).toBe(1);
      expect(row()).toBeNull();
      expect(box.textContent).toBe('');
   });
   it('marked wrong: one row; the purple button opens the number screen only; saving closes it and the row goes', async () => {
      fake.state = { show: true, messenger: true, whatsapp: false, phone: null, numberWrong: true };
      await renderRow({ enabled: true });
      expect(row()?.textContent).toBe('We couldn’t reach your numberAdd a new number');
      expect(box.querySelector('[data-testid="reach-step"]')).toBeNull();
      await tap('Add a new number');
      expect(box.querySelector('[data-testid="reach-step"]')).not.toBeNull();
      expect(box.textContent).toContain('Add a new one.');
      await toLine();
      expect(fake.numbers).toEqual([{ phone: '+639170000001', phone_verified: true, phone_taken: false, network: null }]);
      expect(fake.saved).toEqual([]);
      expect(box.querySelector('[data-testid="reach-step"]')).toBeNull();
      expect(row()).toBeNull();
      expect(JSON.stringify(fake.tracked)).not.toContain('917');
      expect(fake.tracked).toContainEqual({ action: 'row_open', number_only: true });
   });
   it('the close button shuts the screen, saves nothing, and the row stays', async () => {
      fake.state = { show: true, messenger: true, whatsapp: false, phone: null, numberWrong: true };
      await renderRow({ enabled: true });
      await tap('Add a new number');
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="reach-close"]')!.click());
      expect(box.querySelector('[data-testid="reach-step"]')).toBeNull();
      expect(fake.numbers).toEqual([]);
      expect(row()).not.toBeNull();
   });
   it('M1 signed up with a phone, never answered the card: the number screen only, the field EMPTY, no "Confirmed" sign-in phone', async () => {
      // reach_state no longer offers a sign-in phone that is marked wrong; even if one came, it is not shown here.
      fake.state = {
         show: true,
         messenger: false,
         whatsapp: false,
         phone: '+639170000018',
         numberWrong: true,
         wrongPhones: ['+639170000018']
      };
      await renderRow({ enabled: true });
      await tap('Add a new number');
      expect(box.textContent).toContain('Add a new one.');
      expect(box.textContent).not.toContain('How do we reach you?');
      expect(box.textContent).not.toContain('Confirmed');
      expect(box.querySelector('[data-testid="reach-phone"]')).toBeNull();
      expect(box.querySelector<HTMLInputElement>('[data-testid="reach-phone-input"]')!.value).toBe('');
      // A sign-in phone is never changed here, so no code is sent for the new number.
      expect(has('Continue')).toBe(true);
      expect(has('Send code')).toBe(false);
   });
   it('M1 the number marked wrong is refused with the message; nothing is saved and the row stays', async () => {
      fake.state = {
         show: true,
         messenger: false,
         whatsapp: false,
         phone: '+639170000018',
         numberWrong: true,
         wrongPhones: ['+639170000018']
      };
      await renderRow({ enabled: true });
      await tap('Add a new number');
      await type('reach-phone-input', '0917 000 0018');
      await tap('Continue');
      expect(box.querySelector('[role="alert"]')?.textContent).toBe('That’s the number we couldn’t reach. Add another one.');
      expect(fake.numbers).toEqual([]);
      expect(box.querySelector('[data-testid="reach-step"]')).not.toBeNull();
      await type('reach-phone-input', '0917 000 0098');
      await tap('Continue');
      expect(fake.numbers).toEqual([{ phone: '+639170000098', phone_verified: false, phone_taken: false, network: null }]);
      expect(box.querySelector('[data-testid="reach-step"]')).toBeNull();
      expect(row()).toBeNull();
   });
   it('M1 the loan form opens the whole card while a number is marked wrong: number only all the same, marked number refused', async () => {
      fake.state = { show: true, messenger: true, whatsapp: false, phone: null, numberWrong: true, wrongPhones: ['+639170000013'] };
      await render(false);
      expect(box.textContent).toContain('Add a new one.');
      await type('reach-phone-input', '0917 000 0013');
      await tap('Send code');
      expect(box.querySelector('[role="alert"]')?.textContent).toBe('That’s the number we couldn’t reach. Add another one.');
      expect(fake.numbers).toEqual([]);
   });
   it('M1 the whole card later (new number saved, card still to answer): the marked sign-in phone is not "Confirmed" and is refused', async () => {
      let sent = 0;
      fake.send = () => {
         sent++;
         return Promise.resolve({ ok: true });
      };
      fake.state = {
         show: true,
         messenger: true,
         whatsapp: false,
         phone: '+639170000018',
         numberWrong: false,
         wrongPhones: ['+639170000018']
      };
      await render(false);
      expect(box.textContent).toContain('How do we reach you?');
      expect(box.querySelector('[data-testid="reach-phone"]')).toBeNull();
      expect(box.querySelector<HTMLInputElement>('[data-testid="reach-phone-input"]')!.value).toBe('');
      await type('reach-phone-input', '0917 000 0018');
      await tap('Continue');
      expect(box.querySelector('[role="alert"]')?.textContent).toBe('That’s the number we couldn’t reach. Add another one.');
      await type('reach-phone-input', '0917 000 0098');
      await tap('Continue');
      // On to their line; no code (a code would change the phone they sign in with).
      expect(box.textContent).toContain('2/3');
      expect(sent).toBe(0);
   });
   it('X4 that new number is kept: the call line is offered and save_reach gets it (it was saved as null)', async () => {
      fake.state = {
         show: true,
         messenger: true,
         whatsapp: false,
         phone: '+639170000018',
         numberWrong: false,
         wrongPhones: ['+639170000018']
      };
      await render(false);
      await type('reach-phone-input', '0917 000 0098');
      await tap('Continue');
      expect(box.querySelector('[data-testid="reach-prefer"]')).not.toBeNull(); // two lines now: Messenger and their number
      expect(box.querySelector('[data-testid="reach-prefer"]')?.textContent).toContain('Phone call');
      await tap('Phone call');
      await tap('Daytime');
      await tap('Continue');
      await tap('I agree');
      expect(fake.saved).toHaveLength(1);
      expect(fake.saved[0]).toMatchObject({ prefer: 'call', phone: '+639170000098', phone_verified: false, phone_taken: false });
   });
   it("the loan form's card has no close button (it is not theirs to skip there)", async () => {
      await render(true);
      expect(box.querySelector('[data-testid="reach-close"]')).toBeNull();
   });
});

// W2 (review of #2412): the loan form's card is never a dead end. Mounted as RequestBoard mounts it: useReachCard decides,
// ReachStep with onDone and onSkip = done, the form behind it once done.
function LoanForm({ numberOnly }: { numberOnly: boolean }) {
   const card = useReachCard(true);
   if (card.show === null) return null;
   return card.show
      ? createElement(ReachStep, { numberOnly, onDone: card.done, onSkip: card.done })
      : createElement('p', { 'data-testid': 'loan-form' }, 'the loan form');
}
describe('W2 "Not now" on the loan form\'s card', () => {
   const renderForm = async (numberOnly: boolean) => {
      box = document.body.appendChild(document.createElement('div'));
      root = createRoot(box);
      await act(async () => root.render(createElement(LoanForm, { numberOnly })));
   };
   it('their only number is marked wrong: typed again it is refused; "Not now" opens the form, nothing saved, the mark stays', async () => {
      fake.state = {
         show: true,
         messenger: false,
         whatsapp: false,
         phone: '+639170000013',
         numberWrong: true,
         wrongPhones: ['+639170000013']
      };
      await renderForm(true);
      expect(box.querySelector('[data-testid="loan-form"]')).toBeNull();
      await type('reach-phone-input', '0917 000 0013');
      await tap('Continue');
      expect(box.querySelector('[role="alert"]')?.textContent).toBe('That’s the number we couldn’t reach. Add another one.');
      // Not the purple button: a plain link.
      expect(box.querySelector('[data-testid="reach-not-now"]')?.className).not.toContain('bg-');
      await tap('Not now');
      expect(box.querySelector('[data-testid="loan-form"]')).not.toBeNull();
      expect(box.querySelector('[data-testid="reach-step"]')).toBeNull();
      // Nothing saved: save_reach_number (the only thing that ends the mark) and save_reach were never called.
      expect(fake.numbers).toEqual([]);
      expect(fake.saved).toEqual([]);
      expect(fake.tracked).toContainEqual({ action: 'not_now', number_only: true, refused_wrong: true, busy: false });
   });
   it('the same with a code to send (no sign-in phone): "Send code" refuses it and "Not now" is there before any tap too', async () => {
      fake.state = { show: true, messenger: true, whatsapp: false, phone: null, numberWrong: true, wrongPhones: ['+639170000013'] };
      await renderForm(true);
      expect(has('Not now')).toBe(true);
      await type('reach-phone-input', '0917 000 0013');
      await tap('Send code');
      expect(box.querySelector('[role="alert"]')).not.toBeNull();
      await tap('Not now');
      expect(box.querySelector('[data-testid="loan-form"]')).not.toBeNull();
      expect(fake.numbers).toEqual([]);
   });
   it('the whole card: "Not now" on the number screen; tapped after their marked sign-in phone is refused, nothing saved', async () => {
      fake.state = {
         show: true,
         messenger: true,
         whatsapp: false,
         phone: '+639170000018',
         numberWrong: false,
         wrongPhones: ['+639170000018']
      };
      await renderForm(false);
      expect(has('Not now')).toBe(true);
      await type('reach-phone-input', '0917 000 0018');
      await tap('Continue');
      expect(has('Not now')).toBe(true);
      await tap('Not now');
      expect(box.querySelector('[data-testid="loan-form"]')).not.toBeNull();
      expect(fake.numbers).toEqual([]);
      expect(fake.saved).toEqual([]);
   });
   it('"Not now" only where a PH mobile is needed: number and code screens yes; line and deal screens no', async () => {
      await renderForm(false);
      expect(has('Not now')).toBe(true);
      await type('reach-phone-input', '0917 000 0001');
      await tap('Send code');
      expect(box.querySelector('[data-testid="reach-code"]')).not.toBeNull();
      expect(has('Not now')).toBe(true);
      await type('reach-code', '123456');
      await tap('Confirm');
      expect(box.textContent).toContain('2/3');
      expect(has('Not now')).toBe(false);
   });
   it('already confirmed sign-in phone: that screen can be finished ("Next"), no "Not now"', async () => {
      fake.state = { show: true, messenger: true, whatsapp: false, phone: '+639170000021' };
      await renderForm(false);
      expect(box.querySelector('[data-testid="reach-phone"]')).not.toBeNull();
      expect(has('Not now')).toBe(false);
   });
   it('X3 no Philippine mobile (a foreign SIM): "Send code" stays off, "Not now" opens the form, nothing saved', async () => {
      fake.state = { show: true, messenger: true, whatsapp: false, phone: null };
      await renderForm(false);
      await type('reach-phone-input', '+1 415 555 0100');
      expect(button('Send code').disabled).toBe(true);
      expect(button('Not now').disabled).toBe(false);
      await tap('Not now');
      expect(box.querySelector('[data-testid="loan-form"]')).not.toBeNull();
      expect(fake.numbers).toEqual([]);
      expect(fake.saved).toEqual([]);
   });
   it('X3 a send that never answers: everything else waits, "Not now" still opens the form', async () => {
      fake.send = () => new Promise<CodeSend>(() => undefined);
      await renderForm(false);
      await type('reach-phone-input', '0917 000 0001');
      await act(async () => button('Send code').click());
      expect(button('Not now').disabled).toBe(false);
      await tap('Not now');
      expect(box.querySelector('[data-testid="loan-form"]')).not.toBeNull();
      expect(fake.tracked).toContainEqual({ action: 'not_now', number_only: false, refused_wrong: false, busy: true });
   });
   it('X3 a number save that never answers (number-only card): "Not now" still works; a late answer does not close the card again', async () => {
      fake.state = { show: true, messenger: true, whatsapp: false, phone: null };
      let answer: (ok: boolean) => void = () => undefined;
      fake.save = () => new Promise<boolean>((resolve) => (answer = resolve));
      const finished = vi.fn();
      const skipped = vi.fn();
      box = document.body.appendChild(document.createElement('div'));
      root = createRoot(box);
      await act(async () => root.render(createElement(ReachStep, { numberOnly: true, onDone: finished, onSkip: skipped })));
      await type('reach-phone-input', '0917 000 0001');
      await tap('Send code');
      await type('reach-code', '123456');
      await act(async () => button('Confirm').click());
      expect(fake.numbers).toHaveLength(1); // the save is in flight
      expect(button('Not now').disabled).toBe(false);
      await tap('Not now');
      expect(skipped).toHaveBeenCalledTimes(1);
      await act(async () => answer(true));
      expect(finished).not.toHaveBeenCalled();
      expect(skipped).toHaveBeenCalledTimes(1);
      expect(fake.tracked).toContainEqual({ action: 'not_now', number_only: true, refused_wrong: false, busy: true });
   });
   it('the row\'s screen keeps its close button only (no "Not now" there)', async () => {
      fake.state = { show: true, messenger: true, whatsapp: false, phone: null, numberWrong: true };
      box = document.body.appendChild(document.createElement('div'));
      root = createRoot(box);
      await act(async () =>
         root.render(createElement(ReachStep, { numberOnly: true, onDone: done, onClose: () => undefined, onSkip: () => undefined }))
      );
      expect(box.querySelector('[data-testid="reach-close"]')).not.toBeNull();
      expect(has('Not now')).toBe(false);
   });
   it('RequestBoard mounts it with onSkip = the card done (the form goes on)', () => {
      const src = readFileSync(resolve(__dirname, '../views/dashboard/RequestBoard.tsx'), 'utf8');
      expect(src).toMatch(
         /<ReachStep numberOnly=\{user\?\.reachGiven === true\} onDone=\{reachCard\.done\} onSkip=\{reachCard\.done\} \/>/
      );
      expect(src.match(/<ReachStep\b/g)).toHaveLength(1);
   });
});

async function toLineWith(state: ReachState) {
   fake.state = state;
   await render();
   await toLine();
}
