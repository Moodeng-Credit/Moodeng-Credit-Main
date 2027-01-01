// Shark Chomp's first card, its guide, its way back, and the one report at the end of a run (2027-01-02).
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const box = vi.hoisted(() => ({ locale: 'en', hub: false, calls: [] as [string, unknown][], sent: [] as [string, Record<string, unknown>][] }));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: box.locale }) }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } } }), onAuthStateChange: () => {} },
      rpc: async (fn: string, args: unknown) => {
         box.calls.push([fn, args]);
         return { data: fn === 'chomp_start' ? 'run-1' : null, error: null };
      }
   }),
   isSupabaseBrowserConfigured: () => true,
   readSupabaseBrowserEnv: () => ({ url: 'https://x.test', key: 'k' })
}));
vi.mock('@/lib/keepaliveRpc', async (original) => ({
   ...(await original<object>()),
   keepaliveRpc: async (fn: string, args: Record<string, unknown>) => void box.sent.push([fn, args])
}));
vi.mock('@/views/pandesal/entry', async (original) => ({
   ...(await original<object>()),
   usePlaceDoor: () => (box.hub ? { to: '/while-you-wait', label: '', onVisit: () => {} } : null)
}));

import { cameFromRaces } from '@/app/chomp/BackLink';
import SharkChompPage from '@/app/chomp/page';
import { chomp, type ChompState } from '@/lib/sharkChomp';

let root: Root | null = null;
let el: HTMLElement;
const q = (s: string) => el.querySelector<HTMLElement>(s);
const button = (label: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === label)!;
const mount = async (props: { embedded?: boolean } = {}) => {
   el = document.createElement('div');
   document.body.appendChild(el);
   root = createRoot(el);
   await act(async () => root!.render(h(MemoryRouter, null, h(SharkChompPage, props))));
};
const press = (b: HTMLElement) => act(async () => b.click());
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const state = () => (window as unknown as { __chomp: { stateRef: { current: ChompState } } }).__chomp.stateRef;
const key = (k: string, type = 'keydown') => act(async () => void window.dispatchEvent(new KeyboardEvent(type, { key: k })));
const hide = (hidden: boolean) =>
   act(async () => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
      document.dispatchEvent(new Event('visibilitychange'));
   });

beforeEach(() => {
   (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
   };
   HTMLCanvasElement.prototype.getContext = (() => null) as never;
   vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
   window.localStorage.clear();
   Object.assign(box, { locale: 'en', hub: false, calls: [], sent: [] });
});
afterEach(async () => {
   await act(async () => root?.unmount());
   root = null;
   el.remove();
   await hide(false);
   vi.useRealTimers();
});

describe('the first card', () => {
   it('one tap to play, a quiet "How to play", the line under them', async () => {
      await mount();
      expect([...el.querySelectorAll('button')].map((b) => b.textContent).filter((x) => !x?.startsWith('‹'))).toEqual(['Play', 'How to play']);
      expect(el.textContent).toContain('Slide to swim · tap to bite · snacks give you power');
      expect(el.textContent).not.toContain('▶');
   });
   it('in Filipino', async () => {
      box.locale = 'fil';
      await mount();
      expect(button('Maglaro')).toBeTruthy();
      expect(button('Paano laruin')).toBeTruthy();
      expect(el.textContent).toContain('I-slide para lumangoy · i-tap para kumagat · may lakas ang mga snack');
   });
   it('"How to play" opens the card and "Got it" closes it; nothing has started', async () => {
      await mount();
      await press(button('How to play'));
      vi.useRealTimers();
      await vi.waitFor(() => expect(q('.howcard')).not.toBeNull(), 8000);
      expect([...el.querySelectorAll('.howcard .line')].map((p) => p.textContent)).toEqual([
         'Slide your finger to swim. Tap to bite.',
         'Bite every shark, then swim to the door.',
         'Free to play.'
      ]);
      await press(button('Got it'));
      expect(q('.howcard')).toBeNull();
      expect(box.calls.some(([fn]) => fn === 'chomp_start')).toBe(false);
   });
   it("the way back: Moodeng's place while it is on, never while she plays, never in the window over another page", async () => {
      box.hub = true;
      await mount();
      expect(q('[data-act=back]')?.textContent).toBe("‹ Moodeng's place");
      expect(q('[data-act=back]')?.getAttribute('href')).toBe('/while-you-wait');
      await press(button('Play'));
      expect(q('[data-act=back]')).toBeNull();
      await act(async () => root!.unmount());
      el.remove();
      await mount({ embedded: true });
      expect(q('[data-act=back]')).toBeNull();
   });
   it('from the races: only with a page to go back to', () => {
      expect(cameFromRaces('https://a.test/play', 'https://a.test', 2)).toBe(true);
      expect(cameFromRaces('https://a.test/play', 'https://a.test', 1)).toBe(false);
      expect(cameFromRaces('https://a.test/play/rush', 'https://a.test', 2)).toBe(false);
      expect(cameFromRaces('https://b.test/play', 'https://a.test', 2)).toBe(false);
      expect(cameFromRaces('', 'https://a.test', 2)).toBe(false);
   });
});

