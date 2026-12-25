/**
 * TEMPORARY: checks the built and prerendered site on GitHub while the branch seo-content-overhaul is open. Removed
 * before the merge, together with workflows/seo-check.yml.
 *
 *   node .github/seo-check.mjs [distDir] [--static]     --static: only the checks that need no browser
 *
 * It serves dist/ the way vercel.json does, then checks three things: the HTML of every public page, the sitemap and
 * the feed, and what a reader on a slow phone sees while the app starts (the text must never go away once it is
 * there). Screenshots go to seo-check-shots/.
 */
/* global console, document, fetch, getComputedStyle, localStorage, location, performance, PerformanceObserver, process, requestAnimationFrame, setInterval, setTimeout, URL, window */
import { JSDOM, VirtualConsole } from 'jsdom';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

import {
   CONTENT_GUIDES,
   CONTENT_POSTS,
   FEED_ITEMS,
   PRERENDER_ROUTES,
   SITEMAP_ENTRIES,
   SITEMAP_EXCLUDED_ROUTES,
   STATIC_LANDING_PAGES
} from '../scripts/seo-routes.mjs';

const args = process.argv.slice(2);
const STATIC_ONLY = args.includes('--static');
const DIST = resolve(args.find((arg) => !arg.startsWith('--')) ?? 'dist');
const SHOTS = 'seo-check-shots';
const ORIGIN = 'https://moodeng.app';
const LEARN_MORE = ['/the-loan', '/payday-gap', '/safe', '/credit-record', '/funded', '/stories', '/loan-app-check', '/sideline'];
const FEED_LIMIT = 40; // as in scripts/build-sitemap.mjs
const startedAt = Date.now();

// Pages whose missing h1 is older than this branch and not ours to fix here: printed, but they do not fail the check.
const KNOWN_WITHOUT_H1 = ['/benefits'];

const problems = [];
const fail = (where, what) => {
   problems.push(`${where}: ${what}`);
};

// --- The site, served as vercel.json says -----------------------------------------------------------------------

const MIME = {
   '.html': 'text/html; charset=utf-8',
   '.js': 'text/javascript; charset=utf-8',
   '.css': 'text/css; charset=utf-8',
   '.json': 'application/json; charset=utf-8',
   '.webmanifest': 'application/manifest+json',
   '.xml': 'application/xml; charset=utf-8',
   '.txt': 'text/plain; charset=utf-8',
   '.svg': 'image/svg+xml',
   '.png': 'image/png',
   '.jpg': 'image/jpeg',
   '.jpeg': 'image/jpeg',
   '.webp': 'image/webp',
   '.avif': 'image/avif',
   '.ico': 'image/x-icon',
   '.woff': 'font/woff',
   '.woff2': 'font/woff2',
   '.wasm': 'application/wasm'
};
const { routes: vercelRoutes } = JSON.parse(readFileSync('vercel.json', 'utf8'));

function fileAt(path) {
   for (const file of [join(DIST, path), join(DIST, path, 'index.html')]) {
      if (file.startsWith(DIST) && existsSync(file) && statSync(file).isFile()) return file;
   }
   return undefined;
}

/** The file Vercel would answer with. A rule whose file does not exist is passed over, as on the live site. */
function resolvePath(path) {
   for (const route of vercelRoutes) {
      if (route.handle === 'filesystem') {
         const file = fileAt(path);
         if (file) return { status: 200, file };
      }
      if (route.handle === 'hit') break;
      if (!route.src || route.continue) continue;
      const match = new RegExp(route.src).exec(path);
      if (!match) continue;
      if (route.status) return { status: route.status };
      const dest = (route.dest ?? '').replace(/\$(\d)/g, (_, group) => match[Number(group)] ?? '');
      const file = dest.startsWith('/') ? fileAt(dest) : undefined;
      if (file) return { status: 200, file };
   }
   return { status: 404 };
}

