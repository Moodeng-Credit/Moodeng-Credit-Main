// Income question pictures (switch intake_pictures = off | test | on). With the switch off — or its RPC failing /
// missing — every income card renders EXACTLY the markup origin/staging rendered. The fixtures in
// src/test/fixtures/intake-pictures-off/ were captured from the untouched cards (INTAKE_PICTURES_CAPTURE=1, before
// any edit) and must never be re-captured.
import { act, createElement as h } from 'react';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
vi.mock('@/lib/intake/api', () => ({ uploadIntakeFiles: vi.fn(), readIntakeCard: vi.fn(), saveIntakeCard: vi.fn(), READ_TIMEOUT_MS: 20_000 }));

import IntakeFlow from '@/app/screen/intake/IntakeFlow';
import { PATH_TOKEN, pathStops, unreachedCards } from '@/test/intakePicturePaths';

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
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});

const compare = (name: string) => {
   const html = container.innerHTML;
   const file = `${DIR}/${name}.html`;
   if (CAPTURE) {
      mkdirSync(DIR, { recursive: true });
      writeFileSync(file, html);
      return;
   }
   expect(existsSync(file)).toBe(true);
   expect(html).toBe(readFileSync(file, 'utf8'));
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
         await mountFlow({}, {});
         compare('start');
         await tapStart();
         compare('work');
      });
      it.each(pathStops().map((s) => [s.card, s] as const))(`card %s (${mode})`, async (card, stop) => {
         supa.state.mode = mode;
         await mountFlow(stop.answers, stop.reads);
         compare(card);
      });
   }
});
