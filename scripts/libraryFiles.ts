import type { Plugin } from 'vite';

// The packages everybody downloads, in files that only change when we update a package (or change the lists below).
//
// Normally the build puts into a file only what the app uses of a package, under short names it deals out anew each time. So the first use of one
// more export gave the file a new name: #3086 was the first to use react-query's useIsFetching, lib-react grew by 183 bytes, every page names
// lib-react, and everybody who came back downloaded the whole app again (2027-01-01). Two things keep that away:
//   1. Each file has a start of its own: a module that hands out a fixed list of exports under fixed names.
//   2. Its text comes from a small build of its own that never sees our app (2 seconds). Without it the app still has a say: Rollup picks the names
//      inside a file by looking at who imports it. There is no switch for that.
//
// src/test/libraryFiles.test.ts builds two different apps and compares the names. scripts/check-first-load.mjs says when something asks for an
// export that is not on the list: that file is then built the old way, so the app works, but its name can change with every release again.

/** A package, or how to get to one that we do not install ourselves: "a > b" is b as a sees it. */
type Library = { file: string; packages: Record<string, { leaveOut?: RegExp; only?: RegExp }> };

/**
 * In this order: a module belongs to the first file that reaches it, so a file names only files above it.
 * leaveOut: big, and of no use to us as we are. To use one, take it off the list: the file then gets a new name once.
 */
export const LIBRARY_FILES: Library[] = [
   {
      // The few lines every file needs, and what two packages of different files share. Else lib-supabase would name lib-react for them.
      file: 'lib-helpers',
      packages: {
         '\0vite/preload-helper.js': {},
         '\0commonjsHelpers.js': {},
         // What compiled packages call. Not the ones for decorators, private fields and the like.
         '@supabase/supabase-js > @supabase/functions-js > tslib': {
            only: /^__(assign|rest|awaiter|spreadArray)$/
         },
         'react-router-dom > react-router > cookie': {}
      }
   },
   {
      file: 'lib-react',
      packages: {
         react: {},
         'react/jsx-runtime': {},
         'react-dom': {},
         'react-dom/client': {},
         'react-router-dom': {
            // Its server, its "framework" and everything that needs routes that load data: about 50 KB compressed. We use <BrowserRouter>.
            only: /^(BrowserRouter|Link|NavLink|Navigate|NavigationType|Outlet|Route|Router|Routes|createPath|createRoutesFrom\w+|createSearchParams|generatePath|match\w+|parsePath|renderMatches|resolvePath|use(Before|Href|InRouter|LinkClick|Location|Match$|Navigate|NavigationType|Outlet|Params|ResolvedPath|Routes|SearchParams)\w*)$/
         },
         'react-redux': { leaveOut: /^connect$/ }, // the way before hooks
         // Lists of records by id, slices loaded later, second names, and checks that only run in development: 3 KB.
         '@reduxjs/toolkit': {
            leaveOut:
               /^(createEntityAdapter|combineSlices|createDynamicMiddleware|create\w+InvariantMiddleware|findNonSerializableValue|isImmutableDefault|isPlain|bindActionCreators|legacy_createStore|lruMemoize|createDraft\w+|buildCreateSlice|asyncThunkCreator)$/
         },
         'redux-persist': { leaveOut: /^(createMigrate|persistCombineReducers|purgeStoredState)$/ },
         'redux-persist/integration/react': {},
         'redux-persist/lib/storage': {},
         // For a server, for <Suspense>, and many questions at once: 3 KB.
         '@tanstack/react-query': {
            leaveOut: /^(HydrationBoundary|hydrate|dehydrate|experimental_\w+|use\w*Suspense\w+|useQueries|QueriesObserver)$/
         }
      }
   },
   {
      file: 'lib-supabase',
      packages: {
         '@supabase/supabase-js': { leaveOut: /^(navigatorLock|processLock|lockInternals)$/ }, // its locks, to hand to it by hand: 1 KB
         '@supabase/ssr': { only: /^createBrowserClient$/ } // the half for a browser
      }
   },
   {
      file: 'lib-posthog',
      packages: {
         'posthog-js': { leaveOut: /^(Survey\w+|DisplaySurveyType|DEFAULT_PRODUCT_TOUR_APPEARANCE|severityLevels)$/ }, // words for its surveys
         'posthog-js/react': { only: /^(PostHogProvider|PostHogContext|usePostHog)$/ }
      }
   }
];

const START = '\0library:';
/** The fixed names start with $. A name that the build makes up starts with a letter: that is an export that is not on the list. */
const nameOf = (n: number) => `$${n.toString(36)}`;

/** Every module of the library files → its file. Pure. */
export const libraryModules = (importsOf: (id: string) => readonly string[] | undefined): Map<string, string> => {
   const modules = new Map<string, string>();
   for (const { file } of LIBRARY_FILES) {
      const reached = new Set([`${START}${file}`]);
      for (const id of reached) {
         if (modules.has(id)) continue;
         modules.set(id, file);
         for (const next of importsOf(id) ?? []) reached.add(next);
      }
   }
   return modules;
};

