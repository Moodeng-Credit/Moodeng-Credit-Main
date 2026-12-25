// Writes every English text and its translation to one file per language, to search with grep:
//    DUMP_DIR=/tmp/maps pnpm exec vitest run -c scripts/i18n-audit/vitest.config.ts dump
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap } from '@/i18n/phraseTranslation';

it('writes the translations of each language', async () => {
   const dir = process.env.DUMP_DIR;
   if (!dir) return;
   fs.mkdirSync(dir, { recursive: true });
   for (const locale of ['fil', 'id', 'th', 'vi'] as const) {
      const map = buildPhraseMap(locale, await loadScreenCoverage(locale));
      const sorted = Object.fromEntries([...map.entries()].sort(([left], [right]) => left.localeCompare(right)));
      fs.writeFileSync(path.join(dir, `map.${locale}.json`), JSON.stringify(sorted, null, 0).replace(/","/g, '",\n"'));
      expect(map.size).toBeGreaterThan(1000);
   }
});
