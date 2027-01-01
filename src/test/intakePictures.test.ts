// Income question pictures (switch intake_pictures = off | test | on). With the switch off — or its RPC failing /
// missing — every income card renders EXACTLY the markup origin/staging rendered. The fixtures in
// src/test/fixtures/intake-pictures-off/ were captured from the untouched cards (INTAKE_PICTURES_CAPTURE=1, before
// any edit) and must never be re-captured.
// One deliberate exception (2026-12-20, papers guide): proof.html re-captured once for the ✓ / ✗ pictures and the
// both-halves payslip words, checked word by word against the old one; nothing else changed.
// And one by hand (2026-12-27, George): g1.html no longer names betting and lost its line below. Nothing else in it changed.
// people.html re-captured once (2027-01-02): "Who do you support?" asks with the two rows of "About you" (FamilyPick.tsx), not three answers.
// And two by hand (2027-01-02): band.html (somebody with a job) and debts.html have the new title and the line under it. Nothing else changed.
// The "original photos only" line (2026-12-22, George) is newer than the fixtures: it is checked for on the cards that
// ask for a paper, then left out, and everything else is still compared byte for byte.
import { act, createElement as h } from 'react';

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import IntakeFlow from '@/app/screen/intake/IntakeFlow';
import { CARD_IDS, EVIDENCE_CARD_IDS } from '@/lib/intake/cards';
import { INTAKE_PICTURES, loadIntakePictures, poseSrc, resetIntakePictures, sceneSrc } from '@/lib/intake/pictures';
import { PATH_TOKEN, pathStops, unreachedCards } from '@/test/intakePicturePaths';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DIR = 'src/test/fixtures/intake-pictures-off';
const CAPTURE = process.env.INTAKE_PICTURES_CAPTURE === '1';

const supa = vi.hoisted(() => {
   const state = { mode: 'off' as 'off' | 'error' | 'missing' | 'on' };
   const rpcCalls: string[] = [];
   const chain: unknown = new Proxy(function () {} as unknown as object, {
      get(_t, p) {
         if (p === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
         return chain;
      },
      apply() {
         return chain;
      }
   });
   const rpc = (fn: string) => {
      rpcCalls.push(fn);
      if (fn === 'intake_pictures_state') {
         if (state.mode === 'error') return Promise.resolve({ data: null, error: { message: 'boom' } });
         if (state.mode === 'missing')
            return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
         return Promise.resolve({ data: state.mode === 'on', error: null });
      }
      return Promise.resolve({ data: null, error: null });
   };
   const client = new Proxy({} as Record<string, unknown>, {
      get(_t, p) {
         if (p === 'rpc') return rpc;
         return chain;
      }
   });
   return { state, client, rpcCalls };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => false }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn(), identify: vi.fn() } }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
vi.mock('@/lib/intake/api', () => ({
   uploadIntakeFiles: vi.fn(),
   readIntakeCard: vi.fn(),
   saveIntakeCard: vi.fn(),
   READ_TIMEOUT_MS: 20_000
}));

let container: HTMLDivElement;
let root: Root;
const settle = async (ms = 40) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
};
const mountFlow = async (answers: object, reads: object) => {
   await act(async () =>
      root.render(
         h(IntakeFlow, {
            token: PATH_TOKEN,
            boot: { answers, reads },
            locale: 'en',
            interview: false,
            onFinish: vi.fn(),
            onExitBack: vi.fn()
         } as never)
      )
   );
   await settle();
};
const tapStart = async () => {
   const start = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Start');
   expect(start).toBeTruthy();
   await settle(400); // the 350 ms input lock after a card appears
   await act(async () => start!.click());
   await settle();
};

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   window.matchMedia = ((q: string) => ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {}
   })) as unknown as typeof window.matchMedia;
   supa.state.mode = 'off';
   supa.rpcCalls.length = 0;
   resetIntakePictures();
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});

/** The quiet buttons' darker grey (2026-12-23) is newer than the fixtures too, and so are the
 *  small copies of the hippo pictures: put the old ones back before comparing. */
const withOldLooks = (html: string) =>
   html
      .replaceAll(
         'text-[#70617F] transition duration-150 ease-out hover:text-[#594d65] dark:!text-[#a99cbb] dark:hover:!text-[#e8e0f5]',
         'text-[#8a7c9c] transition duration-150 ease-out hover:text-[#594d65] dark:text-[#a99cbb] dark:hover:text-[#e8e0f5]'
      )
      .replace(/(\/hippos\/connect\/[a-z-]+)\.webp/g, '$1.png');
const ORIGINALS_CARDS = ['bill', 'proof'];
/** The card without the "original photos only" line, which must be there on the paper cards and nowhere else. */
const withoutOriginals = (name: string) => {
   const copy = container.cloneNode(true) as HTMLElement;
   const lines = copy.querySelectorAll('[data-testid="originals-only"]');
   expect(lines.length, name).toBe(ORIGINALS_CARDS.includes(name) ? 1 : 0);
   lines.forEach((l) => l.remove());
   return copy;
};
const compare = (name: string) => {
   const html = withoutOriginals(name).innerHTML;
   const file = `${DIR}/${name}.html`;
   if (CAPTURE) {
      mkdirSync(DIR, { recursive: true });
      writeFileSync(file, html);
      return;
   }
   expect(existsSync(file)).toBe(true);
   expect(withOldLooks(html)).toBe(readFileSync(file, 'utf8'));
};