const packed = new Map();
function serve(req, res) {
   try {
      const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const { status, file } = resolvePath(path);
      if (!file) {
         res.writeHead(status).end();
         return;
      }
      const type = MIME[extname(file)] ?? 'application/octet-stream';
      const headers = { 'Content-Type': type, 'Cache-Control': path.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache' };
      if (!packed.has(file)) {
         const body = readFileSync(file);
         packed.set(file, /^text|json|xml|wasm/.test(type) ? { zip: true, body: gzipSync(body) } : { zip: false, body });
      }
      const { zip, body } = packed.get(file);
      res.writeHead(status, zip ? { ...headers, 'Content-Encoding': 'gzip' } : headers).end(body);
   } catch (err) {
      res.writeHead(500).end(String(err));
   }
}

const server = createServer(serve);
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const BASE = `http://127.0.0.1:${server.address().port}`;
const getText = async (path) => {
   const response = await fetch(BASE + path);
   return { status: response.status, body: await response.text() };
};

// --- 1. The HTML of every page ----------------------------------------------------------------------------------

// Reads the HTML without running anything. (The quiet console: jsdom reports every CSS rule it does not know.)
const parse = (html) => new JSDOM(html, { virtualConsole: new VirtualConsole() }).window;

const articlePaths = new Set([...CONTENT_GUIDES, ...CONTENT_POSTS].map((article) => article.path));

function checkJsonLd(route, document) {
   const parsed = [];
   for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
         const data = JSON.parse(script.textContent);
         for (const item of [data].flat()) {
            if (item['@context'] !== 'https://schema.org') fail(route, 'JSON-LD without "@context": "https://schema.org"');
            parsed.push(...(item['@graph'] ?? [item]));
         }
      } catch (err) {
         fail(route, `JSON-LD is not valid JSON (${err.message})`);
      }
   }
   if (parsed.length === 0) fail(route, 'no JSON-LD');
   if (parsed.some((item) => !item['@type'])) fail(route, 'a JSON-LD item without @type');
   return parsed;
}

const canonicalOf = (document) => [...document.querySelectorAll('link[rel="canonical"]')].map((link) => link.getAttribute('href'));

async function checkPage(route) {
   const { status, body } = await getText(route);
   if (status !== 200) return fail(route, `answers ${status}`);
   const { document } = parse(body);
   const copy = document.querySelector('#static-page');
   if (!copy) return fail(route, 'no snapshot was written: the empty app shell is served');

   const h1 = document.querySelectorAll('h1').length;
   if (h1 === 0 && KNOWN_WITHOUT_H1.includes(route)) console.log(`KNOWN, STILL TO FIX: ${route} has no h1`);
   else if (h1 !== 1) fail(route, `${h1} h1 headings instead of 1`);
   const canonical = canonicalOf(document);
   if (SITEMAP_EXCLUDED_ROUTES.includes(route)) {
      // Left out of the sitemap because it names another page as the real one.
      if (canonical.length !== 1 || canonical[0] === ORIGIN + route) fail(route, `canonical should name another page, is ${canonical}`);
   } else if (canonical.length !== 1 || canonical[0] !== ORIGIN + route) {
      fail(route, `canonical is ${canonical.join(', ') || 'missing'}, should be ${ORIGIN + route}`);
   }
   const descriptions = [...document.querySelectorAll('meta[name="description"]')].map((meta) => meta.content.trim());
   if (descriptions.length !== 1 || !descriptions[0]) fail(route, `${descriptions.length} descriptions, or an empty one`);
   if ([...document.querySelectorAll('meta[name="robots"]')].some((meta) => /noindex/i.test(meta.content))) fail(route, 'noindex');

   const root = document.querySelector('#root');
   if (!root || root.childNodes.length > 0) fail(route, '#root is missing or not empty: the text would be there twice');
   if (![...document.scripts].some((script) => script.textContent.includes("getElementById('static-page')"))) {
      fail(route, 'the script that removes the static copy is missing');
   }
   const foreign = [...document.querySelectorAll('script[src]')].map((s) => s.getAttribute('src')).filter((src) => !src.startsWith('/'));
   if (foreign.length) fail(route, `scripts of other sites baked into the snapshot: ${foreign.join(', ')}`);
   const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
   const repeated = [...new Set(ids.filter((id, position) => ids.indexOf(id) !== position))];
   if (repeated.length) fail(route, `ids used twice: ${repeated.join(', ')}`);

   const jsonLd = checkJsonLd(route, document);
   if (articlePaths.has(route)) {
      const length = descriptions[0]?.length ?? 0;
      if (length < 110 || length > 160) fail(route, `description has ${length} characters, should be 110 to 160`);
      const articles = jsonLd.filter((item) => ['Article', 'BlogPosting'].includes(item['@type']));
      if (articles.length !== 1 || articles[0].url !== ORIGIN + route) fail(route, 'needs one Article or BlogPosting with its own address');
      const text = document.querySelector('h1')?.closest('article');
      if (!text?.hasAttribute('data-i18n-skip') || text.getAttribute('lang') !== 'en') {
         fail(route, 'the article is not marked data-i18n-skip and lang="en"');
      }
      if ([...copy.querySelectorAll('nav.mc-breadcrumb, .mc-closing, header.sticky')].some((el) => el.closest('[data-i18n-skip]'))) {
         fail(route, 'navigation is marked data-i18n-skip: it would not be translated');
      }
   }
   return { route, title: document.title.trim(), canonical: canonical[0] };
}

