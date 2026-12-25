// The "next step" lines (home, Pay page) are built in verificationJourney.ts: every one has Filipino.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

import { screenCoverage } from '@/i18n/coverage/fil';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';

const map = buildPhraseMap('fil', screenCoverage);

describe('next-step lines in Filipino', () => {
   it('every title, line and button', () => {
      const source = fs.readFileSync('src/lib/verificationJourney.ts', 'utf8');
      const body = source.slice(source.indexOf('export function getJourney('), source.indexOf("stage: 'apply'"));
      // Sentences and labels start with a capital; stage names do not.
      const lines = [...body.matchAll(/'((?:[^'\\]|\\.)*)'|"([^"]*)"/g)].map((m) => m[1] ?? m[2]).filter((text) => /^[A-Z0-9]/.test(text));
      expect(lines.length).toBeGreaterThan(25);
      expect(lines.filter((text) => !getTranslation(map, text)).join('\n')).toBe('');
      expect(getTranslation(map, 'Step 2 of 3:')).toBe('Hakbang 2 sa 3:');
      expect(getTranslation(map, 'Repayments will show here after a moo-lender funds your first loan.')).toBeTruthy();
   });
});
