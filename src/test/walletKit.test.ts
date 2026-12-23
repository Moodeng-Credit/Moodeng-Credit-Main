import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Big libraries that must not travel with every page: each comes on its own when it is needed. One ordinary import
// anywhere puts the whole thing back in the first download, and nothing else would show it.
const files = globSync('src/**/*.{ts,tsx}')
   .filter((file) => !/\.test\.|\/test\//.test(file))
   .map((file) => ({ file, code: readFileSync(file, 'utf8') }));

/** Files that import `path` the ordinary way (not `import type`, not `import()`). */
const importersOf = (path: RegExp) =>
   files
      .filter(({ code }) =>
         [...code.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?'([^']+)'/gm)].some((match) => path.test(match[1]))
      )
      .map(({ file }) => file)
      .sort();

describe('big libraries load on their own', () => {
   it('finds ordinary imports (the check itself works)', () => {
      expect(importersOf(/^react-dom\/client$/).length).toBeGreaterThan(0);
   });

   it("Openfort's wallet code: only its own files use it directly, the rest go through walletKit", () => {
      expect(importersOf(/^@openfort\/openfort-js$/)).toEqual([
         'src/lib/web3/openfort/client.ts',
         'src/lib/web3/openfort/embeddedWallet.ts'
      ]);
      expect(importersOf(/openfort\/client$/)).toEqual(['src/lib/web3/openfort/embeddedWallet.ts']);
      expect(importersOf(/openfort\/embeddedWallet$/)).toEqual([]);
   });

   it('the Base payment library: only on demand', () => {
      expect(importersOf(/^@base-org\/account$/)).toEqual([]);
   });

   it('the loan form: after the board', () => {
      // The preview is a page of its own, for us only.
      expect(importersOf(/components\/LoanRequestModal$/)).toEqual(['src/views/dashboard/LoanRequestPreview.tsx']);
   });

   it('the translations: only for people who read the app in another language', () => {
      expect(importersOf(/i18n\/(localizeNode|phraseTranslation)$/).filter((file) => file !== 'src/i18n/localizeNode.ts')).toEqual([]);
      expect(importersOf(/i18n\/screenTranslations$/)).toEqual(['src/i18n/phraseTranslation.ts']);
   });
});