async function checkAllPages() {
   const pages = (await Promise.all(PRERENDER_ROUTES.map(checkPage))).filter(Boolean);
   const byTitle = new Map();
   for (const page of pages) {
      if (!page.title) fail(page.route, 'no title');
      const same = byTitle.get(page.title);
      // Two addresses of one page (same canonical) share their title.
      if (same && same.canonical !== page.canonical) fail(page.route, `same title as ${same.route}: "${page.title}"`);
      if (!same) byTitle.set(page.title, page);
   }
   for (const path of STATIC_LANDING_PAGES) {
      const { status, body } = await getText(path);
      const { document } = parse(body);
      const canonical = canonicalOf(document);
      if (status !== 200 || canonical.length !== 1 || canonical[0] !== ORIGIN + path) {
         fail(path, `landing page answers ${status}, canonical ${canonical}`);
      }
      if (!document.title.trim()) fail(path, 'no title');
   }
   console.log(
      `pages: ${pages.length} of ${PRERENDER_ROUTES.length} prerendered routes and ${STATIC_LANDING_PAGES.length} landing pages read`
   );
}

// --- 2. Sitemap, feed, robots.txt, prerender report -------------------------------------------------------------

async function readXml(path) {
   const { status, body } = await getText(path);
   if (status !== 200) return fail(path, `answers ${status}`);
   try {
      return new JSDOM(body, { contentType: 'application/xml' }).window.document;
   } catch (err) {
      return fail(path, `not valid XML (${err.message})`);
   }
}

const difference = (a, b) => a.filter((item) => !b.includes(item));

