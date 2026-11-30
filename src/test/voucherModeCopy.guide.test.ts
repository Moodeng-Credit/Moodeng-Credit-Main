import { createElement } from 'react';

import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocalizationProvider } from '@/i18n';
import { getGuideForLocale, guideBodyPublic, guideBodyWithBakery, PANDESAL_SPEND_GUIDE } from '@/views/support/data/guides';
import GuideDetail from '@/views/support/GuideDetail';

// The Pandesal guide's "never spent" line (voucher-mode follow-up, KB item): unchanged on screen while the bakery is
// off for the reader; the bakery line while it is on; the bot's knowledge base says what is true either way.
const bakery = vi.hoisted(() => ({ on: false, asked: [] as boolean[] }));
// The "never spent" line is only in the guide's ladder-live text (with the ladder gate closed the guide reads its
// staging copy, which has no such line): these checks run with the gate open.
vi.mock('@/lib/ladderGate', async (importOriginal) => ({
   ...(await importOriginal<typeof import('@/lib/ladderGate')>()),
   useLadderLive: () => true
}));
vi.mock('@/views/pandesal/entry', () => ({
   useBakeryOn: (enabled = true) => {
      bakery.asked.push(enabled);
      return enabled && bakery.on;
   }
}));
const page = (slug: string) =>
   renderToStaticMarkup(
      createElement(
         LocalizationProvider,
         null,
         createElement(
            MemoryRouter,
            { initialEntries: [`/support/guides/${slug}`] },
            createElement(Routes, null, createElement(Route, { path: '/support/guides/:slug', element: createElement(GuideDetail) }))
         )
      )
   );
const esc = (s: string) => s.replace(/'/g, '&#x27;').replace(/"/g, '&quot;');
afterEach(() => {
   bakery.on = false;
   bakery.asked = [];
});

describe('Pandesal guide: "never spent"', () => {
   const guide = getGuideForLocale(PANDESAL_SPEND_GUIDE.slug, 'en', true)!;
   it('the guide text itself is unchanged (the line is still there for the bakery-off reader)', () => {
      expect(guide.body).toContain(PANDESAL_SPEND_GUIDE.was.en);
      expect(getGuideForLocale(PANDESAL_SPEND_GUIDE.slug, 'fil', true)!.body).toContain(PANDESAL_SPEND_GUIDE.was.fil);
   });
   it('bakery off (or unknown): the screen shows the guide exactly as written', () => {
      const out = page(PANDESAL_SPEND_GUIDE.slug);
      expect(out).toContain(esc(guide.body.split('\n').at(-1)!));
      expect(out).toContain('It is never spent and never bought.');
   });
   it('bakery on: the bakery line instead, nothing else changes; other guides never ask', () => {
      bakery.on = true;
      const out = page(PANDESAL_SPEND_GUIDE.slug);
      expect(out).not.toContain('never spent');
      expect(out).toContain('You can trade Pandesal at the bakery');
      expect(guideBodyWithBakery(guide, 'en')).toBe(guide.body.replace(PANDESAL_SPEND_GUIDE.was.en, PANDESAL_SPEND_GUIDE.bakery.en));
      const fil = getGuideForLocale(PANDESAL_SPEND_GUIDE.slug, 'fil', true)!;
      expect(guideBodyWithBakery(fil, 'fil')).toContain('Puwede mong i-trade ang Pandesal sa bakery');
      const other = getGuideForLocale('how-to-request-your-first-loan', 'en', true)!;
      expect(guideBodyWithBakery(other, 'en')).toBe(other.body);
      bakery.asked = [];
      page('how-to-request-your-first-loan');
      expect(bakery.asked.every((x) => x === false)).toBe(true);
   });
   it('no forbidden words in the new lines', () => {
      for (const t of [PANDESAL_SPEND_GUIDE.bakery.en, PANDESAL_SPEND_GUIDE.kb])
         expect(t).not.toMatch(/wallet|tier|score|\bbet\b|gamble|jackpot|cashback|win money/i);
   });
   it('the bot’s knowledge base (generated) has the true-either-way line, not "never spent"', () => {
      for (const f of ['supabase/functions/support-chat/knowledge.md', 'supabase/functions/support-chat/knowledge.ts']) {
         const kb = readFileSync(f, 'utf8');
         expect(kb).not.toContain('never spent');
         expect(kb).toContain(f.endsWith('.md') ? PANDESAL_SPEND_GUIDE.kb : JSON.stringify(PANDESAL_SPEND_GUIDE.kb).slice(1, -1));
      }
   });
   it('the public (SEO) guide page: the same both-ways line as the bot, never "never spent"', () => {
      expect(guideBodyPublic(guide, 'en')).toBe(guide.body.replace(PANDESAL_SPEND_GUIDE.was.en, PANDESAL_SPEND_GUIDE.kb));
      expect(guideBodyPublic(getGuideForLocale(PANDESAL_SPEND_GUIDE.slug, 'fil', true)!, 'fil')).not.toContain('Hindi ito nagagastos');
      const other = getGuideForLocale('how-to-request-your-first-loan', 'en', true)!;
      expect(guideBodyPublic(other, 'en')).toBe(other.body);
      expect(readFileSync('src/views/support/PublicGuide.tsx', 'utf8')).toContain('const body = guideBodyPublic(guide, locale);');
   });
});
