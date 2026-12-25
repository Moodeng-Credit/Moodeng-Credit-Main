/**
 * Build-time SEO prerenderer.
 *
 * After `vite build`, this serves dist/ locally, loads each public content route in
 * headless Chromium, waits for the React app to render + apply per-route SEO
 * (window.__MOODENG_SEO_READY__), then writes the fully-rendered HTML back into dist
 * as a static file. Crawlers then receive real content + correct <head> with no JS.
 *
 * Runs in the SAME build as the deploy, so hashed asset URLs in the snapshot always
 * match the emitted bundles (nothing is committed — no staleness).
 *
 * Graceful degradation: if Chromium cannot be launched or installed, the script logs
 * loudly and exits 0 WITHOUT failing the build. The site still works — the canonical
 * fix + runtime <RouteSeo> mean crawlers that render JS still get correct metadata;
 * only the no-JS static snapshot is skipped. The same goes for a slow or crashing browser: see BUDGET_MS.
 *
 * What a snapshot looks like: the page's text does NOT sit inside #root. React empties #root when it starts, long
 * before the page's own file has arrived, and on a phone the text vanished for up to a second. So it sits next to
 * #root, in #static-page, and leaves in the same frame in which the app shows the page: see HAND_OFF_SCRIPT.
 *
 * Usage: node scripts/prerender-seo.mjs [distDir]
 */
/* global document, window -- they exist inside page.evaluate and page.waitForFunction */
import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DIST = join(ROOT, process.argv[2] ?? 'dist');
const PORT = 4820;
const PROD_ORIGIN = 'https://moodeng.app';
const READY_FLAG = '__MOODENG_SEO_READY__';

// Vercel/CI build boxes have ~2 vCPUs and run @sparticuz Chromium; rendering the
// heavy app bundle across concurrent pages starves them and most pages time out.
// Go serial with generous timeouts there; use full parallelism locally.
const IS_SERVERLESS = !!(process.env.VERCEL || process.env.CI || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.AWS_EXECUTION_ENV);
const NAV_TIMEOUT = IS_SERVERLESS ? 45000 : 20000;
const READY_TIMEOUT = IS_SERVERLESS ? 25000 : 15000;
const BODY_TIMEOUT = IS_SERVERLESS ? 15000 : 10000;
const CONCURRENCY = IS_SERVERLESS ? 2 : 3;

// Vercel stops a build at 45 minutes, and that WOULD fail the deploy. With ~100 routes a browser in trouble could take
// hours (3 tries × 85 s each), so there is a fixed time for all of them together: after BUDGET_MS no new page is
// started (the routes left over are served by the app itself, as before prerendering), and at HARD_STOP_MS the script
// ends whatever it is doing. A healthy run takes a few minutes.
const BUDGET_MS = 10 * 60 * 1000;
const HARD_STOP_MS = BUDGET_MS + 3 * 60 * 1000;
const MAX_BROWSER_RESTARTS = 3;
const startedAt = Date.now();
const outOfTime = () => Date.now() - startedAt > BUDGET_MS;

const MIME = {
   '.html': 'text/html; charset=utf-8',
   '.js': 'text/javascript; charset=utf-8',
   '.mjs': 'text/javascript; charset=utf-8',
   '.css': 'text/css; charset=utf-8',
   '.json': 'application/json; charset=utf-8',
   '.svg': 'image/svg+xml',
   '.png': 'image/png',
   '.jpg': 'image/jpeg',
   '.jpeg': 'image/jpeg',
   '.webp': 'image/webp',
   '.avif': 'image/avif',
   '.ico': 'image/x-icon',
   '.woff': 'font/woff',
   '.woff2': 'font/woff2',
   '.wasm': 'application/wasm',
   '.map': 'application/json; charset=utf-8'
};

/** Minimal static server for dist/ with SPA fallback to index.html. */
function startServer() {
   const server = createServer(async (req, res) => {
      try {
         const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
         let filePath = join(DIST, urlPath);
         let ext = extname(filePath);
         // Mirror Vercel's SPA behaviour: serve a real static asset only when the request
         // has an extension AND the exact file exists (JS/CSS/images/fonts). Everything
         // else — including extensionless content routes and legacy public/*.html twins
         // like /privacy — falls through to the SPA so the React route renders fresh.
         // (Do NOT append ".html" or serve a directory index.html: that would pick up a
         // legacy static file, or a half-written snapshot from earlier in this same run.)
         if (!ext || !existsSync(filePath)) {
            filePath = join(DIST, 'index.html');
            ext = '.html';
         }
         const body = await readFile(filePath);
         res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
         res.end(body);
      } catch {
         res.writeHead(500);
         res.end('prerender server error');
      }
   });
   return new Promise((done, fail) => {
      server.once('error', fail);
      server.listen(PORT, '127.0.0.1', () => done(server));
   });
}

