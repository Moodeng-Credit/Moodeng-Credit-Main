#!/usr/bin/env node
// Everybody waits for the first script and the first style file before they see anything: on a cheap phone every 100 KB is about half a second.
// This stops the build check when one of them grows past its budget. Run it after a build:
//
//   pnpm exec vite build && node scripts/check-first-load.mjs          (or: node scripts/check-first-load.mjs <dist folder>)
import { existsSync, readFileSync } from 'node:fs';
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
   process.exit(failed ? 1 : 0);
}
