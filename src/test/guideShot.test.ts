// Moodeng's paw on the guide screenshots: every marked button has its place, the paw is light, it stands still for people
// who turned motion off, and the two public pages tap the same places as the app.
import { act, createElement as h } from 'react';

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import GuideCards, { type GuideCard } from '@/components/guide/GuideCards';
import { chipStarts } from '@/components/guide/guideChips';
import GuidePath from '@/components/guide/GuidePath';
import GuideShot from '@/components/guide/GuideShot';
import { GUIDE_SPOTS, NO_SPOT, STILL_SHARE } from '@/components/guide/guideSpots';

import { writeStep } from '@/lib/stepMemory';
import GcryptoPictureSteps from '@/views/repay/GcryptoPictureSteps';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TRADE = '/repay-guides/gcrypto/step2-trade.webp';
const FOLDERS = ['repay-guides/gcrypto', 'repay-guides/pdax', 'cashout-guides/gcrypto', 'cashout-guides/maya', 'cashout-guides/pdax'];
const setMotion = (off: boolean) =>
   vi.stubGlobal('matchMedia', (query: string) => ({
      matches: off && query.includes('reduced-motion'),
      addEventListener() {},
      removeEventListener() {}
   }));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
   host = document.body.appendChild(document.createElement('div'));
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
   vi.unstubAllGlobals();
   window.localStorage.clear();
   window.sessionStorage.clear();
});

describe('where the paw taps', () => {
   it('every picture exists, and the spot and the resting place are on it', () => {
      for (const [src, { x, y, rest }] of Object.entries(GUIDE_SPOTS)) {
         expect(existsSync(`public${src}`), src).toBe(true);
         for (const n of [x, y, rest.x, rest.y]) {
            expect(n, src).toBeGreaterThan(0);
            expect(n, src).toBeLessThan(100);
         }
         expect(NO_SPOT).not.toContain(src);
      }
   });

   it('every guide picture has a spot or is on the list without one', () => {
      const inFolders = FOLDERS.flatMap((dir) => readdirSync(`public/${dir}`).map((file) => `/${dir}/${file}`));
      const steps = readFileSync('src/views/repay/AppGuideSteps.tsx', 'utf8');
      const maya = readFileSync('src/views/withdraw/MayaCashoutFlow.tsx', 'utf8');
      const cashout = readFileSync('src/views/withdraw/Withdraw.tsx', 'utf8');
      const used = [
         ...[...steps.matchAll(/\$\{GCRYPTO_IMG\}(\/[\w-]+\.webp)/g)].map((m) => `/repay-guides/gcrypto${m[1]}`),
         ...[...steps.matchAll(/\$\{PDAX_IMG\}(\/[\w-]+\.webp)/g)].map((m) => `/repay-guides/pdax${m[1]}`),
         ...[...maya.matchAll(/\$\{MAYA_IMG\}(\/[\w-]+\.webp)/g)].map((m) => `/cashout-guides/maya${m[1]}`),
         ...[...cashout.matchAll(/img: '(\/(?:repay|cashout)-guides\/(?!qr)[^']+)'/g)].map((m) => m[1])
      ];
      expect(used.length).toBeGreaterThan(20);
      for (const src of [...inFolders, ...used]) expect(src in GUIDE_SPOTS || NO_SPOT.includes(src), src).toBe(true);
   });

   it('the paw is light (people pay for mobile data)', () => {
      expect(statSync('public/guide/paw.webp').size).toBeLessThanOrEqual(18 * 1024);
      expect(statSync('public/guide/paw-still.webp').size).toBeLessThanOrEqual(3 * 1024);
   });
});