async function checkFeeds() {
   const sitemap = await readXml('/sitemap.xml');
   if (sitemap) {
      const listed = [...sitemap.querySelectorAll('url > loc')].map((loc) => loc.textContent);
      const wanted = SITEMAP_ENTRIES.map((entry) => ORIGIN + entry.path);
      const missing = difference(wanted, listed);
      const extra = difference(listed, wanted);
      if (missing.length) fail('/sitemap.xml', `missing ${missing.join(', ')}`);
      if (extra.length) fail('/sitemap.xml', `should not list ${extra.join(', ')}`);
      if (new Set(listed).size !== listed.length) fail('/sitemap.xml', 'lists an address twice');
      const learnMore = difference(
         LEARN_MORE.map((path) => ORIGIN + path),
         listed
      );
      if (learnMore.length) fail('/sitemap.xml', `landing pages missing: ${learnMore.join(', ')}`);
      if (listed.includes(`${ORIGIN}/your-record`)) fail('/sitemap.xml', 'lists /your-record (its canonical is /credit-record)');
      const badDates = [...sitemap.querySelectorAll('lastmod')]
         .map((el) => el.textContent)
         .filter((date) => !/^\d{4}-\d\d-\d\d$/.test(date));
      if (badDates.length) fail('/sitemap.xml', `dates not written as YYYY-MM-DD: ${badDates.join(', ')}`);
      console.log(`sitemap: ${listed.length} addresses`);
   }
   const rss = await readXml('/rss.xml');
   if (rss) {
      const links = [...rss.querySelectorAll('item > link')].map((link) => link.textContent);
      const wanted = FEED_ITEMS.slice(0, FEED_LIMIT).map((item) => ORIGIN + item.path);
      if (links.join() !== wanted.join())
         fail('/rss.xml', `should list the ${wanted.length} newest articles in order, lists ${links.length}`);
      for (const item of rss.querySelectorAll('item')) {
         const empty = ['title', 'link', 'guid', 'pubDate', 'description'].filter((tag) => !item.querySelector(tag)?.textContent.trim());
         if (empty.length) fail('/rss.xml', `an item without ${empty.join(', ')}: ${item.textContent.trim().slice(0, 60)}`);
      }
      console.log(`feed: ${links.length} items`);
   }
   const robots = (await getText('/robots.txt')).body;
   const blocked = [...robots.matchAll(/^Disallow: *(\S+)/gm)].map((match) => match[1]);
   const shut = [...SITEMAP_ENTRIES.map((entry) => entry.path), '/sign-in'].filter((path) => blocked.some((rule) => path.startsWith(rule)));
   if (shut.length) fail('/robots.txt', `blocks ${shut.join(', ')}`);
   if (!robots.includes(`Sitemap: ${ORIGIN}/sitemap.xml`)) fail('/robots.txt', 'no Sitemap line');

   const status = JSON.parse((await getText('/prerender-status.json')).body);
   console.log('prerender:', JSON.stringify(status));
   if (status.stage !== 'done' || status.failed !== 0) fail('prerender', JSON.stringify(status));
}

/**
 * The articles are in the files of the /learn and /blogs pages only. Follows what every visitor's browser loads at the
 * start (the scripts of index.html and all they import directly) and looks for the articles' own words in it.
 */
async function checkStartFiles() {
   const assets = join(DIST, 'assets');
   const codeOf = (name) => readFileSync(join(assets, name), 'utf8');
   const { entriesOf, importsOf } = await import('../scripts/check-bundle-no-tiers.mjs');
   const queue = entriesOf(readFileSync(join(DIST, 'index.html'), 'utf8'));
   const loaded = new Set();
   while (queue.length) {
      const name = queue.pop();
      if (loaded.has(name) || !existsSync(join(assets, name))) continue;
      loaded.add(name);
      queue.push(...importsOf(codeOf(name)).static);
   }
   if (!loaded.size) return fail('start-up files', 'none found: nothing was checked');
   // Slugs: plain letters and hyphens, so the build writes them as they are.
   const slugs = [...CONTENT_GUIDES, ...CONTENT_POSTS].map((article) => article.slug).filter((slug) => slug.length > 20);
   const holds = (name) => slugs.filter((slug) => codeOf(name).includes(slug)).length;
   const others = readdirSync(assets).filter((name) => name.endsWith('.js') && !loaded.has(name));
   if (![...loaded, ...others].some((name) => holds(name) > slugs.length / 2))
      fail('start-up files', 'the articles were found in no file: this check is blind');
   // A page may link to an article or two; more than that is the articles themselves.
   const heavy = [...loaded].filter((name) => holds(name) > 5);
   if (heavy.length) fail('start-up files', `${heavy.join(', ')} holds the articles: every visitor would download them`);
   const size = [...loaded].reduce((sum, name) => sum + gzipSync(codeOf(name)).length, 0);
   console.log(`start-up: ${loaded.size} files, ${Math.round(size / 1024)} KB zipped, ${heavy.length} with articles in them`);
}