async function loadPlaywrightChromium() {
   try {
      return (await import('@playwright/test')).chromium;
   } catch (err) {
      console.warn('[prerender] Playwright not resolvable:', err?.message);
      return null;
   }
}

async function loadChromium() {
   const chromium = await loadPlaywrightChromium();
   if (!chromium) return null;

   const args = ['--no-sandbox', '--disable-setuid-sandbox'];
   // Vercel/CI build images can't run Playwright's bundled Chromium (missing system
   // libs). @sparticuz/chromium ships a self-contained Chromium built for exactly those
   // serverless/AWS environments; use it there and let Playwright drive it via
   // executablePath. Locally, use the normal bundled Chromium.
   const serverless = !!(process.env.VERCEL || process.env.CI || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.AWS_EXECUTION_ENV);
   if (serverless) {
      try {
         const sparticuz = (await import('@sparticuz/chromium')).default;
         const executablePath = await sparticuz.executablePath();
         // @sparticuz tunes its args for Lambda's single-invocation model, where
         // --single-process/--no-zygote save memory. Playwright does not support them:
         // the lone renderer process dies once a few pages have been driven, which is
         // why only the first couple of routes ever rendered. Drop them.
         const unsupported = new Set(['--single-process', '--no-zygote']);
         const baseArgs = sparticuz.args.filter((a) => !unsupported.has(a));
         console.log('[prerender] using @sparticuz/chromium at', executablePath);
         return await chromium.launch({ headless: true, executablePath, args: [...baseArgs, ...args] });
      } catch (err) {
         console.warn('[prerender] @sparticuz/chromium unavailable, falling back to bundled:', err?.message);
      }
   }

   // Local / fallback: bundled Chromium, installing it once if the binary is missing.
   try {
      return await chromium.launch({ headless: true, args });
   } catch (err) {
      console.warn('[prerender] Chromium launch failed, attempting install…', err?.message);
      const r = spawnSync('npx', ['playwright', 'install', 'chromium'], { stdio: 'inherit', shell: true, timeout: 180000 });
      if (r.status !== 0) {
         console.warn('[prerender] chromium install failed; skipping prerender.');
         return null;
      }
      try {
         return await chromium.launch({ headless: true, args });
      } catch (err2) {
         console.warn('[prerender] Chromium still unavailable; skipping prerender.', err2?.message);
         return null;
      }
   }
}

// --- The static copy and its hand-off to the app ---------------------------------------------------------------

export const STATIC_COPY_ID = 'static-page';

/**
 * While the static copy is there, #root is out of the flow and invisible, but keeps its real width: the app can start
 * and measure in it, and nothing of it (its loading picture is a screen tall) shows, takes room or can be tapped.
 * The dark rule is the one globals.css has for #root.
 */
export const STATIC_COPY_CSS = `#${STATIC_COPY_ID}~#root{position:absolute;top:0;left:0;width:100%;visibility:hidden}html.dark #${STATIC_COPY_ID}{min-height:100%;background:#100d17;color:#f8f4ff}`;

/**
 * Runs in the reader's browser, right after #root. Removes the static copy when the app shows the page, and never
 * before: the observer runs straight after React's change and before the browser draws, so no frame has both or
 * neither.
 *  - The app shows the page: #root has its h1 (or its <main>, for a page without an h1) and no loading picture.
 *  - The address changed (redirect, or a move inside the app): the copy is the wrong page now, so it goes at once.
 *  - The app never started (its file did not load): #root stays empty and the copy stays, readable, links working.
 *    The same when the app says the page's own file did not load (PageLoadBoundary in src/lib/lazyPage.tsx).
 *  - Anything else: gone 15 s after the app started, or after 60 s if the app still shows its loading picture, so it
 *    can never cover a working app.
 * The reader's place is kept: article pages scroll to the top when they open, which would take away the line someone
 * is reading. `y` is the place before that (scroll events come with the next frame, so it is not yet overwritten).
 */
