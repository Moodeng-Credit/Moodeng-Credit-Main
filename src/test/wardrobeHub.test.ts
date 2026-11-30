import { createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { PANDESAL_KEYS, PandesalApiProvider } from '@/views/pandesal/apiContext';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import { WaitHubView } from '@/views/pandesal/WaitHubPage';

// "While you wait" hub with Moodeng's wardrobe switched off: byte-for-byte origin/staging. The fixtures were
// captured with THIS file on a checkout of untouched origin/staging (CAPTURE=1); never re-capture.

const box = vi.hoisted(() => ({ locale: 'en' as 'en' | 'fil' }));
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: box.locale }) }));

const FIX = 'src/test/fixtures/wardrobe-off/';
const CAPTURE = process.env.CAPTURE === '1';

/** The hub home with its reads answered (hub_state, my_pandesal); `extra` answers more keys (my_wardrobe). */
export const hubHtml = async (presets: string[], extra?: (client: QueryClient, api: ReturnType<typeof createMockPandesalApi>) => Promise<void>) => {
   const api = createMockPandesalApi(makeWorld(...presets));
   const client = new QueryClient();
   client.setQueryData(PANDESAL_KEYS.hub, await api.hub());
   client.setQueryData(PANDESAL_KEYS.summary, await api.summary());
   await extra?.(client, api);
   return renderToStaticMarkup(
      createElement(
         QueryClientProvider,
         { client },
         createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, null, createElement(WaitHubView, { phpRate: 58.5 })))
      )
   );
};

export const HUB_PRESETS = ['base', 'fed', 'broken_streak'];

describe('hub, wardrobe off: exactly the base branch', () => {
   for (const locale of ['en', 'fil'] as const) {
      for (const preset of HUB_PRESETS) {
         it(`hub ${preset} (${locale})`, async () => {
            box.locale = locale;
            const html = await hubHtml([preset]);
            if (CAPTURE) {
               mkdirSync(FIX, { recursive: true });
               writeFileSync(`${FIX}hub-${preset}-${locale}.html`, html);
               return;
            }
            expect(html).toBe(readFileSync(`${FIX}hub-${preset}-${locale}.html`, 'utf8'));
         });
      }
   }
});