describe('the guide of the first run', () => {
   it('the sharks hold still until she has swum and bitten; each step says its one line', async () => {
      await mount();
      await press(button('Play'));
      const at = JSON.stringify(state().current.sharks);
      await wait(3000);
      expect(q('[data-guideline]')?.textContent).toBe('Slide your finger to swim.');
      await key('ArrowRight');
      await wait(450);
      await key('ArrowRight', 'keyup');
      expect(state().current.hippo.x).toBeGreaterThanOrEqual(3);
      expect(q('[data-guideline]')?.textContent).toBe('Tap to bite the seaweed.');
      expect(JSON.stringify(state().current.sharks)).toBe(at);
      await key(' ');
      await wait(100);
      expect(q('[data-guideline]')?.textContent).toBe('Now bite the sharks before they bite you.');
      await wait(4200);
      expect(q('[data-guideline]')).toBeNull();
      expect(el.textContent).toContain('Move your finger to swim · tap to chomp');
      expect(window.localStorage.getItem('md_chomp_taught')).toBe('1');
   });
   it('doing nothing: 7 seconds, then they swim', async () => {
      await mount();
      await press(button('Play'));
      await wait(6800);
      expect(q('[data-guideline]')?.getAttribute('data-guideline')).toBe('1');
      await wait(400);
      expect(q('[data-guideline]')?.getAttribute('data-guideline')).toBe('3');
   });
   it('once on a phone: the next run starts as before', async () => {
      window.localStorage.setItem('md_chomp_taught', '1');
      await mount();
      await press(button('Play'));
      await wait(300);
      expect(q('[data-guideline]')).toBeNull();
      expect(q('[data-guide]')).toBeNull();
   });
});

describe('how a run ends', () => {
   it('the page is hidden in the middle: left; back and beaten: over, once', async () => {
      window.localStorage.setItem('md_chomp_taught', '1');
      await mount();
      await hide(true);
      expect(box.sent).toEqual([]);
      await hide(false);
      await press(button('Play'));
      await wait(2500);
      await hide(true);
      expect(box.sent).toHaveLength(1);
      expect(box.sent[0]).toMatchObject(['chomp_run_end', { p_session: 'run-1', p: { end_how: 'left', end_wave: 1, sharks_bitten: 0, guided: false } }]);
      await hide(false);
      // one heart left and a shark next to her that can only come her way
      const s = state().current;
      const grid = s.grid.map((r) => r.map((x) => (x === 'weed' ? ('water' as const) : x)));
      grid[1][3] = 'rock';
      state().current = { ...s, grid, hippo: { x: 1, y: 1 }, hearts: 1, sharks: [{ id: 1, x: 2, y: 1, dir: 'left' }] };
      await wait(900);
      expect(box.sent).toHaveLength(2);
      expect(box.sent[1][1]).toMatchObject({ p: { end_how: 'over', hearts_lost: 1 } });
      await wait(3000);
      await hide(true);
      expect(box.sent).toHaveLength(2);
   });
   it('a very quick level 1: the server is asked only when it will count it (3 seconds after the start)', async () => {
      window.localStorage.setItem('md_chomp_taught', '1');
      await mount();
      await press(button('Play'));
      const s = state().current;
      const grid = s.grid.map((r) => r.map((x) => (x === 'weed' ? ('water' as const) : x)));
      const cleared = chomp({ ...s, grid, hippo: { x: 1, y: 1 }, facing: 'right', sharks: [{ id: 1, x: 2, y: 1, dir: 'left' }] }, Date.now(), () => 0.5);
      state().current = { ...cleared, hippo: { x: 1, y: 1 }, portal: { x: 2, y: 1 } };
      await key('ArrowRight');
      await wait(600);
      expect(state().current.inHouse).toBe(true);
      const asked = () => box.calls.filter(([fn]) => fn === 'chomp_level_reward');
      await wait(1500);
      expect(asked()).toEqual([]);
      await wait(1400);
      expect(asked()).toEqual([['chomp_level_reward', { p_level: 1, p_session: 'run-1' }]]);
   });
});
