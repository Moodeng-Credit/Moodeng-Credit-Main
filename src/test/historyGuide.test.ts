// The public history guide (moodeng.app/guide/history/TOKEN): the app picker, the steps from the statement step's
// table, the gold button only with a real link, and the link's language.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import HistoryGuidePage, { GUIDE_COPY, guideLang, guideRoutes } from '@/app/screen/HistoryGuidePage';
import { HOWTO, PROVIDER_IDS } from '@/lib/statement/howto';

const TOKEN = 'a'.repeat(32);
let box: HTMLDivElement;
let root: Root;
const show = (url: string) =>
   act(() =>
      root.render(
         h(
            MemoryRouter,
            { initialEntries: [url] },
            h(Routes, null, h(Route, { path: '/guide/history/:token?', element: h(HistoryGuidePage) }))
         )
      )
   );
beforeEach(() => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   box = document.createElement('div');
   document.body.append(box);
   root = createRoot(box);
});
afterEach(() => {
   act(() => root.unmount());
   box.remove();
});

describe('history guide', () => {
   it('shows GCash steps first and the gold button to the upload card', () => {
      show(`/guide/history/${TOKEN}`);
      expect(box.querySelector('h1')?.textContent).toBe(GUIDE_COPY.title.en);
      expect(box.textContent).toContain(guideRoutes('gcash')[0].steps[0].en);
      expect(box.querySelector('[data-testid="guide-add"]')?.getAttribute('href')).toBe(`/screen-interview/${TOKEN}`);
   });
   it('picking another app shows that app’s steps', () => {
      show(`/guide/history/${TOKEN}`);
      const bpi = [...box.querySelectorAll('button')].find((b) => b.textContent === HOWTO.bpi.name);
      act(() => bpi?.click());
      expect(box.textContent).toContain(guideRoutes('bpi')[0].steps[0].en);
   });
   it('no link, or a bad one: the steps without the button; ?lang=fil is Filipino', () => {
      show('/guide/history/not-a-token?lang=fil');
      expect(box.querySelector('[data-testid="guide-add"]')).toBeNull();
      expect(box.querySelector('h1')?.textContent).toBe(GUIDE_COPY.title.fil);
      expect(guideLang(null, 'fil-PH')).toBe('fil');
      expect(guideLang(null, 'en-US')).toBe('en');
   });
   it('every app has steps to show, the route to try first on top', () => {
      for (const id of PROVIDER_IDS) {
         const routes = guideRoutes(id);
         expect(routes.length, id).toBeGreaterThan(0);
         expect(routes[0].steps.length, id).toBeGreaterThan(0);
         if (routes.some((r) => r.try_first)) expect(routes[0].try_first, id).toBe(true);
      }
   });
});