describe('GuideShot', () => {
   const shot = (src = TRADE, active = true) => act(() => root.render(h(GuideShot, { src, alt: '', active })));
   const paw = () => host.querySelector('.guide-paw');

   it('plays on the current picture, hidden from screen readers', () => {
      shot();
      expect(paw()?.className).toBe('guide-paw guide-paw-moving');
      expect(paw()?.getAttribute('aria-hidden')).toBe('true');
   });

   it('no paw on another step, or on a picture without a tap', () => {
      shot(TRADE, false);
      expect(paw()).toBeNull();
      shot(NO_SPOT[0]);
      expect(paw()).toBeNull();
   });

   it('motion off or data saver: one still paw on the button, no animation class', () => {
      setMotion(true);
      shot();
      expect(paw()?.className).toBe('guide-paw guide-paw-still');
      setMotion(false);
      vi.stubGlobal('navigator', { connection: { saveData: true } });
      expect(renderToStaticMarkup(h(GuideShot, { src: TRADE, alt: '', active: true }))).toContain('"guide-paw guide-paw-still"');
   });

   it('stops while the picture is off the screen or the page is in the back', () => {
      let tell: (seen: boolean) => void = () => {};
      vi.stubGlobal(
         'IntersectionObserver',
         class {
            constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
               tell = (seen) => cb([{ isIntersecting: seen }]);
            }
            observe() {}
            disconnect() {}
         }
      );
      shot();
      expect(paw()?.className).toContain('guide-paw-paused');
      act(() => tell(true));
      expect(paw()?.className).not.toContain('guide-paw-paused');
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      expect(paw()?.className).toContain('guide-paw-paused');
      visibility.mockRestore();
   });

   it('"See every step with pictures": one paw at a time', () => {
      act(() => root.render(h(GcryptoPictureSteps, { shortfall: null })));
      expect(host.querySelectorAll('img').length).toBe(4);
      expect(host.querySelectorAll('.guide-paw').length).toBe(1);
   });
});

describe('the tap path', () => {
   it('lights the chips in order, the last one with the press', () => {
      expect(chipStarts(3)).toEqual([0.6, 1.2, 1.8]);
      expect(chipStarts(1)).toEqual([1.8]);
      expect(chipStarts(6)[0]).toBe(0);
   });

   it('motion off: plain chips', () => {
      expect(renderToStaticMarkup(h(GuidePath, { path: 'A → B' }))).toContain('guide-chip');
      setMotion(true);
      expect(renderToStaticMarkup(h(GuidePath, { path: 'A → B' }))).not.toContain('guide-chip');
   });
});

describe('GuideCards onAway: did they do the step in the other app?', () => {
   const KEY = 'test-guide-away';
   const cards: GuideCard[] = [
      { key: 'a', title: 'First' },
      { key: 'b', title: 'Second' }
   ];
   const setPage = (state: 'hidden' | 'visible') => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
   };
   const away = (ms: number) => {
      setPage('hidden');
      vi.advanceTimersByTime(ms);
      setPage('visible');
   };
   const open = (index: number, finalStep: string | null) => {
      vi.useFakeTimers();
      writeStep(KEY, index);
      const onAway = vi.fn();
      act(() => root.render(h(GuideCards, { appName: 'X', cards, memoryKey: KEY, finalStep, onAway })));
      return onAway;
   };
   afterEach(() => vi.restoreAllMocks());

   it('tells the card and the seconds, once for each time they come back', () => {
      const onAway = open(1, null);
      away(41_300);
      setPage('visible');
      expect(onAway.mock.calls).toEqual([[1, 'b', 41]]);
      away(5_000);
      expect(onAway).toHaveBeenCalledTimes(2);
   });

   it('not under 2 seconds, not after the guide is gone', () => {
      const onAway = open(0, null);
      away(1_900);
      act(() => root.render(null));
      away(9_000);
      expect(onAway).not.toHaveBeenCalled();
   });

   it('says "final" on the last step, and nothing when no card shows', () => {
      const onFinal = open(2, 'waiting');
      away(3_000);
      expect(onFinal.mock.calls).toEqual([[2, 'final', 3]]);
      const onNone = open(2, null);
      away(3_000);
      expect(onNone).not.toHaveBeenCalled();
   });
});

