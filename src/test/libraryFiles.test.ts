// @vitest-environment node
// The packages everybody downloads keep their file names, whatever our app uses of them (scripts/libraryFiles.ts). Real builds of two small apps with
// the real packages: one that uses next to nothing, and one that is the first to use something, as #3086 was with useIsFetching.
import path from 'node:path';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

import { strangeExports } from '../../scripts/check-first-load.mjs';
import { LIBRARY_FILES, libraryFilesPlugin, libraryModules, startCode, withNamesOf } from '../../scripts/libraryFiles';
import { stableChunks } from '../../scripts/stableChunks';

const ROOT = path.resolve(__dirname, '../..');
const APP = path.join(ROOT, 'src/made-up-app.js');
const LAST = path.join(ROOT, 'src/made-up-page.js');

/** The built files of an app with this code: name → its exports and text. */
const buildApp = async (code: string, page: string) => {
   const warnings: string[] = [];
   const out = await build({
      root: ROOT,
      configFile: false,
      publicDir: false,
      logLevel: 'silent',
      plugins: [
         {
            name: 'made-up-app',
            enforce: 'pre',
            resolveId: (id) => (id === APP || id === LAST ? id : null),
            load: (id) => (id === APP ? `${code}\nimport(${JSON.stringify(LAST)});` : id === LAST ? page : null)
         },
         libraryFilesPlugin(ROOT)
      ],
      build: {
         write: false,
         rollupOptions: {
            input: APP,
            onwarn: (warning) => void warnings.push(warning.message),
            output: { manualChunks: stableChunks(), onlyExplicitManualChunks: true }
         }
      }
   });
   const chunks = (Array.isArray(out) ? out : [out])
      .flatMap((one) => ('output' in one ? one.output : []))
      .filter((f) => f.type === 'chunk');
   const libraries = chunks.filter((chunk) => LIBRARY_FILES.some(({ file }) => file === chunk.name));
   return { libraries, names: libraries.map((chunk) => chunk.fileName).sort(), warnings: warnings.filter((w) => w.includes('new name')) };
};

const PLAIN = `import { createElement } from 'react'; import { createRoot } from 'react-dom/client'; createRoot(document.body).render(createElement('p'));`;
// A hook of the router, a helper of Redux Toolkit, a class of Supabase, the hook of #3086, and a package's word that also is the browser's.
const FIRST_USES = `
import { isAnyOf, nanoid } from '@reduxjs/toolkit';
import { SupabaseClient } from '@supabase/supabase-js';
import { MutationObserver as Asks, useInfiniteQuery, useIsFetching } from '@tanstack/react-query';
import posthog from 'posthog-js';
import * as Everything from 'react';
import { useLinkClickHandler, useMatch } from 'react-router-dom';
new MutationObserver(() => {}).observe(document.body, {});
console.log(Asks, isAnyOf, nanoid, SupabaseClient, useInfiniteQuery, useIsFetching, posthog, Everything[location.hash], useLinkClickHandler, useMatch);`;

describe('the library files', () => {
   it('have the same names when the app is the first to use something of a package', { timeout: 180_000 }, async () => {
      const before = await buildApp(PLAIN, '');
      const after = await buildApp(`${FIRST_USES}\n${PLAIN}`, `import { useStore } from 'react-redux'; console.log(useStore);`);
      expect(before.names).toHaveLength(LIBRARY_FILES.length);
      expect(after.names).toEqual(before.names);
      expect([...before.warnings, ...after.warnings]).toEqual([]);

      // And they name each other only where one needs the other: posthog has a part for React (and Rollup adds what React needs, to fetch it early).
      const names = Object.fromEntries(
         after.libraries.map(({ name, imports }) => [name, imports.map((file) => /lib-[a-z]+/.exec(file)![0]).sort()])
      );
      expect(names).toEqual({
         'lib-helpers': [],
         'lib-react': ['lib-helpers'],
         'lib-supabase': ['lib-helpers'],
         'lib-posthog': ['lib-helpers', 'lib-react']
      });
   });

   it('say so when something asks for an export that is left out, and the app still gets it', { timeout: 180_000 }, async () => {
      const { libraries, warnings } = await buildApp(`import { connect } from 'react-redux'; console.log(connect);\n${PLAIN}`, '');
      expect(warnings).toEqual([expect.stringContaining('lib-react')]);
      const react = libraries.find(({ name }) => name === 'lib-react')!;
      expect(strangeExports(react.code)).toHaveLength(1);
      expect(strangeExports(libraries.find(({ name }) => name === 'lib-supabase')!.code)).toEqual([]);
   });
});

describe('the start of a library file', () => {
   it('hands out the list under fixed names, in an order of its own', () => {
      expect(
         startCode([
            { id: 'a', names: ['b', 'a', 'b', 'old'], leaveOut: /^old$/ },
            { id: 'c', names: ['*'] },
            { id: 'd', names: ['x', 'y'], only: /^y$/ }
         ])
      ).toBe('export { a as $0, b as $1 } from "a";\nexport * as $2 from "c";\nexport { y as $3 } from "d";');
   });

   it('a module two files need is in the first of them', () => {
      const imports: Record<string, string[]> = {
         '\0library:lib-helpers': ['shared'],
         '\0library:lib-react': ['react'],
         '\0library:lib-supabase': ['supabase'],
         react: ['shared'],
         supabase: ['shared', 'phoenix']
      };
      const modules = libraryModules((id) => imports[id]);
      expect(['shared', 'react', 'phoenix', 'other'].map((id) => modules.get(id))).toEqual([
         'lib-helpers',
         'lib-react',
         'lib-supabase',
         undefined
      ]);
   });

   it('takes over the names of this build, and refuses a file this build does not ask for', () => {
      const text = 'import{$0 as a}from"./lib-helpers.js";1';
      expect(withNamesOf(text, ['assets/lib-helpers-!~{001}~.js'])).toBe('import{$0 as a}from"./lib-helpers-!~{001}~.js";1');
      expect(withNamesOf(text, ['assets/lib-react-abc.js'])).toBeNull();
   });
});
