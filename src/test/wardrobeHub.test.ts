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
// captured with THIS file on a checkout of untouched origin/staging (CAPTURE=1); never re-capture. One exception
// (2026-12-06): re-captured once to drop the removed "+$1 for sure" tile (data-tile="bar"), nothing else changed.
// The page was named "Moodeng's place" on 2027-01-01: `fixture` swaps that one title, the files are untouched. Without
// her room (no `room` in the answer) nothing else on it moved.

const box = vi.hoisted(() => ({ locale: 'en' as 'en' | 'fil' }));
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: box.locale }) }));

const FIX = 'src/test/fixtures/wardrobe-off/';
const fixture = (name: string) =>
   readFileSync(FIX + name, 'utf8')
      .replace('<b>While you wait</b>', '<b>Moodeng&#x27;s place</b>')
      .replace('<b>Habang naghihintay ka</b>', '<b>Bahay ni Moodeng</b>');
const CAPTURE = process.env.CAPTURE === '1';

/** The hub home with its reads answered (hub_state, my_pandesal); `extra` answers more keys (my_wardrobe). */
export const hubHtml = async (
   presets: string[],
   extra?: (client: QueryClient, api: ReturnType<typeof createMockPandesalApi>) => Promise<void>
) => {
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
            expect(html).toBe(fixture(`hub-${preset}-${locale}.html`));
         });
      }
   }
});

// Added after the capture (not on origin/staging): the hub with my_wardrobe answered.
const withWardrobe = async (client: QueryClient, api: ReturnType<typeof createMockPandesalApi>) => {
   client.setQueryData(PANDESAL_KEYS.wardrobe, await api.wardrobe());
};

describe('hub, wardrobe on', () => {
   it('answered "off" (switch off), or on with nothing worn: still exactly the base branch', async () => {
      box.locale = 'en';
      for (const preset of HUB_PRESETS) {
         const base = fixture(`hub-${preset}-en.html`);
         expect(await hubHtml([preset], withWardrobe)).toBe(base);
         expect(await hubHtml([preset, 'wardrobe'], withWardrobe)).toBe(base);
      }
   });
   it('dressed: the home scene shows the outfit instead of the hungry / eating pose; asleep keeps its picture', async () => {
      box.locale = 'en';
      for (const preset of ['base', 'fed']) {
         const html = await hubHtml([preset, 'dressed'], withWardrobe);
         expect(html).toContain('<img class="hip dressed" src="/wardrobe/chef.webp" alt="Moodeng wearing the baker&#x27;s hat"');
         // Nothing else moved.
         expect(
            html
               .replace(/<img class="hip dressed" src="\/wardrobe\/chef\.webp" alt="[^"]*"/, '<img class="hip" src="X" alt="Moodeng"')
               .replaceAll('/wardrobe/chef.webp', 'X')
         ).toBe(fixture(`hub-${preset}-en.html`).replace(/\/pandesal\/h-(hungry|eat)\.webp/g, 'X'));
      }
      expect(await hubHtml(['broken_streak', 'dressed'], withWardrobe)).toBe(fixture(`hub-broken_streak-en.html`));
   });
});
