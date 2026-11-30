import { createElement, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@/components/ToastSystem/contexts/ToastContext';

import { bakeryPageHtml } from '@/test/bakeryClarity.render';
import { store } from '@/store/store';
import DashboardV2 from '@/views/dashboard-v2/DashboardV2';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';
import { PANDESAL_KEYS, PandesalApiProvider } from '@/views/pandesal/apiContext';
import { entryFrom } from '@/views/pandesal/bakeryModel';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';

const box = vi.hoisted(() => {
   process.env.TZ = 'Asia/Bangkok';
   vi.useFakeTimers({ now: new Date('2026-12-01T05:00:00Z'), toFake: ['Date'] });
   return { locale: 'en' as 'en' | 'fil' };
});
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: box.locale }) }));
vi.mock('@/lib/previewHost', () => ({ isPreviewHost: () => false }));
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

const FIX = 'src/test/fixtures/wardrobe-off/';
const CAPTURE = process.env.CAPTURE === '1';

const dashboard = async (presets: string[]) => {
   const api = createMockPandesalApi(makeWorld(...presets));
   const client = new QueryClient();
   const summary = await api.summary();
   client.setQueryData(PANDESAL_KEYS.entry, entryFrom(summary, summary?.on.bakery ? await api.bakery() : null));
   const inner = createElement(
      QueryClientProvider,
      { client },
      createElement(
         PandesalApiProvider,
         { api },
         createElement(
            MemoryRouter,
            { initialEntries: ['/dashboard'] },
            createElement(ToastProvider, null, createElement(DashboardV2) as ReactElement)
         )
      )
   );
   return renderToStaticMarkup(createElement(Provider, { store, children: inner }));
};

const check = (name: string, markup: string) => {
   if (CAPTURE) {
      mkdirSync(FIX, { recursive: true });
      writeFileSync(FIX + name, markup);
      return;
   }
   expect(markup).toBe(readFileSync(FIX + name, 'utf8'));
};

// Fixtures captured from the untouched origin/staging tree (CAPTURE=1, before any wardrobe edit); never re-capture.
describe('wardrobe switch off: bakery and dashboard are exactly the base branch', () => {
   for (const locale of ['en', 'fil'] as const) {
      for (const preset of ['base', 'rich', 'owner']) {
         it(`bakery ${preset} (${locale})`, async () => {
            box.locale = locale;
            check(`bakery-${preset}-${locale}.html`, await bakeryPageHtml(preset));
         });
      }
      it(`dashboard, bakery on (${locale})`, async () => {
         box.locale = locale;
         check(`dashboard-base-${locale}.html`, await dashboard(['base']));
      });
   }
});
