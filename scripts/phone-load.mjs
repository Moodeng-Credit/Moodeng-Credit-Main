// How long does a cheap phone on mobile data wait for the first real screen? Opens built sites in Chrome with a slow line (1.6 Mbit/s, 150 ms) and a
// processor four times slower, and says when the screen was there: the loading screens gone, words of the page on it.
//
//   pnpm exec vite build && node scripts/phone-load.mjs dist                     each page, three times, the middle one
//   node scripts/phone-load.mjs before/dist after/dist                           two builds next to each other
//   node scripts/phone-load.mjs dist --page /repay                                one page
//   node scripts/phone-load.mjs dist --shots folder [--dark]                     a picture of each page, and one of the moment before
//
// The build must have VITE_SUPABASE_URL=https://placeholder.supabase.co: our database is stood in here, with one made-up borrower. Nothing leaves the
// computer: every other address is refused. Numbers are for comparing two builds on one quiet computer, not for what people see.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { createSecureServer } from 'node:http2';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createGzip } from 'node:zlib';

const args = process.argv.slice(2);
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const dark = args.includes('--dark');
const RUNS = shots ? 1 : 3;
const dists = args.filter((a, i) => !a.startsWith('--') && !['--shots', '--page'].includes(args[i - 1]));
const DB = 'https://placeholder.supabase.co';
const ALLOWED =
   'authorization, apikey, content-type, x-client-info, x-supabase-api-version, accept-profile, content-profile, prefer, x-region, x-retry-count, accept';
const ID = '00000000-0000-4000-8000-000000000001';

const PAGES = [
   { at: '/sign-up' },
   { at: '/sign-in' },
   { at: '/screen' },
   {
      at: '/onboarding/connect',
      who: { loan_access_status: 'none', is_didit: null, wallet_address: null, wallet_provider: null },
      says: { my_pre_kyc_gate: true }
   },
   { at: '/onboarding/role', who: { user_role: null } },
   { at: '/dashboard', who: {} },
   { at: '/request-board', who: {} },
   { at: '/repay', who: {} }
];

const TYPES = {
   '.html': 'text/html',
   '.js': 'text/javascript',
   '.css': 'text/css',
   '.json': 'application/json',
   '.svg': 'image/svg+xml',
   '.webp': 'image/webp',
   '.png': 'image/png',
   '.woff2': 'font/woff2',
   '.wasm': 'application/wasm'
};
// HTTP/2, as Cloudflare serves it: all files of a page travel together. (Plain HTTP sends six at a time, and many small files then look slow.)
const certificate = () => {
   const at = mkdtempSync(path.join(tmpdir(), 'phone-load-'));
   const [key, cert] = [path.join(at, 'key.pem'), path.join(at, 'cert.pem')];
   execFileSync(
      'openssl',
      ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', key, '-out', cert],
      { stdio: 'ignore' }
   );
   return { key: readFileSync(key), cert: readFileSync(cert) };
};
const keys = certificate();
const serve = (dist) =>
   new Promise((done) => {
      const server = createSecureServer(keys, (req, res) => {
         const asked = path.join(dist, decodeURIComponent(req.url.split('?')[0]));
         const file = existsSync(asked) && statSync(asked).isFile() ? asked : path.join(dist, 'index.html');
         const ext = path.extname(file);
         const small = ['.html', '.js', '.css', '.json', '.svg'].includes(ext);
         res.writeHead(200, {
            'Content-Type': TYPES[ext] ?? 'application/octet-stream',
            'Cache-Control': 'max-age=600',
            ...(small ? { 'Content-Encoding': 'gzip' } : { 'Content-Length': statSync(file).size })
         });
         const from = createReadStream(file);
         (small ? from.pipe(createGzip({ level: 9 })) : from).pipe(res);
      }).listen(0, '127.0.0.1', () => done({ url: `https://localhost:${server.address().port}`, close: () => server.close() }));
   });

