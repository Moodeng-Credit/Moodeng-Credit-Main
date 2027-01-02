import type { Plugin } from 'vite';

import { libraryModules } from './libraryFiles';

// Which built file each part of the first load goes into. Without this all of it is ONE file, every page's file names that file, and its name changes
// with any change: one changed page gave about 500 of 750 files a new name, and everybody who came back downloaded them all again (2027-01-01).
//
// A file gets a new name when something in it changes, or when a file it names gets a new name. So:
//   lib-…         packages, whole. They change when we update one, and only then (scripts/libraryFiles.ts).
//   app-shared    our own code that pages use too and that loads nothing later: it names no page.
//   app-loaders   the same, for code that does load something later (the wallet, the "funded" window): it names that file.
//   app-more      small parts that most pages use and the start does not (MORE): not in the first load, but one file and not twenty. On a cheap phone
//                 every file costs time of its own. It names the two above it.
//   index         the start of the app and what only the start needs (App.tsx with the address of every page). A new name in nearly every release,
//                 and no other file names it.
//   styles        the first style file: one file, in the order it always had (src/styles/pageStyles.ts).
// Each one names only those above it. That is what keeps "cannot access before initialization" away: it follows from how the groups are made, and
// src/test/stableChunks.test.ts checks it. What only some pages use is in none of these, and stays where it was.

export type ModuleFacts = {
   importedIds: readonly string[];
   dynamicallyImportedIds: readonly string[];
   importers: readonly string[];
   code?: string | null;
};
type Facts = (id: string) => ModuleFacts | null;

const isStyle = (id: string) => /\.(css|scss)(\?|$)/.test(id);
const packageOf = (id: string): string | null => /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(id.replace(/\\/g, '/'))?.[1] ?? null;

/**
 * Imported by the first load, and left out of it by the build: what they use is only shown in development, or is another name of the same folder.
 * Rollup does not say which imports it dropped, so these are named. One that is missing here puts a page's code into the first load, and the size
 * check (scripts/check-first-load.mjs) stops the build.
 */
const LEFT_OUT = [
   '/src/components/verification/VerificationUnsuccessfulModal.tsx', // App.tsx: its preview page, in development only
   '/src/components/LanguageSwitcher/LanguageSwitcher.tsx' // next to LanguageMenu in the same index.ts; pages use it
];
/** What app-more starts from: with everything of ours these need that is not in the first load. They were in it until 2027-01-02. */
export const MORE = [
   '/src/views/indonesia/ui.tsx',
   '/src/hooks/useFriendReferrals.ts',
   '/src/components/waiting/MoodengFilm.tsx',
   '/src/components/waiting/films.ts',
   '/src/components/waiting/moreFilms.ts',
   '/src/components/MenuGuide.tsx',
   '/src/components/UserAvatar.tsx',
   '/src/config/externalLinks.ts',
   '/src/lib/otpErrors.ts',
   '/src/lib/spinWheel.ts'
];
const isLeftOut = (id: string) => LEFT_OUT.some((file) => id.replace(/\\/g, '/').endsWith(file));

const ICONS = /\/lucide-react\/dist\/esm\/(.+)$/;
/** The icon files these modules show, and the few lines every icon needs. lucide's own list names all 1,600: only the named ones are taken. */
const iconsOf = (users: Iterable<string>, all: Iterable<string>, facts: Facts): string[] => {
   const files = [...all].filter((id) => ICONS.test(id) && !id.startsWith('\0'));
   const list = files.find((id) => id.endsWith('/esm/lucide-react.js'));
   if (!list) return [];
   const wanted = new Set<string>();
   for (const id of users)
      for (const m of (facts(id)?.code ?? '').matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g))
         for (const name of m[1].split(',')) wanted.add(name.trim().split(/\s+as\s+/)[0]);
   const paths = new Set<string>();
   for (const m of (facts(list)?.code ?? '').matchAll(/export\s*\{([^}]*)\}\s*from\s*["']\.\/(icons\/[^"']+)["']/g))
      if (
         m[1].split(',').some((name) =>
            wanted.has(
               name
                  .trim()
                  .split(/\s+as\s+/)
                  .pop()!
            )
         )
      )
         paths.add(m[2]);
   return files.filter((id) => {
      const file = ICONS.exec(id)![1];
      return file.startsWith('icons/') ? paths.has(file) : id !== list;
   });
};

