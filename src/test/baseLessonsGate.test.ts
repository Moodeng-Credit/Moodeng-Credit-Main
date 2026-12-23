// Off = the cash-out and repay flows render byte-for-byte as before. The hooks in Withdraw.tsx / Repay.tsx are
// BaseLessonGate (around the GCrypto / PDAX cash-out and the repay guide), useCashOutBaseTick (paste box) and
// BaseAddressReveal (repay address card). Here each is rendered around stand-in flow markup and compared with the
// same markup alone, for every "nothing to show" case. Audio is never touched (no AudioContext in these tests).
import { act, createElement as h, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
   BaseAddressReveal,
   BaseLessonGateView,
   gamesGiveUpMs,
   rememberSkipWithoutAnswer,
   useCashOutBaseTick
} from '@/views/baseLessons/BaseLessonGate';
import type { BaseLessonsServerState, QueryStatus } from '@/views/baseLessons/placement';
import { bookedGain, bookVoice, isSoundOn, MAX_GAIN, pop, resetVoices, setSoundOn, tone } from '@/views/baseLessons/sound';
import { isSoundOn as tansanSoundOn } from '@/views/tansan/sound';

vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));

const fresh: BaseLessonsServerState = {
   enabled: true,
   lesson_passed_at: null,
   pinball_done_at: null,
   basket_done_at: null,
   history_cashout: false,
   history_repay: false
};
const at = '2026-11-30T03:00:00Z';

// Stand-in for AppFlow's paste box, written exactly like the hook in Withdraw.tsx.
function PasteBox() {
   const baseTick = useCashOutBaseTick();
   return h(
      'div',
      { className: 'flex flex-col gap-2' },
      baseTick.node,
      h(
         'div',
         { className: 'paste', ...(baseTick.locked ? { inert: true, 'aria-disabled': true, style: { opacity: 0.5 } } : {}) },
         h('input', { placeholder: 'Paste your GCrypto address' })
      )
   );
}
const flow = () => h('section', { 'data-flow': 'cashout' }, h('h2', null, 'Cash out with GCrypto'), h(PasteBox));
const addressCard = () => h('button', { type: 'button', className: 'addr' }, '0x12…ab', h('span', null, 'Copy'));

const gate = (where: 'cashout' | 'repay', status: QueryStatus, state: BaseLessonsServerState | null | undefined, app: 'GCrypto' | 'PDAX' | null, child: ReactNode) =>
   renderToStaticMarkup(h(BaseLessonGateView, { where, app, status, state, children: child }));

afterEach(() => {
   try {
      window.sessionStorage.clear();
   } catch {
      // fine
   }
});

describe('switch off / unknown = flows exactly as today', () => {
   const plain = renderToStaticMarkup(flow());
   const plainCard = renderToStaticMarkup(addressCard());
   const cases: [string, QueryStatus, BaseLessonsServerState | null | undefined][] = [
      ['switch off', 'success', { ...fresh, enabled: false }],
      ['still loading', 'pending', undefined],
      ['RPC error / missing / timed out', 'error', undefined],
      ['RPC returned nothing', 'success', null]
   ];
   for (const [name, status, state] of cases) {
      it(`cash-out, ${name}: identical markup`, () => {
         expect(gate('cashout', status, state, 'GCrypto', flow())).toBe(plain);
         expect(gate('cashout', status, state, 'PDAX', flow())).toBe(plain);
      });
      it(`repay, ${name}: identical markup, address card included`, () => {
         const repay = () => h('div', null, h(BaseAddressReveal, null, addressCard()));
         expect(gate('repay', status, state, 'GCrypto', repay())).toBe(renderToStaticMarkup(h('div', null, addressCard())));
      });
   }
   it('an exchange without a lesson (app null) is never touched, even for a first-timer with the switch on', () => {
      expect(gate('cashout', 'success', fresh, null, flow())).toBe(plain);
      expect(gate('repay', 'success', fresh, null, h(BaseAddressReveal, null, addressCard()))).toBe(plainCard);
   });
   it('the hooks used outside any gate (Kraken, Coinbase, Coins.ph cash-out) are no-ops', () => {
      expect(renderToStaticMarkup(flow())).toBe(renderToStaticMarkup(h('section', { 'data-flow': 'cashout' }, h('h2', null, 'Cash out with GCrypto'), h('div', { className: 'flex flex-col gap-2' }, h('div', { className: 'paste' }, h('input', { placeholder: 'Paste your GCrypto address' }))))));
      expect(renderToStaticMarkup(h(BaseAddressReveal, null, addressCard()))).toBe(plainCard);
   });
});