export const HAND_OFF_SCRIPT = `(function () {
   var copy = document.getElementById('${STATIC_COPY_ID}');
   var root = document.getElementById('root');
   if (!copy || !root) return;
   var sign = copy.querySelector('h1') ? 'h1' : 'main';
   var path = function () { return location.pathname.replace(/\\/+$/, ''); };
   var page = path();
   var y = window.scrollY;
   var started = 0;
   var keepPlace = function () { y = window.scrollY; };
   var goTo = function (top) {
      if (window.scrollY === top) return;
      try { window.scrollTo({ top: top, left: 0, behavior: 'instant' }); } catch (e) { window.scrollTo(0, top); }
   };
   var finish = function (samePage) {
      observer.disconnect();
      clearInterval(timer);
      window.removeEventListener('scroll', keepPlace);
      copy.remove();
      var top = samePage ? Math.max(0, y) : 0;
      goTo(top);
      if (!samePage) return;
      // A page that scrolls to its top a moment after it opens.
      requestAnimationFrame(function () { if (window.scrollY === 0) goTo(top); });
      // The reader has seen this page already: entrance animations would make it blink.
      try {
         root.getAnimations({ subtree: true }).forEach(function (animation) {
            try { animation.finish(); } catch (e) {} // an endless one
         });
      } catch (e) {}
   };
   var check = function () {
      if (!root.firstChild) return;
      if (path() !== page) return finish(false);
      started = started || Date.now();
      var loading = root.querySelector('.loading');
      if (!loading && root.querySelector(sign)) return finish(true);
      if (root.querySelector('[role="alert"] img[src*="/loadstory/"]')) return;
      if (Date.now() - started > (loading ? 60000 : 15000)) finish(true);
   };
   var observer = new MutationObserver(check);
   var timer = setInterval(check, 500);
   window.addEventListener('scroll', keepPlace, { passive: true });
   observer.observe(root, { childList: true, subtree: true });
})();`;

/**
 * The page's HTML as a snapshot. Works on a copy of the document, in one go, so the running app never notices.
 * Runs inside the browser page (page.evaluate): it may use nothing from this file but its argument.
 *
 * Scripts that index.html does not have are left out. The app adds them itself when it runs (analytics, the support
 * chat), and a snapshot that also carried them loaded each one twice, and before the app could set it up.
 */
export function snapshotDocument({ id, css, script, ownScripts }) {
   const html = document.documentElement.cloneNode(true);
   html.querySelectorAll('script[src]').forEach((el) => {
      if (!ownScripts.includes(el.getAttribute('src'))) el.remove();
   });
   const root = html.querySelector('#root');
   const copy = document.createElement('div');
   copy.id = id;
   copy.append(...root.childNodes);
   root.before(copy);
   const handOff = document.createElement('script');
   handOff.textContent = script;
   root.after(handOff);
   const style = document.createElement('style');
   style.textContent = css;
   html.querySelector('head').append(style);
   const visibleText = (el) => {
      const clone = el.cloneNode(true);
      clone.querySelectorAll('style, script').forEach((node) => node.remove());
      return clone.textContent.replace(/\s+/g, ' ').trim();
   };
   return {
      html: `<!doctype html>\n${html.outerHTML}`,
      path: window.location.pathname,
      loading: Boolean(copy.querySelector('.loading')),
      textLength: visibleText(copy).length
   };
}

/** Write snapshot for one route to dist/<route>/index.html. */
async function writeSnapshot(route, html) {
   const clean = route.replace(/\/+$/, '');
   // dist/index.html is the app itself: every page without a file of its own (dashboard, repay, …) is served from it.
   if (!clean) throw new Error('"/" is never prerendered');
   const out = join(DIST, clean, 'index.html');
   await mkdir(dirname(out), { recursive: true });
   // Under another name first: the script may be stopped at any moment, and half a page would be served as the page.
   await writeFile(`${out}.part`, html, 'utf8');
   await rename(`${out}.part`, out);
   return out;
}

// The shortest public page has about 650 characters of text (menu and footer included). Less than this is the app's
// shell, caught before the page was drawn. (Counting bytes does not work: index.html alone is over 14,000.)
const MIN_TEXT_LENGTH = 300;