const authUser = {
   id: ID,
   aud: 'authenticated',
   role: 'authenticated',
   email: 'maria@example.test',
   email_confirmed_at: '2026-12-01T00:00:00Z',
   app_metadata: { provider: 'email' },
   user_metadata: { name: 'Maria Santos' },
   identities: [],
   created_at: '2026-12-01T00:00:00Z'
};
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ID, role: 'authenticated', aal: 'aal1', exp: 4102444800 })}.c2lnbmF0dXJl`;
const session = { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'r', user: authUser };
const person = (more) => ({
   id: ID,
   username: 'mariasantos',
   display_name: 'Maria Santos',
   email: authUser.email,
   user_role: 'borrower',
   market: 'PH',
   account_status: 'active',
   loan_access_status: 'approved',
   is_didit: 'ACTIVE',
   messenger_psid: '1',
   messenger_verified_at: '2026-12-01T00:00:00Z',
   whatsapp_verified_at: '2026-12-01T00:00:00Z',
   wallet_address: '0x0000000000000000000000000000000000000001',
   wallet_provider: 'openfort',
   created_at: '2026-12-01T00:00:00Z',
   cs: 0,
   mal: 20,
   ...more
});

/** Our database's answer, or null for any other address. */
const stoodIn = async ({ url, method, headers: asked }, page) => {
   if (!url.startsWith(DB)) return null;
   const at = url.slice(DB.length);
   const open = ['origin', 'headers', 'methods'].map((what) => ({
      name: `access-control-allow-${what}`,
      value: what === 'methods' ? 'GET, POST, PATCH, DELETE' : what === 'origin' ? '*' : ALLOWED
   }));
   if (method === 'OPTIONS') return { responseCode: 204, responseHeaders: open };
   await new Promise((r) => setTimeout(r, 400));
   const one = (asked.Accept ?? asked.accept ?? '').includes('pgrst.object');
   const me = person(page.who ?? {});
   const rpc = at.startsWith('/rest/v1/rpc/') ? at.slice('/rest/v1/rpc/'.length) : null;
   const body = at.startsWith('/auth/v1/user')
      ? authUser
      : rpc
        ? (page.says?.[rpc] ?? null)
        : at.startsWith('/rest/v1/users')
          ? one
             ? me
             : [me]
          : one
            ? null
            : [];
   return {
      responseCode: 200,
      responseHeaders: [...open, { name: 'content-type', value: 'application/json' }],
      body: Buffer.from(JSON.stringify(body)).toString('base64')
   };
};

const LINE = { offline: false, latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8 };
const open = async (browser, site, page, shot) => {
   const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block',
      ignoreHTTPSErrors: true
   });
   if (page.who) await context.addCookies([{ name: 'sb-placeholder-auth-token', value: `base64-${b64(session)}`, url: site.url }]);
   await context.addInitScript((isDark) => {
      if (isDark) localStorage.setItem('moodeng-theme-mode', 'dark');
      window.__lcp = 0;
      window.__shift = 0;
      window.__flash = [];
      new PerformanceObserver((list) => list.getEntries().forEach((e) => (window.__lcp = e.startTime))).observe({
         type: 'largest-contentful-paint',
         buffered: true
      });
      new PerformanceObserver((list) => list.getEntries().forEach((e) => (window.__shift += e.hadRecentInput ? 0 : e.value))).observe({
         type: 'layout-shift',
         buffered: true
      });
      const look = () => {
         const root = document.getElementById('root');
         if (isDark && document.body) window.__flash.push(document.documentElement.classList.contains('dark'));
         const text = root && !root.querySelector('#boot-splash, .loading') ? root.innerText.trim() : '';
         if (text.length > 25 && !window.__ready) window.__ready = performance.now();
         requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
   }, dark);
   const tab = await context.newPage();
   const errors = [];
   tab.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
   const line = await context.newCDPSession(tab);
   await line.send('Network.enable');
   // Everything that is not the site itself is answered here or refused. Not with Playwright's own route(): that turns the browser's cache off.
   await line.send('Network.setBlockedURLs', { urls: ['wss://*'] });
   await line.send('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
   line.on('Fetch.requestPaused', async ({ requestId, request }) => {
      if (request.url.startsWith(site.url)) return line.send('Fetch.continueRequest', { requestId }).catch(() => undefined);
      const answer = await stoodIn(request, page);
      await line
         .send(answer ? 'Fetch.fulfillRequest' : 'Fetch.failRequest', { requestId, ...(answer ?? { errorReason: 'AddressUnreachable' }) })
         .catch(() => undefined);
   });
   let bytes = 0;
   line.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength));
   await line.send('Network.emulateNetworkConditions', LINE);
   await line.send('Emulation.setCPUThrottlingRate', { rate: 4 });
   await tab.goto(site.url + page.at, { waitUntil: 'commit' });
   const ready = await tab
      .waitForFunction(() => window.__ready, null, { timeout: 60_000 })
      .then(
         (h) => h.jsonValue(),
         () => null
      );
   const kb = bytes / 1000;
   await tab.waitForTimeout(shots ? 6000 : 2500);
   const more = await tab.evaluate(() => ({
      lcp: window.__lcp,
      shift: window.__shift,
      dark: window.__flash.every(Boolean),
      at: location.pathname,
      text: document.getElementById('root').innerText.replace(/\s+/g, ' ').slice(0, 90)
   }));
   if (shot) await tab.screenshot({ path: shot });
   await context.close();
   return { ready, kb, errors, ...more };
};

const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
// Playwright's own browser, or the Chrome of this computer.
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
const sites = await Promise.all(dists.map(async (dist) => ({ dist, ...(await serve(path.resolve(dist))) })));
if (shots) mkdirSync(shots, { recursive: true });
console.log(`${'page'.padEnd(22)}${sites.map((s) => `${s.dist}: first screen / biggest thing / KB by then / jump`.padEnd(66)).join('')}`);
const only = args.includes('--page') ? args[args.indexOf('--page') + 1] : null;
for (const page of PAGES.filter((p) => !only || p.at === only)) {
   const got = sites.map(() => []);
   // In turns, so a busy moment of this computer hits both.
   for (let n = 0; n < RUNS; n++)
      for (const [i, site] of sites.entries())
         got[i].push(
            await open(browser, site, page, shots && path.join(shots, `${i}${page.at.replaceAll('/', '_')}${dark ? '_dark' : ''}.png`))
         );
   console.log(
      page.at.padEnd(22) +
         got
            .map((g) =>
               `${(middle(g.map((x) => x.ready ?? 60_000)) / 1000).toFixed(2)} s / ${(middle(g.map((x) => x.lcp)) / 1000).toFixed(2)} s / ${middle(g.map((x) => x.kb)).toFixed(0)} KB / ${middle(g.map((x) => x.shift)).toFixed(3)}${dark ? ` / dark all the time: ${g.every((x) => x.dark)}` : ''}`.padEnd(
                  66
               )
            )
            .join('')
   );
   console.log(
      `${''.padEnd(22)}${got.map((g) => `${g[0].at} "${g[0].text}"${g.flatMap((x) => x.errors).length ? ` ERRORS ${[...new Set(g.flatMap((x) => x.errors))].join(' | ')}` : ''}`).join('\n'.padEnd(23))}`
   );
}
await browser.close();
sites.forEach((s) => s.close());
process.exit(0);