/** Module → its file: the packages, and what of our own code in the first load does not stay with the start of the app. Pure. */
export const firstLoadGroups = (start: string, facts: Facts, all: Iterable<string> = []): Map<string, string> => {
   const first = new Set([start]);
   for (const id of first) for (const next of facts(id)?.importedIds ?? []) if (!isLeftOut(next)) first.add(next);
   const isOurs = (id: string) => first.has(id) && !packageOf(id) && !id.startsWith('\0') && !isStyle(id);

   // Used by something outside the first load, directly or through another.
   const shared = new Set([...first].filter((id) => isOurs(id) && facts(id)?.importers.some((by) => !first.has(by))));
   for (const id of shared) for (const next of facts(id)?.importedIds ?? []) if (isOurs(next)) shared.add(next);
   // Loads something later, or needs code that does.
   const loaders = new Set([...first].filter((id) => isOurs(id) && facts(id)?.dynamicallyImportedIds.length));
   for (const id of loaders) for (const by of facts(id)?.importers ?? []) if (isOurs(by)) loaders.add(by);

   const groups = libraryModules((id) => facts(id)?.importedIds);
   for (const id of first) {
      const group = isStyle(id) ? 'styles' : shared.has(id) ? (loaders.has(id) ? 'app-loaders' : 'app-shared') : null;
      if (group) groups.set(id, group);
   }
   // Most pages use these: one file.
   const more = new Set([...all].filter((id) => MORE.some((file) => id.replace(/\\/g, '/').endsWith(file)) && !first.has(id)));
   for (const id of more)
      for (const next of facts(id)?.importedIds ?? []) if (!first.has(next) && !packageOf(next) && !next.startsWith('\0') && !isStyle(next)) more.add(next);
   for (const id of more) groups.set(id, 'app-more');
   // Else an icon the start shows lands in the start file, and every page that shows it too would name that file.
   for (const id of iconsOf([...first].filter(isOurs), first, facts)) groups.set(id, 'app-shared');
   return groups;
};

type GraphApi = { getModuleInfo: (id: string) => (ModuleFacts & { isEntry?: boolean }) | null; getModuleIds: () => Iterable<string> };
/** Rollup's output.manualChunks. */
export const stableChunks = () => {
   let groups: Map<string, string> | null = null;
   return (id: string, { getModuleInfo, getModuleIds }: GraphApi): string | undefined => {
      if (!groups) {
         const start = [...getModuleIds()].find((module) => getModuleInfo(module)?.isEntry && module.endsWith('.html'));
         groups = start ? firstLoadGroups(start, getModuleInfo, [...getModuleIds()]) : libraryModules((module) => getModuleInfo(module)?.importedIds);
      }
      return groups.get(id);
   };
};

// ── The translations ──────────────────────────────────────────────────────────────────────────────────────────────────
// Every page uses useLocalization, and behind it is the code that fetches the words of the chosen language. So that code named the dictionaries, and
// one new Filipino sentence gave every page a new name: one release in four. Now it asks index.html for the address (window.__moodengWords), and a
// changed sentence changes that dictionary and index.html. Only in the build: the code, the tests and the dev server are as they were.

/** The one file that loads them, and how each is written there. */
export const WORDS_LOADER = 'src/i18n/coverage/index.ts';
const WORDS_IMPORT = /import\('@\/i18n\/coverage\/(\w+)'\)/g;

/** The loader with addresses from the page, and the languages it had. Pure. */
export const withWordsFromPage = (code: string): { code: string; languages: string[] } => {
   const languages = [...code.matchAll(WORDS_IMPORT)].map((m) => m[1]);
   return {
      code: code.replace(WORDS_IMPORT, (_all, language: string) => `import(/* @vite-ignore */ window.__moodengWords.${language})`),
      languages
   };
};

export const wordsApartPlugin = (root: string): Plugin => {
   const files = new Map<string, string>();
   return {
      name: 'words-apart',
      apply: 'build',
      enforce: 'pre',
      transform(code, id) {
         if (!id.replace(/\\/g, '/').endsWith(`/${WORDS_LOADER}`)) return null;
         const out = withWordsFromPage(code);
         if (!out.languages.length) this.error(`${WORDS_LOADER} no longer loads its dictionaries the way scripts/stableChunks.ts expects`);
         for (const language of out.languages) {
            files.set(
               language,
               this.emitFile({
                  type: 'chunk',
                  id: `${root}/src/i18n/coverage/${language}.ts`,
                  name: `words-${language}`,
                  preserveSignature: 'strict'
               })
            );
         }
         return { code: out.code, map: null };
      },
      generateBundle() {
         for (const [language, ref] of files) files.set(language, this.getFileName(ref));
      },
      transformIndexHtml: {
         order: 'post',
         handler(html, ctx) {
            if (!ctx.bundle || !files.size) return html;
            const addresses = Object.fromEntries([...files].map(([language, file]) => [language, `/${file}`]));
            return {
               html,
               tags: [{ tag: 'script', children: `window.__moodengWords=${JSON.stringify(addresses)}`, injectTo: 'head' }]
            };
         }
      }
   };
};