// --- 3. What a reader sees while the app starts -----------------------------------------------------------------

/**
 * Runs in the page from the very start. Looks at the page every 100 ms, and also in every frame in which the static
 * copy or #root has come, gone or been filled, so that no blank frame falls between two looks.
 */
function watchPage() {
   const looks = [];
   window.__looks = looks;
   window.__shift = 0;
   new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__shift += entry.value;
   }).observe({ type: 'layout-shift', buffered: true });
   const look = () => {
      if (!document.body) return;
      const headings = [...document.querySelectorAll('h1')];
      const shown = headings.filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
      looks.push({
         at: Math.round(performance.now()),
         text: document.body.innerText.trim().length,
         headings: headings.length,
         shown: shown.length,
         top: shown[0] ? Math.round(shown[0].getBoundingClientRect().top + window.scrollY) : null,
         color: shown[0] ? getComputedStyle(shown[0]).color : null,
         paper: getComputedStyle(document.body).backgroundColor,
         dark: document.documentElement.classList.contains('dark'),
         copy: Boolean(document.getElementById('static-page')),
         app: Boolean(document.getElementById('root')?.childElementCount),
         y: Math.round(window.scrollY)
      });
   };
   setInterval(look, 100);
   let before = '';
   const everyFrame = () => {
      const root = document.getElementById('root');
      const now = [Boolean(document.getElementById('static-page')), root?.childElementCount, Boolean(root?.querySelector('h1'))].join();
      if (now !== before) look();
      before = now;
      requestAnimationFrame(everyFrame);
   };
   requestAnimationFrame(everyFrame);
}

const appIsUp = () => {
   // The first asks come before the page has arrived: no #root yet.
   const root = document.getElementById('root');
   return Boolean(root) && !document.getElementById('static-page') && !root.querySelector('.loading') && Boolean(root.querySelector('h1'));
};
const hasPainted = () => performance.getEntriesByName('first-contentful-paint').length > 0;

const timings = [];
const addTiming = (row) => timings.push(row);
const seconds = (ms) => (ms === undefined ? '-' : (ms / 1000).toFixed(1));