async function snapshotOnce(browser, route, ownScripts) {
   const page = await browser.newPage();
   try {
      // Block ALL external requests (Supabase, RPC, PostHog, Google Fonts, Telegram, …).
      // The public content routes render entirely from the local bundle, so blocking these
      // has no effect on rendered DOM — but it prevents the page from hanging on external
      // connections that never settle in Vercel's restricted build sandbox (the real cause
      // of the earlier mass timeouts) and makes each render fast.
      await page.route('**/*', (r) => {
         const u = r.request().url();
         if (
            u.startsWith(`http://127.0.0.1:${PORT}`) ||
            u.startsWith(`http://localhost:${PORT}`) ||
            u.startsWith('data:') ||
            u.startsWith('blob:')
         ) {
            return r.continue();
         }
         return r.abort();
      });
      // Wait only for the document + scripts, NOT networkidle — external connections the app
      // opens on load never idle in the sandbox. The ready-flag/body waits below are the real gate.
      await page.goto(`http://127.0.0.1:${PORT}${route}`, { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT });
      // usePageSeo sets this flag once it has applied the page's <head>. A page that writes its own <head> without
      // that hook (/learn/how-credit-levels-work) shows it is done by a canonical link to itself: index.html has none.
      // One of the two is required: proceeding early is what produced thin shells.
      await page.waitForFunction(
         ({ flag, path }) => {
            if (window[flag] === true) return true;
            const canonical = document.querySelector('link[rel="canonical"]')?.href;
            return Boolean(canonical) && new URL(canonical).pathname === path;
         },
         { flag: READY_FLAG, path: route },
         { timeout: READY_TIMEOUT }
      );
      // Belt-and-braces: also wait until the body actually has rendered content, so large
      // pages that mount after the flag aren't snapshotted half-built.
      await page
         .waitForFunction(() => (document.body?.innerText.trim().length ?? 0) > 600, null, { timeout: BODY_TIMEOUT })
         .catch(() => {});
      await page.waitForTimeout(200);
      const snap = await page.evaluate(snapshotDocument, {
         id: STATIC_COPY_ID,
         css: STATIC_COPY_CSS,
         script: HAND_OFF_SCRIPT,
         ownScripts
      });
      // A static copy of the wrong page, or of the loading picture, would be worse for a reader than none.
      if (snap.path !== route) throw new Error(`the app went to ${snap.path}`);
      if (snap.loading || snap.textLength < MIN_TEXT_LENGTH) throw new Error(`page not drawn yet (${snap.textLength} characters)`);
      // The app derives canonical / og:url / og:image / JSON-LD URLs from
      // window.location.origin, which is the local prerender server. Rewrite those to
      // the production origin so the static <head> crawlers see is correct. (Static
      // asset refs are root-relative "/assets/…" and are unaffected.)
      const html = snap.html.split(`http://127.0.0.1:${PORT}`).join(PROD_ORIGIN).split(`http://localhost:${PORT}`).join(PROD_ORIGIN);
      const title = await page.title();
      return { html, title, bytes: html.length };
   } finally {
      await page.close();
   }
}

async function prerenderRoute(getBrowser, route, ownScripts) {
   let error = 'out of time, not tried';
   // Up to 3 attempts: rendering can be starved and time out.
   for (let attempt = 1; attempt <= 3 && !outOfTime(); attempt++) {
      try {
         const snap = await snapshotOnce(await getBrowser(), route, ownScripts);
         const out = await writeSnapshot(route, snap.html);
         return { route, ok: true, out, title: snap.title, bytes: snap.bytes, attempt };
      } catch (err) {
         error = String(err?.message ?? err).split('\n')[0];
      }
   }
   // All attempts failed. Nothing is written — leaving no file lets the vercel.json rewrite
   // fall through to the SPA, which renders the route via JS with correct runtime SEO. A
   // written thin shell would be strictly worse for crawlers.
   return { route, ok: false, error };
}

/** The browser, started again when it has died (out of memory, usually): one crash must not cost all later routes. */
function browserKeeper(first) {
   let current = Promise.resolve(first);
   let restarts = 0;
   return async () => {
      const seen = current;
      if ((await seen)?.isConnected()) return seen;
      // Two workers can find it dead at the same moment: only the first starts a new one.
      if (current === seen) {
         if (restarts >= MAX_BROWSER_RESTARTS) throw new Error('the browser keeps closing');
         restarts += 1;
         console.warn(`[prerender] the browser closed, starting it again (${restarts}/${MAX_BROWSER_RESTARTS})`);
         current = loadChromium().catch(() => null);
      }
      const browser = await current;
      if (!browser) throw new Error('the browser could not be started again');
      return browser;
   };
}

