import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@/components/ToastSystem/contexts/ToastContext';
import { store } from '@/store/store';
import DashboardV2 from '@/views/dashboard-v2/DashboardV2';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';
import { PANDESAL_KEYS, PandesalApiProvider } from '@/views/pandesal/apiContext';
import { entryFrom } from '@/views/pandesal/bakeryModel';
import { createMockPandesalApi, makeWorld, type MockWorld } from '@/views/pandesal/mockApi';

// One fixed moment and zone (the sample dashboard draws "Today" on its due bars), set before any import runs.
const box = vi.hoisted(() => {
   process.env.TZ = 'Asia/Bangkok';
   vi.useFakeTimers({ now: new Date('2026-12-01T05:00:00Z'), toFake: ['Date'] });
   return { locale: 'en' as 'en' | 'fil' };
});
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: box.locale }) }));
// The live domain (no preview bar), a signed-in borrower with real data.
vi.mock('@/lib/previewHost', () => ({ isPreviewHost: () => false }));
// Wallet card needs the chain providers; untouched by this branch, so it stands in as a marker.
vi.mock('@/views/account/WalletBalanceCard', () => ({ default: () => createElement('i', { 'data-stub': 'wallet' }) }));
vi.mock('@/hooks/useIsBorrower', () => ({ useIsBorrower: () => true }));
vi.mock('@/views/dashboard-v2/useDashboardV2Preview', () => ({
   useDashboardV2Preview: () => ({
      model: SAMPLE_STATES.verified,
      previewState: 'real',
      isReal: true,
      isSignedIn: true,
      isReady: true,
      language: box.locale,
      previewSearch: '',
      previewParams: false
   })
}));

const FIX = 'src/test/fixtures/play-entry/';
const CAPTURE = process.env.CAPTURE === '1';

type Tweak = (w: MockWorld) => void;
const dashboard = async (presets: string[], tweak?: Tweak) => {
   const world = makeWorld(...presets);
   tweak?.(world);
   const api = createMockPandesalApi(world);
   const client = new QueryClient();
   if (presets.length) {
      const summary = await api.summary();
      client.setQueryData(PANDESAL_KEYS.entry, entryFrom(summary, summary?.on.bakery ? await api.bakery() : null));
   }
   return renderToStaticMarkup(
      createElement(
         Provider,
         { store },
         createElement(
            QueryClientProvider,
            { client },
            createElement(PandesalApiProvider, { api }, createElement(
                  MemoryRouter,
                  { initialEntries: ['/dashboard'] },
                  createElement(ToastProvider, null, createElement(DashboardV2) as ReactElement)
               ))
         )
      )
   );
};

const check = (name: string, markup: string) => {
   if (CAPTURE) {
      mkdirSync(FIX, { recursive: true });
      writeFileSync(FIX + name, markup);
      return;
   }
   expect(markup).toBe(readFileSync(FIX + name, 'utf8'));
};

const gamesHubOff: Tweak = (w) => Object.assign(w, { on: { ...w.on, games: false, hub: false } });

// Fixtures captured from the untouched origin/staging tree (CAPTURE=1, before any edit); never re-capture.
describe('switch off: the dashboard is exactly the base branch', () => {
   for (const locale of ['en', 'fil'] as const) {
      it(`everything off (${locale})`, async () => {
         box.locale = locale;
         check(`dashboard-off-${locale}.html`, await dashboard(['off']));
      });
      it(`read failed (${locale})`, async () => {
         box.locale = locale;
         check(`dashboard-broken-${locale}.html`, await dashboard(['broken']));
      });
      it(`still loading (${locale})`, async () => {
         box.locale = locale;
         check(`dashboard-loading-${locale}.html`, await dashboard([]));
      });
      it(`bakery on, games + hub off (${locale})`, async () => {
         box.locale = locale;
         check(`dashboard-games-off-${locale}.html`, await dashboard(['base'], gamesHubOff));
      });
   }
});
