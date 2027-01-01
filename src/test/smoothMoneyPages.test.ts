// Taps that did nothing and screens that jumped on /repay, /withdraw and /onboarding/connect (12 Dec to 1 Jan).
import { act, createElement as h, type ReactNode } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const server = vi.hoisted(() => ({
   row: null as Record<string, unknown> | null,
   answer: null as ((v: { data: unknown }) => void) | null,
   invoke: null as unknown
}));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      from: () => ({
         select: () => ({
            eq: () => ({ maybeSingle: () => (server.row ? Promise.resolve({ data: server.row }) : new Promise((r) => (server.answer = r))) })
         })
      }),
      rpc: async () => ({ data: { enabled: false }, error: null }),
      functions: { invoke: async (fn: string) => (fn === 'loan-access' ? { data: server.invoke, error: null } : { data: { slots: [] }, error: null }) },
      channel: () => ({ on: () => ({ subscribe: () => null }), subscribe: () => null }),
      removeChannel: async () => 'ok'
   })
}));

const { default: ReservedSlot, writeSlotHeight } = await import('@/components/ReservedSlot');
const { default: GuideCards } = await import('@/components/guide/GuideCards');
const { lastSeenBalance } = await import('@/lib/lastBalance');
const { pointAtNext } = await import('@/lib/pointAtNext');
const { GameFooter, useTapAnswer } = await import('@/views/baseLessons/ui');
const { CallReadyCard } = await import('@/views/dashboard/components/CallReadyCheck');
const { ConnectHero, PrimaryButton } = await import('@/views/dashboard/components/connectKit');
const { default: ConnectStep, LoanAccessPendingCard } = await import('@/views/dashboard/components/ConnectStep');

let host: HTMLDivElement;
let root: Root;
const show = (node: ReactNode) => act(async () => root.render(h(MemoryRouter, null, node)));
const button = (words: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(words));
const tap = (el?: Element | null) => act(async () => void el?.dispatchEvent(new MouseEvent('click', { bubbles: true })));

beforeEach(() => {
   Element.prototype.scrollIntoView = () => undefined;
   window.localStorage.clear();
   window.sessionStorage.clear();
   server.row = null;
   server.answer = null;
   server.invoke = null;
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
});

describe('a tap on words points at the button', () => {
   it('the step marks and what stands under the hello too, and the button is never pressed', async () => {
      const go = vi.fn();
      const seen = vi.fn();
      const hero = h(ConnectHero, { title: 'Connect Facebook', trail: h('i', { id: 'mark' }), below: h('b', { id: 'line' }) });
      await show(h('div', null, hero, h(PrimaryButton, { onClick: go }, 'Connect')));
      button('Connect')!.scrollIntoView = seen;
      await tap(host.querySelector('#mark'));
      await tap(host.querySelector('#line'));
      expect(seen).toHaveBeenCalledTimes(2);
      expect(go).not.toHaveBeenCalled();
   });
   it('Messenger’s own blue link counts as the button, one that is off does not', () => {
      host.innerHTML = '<p>words</p><button disabled class="bg-[#6b55f7]">off</button><a class="bg-[#0866FF]">Open Messenger</a>';
      const seen = vi.fn();
      host.querySelector('a')!.scrollIntoView = seen;
      pointAtNext(host.querySelector('p')!);
      expect(seen).toHaveBeenCalledTimes(1);
   });
   it('the rows of "Before your call"', async () => {
      const seen = vi.fn();
      await show(h('div', null, h(CallReadyCard), h(PrimaryButton, null, 'I’ll be ready')));
      button('I’ll be ready')!.scrollIntoView = seen;
      await tap(host.querySelector('li'));
      expect(seen).toHaveBeenCalledTimes(1);
   });
});