// The sitemap used to be hand-maintained, so new content routes silently never got submitted
// to Google — that is how the whole /academy/money/* section and 4 /learn guides went
// undiscovered. scripts/build-sitemap.mjs now writes it from the same route list before this
// script runs; this still reports drift on every build, in case that step failed and the old
// committed file was kept. Routes the sitemap leaves out on purpose are not drift.
async function sitemapDrift(PRERENDER_ROUTES, SITEMAP_EXCLUDED_ROUTES) {
   try {
      const xml = await readFile(join(DIST, 'sitemap.xml'), 'utf8');
      const listed = new Set([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, loc]) => loc.replace(/^https?:\/\/[^/]+/, '') || '/'));
      return PRERENDER_ROUTES.filter((r) => r !== '/' && !SITEMAP_EXCLUDED_ROUTES.includes(r) && !listed.has(r));
   } catch {
      return [];
   }
}

// Diagnostic marker served at /prerender-status.json — lets us confirm from the
// deployed site whether this script ran and whether Chromium was available, without
// access to the Vercel build log.
async function writeStatus(status) {
   try {
      await writeFile(join(DIST, 'prerender-status.json'), JSON.stringify({ script: 'prerender-seo', ...status }), 'utf8');
   } catch {
      /* ignore */
   }
}

async function main() {
   if (!existsSync(join(DIST, 'index.html'))) {
      console.warn(`[prerender] ${DIST}/index.html not found — did vite build run? Skipping.`);
      process.exit(0);
   }
   // Imported here, not at the top: a mistake in the route list may skip the snapshots, never fail the build.
   const { PRERENDER_ROUTES, SITEMAP_EXCLUDED_ROUTES } = await import('./seo-routes.mjs');
   setTimeout(() => {
      console.warn('[prerender] still not done: stopping here, the build continues without the remaining snapshots.');
      writeStatus({ ran: true, stage: 'hard-stop', chromium: true, routes: PRERENDER_ROUTES.length }).finally(() => process.exit(0));
   }, HARD_STOP_MS).unref();

   await writeStatus({ ran: true, stage: 'started', routes: PRERENDER_ROUTES.length });
   const browser = await loadChromium();
   if (!browser) {
      console.warn('[prerender] No browser available — skipping snapshot (site still works via runtime SEO).');
      await writeStatus({ ran: true, stage: 'no-browser', chromium: false, routes: PRERENDER_ROUTES.length, ok: 0 });
      process.exit(0);
   }
   const getBrowser = browserKeeper(browser);
   const shell = await readFile(join(DIST, 'index.html'), 'utf8');
   const ownScripts = [...shell.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/g)].map(([, src]) => src);
   const server = await startServer();
   console.log(`[prerender] serving ${DIST} on :${PORT}; ${PRERENDER_ROUTES.length} routes`);

   const results = [];
   const queue = [...PRERENDER_ROUTES];
   async function worker() {
      while (queue.length) {
         const route = queue.shift();
         const r = await prerenderRoute(getBrowser, route, ownScripts);
         results.push(r);
         console.log(r.ok ? `  ✓ ${r.route}  (${r.bytes}b) — ${r.title}` : `  ✗ ${r.route} — ${r.error}`);
      }
   }
   await Promise.all(Array.from({ length: CONCURRENCY }, worker));

   await getBrowser()
      .then((open) => open.close())
      .catch(() => {});
   server.close();

   const failed = results.filter((r) => !r.ok);
   const seconds = Math.round((Date.now() - startedAt) / 1000);
   console.log(`[prerender] done: ${results.length - failed.length} ok, ${failed.length} failed, ${seconds} s`);
   const drift = await sitemapDrift(PRERENDER_ROUTES, SITEMAP_EXCLUDED_ROUTES);
   if (drift.length) console.warn(`[prerender] ⚠ ${drift.length} route(s) missing from sitemap.xml:\n  ${drift.join('\n  ')}`);
   await writeStatus({
      ran: true,
      stage: 'done',
      chromium: true,
      routes: PRERENDER_ROUTES.length,
      ok: results.length - failed.length,
      failed: failed.length,
      seconds,
      // A couple of sample errors make a bad build diagnosable from the deployed
      // marker alone, without digging through Vercel build logs.
      errors: failed.slice(0, 3).map((r) => `${r.route}: ${r.error}`),
      sitemapMissing: drift
   });
   // Never fail the build over prerender misses — runtime SEO is the safety net.
   process.exit(0);
}

// Only when run as a script (the article test imports the hand-off above).
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
   const giveUp = (err) => {
      console.warn('[prerender] unexpected error (skipping, build continues):', err?.message);
      process.exit(0);
   };
   // An error thrown outside main(), for example by a browser that dies between two calls, would end Node with a
   // failure code, and with it the deploy.
   process.on('uncaughtException', giveUp);
   process.on('unhandledRejection', (err) => console.warn('[prerender] ignored:', err?.message));
   main().catch(giveUp);
}