/** Opens a page on a slow phone and judges every look taken while the app started. */
async function checkStart(kit, route, { dark = false, scrollTo = 0 } = {}) {
   const name = `${route}${dark ? ' (dark)' : ''}${scrollTo ? ' (scrolled)' : ''}`;
   const context = await kit.browser.newContext({ ...kit.phone });
   try {
      const page = await context.newPage();
      const session = await context.newCDPSession(page);
      await session.send('Network.enable');
      await session.send('Network.emulateNetworkConditions', {
         offline: false,
         latency: 150,
         downloadThroughput: (1.6 * 1024 * 1024) / 8,
         uploadThroughput: (750 * 1024) / 8
      });
      await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      if (dark) await page.addInitScript(() => localStorage.setItem('moodeng-theme-mode', 'dark'));
      await page.addInitScript(watchPage);
      // 'commit': the later events wait for the app's file, and the reading starts long before that.
      await page.goto(BASE + route, { waitUntil: 'commit' });
      if (scrollTo) {
         await page.waitForFunction(hasPainted, null, { timeout: 60000 });
         const early = await page.evaluate((top) => {
            window.scrollTo(0, top);
            return !document.getElementById('root').childElementCount;
         }, scrollTo);
         if (!early) fail(name, 'the app had started before the test could scroll: nothing was tested');
      }
      const up = await page.waitForFunction(appIsUp, null, { timeout: 90000 }).then(
         () => true,
         () => false
      );
      await page.waitForTimeout(1200);
      const { looks, shift, paint } = await page.evaluate(() => ({
         looks: window.__looks,
         shift: window.__shift,
         paint: performance.getEntriesByName('first-contentful-paint')[0]?.startTime
      }));
      const last = looks.at(-1);
      const first = looks.find((look) => look.text >= 200);
      if (!first) return fail(name, 'no text ever appeared');
      const after = looks.slice(looks.indexOf(first));
      // The whole text of the static copy (the first look may have come while the page was still arriving), and the
      // least there was at any time after that.
      const full = after.reduce((most, look) => (look.copy && look.text > most.text ? look : most), first);
      const least = after.slice(after.indexOf(full)).reduce((low, look) => (look.text < low.text ? look : low), full);
      const swapAt = after.findIndex((look) => !look.copy);
      const swap = swapAt > 0 ? { before: after[swapAt - 1], after: after[swapAt] } : undefined;
      addTiming({
         page: name,
         'first paint s': seconds(paint),
         'app starts s': seconds(looks.find((look) => look.app)?.at),
         'app page s': seconds(swap?.after.at),
         'text at first': full.text,
         'text least': least.text,
         'text end': last.text,
         looks: looks.length,
         'layout shift': shift.toFixed(3)
      });
      if (!up) fail(name, 'after 90 s the app had not taken over the page');
      if (!first.copy) fail(name, 'the first text did not come from the static copy');
      if (least.text < full.text * 0.5) {
         fail(name, `the text went away: ${full.text} characters at ${full.at} ms, ${least.text} at ${least.at} ms`);
      }
      const double = after.slice(after.indexOf(full)).find((look) => look.shown !== 1);
      if (double) fail(name, `${double.shown} visible h1 at ${double.at} ms`);
      if (last.headings !== 1) fail(name, `ends with ${last.headings} h1 headings`);
      if (last.copy) fail(name, 'the static copy is still there at the end');
      if (swap && Math.abs(swap.before.top - swap.after.top) > 4) {
         fail(name, `the page jumped when the app took over: h1 at ${swap.before.top}px, then ${swap.after.top}px`);
      }
      if (swap && swap.before.color !== swap.after.color) {
         fail(name, `the h1 changed colour when the app took over: ${swap.before.color}, then ${swap.after.color}`);
      }
      if (dark) {
         // Before the first paint the stylesheet may still be on its way: nobody sees that.
         const light = after.find((look) => look.at >= (paint ?? 0) && (!look.dark || look.paper !== last.paper));
         if (light) fail(name, `not dark at ${light.at} ms (background ${light.paper}, at the end ${last.paper})`);
      }
      if (scrollTo && Math.abs(last.y - scrollTo) > 4) fail(name, `the reader was at ${scrollTo}px and ended at ${last.y}px`);
   } finally {
      await context.close();
   }
}

const describePage = () => ({
   url: location.pathname,
   text: document.body.innerText.trim().length,
   headline: document.querySelector('h1')?.innerText ?? '',
   headings: document.querySelectorAll('h1').length,
   shown: [...document.querySelectorAll('h1')].filter((el) => el.checkVisibility({ visibilityProperty: true })).length,
   copy: Boolean(document.getElementById('static-page')),
   seo: document.querySelectorAll('script[data-page-seo]').length
});

