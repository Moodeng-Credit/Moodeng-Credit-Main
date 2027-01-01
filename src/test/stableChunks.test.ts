// Which built file each part of the first load goes into (scripts/stableChunks.ts). The built files themselves are checked by
// scripts/check-first-load.mjs, in CI after the build.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { wrongTies } from '../../scripts/check-first-load.mjs';
import { firstLoadGroups, libraryOf, type ModuleFacts, withWordsFromPage, WORDS_LOADER } from '../../scripts/stableChunks';

const NPM = '/repo/node_modules/.pnpm/x/node_modules';
/** A made-up app: file → [what it imports, what it loads later, its code]. */
const app = (files: Record<string, [string[], string[]?, string?]>) => {
   const ids = new Set([...Object.keys(files), ...Object.values(files).flatMap(([now, later = []]) => [...now, ...later])]);
   return (id: string): ModuleFacts | null =>
      ids.has(id)
         ? {
              importedIds: files[id]?.[0] ?? [],
              dynamicallyImportedIds: files[id]?.[1] ?? [],
              importers: Object.keys(files).filter((by) => files[by][0].includes(id)),
              code: files[id]?.[2] ?? ''
           }
         : null;
};
const LUCIDE = `${NPM}/lucide-react/dist/esm`;
const FILES: Record<string, [string[], string[]?, string?]> = {
   'index.html': [['/src/main.tsx']],
   '/src/main.tsx': [['/src/App.tsx', '/src/first.css', `${NPM}/react/index.js`]],
   '/src/App.tsx': [['/src/only-start.ts', '/src/loads-later.ts', '/src/words.ts', '/src/icon-user.tsx'], ['/src/page.tsx']],
   '/src/only-start.ts': [['/src/deep.ts']],
   '/src/loads-later.ts': [['/src/deep.ts'], ['/src/window.tsx']],
   '/src/needs-loader.ts': [['/src/loads-later.ts']],
   '/src/words.ts': [['/src/deep.ts', '/src/needs-loader.ts', '/src/plain.ts']],
   '/src/plain.ts': [[`${NPM}/@supabase/auth-js/index.js`, '/src/first.css']],
   '/src/icon-user.tsx': [[`${LUCIDE}/lucide-react.js`], [], 'import { Check as Tick, X } from "lucide-react";'],
   [`${LUCIDE}/lucide-react.js`]: [
      [`${LUCIDE}/icons/check.js`, `${LUCIDE}/icons/x.js`, `${LUCIDE}/icons/zap.js`],
      [],
      `export { default as Check, default as CheckIcon } from './icons/check.js';\nexport { default as X } from './icons/x.js';\nexport { default as Zap } from './icons/zap.js';`
   ],
   [`${LUCIDE}/icons/check.js`]: [[`${LUCIDE}/createLucideIcon.js`]],
   '/src/page.tsx': [['/src/words.ts', '/src/only-page.ts', `${NPM}/axios/index.js`]]
};
const groups = firstLoadGroups('index.html', app(FILES));

describe('the files of the first load', () => {
   it('packages by themselves, shared code by itself, and the start with what only it needs', () => {
      expect(Object.fromEntries(groups)).toEqual({
         [`${NPM}/react/index.js`]: 'lib-react',
         [`${NPM}/@supabase/auth-js/index.js`]: 'lib-supabase',
         '/src/first.css': 'styles',
         '/src/deep.ts': 'app-shared',
         '/src/plain.ts': 'app-shared',
         '/src/loads-later.ts': 'app-loaders',
         '/src/needs-loader.ts': 'app-loaders',
         '/src/words.ts': 'app-loaders',
         // The two icons it shows and what every icon needs. Not the third, which only the list names.
         [`${LUCIDE}/icons/check.js`]: 'app-shared',
         [`${LUCIDE}/icons/x.js`]: 'app-shared',
         [`${LUCIDE}/createLucideIcon.js`]: 'app-shared'
      });
   });

   it('never an import the wrong way: shared code needs no loader, a library needs neither', () => {
      const level = ['lib-react', 'lib-supabase', 'lib-posthog', 'styles', 'app-shared', 'app-loaders', 'index'];
      const at = (id: string) => level.indexOf(groups.get(id) ?? 'index');
      for (const [id, [now]] of Object.entries(FILES))
         for (const next of now) if (groups.has(id) && groups.has(next)) expect(at(next), `${id} > ${next}`).toBeLessThanOrEqual(at(id));
   });

   it('knows the packages by name, and nothing that only looks like one', () => {
      expect(
         [`${NPM}/react-dom/client.js`, `\0${NPM}/react/index.js?commonjs-module`, `${NPM}/posthog-js/dist/module.js`].map(libraryOf)
      ).toEqual(['lib-react', 'lib-react', 'lib-posthog']);
      expect(
         [`${NPM}/react-day-picker/index.js`, `${NPM}/wagmi/index.js`, `${NPM}/viem/index.js`, '/src/react/index.ts'].map(libraryOf)
      ).toEqual([null, null, null, null]);
   });
});

describe('the dictionaries', () => {
   it('are asked for by the address index.html has, for every language the loader knows', () => {
      const { code, languages } = withWordsFromPage(readFileSync(WORDS_LOADER, 'utf8'));
      expect(languages.sort()).toEqual(['fil', 'id', 'th', 'vi']);
      expect(code).toContain('import(/* @vite-ignore */ window.__moodengWords.fil)');
      expect(code).not.toMatch(/import\('@\/i18n\/coverage/);
   });
});

describe('the check on the built files', () => {
   const build = (files: Record<string, string>) => {
      const dist = mkdtempSync(path.join(tmpdir(), 'ties-'));
      mkdirSync(path.join(dist, 'assets'));
      writeFileSync(path.join(dist, 'index.html'), '<script type="module" crossorigin src="/assets/index-a.js"></script>');
      for (const [name, code] of Object.entries(files)) writeFileSync(path.join(dist, 'assets', name), code);
      return dist;
   };
   const GOOD = {
      'index-a.js': 'import{a}from"./app-b.js";import("./page-c.js")',
      'app-b.js': 'import"./lib-d.js"',
      'lib-d.js': '1',
      'page-c.js': 'import{a}from"./app-b.js"'
   };

   it('is quiet when every file names only what is below it', () => expect(wrongTies(build(GOOD))).toEqual([]));
   it('finds a page that names the start file, and two first files that need each other', () => {
      expect(wrongTies(build({ ...GOOD, 'page-c.js': 'import{a}from"./index-a.js"' }))).toEqual([
         expect.stringContaining('page-c.js names the start file')
      ]);
      expect(wrongTies(build({ ...GOOD, 'lib-d.js': 'import"./app-b.js"' }))).toEqual(
         expect.arrayContaining([expect.stringContaining('a circle: app-b.js > lib-d.js > app-b.js')])
      );
   });
});
