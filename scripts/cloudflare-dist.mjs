// Gets the finished build (dist) ready for Cloudflare, and refuses to go on when the build looks wrong.
// Runs last, after the pages are pre-built. Only the Cloudflare upload uses it (.github/workflows/deploy-website.yml).
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';

import { firstFiles } from './check-first-load.mjs';

// 1. dist/_headers: what Cloudflare sends along with a file it serves by itself. The same as vercel.json says for
//    Vercel under "handle": "hit". Addresses that are not a file get their headers from cloudflare/worker.ts.
const { routes } = JSON.parse(await readFile('vercel.json', 'utf8'));
const everywhere = Object.assign({}, ...routes.filter((r) => r.continue && ['^/.*$', '^/(?!r/).*$'].includes(r.src)).map((r) => r.headers));
if (!everywhere['X-Frame-Options'] || !everywhere['Referrer-Policy'])
   throw new Error('cloudflare-dist: the safety headers are gone from vercel.json');

const DAY = 'public, max-age=86400';
const YEAR = 'public, max-age=31536000, immutable';
// always-headers.json: what Vercel added to every answer by itself.
const always = JSON.parse(await readFile('cloudflare/always-headers.json', 'utf8'));
const lines = ['/*', ...Object.entries({ ...always, ...everywhere }).map(([k, v]) => `  ${k}: ${v}`)];
for (const type of ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'svg', 'ico', 'woff', 'woff2', 'ttf', 'otf'])
   lines.push(`/*.${type}`, `  Cache-Control: ${DAY}`);
// "!" takes the day away again for a picture in /assets: its name changes when it changes.
lines.push(
   '/assets/*',
   '  ! Cache-Control',
   `  Cache-Control: ${YEAR}`,
   // What the next build reads (scripts/keep-earlier-files.mjs): always the live one.
   '/kept-files.json',
   '  Cache-Control: no-store',
   '/manifest.webmanifest',
   '  ! Content-Type',
   '  Content-Type: application/manifest+json'
);
await writeFile('dist/_headers', `${lines.join('\n')}\n`);

// 2. The copies packed for Vercel (scripts/precompress.mjs): Cloudflare packs by itself.
await rm('dist/assets-br', { recursive: true, force: true });

// 3. Is this a whole site? A build without its settings still "works", and would put a dead app in front of everyone.
const page = await readFile('dist/index.html', 'utf8');
const main = /\/assets\/(index-[\w-]+\.js)/.exec(page)?.[1];
if (!main) throw new Error('cloudflare-dist: dist/index.html names no app file');
const files = await readdir('dist/assets');
if (files.length < 300) throw new Error(`cloudflare-dist: only ${files.length} files in dist/assets`);
const database = process.env.VITE_SUPABASE_URL;
if (process.env.CI && !database) throw new Error('cloudflare-dist: VITE_SUPABASE_URL is not set');
// In one of the files everybody loads first: which one is scripts/stableChunks.ts's business.
const firstCode = await Promise.all(firstFiles('dist').scripts.map((file) => readFile(`dist/${file}`, 'utf8')));
if (database && !firstCode.some((code) => code.includes(database)))
   throw new Error('cloudflare-dist: the app was built without its settings');
for (const need of ['landing/index.html', 'sitemap.xml', 'robots.txt', 'sw.js']) await readFile(`dist/${need}`);

// 4. Pages that were not pre-built are still served, by the app itself. Say so loudly, but don't keep the site old for it.
const built = JSON.parse(await readFile('dist/prerender-status.json', 'utf8').catch(() => '{}'));
// No browser at all, or most pages missing = the build machine is broken: stop, the site stays on the version before.
if (process.env.CI && (!built.chromium || (built.ok ?? 0) < (built.routes ?? 1) * 0.8)) {
   throw new Error(
      `cloudflare-dist: only ${built.ok ?? 0} of ${built.routes ?? '?'} pages were pre-built (${built.stage ?? 'did not run'})`
   );
}
if (!built.ok || built.ok < (built.routes ?? 0)) {
   console.log(
      `::warning::Pre-built pages: ${built.ok ?? 0} of ${built.routes ?? '?'} (${built.stage ?? 'did not run'}). Search engines get the others without their text.`
   );
}
console.log(`cloudflare-dist: ready, ${files.length} files in assets, ${built.ok ?? 0} pages pre-built`);