/** The app's file does not load: the page stays readable and its links work. */
async function checkWithoutApp(kit) {
   const name = '/learn (app file fails)';
   const context = await kit.browser.newContext({ ...kit.phone });
   try {
      const page = await context.newPage();
      await page.route('**/assets/*.js', (route) => route.abort());
      await page.goto(`${BASE}/learn`, { waitUntil: 'commit' });
      await page.waitForTimeout(4000);
      const seen = await page.evaluate(describePage);
      if (!seen.copy || seen.shown !== 1 || seen.text < 200) fail(name, `not readable: ${JSON.stringify(seen)}`);
      await page.locator('#static-page main a[href^="/learn/"]').first().click();
      await page.waitForURL(/\/learn\/./, { waitUntil: 'commit' });
      await page.waitForSelector('h1');
      const next = await page.evaluate(describePage);
      if (next.shown !== 1 || next.headline === seen.headline) fail(name, `its links do not work: ${JSON.stringify(next)}`);
   } finally {
      await context.close();
   }
}

/** The app starts but the file of this page does not load: the text stays, past the hand-off's 15 seconds. */
async function checkWithoutPageFile(kit, route) {
   const name = `${route} (page file fails)`;
   const shell = readFileSync(join(DIST, 'index.html'), 'utf8');
   const started = new Set([...shell.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((match) => match[1]));
   const context = await kit.browser.newContext({ ...kit.phone });
   try {
      const page = await context.newPage();
      await page.route('**/assets/*.js', (request) =>
         started.has(new URL(request.request().url()).pathname) ? request.continue() : request.abort()
      );
      await page.goto(BASE + route, { waitUntil: 'commit' });
      await page.waitForTimeout(24000);
      const seen = await page.evaluate(describePage);
      if (seen.shown !== 1 || seen.text < 200) fail(name, `not readable after 24 s: ${JSON.stringify(seen)}`);
   } finally {
      await context.close();
   }
}

/** From one page to the next inside the app: nothing of the first page's static copy or structured data stays. */
async function checkMoveInApp(kit) {
   const name = '/learn, then a guide';
   const context = await kit.browser.newContext({ ...kit.phone });
   try {
      const page = await context.newPage();
      await page.goto(`${BASE}/learn`, { waitUntil: 'commit' });
      await page.waitForFunction(appIsUp, null, { timeout: 60000 });
      const first = await page.evaluate(() => {
         window.__sameVisit = true;
         return document.querySelector('h1').innerText;
      });
      await page.locator('#root main a[href^="/learn/"]').first().click();
      await page.waitForFunction((before) => (document.querySelector('#root h1')?.innerText ?? before) !== before, first, {
         timeout: 60000
      });
      const seen = await page.evaluate(describePage);
      if (seen.copy || seen.headings !== 1) fail(name, `leftovers: ${JSON.stringify(seen)}`);
      if (seen.seo > 1) fail(name, `${seen.seo} sets of structured data`);
      if (!(await page.evaluate(() => window.__sameVisit))) fail(name, 'the link reloaded the whole page');
   } finally {
      await context.close();
   }
}

async function checkSignIn(kit) {
   const context = await kit.browser.newContext({ ...kit.phone });
   try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.goto(`${BASE}/sign-in`, { waitUntil: 'commit' });
      const ready = await page.waitForFunction(appIsUp, null, { timeout: 60000 }).then(
         () => true,
         () => false
      );
      const seen = await page.evaluate(describePage);
      if (!ready || seen.url !== '/sign-in' || seen.shown !== 1) {
         fail('/sign-in', `did not start: ${JSON.stringify(seen)} ${errors.slice(0, 3).join(' | ')}`);
      }
   } finally {
      await context.close();
   }
}

async function takeShot(kit, route, size, { dark = false, app = true } = {}) {
   const context = await kit.browser.newContext(size === 'phone' ? { ...kit.phone } : { viewport: { width: 1280, height: 860 } });
   try {
      const page = await context.newPage();
      if (dark) await page.addInitScript(() => localStorage.setItem('moodeng-theme-mode', 'dark'));
      if (!app) await page.route('**/assets/*.js', (request) => request.abort());
      await page.goto(BASE + route, { waitUntil: 'commit' });
      if (app) await page.waitForFunction(appIsUp, null, { timeout: 60000 });
      else await page.waitForFunction(hasPainted, null, { timeout: 60000 });
      // Pictures further down load only when someone scrolls there.
      await page.evaluate(async () => {
         const pictures = [...document.images];
         for (const picture of pictures) picture.loading = 'eager';
         const loaded = Promise.all(pictures.map((picture) => picture.decode().catch(() => {})));
         await Promise.race([loaded, new Promise((done) => setTimeout(done, 5000))]);
      });
      const name = `${route.slice(1).replaceAll('/', '_')}-${size}${dark ? '-dark' : ''}${app ? '' : '-static-copy'}.png`;
      await page.screenshot({ path: join(SHOTS, name), fullPage: true });
   } finally {
      await context.close();
   }
}