describe('the game before the address', () => {
   it('each tap that did nothing lights the easier way up again', async () => {
      const copy = { tapEasier: 'Easier: just tap' } as never;
      const footer = (nudge: number) => h(GameFooter, { copy, done: null, onTap: () => undefined, nudge });
      await show(footer(0));
      const quiet = button('Easier')!;
      expect(quiet.className).not.toContain('nudge');
      await show(footer(1));
      const first = button('Easier')!;
      expect(first.className).toContain('nudge');
      await show(footer(2));
      expect(button('Easier')).not.toBe(first);
   });
   it('a tap that moves nothing: the line moves, the easier way comes onto the screen, nothing is passed', async () => {
      const easier = vi.fn();
      const seen = vi.fn();
      Element.prototype.scrollIntoView = seen;
      function Game() {
         const { sayRef, strays, answerTap } = useTapAnswer();
         return h('div', { className: 'bl' }, h('i', { onClick: answerTap }), h('p', { ref: sayRef }, 'Drag the Base one'),
            h(GameFooter, { copy: { tapEasier: 'Easier: just tap' } as never, done: null, onTap: easier, nudge: strays }));
      }
      await show(h(Game));
      await tap(host.querySelector('i'));
      await act(async () => new Promise<void>((r) => void window.requestAnimationFrame(() => r())));
      expect(host.querySelector('p')?.className).toBe('tap-point');
      expect(button('Easier')?.className).toContain('nudge');
      expect(seen.mock.contexts[0]).toBe(button('Easier'));
      expect(easier).not.toHaveBeenCalled();
   });
});

describe('the guide cards', () => {
   it('two quick taps on one card are one step', async () => {
      const cards = ['one', 'two', 'three'].map((key) => ({ key, title: key }));
      await show(h(GuideCards, { appName: 'PDAX', cards } as never));
      const done = button('Done')!;
      await act(async () => {
         done.dispatchEvent(new MouseEvent('click', { bubbles: true }));
         done.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(host.querySelector('h3')?.textContent).toBe('two');
   });
});

describe('the card of a booked call', () => {
   const card = h(LoanAccessPendingCard, { mode: 'call', userId: 'u1', onClose: () => undefined });
   it('is drawn once, when the call is known', async () => {
      await show(card);
      expect(host.querySelector('[data-testid=call-card-wait]')).not.toBeNull();
      expect(host.textContent).not.toContain('Thank you for confirming');
      const at = new Date(Date.now() + 2 * 86_400_000).toISOString();
      await act(async () => server.answer?.({ data: { video_call_starts_at: at, video_call_confirm_token: 'x' } }));
      expect(host.querySelector('[data-testid=call-card-wait]')).toBeNull();
      expect(host.textContent).toContain('Confirm 1 hour before your call');
   });
   it('no answer: after five seconds it is there without the time', async () => {
      vi.useFakeTimers();
      await show(card);
      await act(async () => void vi.advanceTimersByTime(5_000));
      expect(host.textContent).toContain('We’ll message you the time');
   });
});

describe('the call is booked but nothing says what the loan is for', () => {
   it('opens the page where they write it', async () => {
      server.row = { video_call_scheduled_at: '2026-12-01', video_call_starts_at: new Date(Date.now() + 86_400_000).toISOString() };
      server.invoke = { ok: false, error: 'reason_required' };
      const onPageChange = vi.fn();
      await show(
         h(ConnectStep, { userId: 'u1', displayName: 'Maria', mode: 'call', goalOnFile: true, page: 'call', onPageChange, onBack: () => undefined, onSubmitted: () => undefined })
      );
      await tap(button('Send to the team'));
      expect(onPageChange).toHaveBeenCalledWith('intro');
   });
});

describe('room that is kept', () => {
   const slot = () => host.querySelector<HTMLElement>('[data-reserved-slot]')!;
   it('the first time a guess, later what it really was', async () => {
      await show(h(ReservedSlot, { slot: 'a', userId: 'u1', guess: 182, children: null }));
      expect(slot().style.minHeight).toBe('182px');
      writeSlotHeight('u2', 'a', 300);
      await show(h(ReservedSlot, { slot: 'a', userId: 'u2', guess: 182, children: null }));
      expect(slot().style.minHeight).toBe('300px');
      await show(h(ReservedSlot, { slot: 'a', userId: null, guess: 182, children: null }));
      expect(slot().style.minHeight).toBe('');
   });
   it('the balance seen last is only ever a number that was written', () => {
      expect(lastSeenBalance('0xAb')).toBeNull();
      window.localStorage.setItem('wallet_last_balance_0xab', '16.5');
      expect(lastSeenBalance('0xAb')).toBe(16.5);
      window.localStorage.setItem('wallet_last_balance_0xab', 'x');
      expect(lastSeenBalance('0xAb')).toBeNull();
      expect(lastSeenBalance(null)).toBeNull();
   });
});
