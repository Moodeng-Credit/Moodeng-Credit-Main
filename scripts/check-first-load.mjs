#!/usr/bin/env node
// Everybody waits for the first script and the first style file before they see anything: on a cheap phone every 100 KB is about half a second.
// This stops the build check when one of them grows past its budget. Run it after a build:
//
//   pnpm exec vite build && node scripts/check-first-load.mjs          (or: node scripts/check-first-load.mjs <dist folder>)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

/** KB as they travel (gzip). A little above what they were when last made smaller: 2027-01-01. */
export const BUDGET = { script: 360, style: 120 };

const gz = (file) => gzipSync(readFileSync(file), { level: 9 }).length / 1000;

/** The files index.html asks for, and those the script needs before it can start. */
export const firstFiles = (dist) => {
   const html = readFileSync(path.join(dist, 'index.html'), 'utf8');
   const start = /<script[^>]*type="module"[^>]*src="\/(assets\/[^"]+\.js)"/.exec(html)?.[1];
   if (!start) throw new Error('index.html has no first script');
   const scripts = new Set([start]);
   for (const file of scripts)
      for (const m of readFileSync(path.join(dist, file), 'utf8').matchAll(
         /(?:^|[;}\n])import(?:[^'"()]*?from)?\s*["']\.\/([^"']+\.js)["']/g
      ))
         scripts.add(`assets/${m[1]}`);
   const styles = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="\/(assets\/[^"]+\.css)"/g)].map((m) => m[1]);
   return { scripts: [...scripts], styles };
};

/**
 * What keeps the files of the first load the same from release to release (scripts/stableChunks.ts), on the built files. Every line is one thing wrong.
 */
export const wrongTies = (dist) => {
   const wrong = [];
   const { scripts } = firstFiles(dist);
   const named = (file) =>
      scripts.filter((other) => other !== file && readFileSync(path.join(dist, file), 'utf8').includes(`"./${path.basename(other)}"`));
   const start = scripts[0];
   for (const file of readdirSync(path.join(dist, 'assets')))
      if (
         file.endsWith('.js') &&
         `assets/${file}` !== start &&
         readFileSync(path.join(dist, 'assets', file), 'utf8').includes(path.basename(start))
      )
         wrong.push(
            `${file} names the start file ${path.basename(start)}: it gets a new name in every release, and so does everything that names it`
         );
   // Two files that need each other: one of them runs before the other is ready.
   const needs = new Map(scripts.map((file) => [file, named(file)]));
   const walk = (file, way) => {
      if (way.includes(file)) wrong.push(`a circle: ${[...way.slice(way.indexOf(file)), file].map((f) => path.basename(f)).join(' > ')}`);
      else for (const next of needs.get(file)) walk(next, [...way, file]);
   };
   for (const file of scripts) walk(file, []);
   return [...new Set(wrong)];
};

/** What a library file hands out that is not on its list: those names start with $ (scripts/libraryFiles.ts). */
export const strangeExports = (code) =>
   [...code.matchAll(/export\s*\{([^}]*)\}/g)]
      .flatMap((m) => m[1].split(','))
      .map((one) =>
         one
            .trim()
            .split(/\s+as\s+/)
            .pop()
      )
      .filter((name) => name && !name.startsWith('$'));

/** The library files that will have a new name after every release. Every line is one of them. */
export const unsteadyLibraries = (dist) =>
   firstFiles(dist)
      .scripts.filter((file) => path.basename(file).startsWith('lib-'))
      .filter((file) => strangeExports(readFileSync(path.join(dist, file), 'utf8')).length)
      .map(
         (file) =>
            `${path.basename(file)} is asked for something that is not on its list, so it gets a new name with every release, and every page with it`
      );

export const measure = (dist) => {
   const { scripts, styles } = firstFiles(dist);
   const sum = (files) => files.reduce((n, file) => n + gz(path.join(dist, file)), 0);
   return { script: sum(scripts), style: sum(styles), scripts, styles };
};

const WHAT = {
   script: `Something is now loaded for everybody that only some pages need. See what:
     node scripts/first-load.mjs                       the biggest parts of the first script
     node scripts/first-load.mjs --why <file or package>    who brings it in
   Then load it with its page or when it opens: lazyPage (src/lib/lazyPage.tsx), or walletPage for anything with a wallet (src/lib/walletPage.tsx).`,
   style: `A page's styles were probably added for everybody. Import a new stylesheet in its own page, with class names of its own
   (src/test/routeSplit.test.ts, OWN_FILE), not in src/styles/pageStyles.ts.`
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
   const dist = path.resolve(process.argv[2] ?? 'dist');
   if (!existsSync(path.join(dist, 'index.html'))) {
      console.error(`No build in ${dist}. Run: pnpm exec vite build`);
      process.exit(2);
   }
   const now = measure(dist);
   let failed = false;
   for (const kind of ['script', 'style']) {
      const over = now[kind] > BUDGET[kind];
      failed ||= over;
      console.log(
         `${over ? '✗' : '✓'} first ${kind}: ${now[kind].toFixed(1)} KB compressed, budget ${BUDGET[kind]} KB (${now[`${kind}s`].join(', ')})`
      );
      if (over)
         console.error(
            `\n   The first ${kind} is ${(now[kind] - BUDGET[kind]).toFixed(1)} KB over its budget: every page opens later for everyone.\n   ${WHAT[kind]}\n   Only when it is really needed before the first screen: raise BUDGET in scripts/check-first-load.mjs, and say why in the pull request.\n`
         );
   }
   const ties = wrongTies(dist);
   for (const line of ties) console.error(`✗ ${line}`);
   if (ties.length) console.error('   See scripts/stableChunks.ts: which file each part of the first load goes into.');
   else console.log('✓ no file names the start file, and no two of the first files need each other');
   const unsteady = unsteadyLibraries(dist);
   for (const line of unsteady) console.error(`✗ ${line}`);
   if (unsteady.length)
      console.error(
         '   Something new uses a part of a package that we leave out. Take it off "leaveOut" (or add it to "only") in scripts/libraryFiles.ts.'
      );
   else console.log('✓ the library files hand out only what is on their lists');
   process.exit(failed || ties.length || unsteady.length ? 1 : 0);
}
