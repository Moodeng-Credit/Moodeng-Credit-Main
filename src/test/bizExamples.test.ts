// EVIDENCE business branch (switch evidence_business): the drawn "Example" and its tip on every business photo card.
// Phone-only decoration: drawn in code, never uploaded, never sent, never in an AI prompt.
import { createElement as h } from 'react';

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import BizExample from '@/app/screen/intake/BizExample';
import { BIZ_EXAMPLES, bizExampleFor, EXAMPLE_TAG } from '@/lib/intake/bizExamples';
import { BIZ_TABLE, type BizPhoto, CASH_PHOTO, PERMIT_PHOTO } from '@/lib/intake/business';

const ALL: BizPhoto[] = [...Object.values(BIZ_TABLE).flatMap((r) => r.photos), PERMIT_PHOTO, CASH_PHOTO];
const STILLS = ALL.filter((p) => p.how !== 'video');
const BANNED = /gambl|desperate|lying|loan shark|wallet|score|tier|reject/i;

describe('every business photo has an example', () => {
   it('a drawing and a tip for every photo (not the video)', () => {
      for (const p of STILLS) expect(BIZ_EXAMPLES[p.id], p.id).toBeTruthy();
      expect(Object.keys(BIZ_EXAMPLES).every((id) => ALL.some((p) => p.id === id))).toBe(true);
   });
   it('an unknown photo falls back to the frame and the table hint', () => {
      const hint = { en: 'Hint', fil: 'Hint' };
      expect(bizExampleFor({ id: 'nope', hint })).toEqual({ drawing: 'frame', tip: hint });
   });
   it('words: short, no banned words, every Filipino line marked', () => {
      for (const ex of Object.values(BIZ_EXAMPLES)) {
         for (const s of [ex.tip.en, ex.tip.fil]) {
            expect(s, s).not.toMatch(BANNED);
            expect(s.replace(/\*\*/g, '').split(/\s+/).length, s).toBeLessThanOrEqual(10);
         }
      }
      const src = readFileSync('src/lib/intake/bizExamples.ts', 'utf8');
      const filLines = src.split('\n').filter((l) => /\bt\('/.test(l) && !l.includes('const t ='));
      for (const l of filLines) expect(l, l).toContain('// FIL: native check');
      expect(EXAMPLE_TAG).toEqual({ en: 'Example', fil: 'Halimbawa' });
   });
});

describe('the drawing', () => {
   it('inline SVG with the "Example" tag; no image file, no link', () => {
      for (const p of STILLS) {
         for (const lang of ['en', 'fil'] as const) {
            const html = renderToStaticMarkup(h(BizExample, { photo: p, lang }));
            expect(html, p.id).toContain(`data-drawing="${BIZ_EXAMPLES[p.id].drawing}"`);
            expect(html).toContain(`>${EXAMPLE_TAG[lang]}<`);
            expect(html).not.toMatch(/<img|https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
         }
      }
   });
   it('never on the server: no edge function reads it', () => {
      const walk = (d: string): string[] =>
         readdirSync(d).flatMap((f) => {
            const p = join(d, f);
            return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
         });
      for (const f of walk('supabase/functions')) expect(readFileSync(f, 'utf8'), f).not.toMatch(/bizExamples|BizExample/);
   });
});