describe('intake pictures: the walks reach every card', () => {
   it('no card is left out', () => {
      expect(unreachedCards()).toEqual([]);
   });
});

describe('intake pictures switched off: identical markup', () => {
   for (const mode of CAPTURE ? (['off'] as const) : (['off', 'error', 'missing'] as const)) {
      it(`start screen and first card (${mode})`, async () => {
         supa.state.mode = mode;
         if (!CAPTURE) expect(await loadIntakePictures()).toBe(false);
         await mountFlow({}, {});
         compare('start');
         await tapStart();
         compare('work');
      });
      it.each(pathStops().map((s) => [s.card, s] as const))(`card %s (${mode})`, async (card, stop) => {
         supa.state.mode = mode;
         if (!CAPTURE) expect(await loadIntakePictures()).toBe(false);
         await mountFlow(stop.answers, stop.reads);
         compare(card);
      });
   }
});

describe('intake pictures: the picture table', () => {
   it('covers every income card (and the start screen), each scene and pose a webp of at most 80 KB in public/', () => {
      // EVIDENCE cards (switch evidence_signup) reuse existing poses.
      for (const id of [...CARD_IDS, ...EVIDENCE_CARD_IDS, 'start' as const]) {
         const p = INTAKE_PICTURES[id];
         expect(p, id).toBeTruthy();
         for (const src of [sceneSrc(p), poseSrc(p)]) {
            const file = `public${src}`;
            expect(src.endsWith('.webp'), src).toBe(true);
            expect(existsSync(file), file).toBe(true);
            expect(statSync(file).size, file).toBeLessThanOrEqual(80 * 1024);
         }
      }
      expect(Object.keys(INTAKE_PICTURES).sort()).toEqual([...CARD_IDS, ...EVIDENCE_CARD_IDS, 'start'].sort());
   });
});

describe('intake pictures switched on', () => {
   const visible = () => container.textContent ?? '';
   it.each(pathStops().map((s) => [s.card, s] as const))('card %s: its scene and pose, the same words', async (card, stop) => {
      supa.state.mode = 'on';
      expect(await loadIntakePictures()).toBe(true);
      await mountFlow(stop.answers, stop.reads);
      const scene = container.querySelector('[data-scene]');
      expect(scene?.getAttribute('data-scene')).toBe(INTAKE_PICTURES[card].scene);
      expect((scene as HTMLElement).style.backgroundImage).toContain(sceneSrc(INTAKE_PICTURES[card]));
      expect(scene?.querySelector('img')?.getAttribute('src')).toBe(poseSrc(INTAKE_PICTURES[card]));
      expect(scene?.querySelector('img')?.getAttribute('alt')).toBe('');
      expect(container.querySelector('img[src="/hippos/connect/hello.webp"]')).toBeNull();
      // Words: exactly the words of the switched-off card (nothing added, nothing changed).
      const off = document.createElement('div');
      off.innerHTML = readFileSync(`${DIR}/${card}.html`, 'utf8');
      expect(withoutOriginals(card).textContent).toBe(off.textContent);
      expect(visible()).not.toMatch(/\b(wallet|tier|score|rejected|bet|gamble)\b/i);
   });
   it('start screen and the first card', async () => {
      supa.state.mode = 'on';
      await loadIntakePictures();
      await mountFlow({}, {});
      expect(container.querySelector('[data-scene]')?.getAttribute('data-pose')).toBe('app-hello');
      await tapStart();
      expect(container.querySelector('[data-scene]')?.getAttribute('data-pose')).toBe('h-job');
      expect(container.textContent).toContain('What do you mainly do for money?');
   });
   it('a late answer never changes the open card: it shows from the next card', async () => {
      supa.state.mode = 'on';
      await mountFlow({}, {}); // asks now; the start screen was drawn before the answer came
      expect(supa.rpcCalls).toContain('intake_pictures_state');
      await settle(60);
      expect(container.querySelector('[data-scene]')).toBeNull();
      expect(container.querySelector('img[src="/hippos/connect/hello.webp"]')).not.toBeNull();
      await tapStart();
      expect(container.querySelector('[data-scene]')?.getAttribute('data-pose')).toBe('h-job');
   });
   it('no pre-screening token: never asks, today’s header', async () => {
      supa.state.mode = 'on';
      await act(async () =>
         root.render(
            h(IntakeFlow, {
               token: null,
               boot: { answers: { work: 'job' }, reads: {} },
               locale: 'en',
               interview: false,
               onFinish: vi.fn(),
               onExitBack: vi.fn()
            } as never)
         )
      );
      await settle();
      expect(supa.rpcCalls).not.toContain('intake_pictures_state');
      expect(container.querySelector('[data-scene]')).toBeNull();
   });
});