describe('switch on', () => {
   it('first-timer: the flow is held back (the lesson loads in front of it)', () => {
      const out = gate('cashout', 'success', fresh, 'GCrypto', flow());
      expect(out).not.toContain('Cash out with GCrypto');
   });
   it('returning borrower at cash-out: the flow shows, with the tick box and the paste box locked', () => {
      const out = gate('cashout', 'success', { ...fresh, lesson_passed_at: at, pinball_done_at: at }, 'PDAX', flow());
      expect(out).toContain('Cash out with GCrypto');
      expect(out).toContain('data-testid="cashout-base-tick"');
      expect(out).toContain('I chose Base (USDCBASE)');
      expect(out).toContain("Wrong network = money lost. We can&#x27;t get it back.");
      expect(out).toMatch(/class="paste"[^>]*inert=""/);
   });
   it('returning borrower at repay (2026-12-03): the quiz and game come first again, the address is held back', () => {
      const done = { ...fresh, lesson_passed_at: at, pinball_done_at: at, basket_done_at: at, history_repay: true };
      const out = gate('repay', 'success', done, 'PDAX', h(BaseAddressReveal, null, addressCard()));
      expect(out).not.toContain('0x12…ab');
   });
   it('a flow resumed in the same browser session never gets the games in front again', () => {
      window.sessionStorage.setItem('base_lessons_shown:cashout', '1');
      expect(gate('cashout', 'success', fresh, 'GCrypto', flow())).toContain('Cash out with GCrypto');
   });
   it('left the repay guide half-way: steps finished this session are not shown again', () => {
      const done = { ...fresh, lesson_passed_at: at, pinball_done_at: at, basket_done_at: at, history_repay: true };
      // Only the quiz finished: the basket still comes before the address.
      window.sessionStorage.setItem('base_lessons_done:repay', JSON.stringify(['lesson']));
      expect(gate('repay', 'success', done, 'PDAX', h(BaseAddressReveal, null, addressCard()))).not.toContain('0x12…ab');
      // Quiz and basket both finished this session: straight to the address.
      window.sessionStorage.setItem('base_lessons_done:repay', JSON.stringify(['lesson', 'basket']));
      expect(gate('repay', 'success', done, 'PDAX', h(BaseAddressReveal, null, addressCard()))).toContain('0x12…ab');
      // A broken saved value is ignored (the steps show as usual).
      window.sessionStorage.setItem('base_lessons_done:repay', '{oops');
      expect(gate('repay', 'success', done, 'PDAX', h(BaseAddressReveal, null, addressCard()))).not.toContain('0x12…ab');
   });
});

describe('sound: one shared limiter, never louder than 0.12', () => {
   it('overlapping sounds never add up past MAX_GAIN', () => {
      resetVoices();
      const t = 1000;
      const gains = [bookVoice('win', 0.12, 0.5, t), bookVoice('right', 0.12, 0.5, t + 10), bookVoice('bump', 0.05, 0.1, t + 20)];
      expect(gains[0]).toBe(0.12);
      expect(gains[1]).toBe(0);
      expect(gains[2]).toBe(0);
      expect(bookedGain(t + 30)).toBeLessThanOrEqual(MAX_GAIN);
      expect(bookVoice('right', 0.12, 0.2, t + 600)).toBe(0.12);
   });
   it('the Base games start silent; the bottle-cap game keeps its own start, and one tap covers both', () => {
      expect(isSoundOn()).toBe(false);
      expect(tansanSoundOn()).toBe(true);
      setSoundOn(true);
      expect([isSoundOn(), tansanSoundOn()]).toEqual([true, true]);
      setSoundOn(false);
      expect([isSoundOn(), tansanSoundOn()]).toEqual([false, false]);
   });
   it('with a stub AudioContext, a burst of every sound stays at or under 0.12 and sound off plays nothing', () => {
      setSoundOn(true);
      resetVoices();
      const peaks: number[] = [];
      class FakeParam {
         setValueAtTime() {}
         linearRampToValueAtTime(v: number) {
            peaks.push(v);
         }
      }
      class FakeCtx {
         state = 'running';
         currentTime = 0;
         destination = {};
         resume() {}
         createOscillator() {
            return { type: '', frequency: new FakeParam(), connect() {}, start() {}, stop() {} };
         }
         createGain() {
            return { gain: new FakeParam(), connect() {} };
         }
      }
      vi.stubGlobal('AudioContext', FakeCtx);
      for (let i = 0; i < 5; i++) {
         pop('win');
         pop('bad');
         tone('lane');
         tone('bump');
         tone('tick');
      }
      expect(Math.max(...peaks)).toBeLessThanOrEqual(MAX_GAIN);
      expect(bookedGain()).toBeLessThanOrEqual(MAX_GAIN + 1e-9);
      const n = peaks.length;
      resetVoices();
      setSoundOn(false);
      pop('win');
      tone('lane');
      expect(peaks.length).toBe(n);
      setSoundOn(true);
      vi.unstubAllGlobals();
   });
});

describe('slow phones (Dec 2026): a repay skip is never remembered', () => {
   it('repay forgets a no-answer skip and waits longer for the games; cash-out unchanged', () => {
      expect(rememberSkipWithoutAnswer('repay')).toBe(false);
      expect(rememberSkipWithoutAnswer('cashout')).toBe(true);
      expect(gamesGiveUpMs('repay')).toBe(20_000);
      expect(gamesGiveUpMs('cashout')).toBe(8_000);
   });
   it('repay with no answer yet: the address shows now, and the next mount asks again (session not marked)', async () => {
      (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      const container = document.createElement('div');
      const root = createRoot(container);
      await act(async () => root.render(h(BaseLessonGateView, { where: 'repay', app: 'GCrypto', status: 'error', state: undefined, children: addressCard() })));
      expect(container.innerHTML).toContain('0x12…ab');
      expect(window.sessionStorage.getItem('base_lessons_shown:repay')).toBeNull();
      await act(async () => root.render(h(BaseLessonGateView, { key: 'again', where: 'repay', app: 'GCrypto', status: 'success', state: fresh, children: addressCard() })));
      expect(container.innerHTML).not.toContain('0x12…ab');
      expect(container.innerHTML).toContain('Loading the Base check…');
      await act(async () => root.unmount());
   });
   it('cash-out with no answer still sticks for the session (face-check return)', async () => {
      const container = document.createElement('div');
      const root = createRoot(container);
      await act(async () => root.render(h(BaseLessonGateView, { where: 'cashout', app: 'GCrypto', status: 'error', state: undefined, children: flow() })));
      expect(window.sessionStorage.getItem('base_lessons_shown:cashout')).toBe('1');
      await act(async () => root.unmount());
   });
});