/** What the start of a library file says: the exports of each module that are on the list. Pure. */
export const startCode = (modules: Array<{ id: string; names: string[]; leaveOut?: RegExp; only?: RegExp }>): string => {
   let n = 0;
   return modules
      .map(({ id, names, leaveOut, only }) => {
         if (names[0] === '*') return `export * as ${nameOf(n++)} from ${JSON.stringify(id)};`;
         const handed = [...new Set(names)].filter((name) => !leaveOut?.test(name) && (!only || only.test(name))).sort();
         return `export { ${handed.map((name) => `${name} as ${nameOf(n++)}`).join(', ')} } from ${JSON.stringify(id)};`;
      })
      .join('\n');
};

/** An app that uses nothing. */
const NO_APP = `${START}no-app`;

const startsPlugin = (root: string): Plugin => ({
   name: 'library-starts',
   apply: 'build',
   buildStart() {
      // Before index.html is read, so these come first and the order inside them is theirs, not that of our imports.
      for (const { file } of LIBRARY_FILES)
         this.emitFile({ type: 'chunk', id: `${START}${file}`, name: file, preserveSignature: 'allow-extension' });
   },
   resolveId: (id) => (id.startsWith(START) ? id : null),
   async load(start) {
      if (start === NO_APP) return '';
      if (!start.startsWith(START)) return null;
      const exportsOf = async (id: string): Promise<string[]> => {
         const { exports, exportedBindings } = await this.load({ id, resolveDependencies: true });
         const names = (exports ?? []).filter((name) => !name.startsWith('*'));
         for (const [source, bindings] of Object.entries(exportedBindings ?? {})) {
            if (!bindings.includes('*')) continue;
            const from = await this.resolve(source, id);
            if (from && !from.external) names.push(...(await exportsOf(from.id)).filter((name) => name !== 'default'));
         }
         return names;
      };
      const modules: Parameters<typeof startCode>[0] = [];
      for (const [name, list] of Object.entries(LIBRARY_FILES.find(({ file }) => `${START}${file}` === start)!.packages)) {
         let id = `${root}/src/main.tsx`;
         for (const step of name.split(' > ')) {
            const found = step.startsWith('\0') ? { id: step } : await this.resolve(step, id.replace(/^\0|\?.*$/g, ''));
            if (!found) return this.error(`${name}: not found. Is it still installed? See LIBRARY_FILES in scripts/libraryFiles.ts`);
            id = found.id;
         }
         modules.push({ id, names: await exportsOf(id), ...list });
         // An old-style package: also what other old-style packages ask it for (its own file, which Rollup calls "wrapped"), and all of it as one
         // object, for import * as React.
         if (id.includes('?commonjs-es-import'))
            modules.push({ id: id.replace('?commonjs-es-import', '?commonjs-wrapped'), names: ['__require'] }, { id, names: ['*'] });
      }
      return { code: startCode(modules), map: null };
   }
});

type Alone = { code: string; exports: string[] };
type Setup = { mode: string; target: false | string | string[] };
/** The library files as they are when nobody uses them. They name each other by the short name: "./lib-react.js". */
const buildAlone = async (root: string, { mode, target }: Setup): Promise<Map<string, Alone>> => {
   const { build } = await import('vite');
   let modules: Map<string, string> | null = null;
   const out = await build({
      root,
      mode,
      configFile: false,
      publicDir: false,
      logLevel: 'error',
      plugins: [startsPlugin(root)],
      build: {
         target,
         write: false,
         rollupOptions: {
            input: NO_APP,
            output: {
               onlyExplicitManualChunks: true,
               manualChunks: (id, { getModuleInfo }) => (modules ??= libraryModules((of) => getModuleInfo(of)?.importedIds)).get(id),
               chunkFileNames: '[name].js',
               entryFileNames: '[name].js'
            }
         }
      }
   });
   const files = new Map<string, Alone>();
   for (const file of (Array.isArray(out) ? out : [out]).flatMap((one) => ('output' in one ? one.output : [])))
      if (file.type === 'chunk') files.set(file.name, file);
   return files;
};

const SHORT = /(["'])\.\/(lib-[a-z]+)\.js\1/g;
/** The text of a library file, naming the other ones as this build does. Null when it asks for a file this build's does not. Pure. */
export const withNamesOf = (text: string, imports: readonly string[]): string | null => {
   let known = true;
   const code = text.replace(SHORT, (_all, quote: string, file: string) => {
      const found = imports.find((name) => name.split('/').pop()!.startsWith(`${file}-`));
      known &&= !!found;
      return `${quote}./${found?.split('/').pop()}${quote}`;
   });
   return known ? code : null;
};

export const libraryFilesPlugin = (root: string): Plugin[] => {
   let setup: Setup = { mode: 'production', target: false };
   let alone: Promise<Map<string, Alone>> | null = null;
   return [
      startsPlugin(root),
      {
         name: 'library-files',
         apply: 'build',
         configResolved(config) {
            setup = { mode: config.mode, target: config.build.target };
         },
         renderChunk: {
            order: 'post', // after it is made small, before it gets its name
            async handler(_code, chunk) {
               if (!LIBRARY_FILES.some(({ file }) => file === chunk.name)) return null;
               const own = (await (alone ??= buildAlone(root, setup))).get(chunk.name);
               const listed = own && !chunk.dynamicImports.length && chunk.exports.every((name) => own.exports.includes(name));
               const code = listed ? withNamesOf(own.code, chunk.imports) : null;
               if (code) return { code, map: null };
               this.warn(`${chunk.name} gets a new name with every release: see scripts/libraryFiles.ts`);
               return null;
            }
         }
      }
   ];
};