describe('every guide in the app reports the time away', () => {
   it('the four places that show the cards pass onAway', () => {
      const calls = (file: string, tag: string) =>
         [...readFileSync(file, 'utf8').matchAll(new RegExp(`<${tag}\\n[\\s\\S]*?\\n\\s*/>`, 'g'))].map(([call]) => call);
      const repay = calls('src/views/repay/Repay.tsx', 'AppGuideSteps');
      const cashout = calls('src/views/withdraw/Withdraw.tsx', 'GuideCards');
      const maya = calls('src/views/withdraw/MayaCashoutFlow.tsx', 'GuideCards');
      expect([repay.length, cashout.length, maya.length]).toEqual([1, 2, 1]);
      expect(repay[0]).toMatch(/onAway=\{\(index, key, seconds\) =>\s+trackRepay\('repay_guide_away'/);
      for (const call of [...cashout, ...maya]) expect(call).toMatch(/onAway=\{\(index, key, seconds\) =>\s+track\('withdraw_guide_away'/);
      // Repay's cards sit in AppGuideSteps, which hands it on.
      expect(calls('src/views/repay/AppGuideSteps.tsx', 'GuideCards')[0]).toContain('onAway={onAway}');
   });
});

describe.each(['gcrypto', 'pdax'])('the public page moodeng.app/%s', (guide) => {
   const page = readFileSync(`public/${guide}-guide.html`, 'utf8');
   const body = /<body>([\s\S]*)<script>/.exec(page)?.[1] ?? '';
   const script = /<script>([\s\S]*)<\/script>/.exec(page)?.[1] ?? '';

   it('taps the same places as the app', () => {
      const pictures = [...page.matchAll(/<img class="shot" src="([^"]+)"(?: data-spot="([^"]+)")?/g)];
      expect(pictures.length).toBeGreaterThan(3);
      for (const [, src, at] of pictures) {
         const spot = GUIDE_SPOTS[src];
         expect(at, src).toBe(spot ? [spot.x, spot.y, spot.rest.x, spot.rest.y].join(' ') : undefined);
      }
      expect(page).toContain(`still ? ${STILL_SHARE} : 1`);
   });

   it('moves the same way as the app', () => {
      const flat = (css: string) => css.replace(/\s+/g, ' ');
      const frames = (css: string) => flat(css).match(/@keyframes guidePaw\w+ \{(?: [\w%., ]+ \{[^}]*\})+ \}/g);
      expect(frames(page)?.length).toBe(4);
      expect(frames(page)).toEqual(frames(readFileSync('src/components/guide/guideShot.css', 'utf8')));
   });

   it('one paw, and a still one when motion is off', () => {
      setMotion(true);
      vi.stubGlobal(
         'fetch',
         vi.fn(async () => ({ ok: false }))
      );
      host.innerHTML = body;
      new Function(script)();
      expect([...host.querySelectorAll('.guide-paw')].map((el) => el.className)).toEqual(['guide-paw guide-paw-still']);
   });

   it('counts opening and each step read for a second, never the amount', () => {
      vi.useFakeTimers();
      const watchers: { cb: (entries: object[]) => void; seen: Element[] }[] = [];
      class Watcher {
         me: (typeof watchers)[number];
         constructor(cb: (entries: object[]) => void) {
            this.me = { cb, seen: [] };
            watchers.push(this.me);
         }
         observe(el: Element) {
            this.me.seen.push(el);
         }
         unobserve() {}
      }
      vi.stubGlobal('IntersectionObserver', Watcher);
      const fetched = vi.fn<(url: string, init?: { body: string }) => Promise<{ ok: boolean }>>(async () => ({ ok: false }));
      vi.stubGlobal('fetch', fetched);
      host.innerHTML = body;
      const run = new Function('location', script);
      const sent = () => fetched.mock.calls.filter(([url]) => url.includes('posthog')).map(([, init]) => JSON.parse(init?.body ?? '{}'));

      run({ hostname: 'localhost', origin: 'http://localhost', pathname: `/${guide}/17.35` });
      expect(sent()).toEqual([]);

      watchers.length = 0;
      host.innerHTML = body;
      run({ hostname: 'moodeng.app', origin: 'https://moodeng.app', pathname: `/${guide}/17.35` });
      const cards = watchers.find((w) => w.seen[0]?.classList.contains('card'));
      const look = (ratio: number) => cards?.cb([{ target: cards.seen[1], intersectionRatio: ratio }]);
      look(0.6);
      vi.advanceTimersByTime(500);
      look(0.1);
      vi.advanceTimersByTime(2_000);
      expect(sent().length).toBe(1);
      look(0.6);
      vi.advanceTimersByTime(1_000);
      expect(sent().map((e) => [e.event, e.properties.guide, e.properties.has_amount, e.properties.step])).toEqual([
         ['guide_page_open', guide, true, undefined],
         ['guide_page_step', guide, undefined, 2]
      ]);
      expect(sent()[0].properties.lang).toBe('en');
      expect(JSON.stringify(sent())).not.toContain('17.35');
   });
});