async function checkInBrowser() {
   const { chromium, devices } = await import('@playwright/test');
   mkdirSync(SHOTS, { recursive: true });
   // Nothing but this server can be reached: the app runs with made-up keys and must not call anyone.
   const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'] });
   const kit = { browser, phone: devices['Pixel 7'] };

   const guide = CONTENT_GUIDES[0]?.path;
   const post = CONTENT_POSTS[0]?.path;
   if (!guide || !post) return fail('articles', 'no new guide or no new post to look at');
   const watched = [
      '/learn',
      '/blogs',
      '/academy',
      '/support/faq',
      '/learn/repaying-your-loan',
      guide,
      post,
      '/blogs/borrow-money-online-philippines-without-bank-account'
   ];
   const jobs = [
      ['page file fails', () => checkWithoutPageFile(kit, guide)],
      ...watched.map((route) => [route, () => checkStart(kit, route)]),
      ['dark', () => checkStart(kit, guide, { dark: true })],
      ['scrolled', () => checkStart(kit, guide, { scrollTo: 900 })],
      ['app file fails', () => checkWithoutApp(kit)],
      ['move in app', () => checkMoveInApp(kit)],
      ['sign-in', () => checkSignIn(kit)],
      ...['/learn', '/blogs', guide, post].flatMap((route) =>
         ['phone', 'desktop'].map((size) => [`screenshot ${route} ${size}`, () => takeShot(kit, route, size)])
      ),
      ['screenshot dark', () => takeShot(kit, guide, 'phone', { dark: true })],
      ['screenshot static copy', () => takeShot(kit, guide, 'phone', { app: false })]
   ];
   const worker = async () => {
      while (jobs.length) {
         const [name, run] = jobs.shift();
         await run().catch((err) => fail(name, `the check itself broke: ${String(err?.message ?? err).split('\n')[0]}`));
      }
   };
   await Promise.all(Array.from({ length: 4 }, worker));
   await browser.close();
}

// --- Run --------------------------------------------------------------------------------------------------------

if (!existsSync(join(DIST, 'index.html'))) {
   console.error(`${DIST}/index.html not found: build first`);
   process.exit(1);
}
const part = (name, run) => run().catch((err) => fail(name, `the check itself broke: ${err?.stack ?? err}`));
await part('pages', checkAllPages);
await part('feeds', checkFeeds);
await part('start-up files', checkStartFiles);
if (!STATIC_ONLY) await part('browser', checkInBrowser);
server.close();

if (timings.length) console.table(timings);
const summary = problems.length
   ? `${problems.length} problem(s):\n${problems.map((problem) => `- ${problem}`).join('\n')}`
   : 'All checks passed.';
console.log(`\n${summary}\n(${Math.round((Date.now() - startedAt) / 1000)} s)`);
if (process.env.GITHUB_STEP_SUMMARY) {
   const columns = Object.keys(timings[0] ?? {});
   const line = (cells) => `| ${cells.join(' | ')} |`;
   const table = columns.length ? [line(columns), line(columns.map(() => '---')), ...timings.map((row) => line(Object.values(row)))] : [];
   appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## SEO check\n\n${table.join('\n')}\n\n${summary}\n`);
}
process.exit(problems.length ? 1 : 0);
